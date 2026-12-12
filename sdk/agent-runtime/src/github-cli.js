// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Fabric } from "./index.js";
import { runWorkflow } from "./workflow.js";
import { save, readState, lock } from "./workflow-store.js";
import { github, publishDraft, snapshotIssue } from "./github-api.js";
import { ensure, evidence, issueWorkflow, validateConfig } from "./github-plan.js";

async function readJson(path) {
  const text = await readFile(path, "utf8");
  try { return JSON.parse(text); } catch { throw new Error("invalid JSON file"); }
}

function print(value) {
  // Escape terminal control codes and bidirectional overrides in untrusted text.
  console.log(JSON.stringify(value, null, 2).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
    char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0")));
}

function preview(snapshot, proposal) {
  const { config, issue, commit, sources } = snapshot;
  const { approval, changes, ...details } = proposal;
  const edits = changes.map(({ path, content }) => ({
    path, before: sources.find(file => file.path === path).content, after: content,
  }));
  return { repository: config.repository, base: config.base, commit, issue, ...details, edits, approval };
}

export async function githubCommand(args) {
  const [mode, file, option, approval] = args;
  const prepare = mode === "prepare";
  const publish = mode === "publish";
  ensure((prepare && args.length === 3) ||
    (["resume", "review"].includes(mode) && args.length === 2) ||
    (publish && option === "--approve" && args.length === 4),
    "expected github prepare CONFIG DIR, resume DIR, review DIR or publish DIR --approve DIGEST");
  const dir = prepare ? option : file;
  const source = join(dir, "snapshot.json");
  const checkpoint = join(dir, "sessions.json");
  if (prepare) {
    const config = validateConfig(await readJson(file));
    const api = github(config.repository, process.env.SENTRA_GITHUB_READ_TOKEN);
    const snapshot = await snapshotIssue(api, config);
    await mkdir(dir, { mode: 0o700 });
    save(source, snapshot);
  }
  const snapshot = await readJson(source);
  const workflow = issueWorkflow(snapshot);
  if (prepare || mode === "resume") {
    const client = new Fabric({ baseUrl: process.env.FABRIC_AGENT_URL, token: process.env.FABRIC_AGENT_TOKEN });
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    let result;
    try {
      result = await runWorkflow(client, workflow, { checkpoint, resume: !prepare, signal: controller.signal });
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
    print({ runId: result.runId, jobs: result.jobs.map(({ id, status, sessionId }) => ({ id, status, sessionId })) });
    evidence(snapshot, result);
    return 0;
  }
  const state = readState(checkpoint);
  if (!publish && state.jobs.some(job => job.status !== "completed" ||
    (job.id === "review" && job.value?.approved !== true))) {
    print({ jobs: state.jobs.map(({ id, status, sessionId }) => ({ id, status, sessionId })),
      review: state.jobs.find(job => job.id === "review")?.value?.summary });
    return 2;
  }
  const proposal = evidence(snapshot, state);
  if (!publish) {
    print(preview(snapshot, proposal));
    return 0;
  }
  ensure(approval === proposal.approval, "approval digest mismatch");
  const token = process.env.SENTRA_GITHUB_WRITE_TOKEN;
  ensure(token, "publish requires SENTRA_GITHUB_WRITE_TOKEN");
  const release = lock(join(dir, "publish"));
  try {
    const api = github(snapshot.config.repository, token);
    const url = await publishDraft(api, snapshot, proposal, approval);
    print({ url });
  } finally {
    release();
  }
  return 0;
}

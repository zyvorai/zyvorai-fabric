// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { createHash } from "node:crypto";
import { ensure, validateConfig } from "./github-plan.js";

export function github(repository, token, transport = fetch) {
  const root = "https://api.github.com/repos/" + repository;
  return async (path, data, optional = false) => {
    const response = await transport(root + path, {
      method: data === undefined ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "sentra-issue-workflow",
        ...(token ? { authorization: "Bearer " + token } : {}),
        ...(data !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    if (optional && response.status === 404) return null;
    ensure(response.ok, "GitHub request failed (HTTP " + response.status + ")");
    return response.json();
  };
}

function objectId(value) {
  ensure(typeof value === "string" && /^[a-f0-9]{40}$/.test(value), "invalid Git object ID");
  return value;
}

async function issueInfo(api, number) {
  const issue = await api("/issues/" + number);
  ensure(issue.number === number && issue.state === "open" && !issue.pull_request, "expected an open issue");
  const { title, body, updated_at } = issue;
  ensure(typeof title === "string" && typeof updated_at === "string" &&
    (body === null || typeof body === "string") && Buffer.byteLength(body ?? "") <= 32768,
    "unsupported or oversized issue");
  return { number, title, body: body ?? "", updated_at };
}

async function head(api, base) {
  const ref = await api("/git/ref/heads/" + base);
  return objectId(ref.object.sha);
}

export async function snapshotIssue(api, config) {
  const { issue, base, files, tests } = validateConfig(config);
  const info = await issueInfo(api, issue);
  const commit = await head(api, base);
  const tree = objectId((await api("/git/commits/" + commit)).tree.sha);
  const listing = await api("/git/trees/" + tree + "?recursive=1");
  ensure(!listing.truncated, "repository tree was truncated");
  let bytes = 0;
  async function read(paths) {
    const result = [];
    for (const path of paths) {
      const entry = listing.tree.find(item => item.path === path);
      ensure(entry?.type === "blob" && entry.mode === "100644" && entry.size <= 65536,
        "expected a regular file up to 64 KiB: " + path);
      bytes += entry.size;
      ensure(bytes <= 192 * 1024, "selected files exceed 192 KiB");
      const blob = await api("/git/blobs/" + objectId(entry.sha));
      ensure(blob.encoding === "base64", "expected a base64 blob");
      const raw = Buffer.from(blob.content, "base64");
      const hash = createHash("sha1").update("blob " + raw.length + "\0").update(raw).digest("hex");
      ensure(raw.length === entry.size && hash === entry.sha && !raw.includes(0), "invalid source blob");
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
      result.push({ path, content });
    }
    return result;
  }
  return { config, issue: info, commit, tree, sources: await read(files), tests: await read(tests) };
}

export async function publishDraft(api, snapshot, proposal, approval) {
  const { config, issue, commit, tree } = snapshot;
  const { repository, base } = config;
  const { branch, changes } = proposal;
  ensure(approval === proposal.approval && /^[a-f0-9]{64}$/.test(approval), "approval digest mismatch");
  async function fresh() {
    ensure(await head(api, base) === commit, "base branch changed, prepare a fresh run");
    const current = await issueInfo(api, config.issue);
    ensure(JSON.stringify(current) === JSON.stringify(issue), "issue changed, prepare a fresh run");
  }
  await fresh();
  const verified = await snapshotIssue(api, config);
  ensure(JSON.stringify(verified) === JSON.stringify(snapshot), "snapshot differs from GitHub");
  const refPath = "/git/ref/heads/" + branch;
  const existing = await api(refPath, undefined, true);
  const title = "Address issue #" + config.issue;
  const message = title + "\n\nSentra approval " + approval;
  // A replay can reuse an exact feature branch. Never update or force a ref.
  const nextTree = objectId((await api("/git/trees", {
    base_tree: tree,
    tree: changes.map(({ path, content }) => ({ path, mode: "100644", type: "blob", content })),
  })).sha);
  let next;
  if (existing) {
    next = objectId(existing.object.sha);
    const saved = await api("/git/commits/" + next);
    ensure(saved.parents.length === 1 && saved.parents[0].sha === commit &&
      saved.tree.sha === nextTree && saved.message === message, "branch already exists with different content");
  } else {
    next = objectId((await api("/git/commits", { message, tree: nextTree, parents: [commit] })).sha);
    await api("/git/refs", { ref: "refs/heads/" + branch, sha: next });
  }
  const params = new URLSearchParams({ state: "all", base, head: repository.split("/")[0] + ":" + branch });
  const pulls = await api("/pulls?" + params);
  await fresh();
  ensure(await head(api, branch) === next, "feature branch moved");
  if (pulls.length) {
    ensure(pulls.length === 1 && pulls[0].head.sha === next && pulls[0].state === "open",
      "matching pull request closed or changed");
    return pulls[0].html_url;
  }
  const body = [
    "Refs #" + config.issue, "Base commit " + commit,
    "Test and review completed for candidate " + proposal.test.digest,
    "Sentra approval " + approval,
  ].join("\n\n");
  const pull = await api("/pulls", { title, head: branch, base, draft: true, body });
  ensure(pull.head.sha === next && pull.base.sha === commit, "PR refs moved during creation, inspect GitHub");
  return pull.html_url;
}

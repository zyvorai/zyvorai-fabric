// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { github, publishDraft, snapshotIssue } from "../src/github-api.js";
import { candidate, evidence, issueWorkflow, validateConfig } from "../src/github-plan.js";
import { buildBundle } from "../src/bundle.js";

const config = JSON.parse(readFileSync(new URL("../examples/github/project.json", import.meta.url)));
const base = "a".repeat(40);
const tree = "b".repeat(40);
const changed = "c".repeat(40);
const commit = "d".repeat(40);
const updated = "export const add = (a, b) => a + b;\n";
const draftUrl = "https://github.com/example/calculator/pull/17";
const testContent = [
  'import test from "node:test";',
  'import assert from "node:assert/strict";',
  'import { add } from "../src/add.mjs";',
  'test("sum", () => assert.equal(add(2, 3), 5));',
].join("\n");

function fixture() {
  const blobs = new Map();
  const entries = [];
  for (const [path, text] of [[config.files[0], "export const add = (a,b) => a-b;"], [config.tests[0], testContent]]) {
    const data = Buffer.from(text);
    const sha = createHash("sha1").update("blob " + data.length + "\0").update(data).digest("hex");
    blobs.set(sha, { encoding: "base64", content: data.toString("base64") });
    entries.push({ type: "blob", mode: "100644", path, size: data.length, sha });
  }
  const state = {
    issue: { number: 42, title: "Fix addition", body: "private issue body", state: "open", updated_at: "today" },
    base, entries, writes: [], pulls: [], blobs,
  };
  const api = async (path, body) => {
    if (body) state.writes.push({ path, body });
    if (path === "/issues/42") return { ...state.issue };
    if (path === "/git/ref/heads/main") return { object: { sha: state.base } };
    if (path === "/git/commits/" + base) return { tree: { sha: tree } };
    if (path === "/git/trees/" + tree + "?recursive=1") return { tree: entries, truncated: state.truncated };
    if (path.startsWith("/git/blobs/")) return blobs.get(path.split("/").at(-1));
    if (path.startsWith("/git/ref/heads/sentra/")) return state.ref ? { object: { sha: state.ref } } : null;
    if (path === "/git/trees") return { sha: changed };
    if (path === "/git/commits") {
      state.saved = { tree: { sha: body.tree }, parents: [{ sha: body.parents[0] }], message: body.message };
      return { sha: commit };
    }
    if (path === "/git/commits/" + commit) return state.saved;
    if (path === "/git/refs") {
      state.ref = body.sha;
      if (state.moveAfterBranch) state.base = changed;
      return {};
    }
    if (path.startsWith("/pulls?")) return state.pulls;
    if (path === "/pulls") {
      const pull = { head: { sha: commit }, base: { sha: base }, html_url: draftUrl, state: "open" };
      state.pulls.push(pull);
      return pull;
    }
    throw new Error("unexpected GitHub request " + path);
  };
  return { api, state };
}

async function bundle(name) {
  const { bundle } = await buildBundle(fileURLToPath(new URL("../examples/github/" + name + ".js", import.meta.url)));
  return (await import("data:text/javascript;base64," + Buffer.from(bundle).toString("base64"))).default;
}

// Run only fixed, locally authored test data here. Real proposals run in the guest.
async function prepare() {
  const { api, state } = fixture();
  const snapshot = await snapshotIssue(api, config);
  const jobs = [];
  const replies = {
    plan: "Replace subtraction with addition.",
    implement: JSON.stringify({ changes: [{ path: config.files[0], content: updated }] }),
    review: JSON.stringify({ approved: true, summary: "Matches the addition test." }),
  };
  for (const step of issueWorkflow(snapshot).steps) {
    const agent = await bundle(step.id === "test" ? "check" : step.id);
    const results = Object.fromEntries(step.collect.map(id => [id, jobs.find(job => job.id === id).value]));
    const input = step.needs.length ? { input: step.input, results } : step.input;
    const value = await agent({ input, model: { chat: async () => ({ text: replies[step.id] }) } });
    jobs.push({ id: step.id, agent: step.agent, status: "completed", sessionId: step.id + "-1", value });
  }
  const proposal = evidence(snapshot, { jobs });
  return { api, state, snapshot, proposal, jobs };
}

test("bundled agents work from pinned source and only explicit approval creates a draft", async () => {
  const { api, state, snapshot, proposal } = await prepare();
  assert.equal(state.writes.length, 0);
  assert.equal(proposal.test.count, 1);
  assert.equal(proposal.test.digest, proposal.review.digest);
  await assert.rejects(publishDraft(api, snapshot, proposal, "0".repeat(64)), /approval/);
  assert.equal(state.writes.length, 0);
  assert.equal(await publishDraft(api, snapshot, proposal, proposal.approval), draftUrl);
  assert.deepEqual(state.writes.map(item => item.path), ["/git/trees", "/git/commits", "/git/refs", "/pulls"]);
  const [treeRequest, commitRequest, ref, pull] = state.writes.map(item => item.body);
  assert.deepEqual(treeRequest, { base_tree: tree, tree: [
    { path: "src/add.mjs", mode: "100644", type: "blob", content: updated },
  ] });
  assert.deepEqual(commitRequest.parents, [base]);
  assert.equal(ref.ref, "refs/heads/" + proposal.branch);
  assert.equal(pull.draft, true);
  assert.equal(pull.base, "main");
  assert.doesNotMatch(JSON.stringify(pull), /private issue body|Matches the addition test/);
  assert.equal(await publishDraft(api, snapshot, proposal, proposal.approval), draftUrl);
  assert.equal(state.writes.filter(item => item.path === "/pulls").length, 1);
  assert.equal(state.writes.filter(item => item.path === "/git/refs").length, 1);
  state.saved.tree.sha = tree;
  await assert.rejects(publishDraft(api, snapshot, proposal, proposal.approval), /different content/);
});

test("approval binds repository, plan, sessions, review and exact candidate", async () => {
  const { snapshot, proposal, jobs } = await prepare();
  for (const mutate of [
    copy => { copy.jobs[0].value = "different plan"; },
    copy => { copy.jobs[3].value.summary = "updated"; },
    copy => { copy.jobs[2].sessionId = "other"; },
    copy => { copy.snapshot.config.repository = "other/repo"; },
  ]) {
    const copy = structuredClone({ jobs, snapshot });
    mutate(copy);
    assert.notEqual(evidence(copy.snapshot, copy).approval, proposal.approval);
  }
  for (const mutate of [
    items => { items[1].value.changes[0].content = "different"; },
    items => { items[2].status = "failed"; },
    items => { items[2].value.passed = false; },
    items => { items[3].value.approved = false; },
    items => { items[3].value.digest = "different"; },
    items => { items[2].agent = "other"; },
  ]) {
    const copy = structuredClone(jobs);
    mutate(copy);
    assert.throws(() => evidence(snapshot, { jobs: copy }));
  }
});

test("stale inputs block writes and a moving base blocks PR creation after branch creation", async () => {
  const { api, state, snapshot, proposal } = await prepare();
  const publish = () => publishDraft(api, snapshot, proposal, proposal.approval);
  state.base = commit;
  await assert.rejects(publish(), /base branch changed/);
  state.base = base;
  state.issue.updated_at = "tomorrow";
  await assert.rejects(publish(), /issue changed/);
  assert.equal(state.writes.length, 0);
  state.issue.updated_at = "today";
  state.moveAfterBranch = true;
  await assert.rejects(publish(), /base branch changed/);
  assert.equal(state.pulls.length, 0);
});

test("reject closed issues, pull requests, unsafe tree entries and corrupt blobs", async () => {
  for (const mutate of [
    s => { s.issue.state = "closed"; }, s => { s.issue.pull_request = {}; },
    s => { s.truncated = true; }, s => { s.entries[0].mode = "120000"; },
    s => { s.entries[0].size = 65537; }, s => { s.entries[0].type = "tree"; },
    s => { s.blobs.get(s.entries[0].sha).content = "YmFk"; },
  ]) {
    const { api, state } = fixture();
    mutate(state);
    await assert.rejects(snapshotIssue(api, config));
    assert.equal(state.writes.length, 0);
  }
});

test("paths, write scope, tests and agent roles are operator controlled", () => {
  for (const bad of [
    { repository: "other/../repo" }, { repository: "x/y?z" }, { issue: -1 }, { base: "../main" },
    { agents: {} }, { tests: [] }, { files: config.tests }, { command: "echo" },
    ...["../out.mjs", "/etc/out.mjs", ".github/out.mjs", "node_modules/x.mjs", "a.test.mjs",
      "src/a.js", "a\\b.mjs"].map(path => ({ files: [path] })),
  ]) assert.throws(() => validateConfig({ ...config, ...bad }));
  const source = { path: config.files[0], content: "old" };
  const good = { ...source, content: "new" };
  for (const changes of [[], [source], [good, good], [{ ...good, path: config.tests[0] }],
    [{ ...good, path: "../out.mjs" }], [{ ...good, content: "\0" }], [{ ...good, content: "x".repeat(65537) }]]) {
    assert.throws(() => candidate([source], { changes }));
  }
});

test("the test guest rejects failing tests and no-test suites", async () => {
  const { sources, tests } = await snapshotIssue(fixture().api, config);
  const run = await bundle("check");
  const changes = [{ path: config.files[0], content: "export const add = () => 0;" }];
  for (const content of [testContent, 'import test from "node:test"; test.skip("skipped", () => {});']) {
    await assert.rejects(run({ input: {
      input: { sources, tests: [{ path: tests[0].path, content }] }, results: { implement: { changes } },
    } }));
  }
});

test("GitHub transport uses fixed origin and never exposes response content on failure", async () => {
  const api = github(config.repository, "fixture", async (url, options) => {
    assert.equal(url, "https://api.github.com/repos/example/calculator/issues/42");
    assert.equal(options.headers.authorization, "Bearer fixture");
    assert.equal(options.redirect, "error");
    assert.equal(options.method, "GET");
    return new Response("private content", { status: 403 });
  });
  await assert.rejects(api("/issues/42"), { message: "GitHub request failed (HTTP 403)" });
});

test("guest digests survive JSON field reordering and snapshot edits are caught before writes", async () => {
  const { api, state, snapshot, jobs } = await prepare();
  const check = await bundle("check");
  const reversed = ({ content, path }) => ({ content, path });
  const value = await check({ input: {
    input: { sources: snapshot.sources.map(reversed), tests: snapshot.tests.map(reversed) },
    results: { implement: jobs[1].value },
  } });
  assert.equal(value.digest, jobs[2].value.digest);
  snapshot.tree = changed;
  const altered = evidence(snapshot, { jobs });
  await assert.rejects(publishDraft(api, snapshot, altered, altered.approval), /snapshot differs/);
  assert.equal(state.writes.length, 0);
});

test("CLI uses distinct credentials and cannot publish from prepare, review or a stale approval", async t => {
  const { githubCommand } = await import("../src/github-cli.js");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "issue-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "run");
  const { jobs } = await prepare();
  const { api, state } = fixture();
  const sessions = [];
  const output = [];
  let publishing = false;
  t.mock.method(console, "log", text => output.push(JSON.parse(text)));
  const env = { SENTRA_GITHUB_READ_TOKEN: "reader", SENTRA_GITHUB_WRITE_TOKEN: "writer",
    FABRIC_AGENT_URL: "http://runtime.local", FABRIC_AGENT_TOKEN: "runtime" };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.startsWith("https://api.github.com/")) {
      assert.equal(init.headers.authorization, publishing ? "Bearer writer" : "Bearer reader");
      const route = url.slice(("https://api.github.com/repos/" + config.repository).length);
      const data = await api(route, init.body && JSON.parse(init.body));
      return data === null ? new Response(null, { status: 404 }) : Response.json(data);
    }
    assert.equal(init.headers.authorization, "Bearer runtime");
    if (url === "http://runtime.local/v1/sessions") {
      assert.doesNotMatch(init.body, /Bearer|SENTRA_GITHUB/);
      const request = JSON.parse(init.body);
      const job = jobs.find(item => item.agent === request.agent);
      sessions.push(job);
      return Response.json({ ...request, id: job.sessionId });
    }
    const job = sessions.find(item => url.includes("/" + item.sessionId + "/events"));
    const event = { seq: 1, kind: "session.result", data: job.value };
    return new Response("data: " + JSON.stringify(event) + "\n\n");
  });
  const project = fileURLToPath(new URL("../examples/github/project.json", import.meta.url));
  await githubCommand(["prepare", project, path]);
  assert.equal(sessions.length, 4);
  await githubCommand(["resume", path]);
  assert.equal(sessions.length, 4);
  await githubCommand(["review", path]);
  const preview = output.at(-1);
  assert.equal(preview.edits[0].after, updated);
  assert.equal(state.writes.length, 0);
  await assert.rejects(githubCommand(["publish", path, "--approve", "wrong"]), /digest/);
  assert.equal(state.writes.length, 0);
  publishing = true;
  await githubCommand(["publish", path, "--approve", preview.approval]);
  assert.equal(output.at(-1).url, draftUrl);
});

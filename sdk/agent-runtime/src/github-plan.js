// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { createHash } from "node:crypto";

export function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

export function sha(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// JSON objects can be reordered while crossing the Rust session API.
// Hash explicit path/content tuples in operator-specified file order.
export function candidateDigest(files, tests) {
  const tuple = ({ path, content }) => [path, content];
  return sha([files.map(tuple), tests.map(tuple)]);
}

export function validateConfig(config) {
  const { repository, issue, base, files, tests, agents } = config;
  ensure(Object.keys(config).every(key => ["repository", "issue", "base", "files", "tests", "agents"].includes(key)),
    "unknown project setting");
  ensure(typeof repository === "string" && /^[a-z0-9][a-z0-9-]*\/[a-z0-9_][a-z0-9_.-]*$/i.test(repository),
    "expected owner/repository");
  ensure(Number.isSafeInteger(issue) && issue > 0, "invalid issue number");
  ensure(typeof base === "string" && /^[a-z0-9_-][a-z0-9_./-]{0,150}$/i.test(base) &&
    !base.includes("..") && !base.includes("//") && !base.endsWith("/"), "invalid base branch");
  ensure(Array.isArray(files) && files.length && Array.isArray(tests) && tests.length, "select source and tests");
  const paths = [...files, ...tests];
  ensure(paths.length <= 20 && new Set(paths).size === paths.length, "select up to 20 unique files");
  for (const path of paths) {
    ensure(typeof path === "string" && path.length <= 200 &&
      /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.mjs$/.test(path) &&
      !path.split("/").includes("node_modules"), "only relative .mjs source and test paths are supported");
  }
  ensure(files.every(path => !path.endsWith(".test.mjs")) && tests.every(path => path.endsWith(".test.mjs")),
    "list .test.mjs files only under tests");
  const roles = ["plan", "implement", "test", "review"];
  ensure(agents && Object.keys(agents).length === roles.length &&
    roles.every(role => typeof agents[role] === "string" && /^[a-z0-9_-]{1,80}$/i.test(agents[role])),
    "configure the plan, implement, test and review deployments");
  return config;
}

export function issueWorkflow(snapshot) {
  const { agents } = validateConfig(snapshot.config);
  const context = { issue: snapshot.issue, sources: snapshot.sources, tests: snapshot.tests };
  function step(id, input, needs = []) {
    return { id, agent: agents[id], input, needs, collect: needs, ttl_seconds: 600 };
  }
  return { concurrency: 2, steps: [
    step("plan", context),
    step("implement", context, ["plan"]),
    step("test", { sources: snapshot.sources, tests: snapshot.tests }, ["implement"]),
    step("review", context, ["plan", "implement"]),
  ] };
}

// Shared by the host and both downstream guests. The implementation agent
// cannot choose test files, create paths, change modes or delete files.
export function candidate(sources, proposal) {
  ensure(Array.isArray(proposal?.changes) && proposal.changes.length &&
    proposal.changes.length <= sources.length, "expected a non-empty changes array");
  const edits = new Map();
  for (const change of proposal.changes) {
    ensure(change && sources.some(file => file.path === change.path) && !edits.has(change.path),
      "unexpected or duplicate source path");
    ensure(typeof change.content === "string" && !change.content.includes("\0") &&
      Buffer.byteLength(change.content) <= 65536 && Buffer.from(change.content).toString() === change.content,
      "invalid source text");
    edits.set(change.path, change.content);
  }
  const files = sources.map(({ path, content }) => ({ path, content: edits.get(path) ?? content }));
  const changes = files.filter((file, i) => file.content !== sources[i].content);
  ensure(changes.length, "proposal did not change any source");
  ensure(Buffer.byteLength(JSON.stringify(files)) <= 256 * 1024, "proposal too large");
  return { files, changes };
}

export function evidence(snapshot, result) {
  const { config, sources, tests } = snapshot;
  const { steps } = issueWorkflow(snapshot);
  ensure(result.jobs.length === steps.length && steps.every(({ id, agent }, i) => {
    const job = result.jobs[i];
    return job.id === id && job.agent === agent && job.status === "completed" && job.sessionId;
  }), "workflow incomplete or failed");
  const [plan, implementation, test, review] = result.jobs.map(job => job.value);
  ensure(typeof plan === "string" && plan.trim(), "missing implementation plan");
  const { files, changes } = candidate(sources, implementation);
  const digest = candidateDigest(files, tests);
  ensure(test?.passed === true && Number.isSafeInteger(test.count) && test.count > 0 && test.digest === digest, "tests did not pass for this change");
  ensure(review?.approved === true && review.digest === digest &&
    typeof review.summary === "string" && review.summary.trim(), "review did not approve this change");
  const sessions = result.jobs.map(({ id, agent, sessionId }) => ({ id, agent, sessionId }));
  const approval = sha({ snapshot, changes, sessions, plan, test, review });
  const branch = "sentra/issue-" + config.issue + "-" + approval.slice(0, 16);
  return { approval, branch, plan, test, review, sessions, changes };
}

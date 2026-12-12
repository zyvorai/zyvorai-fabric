// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { resolve } from "node:path";
import { compile, digest } from "./workflow-plan.js";
import { lock, readState, save } from "./workflow-store.js";

const terminal = new Set(["completed", "failed", "cancelled", "expired", "skipped"]);
const attached = job => job.status === "starting" || job.status === "running";

export function validateWorkflow(source) {
  const { steps, concurrency, agentLimits, layers } = compile(source);
  return { steps: steps.length, concurrency, agentLimits, layers };
}

export function workflowStatus(path) {
  const { runId, jobs } = readState(path);
  return { runId, jobs: jobs.map(({ id, agent, status, sessionId, blockedBy }) =>
    ({ id, agent, status, sessionId, blockedBy })) };
}

function openRun(path, plan, endpoint, resume) {
  const fingerprint = digest([endpoint, plan]);
  if (resume) {
    const state = readState(path);
    if (state.fingerprint !== fingerprint || state.jobs.length !== plan.steps.length ||
        state.jobs.some((job, i) => job.id !== plan.steps[i].id || job.agent !== plan.steps[i].agent ||
          !(terminal.has(job.status) || attached(job) || job.status === "queued") ||
          (job.status === "running" && !job.sessionId))) {
      throw new Error("checkpoint does not match this workflow and endpoint");
    }
    return state;
  }
  if (lstatSync(path, { throwIfNoEntry: false })) throw new Error("checkpoint exists, use resume");
  const jobs = plan.steps.map(({ id, agent }) => ({ id, agent, status: "queued" }));
  const state = { version: 1, runId: randomUUID(), fingerprint, jobs };
  save(path, state);
  return state;
}

function requestFor(step, jobs, runId) {
  const { id, priority, needs, collect, ...request } = step;
  request.request_id = "workflow:" + runId + ":" + id;
  if (collect.length) {
    const results = Object.fromEntries(collect.map(key => [key, jobs.get(key).value]));
    request.input = { input: step.input ?? null, results };
  }
  return request;
}

async function execute(client, step, job, jobs, runId, persist, signal) {
  const request = requestFor(step, jobs, runId);
  signal.throwIfAborted();
  // Persist intent before POST. On a lost response the runtime can return
  // the original session for this exact agent, request_id and input.
  if (job.status === "queued") {
    job.status = "starting";
    persist();
  }
  const session = job.sessionId
    ? await client.sessions.get(job.sessionId)
    : await client.sessions.create(request);
  if (!session.id || session.agent !== step.agent || session.request_id !== request.request_id ||
      (job.sessionId && session.id !== job.sessionId)) {
    throw new Error("unexpected session identity for step " + step.id);
  }
  job.sessionId = session.id;
  job.status = "running";
  persist();
  signal.throwIfAborted();

  // The runtime can close SSE between the final journal read and the
  // terminal status check. Replay once on a clean EOF with no result.
  for (let pass = 0; pass < 2; pass++) {
    for await (const event of session.events({ signal })) {
      switch (event.kind) {
        case "session.result":
          job.value = event.data;
          job.status = "completed";
          break;
        case "session.failed":
        case "session.cancelled":
        case "session.expired":
          job.status = event.kind.slice("session.".length);
          break;
        default:
          continue;
      }
      persist();
      return;
    }
  }
  throw new Error("missing terminal event for " + step.id + ", resume to reconnect");
}

async function schedule(client, plan, state, persist, signal) {
  const jobs = new Map(state.jobs.map(job => [job.id, job]));
  const active = new Map();
  const controller = new AbortController();
  const stop = () => controller.abort(signal.reason);
  signal?.addEventListener("abort", stop, { once: true });
  const ordered = [...plan.steps].sort((a, b) => b.priority - a.priority);
  // Reattach outstanding work before allocating slots to new sessions.
  const recovering = ordered.filter(step => attached(jobs.get(step.id)));
  const queue = [...recovering, ...ordered.filter(step => jobs.get(step.id).status === "queued")];

  try {
    signal?.throwIfAborted();
    while (queue.length || active.size) {
      controller.signal.throwIfAborted();
      let skipped = false;
      for (const step of [...queue]) {
        if (active.size >= plan.concurrency) break;
        const job = jobs.get(step.id);
        const prerequisites = step.needs.map(id => jobs.get(id));
        if (!prerequisites.every(item => terminal.has(item.status))) continue;
        const blocked = prerequisites.filter(item => item.status !== "completed");
        if (blocked.length) {
          job.status = "skipped";
          job.blockedBy = blocked.map(item => item.id);
          queue.splice(queue.indexOf(step), 1);
          persist();
          skipped = true;
          continue;
        }
        const busy = [...active.keys()].filter(item => item.agent === step.agent).length;
        if (Object.hasOwn(plan.agentLimits, step.agent) && busy >= plan.agentLimits[step.agent]) continue;
        queue.splice(queue.indexOf(step), 1);
        const work = execute(client, step, job, jobs, state.runId, persist, controller.signal)
          .catch(error => controller.abort(error))
          .finally(() => active.delete(step));
        active.set(step, work);
      }
      if (skipped) continue;
      if (active.size) await Promise.race(active.values());
      else if (queue.length) throw new Error("inconsistent workflow checkpoint");
    }
    controller.signal.throwIfAborted();
  } finally {
    controller.abort();
    await Promise.allSettled(active.values());
    signal?.removeEventListener("abort", stop);
  }
}

export async function runWorkflow(client, source, { checkpoint, resume = false, signal }) {
  const plan = compile(source);
  signal?.throwIfAborted();
  const path = resolve(checkpoint);
  const release = lock(path);
  try {
    const state = openRun(path, plan, client.baseUrl, resume);
    await schedule(client, plan, state, () => save(path, state), signal);
    return { runId: state.runId, jobs: state.jobs };
  } finally {
    release();
  }
}

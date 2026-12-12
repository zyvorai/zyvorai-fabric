// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { createHash } from "node:crypto";

function check(condition, message) {
  if (!condition) throw new TypeError(message);
}

function fields(value, allowed, context) {
  check(value && typeof value === "object" && !Array.isArray(value), context + " must be an object");
  for (const key of Object.keys(value)) {
    check(allowed.includes(key), "unexpected " + context + " field: " + key);
  }
}

function limit(value) {
  check(Number.isInteger(value) && value >= 1 && value <= 64, "concurrency must be 1–64");
}

export function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// Snapshot the plan before any await. The same representation drives both
// request creation and resume checks. Never accept executable input mappers.
export function compile(source) {
  const plan = JSON.parse(JSON.stringify(source, (_, value) => {
    if (["function", "undefined", "symbol"].includes(typeof value) ||
        (typeof value === "number" && !Number.isFinite(value))) {
      throw new TypeError("workflow must be JSON");
    }
    return value;
  }));
  fields(plan, ["steps", "concurrency", "agentLimits"], "workflow");
  const { steps, concurrency = 4, agentLimits = {} } = plan;
  check(Array.isArray(steps) && steps.length > 0 && steps.length <= 256, "expected 1–256 steps");
  limit(concurrency);
  const ids = new Set();
  const agents = new Set();
  for (const step of steps) {
    fields(step, ["id", "agent", "needs", "priority", "input", "collect", "ttl_seconds",
      "user_id", "start_policy"], "step");
    const { id, agent, priority = 0, needs = [], collect = [] } = step;
    check(typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id) && !ids.has(id),
      "step IDs must be unique and contain 1–64 letters, digits, underscores or hyphens");
    check(typeof agent === "string" && agent.trim() === agent && agent.length, "invalid agent");
    check(Number.isSafeInteger(priority), "priority must be an integer");
    for (const list of [needs, collect]) {
      check(Array.isArray(list) && new Set(list).size === list.length, "expected unique dependency IDs");
    }
    check(collect.every(key => needs.includes(key)), "collect can only reference direct dependencies");
    if ("ttl_seconds" in step) {
      check(Number.isSafeInteger(step.ttl_seconds) && step.ttl_seconds > 0, "invalid ttl_seconds");
    }
    if ("user_id" in step) check(typeof step.user_id === "string" && step.user_id.trim(), "invalid user_id");
    if ("start_policy" in step) {
      check(["prefer-warm", "require-warm", "cold-only"].includes(step.start_policy), "invalid start_policy");
    }
    ids.add(id);
    agents.add(agent);
    Object.assign(step, { priority, needs, collect });
  }
  fields(agentLimits, [...agents], "agentLimits");
  for (const cap of Object.values(agentLimits)) limit(cap);

  const done = new Set();
  const layers = [];
  while (done.size < steps.length) {
    const ready = steps.filter(step => !done.has(step.id) && step.needs.every(id => done.has(id)));
    check(ready.length, "unknown dependency or cycle");
    layers.push(ready.map(step => step.id));
    for (const step of ready) done.add(step.id);
  }
  return { steps, concurrency, agentLimits, layers };
}

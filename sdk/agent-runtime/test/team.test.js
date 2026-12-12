// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { runTeam } from "@zyvor/fabric-agent/team";

const step = (id, needs = []) => ({ id, agent: id, needs });

test("validates the entire plan before launching sessions", async () => {
  let calls = 0;
  const client = { sessions: { create() { calls++; } } };
  for (const steps of [
    [step("a"), step("a")], [step("a"), step("b", ["missing"])],
    [step("a"), step("b", ["c"]), step("c", ["b"])],
  ]) await assert.rejects(runTeam(client, steps));
  await assert.rejects(runTeam(client, [step("a")], { concurrency: 0 }));
  assert.equal(calls, 0);
});

test("limits parallel sessions and maps only direct inputs in declaration order", async () => {
  let active = 0, peak = 0;
  const client = { sessions: { async create({ agent, input }) {
    peak = Math.max(peak, ++active);
    return { id: agent, async result() {
      await setImmediate();
      active--;
      return input ?? agent;
    } };
  } } };
  const results = await runTeam(client, [
    { ...step("join", ["a", "b"]), mapInput: values => values },
    step("a"), step("b"), step("c"),
  ], { concurrency: 2 });
  assert.equal(peak, 2);
  assert.deepEqual(results.map(r => r.id), ["join", "a", "b", "c"]);
  assert.deepEqual(results[0].value, { a: "a", b: "b" });
});

test("failed branches skip descendants while independent work proceeds", async () => {
  const calls = [];
  const client = { sessions: { async create({ agent }) {
    calls.push(agent);
    return { id: agent, async result() { if (agent === "a") throw Error("offline"); } };
  } } };
  const results = await runTeam(client, [step("a"), step("b", ["a"]), step("c", ["b"]), step("d")]);
  assert.deepEqual(calls, ["a", "d"]);
  assert.deepEqual(results.map(r => r.status), ["failed", "skipped", "skipped", "completed"]);
  assert.equal(results[0].sessionId, "a");
  assert.deepEqual(results[2].blockedBy, ["b"]);
});

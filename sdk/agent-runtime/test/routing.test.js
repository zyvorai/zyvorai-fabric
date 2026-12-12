// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { routeModel, routedChat, simulateRoutes } from "@zyvor/sentra-agent";

const profile = {
  id: "standard", contextTokens: 8192, outputLimit: 1024, inputMicrosPerK: 100,
  outputMicrosPerK: 400, quality: 80, latencyMs: 250, capabilities: ["chat"],
};
const request = { inputTokens: 1000, maxTokens: 500 };
const policy = { models: [profile] };
const messages = [{ role: "user", content: "private prompt" }];

test("strategy changes ranking, with declaration order breaking exact ties", () => {
  const models = [
    profile,
    { ...profile, id: "identical" },
    { ...profile, id: "fast", latencyMs: 1, inputMicrosPerK: 200 },
    { ...profile, id: "best", quality: 95, inputMicrosPerK: 250 },
  ];
  const snapshot = structuredClone(models);
  for (const [strategy, id] of [["cost", "standard"], ["quality", "best"], ["latency", "fast"]]) {
    const decision = routeModel({ models, strategy }, request);
    assert.equal(decision.selected.id, id);
    assert.deepEqual(decision.selected, decision.eligible[0]);
  }
  assert.deepEqual(models, snapshot);
});

test("all reasons are reported together and disabled models never win", () => {
  const models = [{ ...profile, enabled: false }];
  const decision = routeModel({ models }, {
    inputTokens: 8100, maxTokens: 2000, requires: ["chat", "tools"],
    minQuality: 81, maxLatencyMs: 240, maxCostMicros: 1,
  });
  assert.equal(decision.selected, null);
  assert.deepEqual(decision.excluded, [{ id: "standard",
    reasons: ["disabled", "context", "output", "capability", "quality", "latency", "cost"] }]);
});

test("the stricter estimate cap wins and equality is allowed", () => {
  for (const [policyCap, requestCap] of [[299, 900], [400, 299], [0, 1000]]) {
    assert.equal(routeModel({ ...policy, maxCostMicros: policyCap },
      { ...request, maxCostMicros: requestCap }).selected, null);
  }
  assert.equal(routeModel({ ...policy, maxCostMicros: 300 }, request).selected.costMicros, 300);
  assert.ok(routeModel(policy, { inputTokens: 7168, maxTokens: 1024, minQuality: 80, maxLatencyMs: 250 }).selected);
});

test("rounds once, including a fractional micro-dollar, and supports free models", () => {
  assert.equal(routeModel(policy, { inputTokens: 1, maxTokens: 1 }).selected.costMicros, 1);
  assert.equal(routeModel(policy, { inputTokens: 6, maxTokens: 1 }).selected.costMicros, 1);
  const free = { ...profile, inputMicrosPerK: 0, outputMicrosPerK: 0 };
  assert.equal(routeModel({ models: [free], maxCostMicros: 0 }, request).selected.costMicros, 0);
});

test("reject ambiguous catalogs, invalid numbers, and mistyped constraints", () => {
  for (const bad of [{ models: [] }, { models: [profile, profile] }, { ...policy, strategy: "auto" },
    { ...policy, maxCostMicros: null }, { ...policy, maxCostsMicros: 1 },
    ...[{ id: "a b" }, { id: "a".repeat(81) }, { capabilities: ["a", "a"] },
      { quality: 101 }, { outputLimit: 99999 }, { latencyMs: -1 }, { enabled: "false" },
      { inputMicrosPerK: Infinity }, { outputMicrosPerK: 1.5 }, { url: "https://invalid" }]
      .map(fields => ({ models: [profile, { ...profile, id: "second", ...fields }] })),
  ]) assert.throws(() => routeModel(bad, request), TypeError);
  for (const bad of [{ maxTokens: 0 }, { inputTokens: -1 }, { inputTokens: NaN },
    { minQuality: "90" }, { requires: "code" }, { requires: null }, { maxCostsMicros: 100 }]) {
    assert.throws(() => routeModel(policy, { ...request, ...bad }), TypeError);
  }
});

test("simulations count rejected work separately and refuse unsafe totals", () => {
  assert.deepEqual(simulateRoutes(policy, [request, { ...request, maxCostMicros: 1 }, request]), {
    strategy: "cost", total: 3, rejected: 1, costMicros: 600,
    usage: [{ id: "standard", count: 2, costMicros: 600 }],
  });
  assert.throws(() => simulateRoutes(policy, []), TypeError);
  assert.throws(() => simulateRoutes(policy, Array(10001).fill(request)), TypeError);
  const expensive = { ...profile, contextTokens: 100000000, inputMicrosPerK: 80000000 };
  assert.throws(() => simulateRoutes({ models: [expensive] },
    Array(1200).fill({ inputTokens: 99999000, maxTokens: 1 })), /aggregate cost/);
});

function context() {
  const events = [], calls = [];
  return {
    events, calls,
    emit(kind, data) { events.push({ kind, data }); },
    isCancelled: () => false,
    model: { configured: true, async chat(...args) { calls.push(args); return { text: "done" }; } },
  };
}

test("routed chat sends only selected model and bounded output, and omits messages from events", async () => {
  const ctx = context();
  assert.deepEqual(await routedChat(ctx, policy, messages, request), { text: "done" });
  assert.deepEqual(ctx.calls, [[messages, { model: "standard", maxTokens: 500 }]]);
  assert.deepEqual(ctx.events, [{ kind: "model.route.selected",
    data: { strategy: "cost", model: "standard", estimatedCostMicros: 300 } }]);
});

test("no call for rejected, cancelled or unconfigured work", async () => {
  const ctx = context();
  await assert.rejects(routedChat(ctx, policy, messages, { ...request, requires: ["tools"] }), /no eligible/);
  assert.deepEqual(ctx.events, [{ kind: "model.route.rejected", data: { strategy: "cost" } }]);
  ctx.model.configured = false;
  await assert.rejects(routedChat(ctx, policy, messages, request), /model_socket/);
  ctx.model.configured = true;
  ctx.isCancelled = () => true;
  await assert.rejects(routedChat(ctx, policy, messages, request), /cancelled/);
  assert.equal(ctx.calls.length, 0);
});

test("never retry on provider failure even when multiple models qualify", async () => {
  const ctx = context();
  let calls = 0;
  ctx.model.chat = async () => { calls++; throw new Error("HTTP 503"); };
  const models = [profile, { ...profile, id: "second" }];
  await assert.rejects(routedChat(ctx, { models }, messages, request), /503/);
  assert.equal(calls, 1);
});

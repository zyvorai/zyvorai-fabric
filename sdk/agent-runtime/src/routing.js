// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

// Pure selection. No provider URLs, credentials, prompts or network access.
// Prices are integer micro-USD per 1,000 tokens. Round once per request.
const strategies = ["cost", "latency", "quality"];
const maxTokens = 100_000_000;

function check(ok, message) {
  if (!ok) throw new TypeError(message);
}

function fields(value, allowed, label) {
  check(value && typeof value === "object" && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)), label + " must be an object");
  for (const key of Object.keys(value)) {
    check(allowed.includes(key), "unknown " + label + " field");
  }
}

function integer(value, name, min = 0, max = Number.MAX_SAFE_INTEGER) {
  check(Number.isSafeInteger(value) && value >= min && value <= max, "invalid " + name);
}

function tags(values, label) {
  check(Array.isArray(values) && values.length <= 64 &&
    values.every(tag => typeof tag === "string" && /^[a-zA-Z0-9_.-]{1,64}$/.test(tag)) &&
    new Set(values).size === values.length, "invalid " + label);
}

function validatePolicy(policy) {
  fields(policy, ["models", "strategy", "maxCostMicros"], "policy");
  const { models, strategy = "cost", maxCostMicros } = policy;
  check(strategies.includes(strategy), "unknown strategy");
  if (maxCostMicros !== undefined) integer(maxCostMicros, "maxCostMicros");
  check(Array.isArray(models) && models.length >= 1 && models.length <= 128, "expected 1–128 models");
  const seen = new Set();
  for (const model of models) {
    fields(model, ["id", "contextTokens", "outputLimit", "inputMicrosPerK", "outputMicrosPerK",
      "quality", "latencyMs", "capabilities", "enabled"], "model");
    check(typeof model.id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_./:+-]{0,79}$/.test(model.id) &&
      !seen.has(model.id), "invalid or duplicate model id");
    seen.add(model.id);
    integer(model.contextTokens, "contextTokens", 1, maxTokens);
    integer(model.outputLimit, "outputLimit", 1, model.contextTokens);
    integer(model.inputMicrosPerK, "inputMicrosPerK", 0, 80_000_000);
    integer(model.outputMicrosPerK, "outputMicrosPerK", 0, 80_000_000);
    integer(model.quality, "quality", 0, 100);
    integer(model.latencyMs, "latencyMs");
    tags(model.capabilities, "capabilities");
    if ("enabled" in model) check(typeof model.enabled === "boolean", "invalid enabled");
  }
  return { models, strategy, maxCostMicros };
}

function validateRequest(request) {
  fields(request, ["inputTokens", "maxTokens", "requires", "minQuality", "maxLatencyMs",
    "maxCostMicros"], "request");
  integer(request.inputTokens, "inputTokens", 0, maxTokens);
  integer(request.maxTokens, "maxTokens", 1, maxTokens);
  if ("requires" in request) tags(request.requires, "requires");
  if ("minQuality" in request) integer(request.minQuality, "minQuality", 0, 100);
  if ("maxLatencyMs" in request) integer(request.maxLatencyMs, "maxLatencyMs");
  if ("maxCostMicros" in request) integer(request.maxCostMicros, "maxCostMicros");
}

function estimate(model, request) {
  // Large rejected candidates can exceed Number's safe range before division.
  const amount = BigInt(model.inputMicrosPerK) * BigInt(request.inputTokens) +
    BigInt(model.outputMicrosPerK) * BigInt(request.maxTokens);
  return Number((amount + 999n) / 1000n);
}

function rank(strategy, a, b) {
  const cost = a.costMicros - b.costMicros;
  const latency = a.latencyMs - b.latencyMs;
  const quality = b.quality - a.quality;
  if (strategy === "latency") return latency || cost || quality;
  if (strategy === "quality") return quality || cost || latency;
  return cost || quality || latency;
}

function decide(policy, request) {
  validateRequest(request);
  const { models, strategy } = policy;
  const budget = Math.min(policy.maxCostMicros ?? Infinity, request.maxCostMicros ?? Infinity);
  const eligible = [], excluded = [];
  for (const model of models) {
    const costMicros = estimate(model, request);
    const reasons = [];
    if (model.enabled === false) reasons.push("disabled");
    if (model.contextTokens < request.inputTokens + request.maxTokens) reasons.push("context");
    if (model.outputLimit < request.maxTokens) reasons.push("output");
    if (request.requires?.some(tag => !model.capabilities.includes(tag))) reasons.push("capability");
    if (model.quality < (request.minQuality ?? 0)) reasons.push("quality");
    if (model.latencyMs > (request.maxLatencyMs ?? Infinity)) reasons.push("latency");
    if (costMicros > budget) reasons.push("cost");
    if (reasons.length) excluded.push({ id: model.id, reasons });
    else eligible.push({ id: model.id, costMicros, quality: model.quality, latencyMs: model.latencyMs });
  }
  eligible.sort((a, b) => rank(strategy, a, b));
  return { strategy, selected: eligible[0] ?? null, eligible, excluded };
}

export function routeModel(policy, request) {
  return decide(validatePolicy(policy), request);
}

// A trace contains only workload characteristics. Accumulate with integers
// and never silently count rejected work as a zero-cost success.
export function simulateRoutes(policy, requests) {
  const config = validatePolicy(policy);
  check(Array.isArray(requests) && requests.length > 0 && requests.length <= 10000,
    "expected 1–10000 requests");
  const usage = new Map();
  let rejected = 0, costMicros = 0;
  for (const request of requests) {
    const { selected } = decide(config, request);
    if (!selected) {
      rejected++;
      continue;
    }
    const row = usage.get(selected.id) ?? { id: selected.id, count: 0, costMicros: 0 };
    row.count++;
    row.costMicros += selected.costMicros;
    costMicros += selected.costMicros;
    integer(costMicros, "aggregate cost (split the trace)");
    usage.set(selected.id, row);
  }
  return { strategy: config.strategy, total: requests.length, rejected, costMicros, usage: [...usage.values()] };
}

export async function routedChat(ctx, policy, messages, request) {
  const { selected, strategy } = routeModel(policy, request);
  if (!selected) {
    ctx.emit("model.route.rejected", { strategy });
    throw new Error("no eligible model for this request");
  }
  if (!ctx.model.configured) throw new Error("model_socket required for routed chat");
  if (ctx.isCancelled()) throw new Error("agent session cancelled");
  const { id, costMicros } = selected;
  ctx.emit("model.route.selected", { strategy, model: id, estimatedCostMicros: costMicros });
  // Keep memory framing, grants, retries and actual cost accounting on the
  // existing worker/broker path. Never replay a failed call in the SDK.
  return ctx.model.chat(messages, { model: id, maxTokens: request.maxTokens });
}

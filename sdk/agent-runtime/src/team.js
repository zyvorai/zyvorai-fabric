// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

// Plan every layer before launching any billable work.
function plan(steps) {
  if (!Array.isArray(steps) || !steps.length) throw new TypeError("steps required");
  const pending = new Map();
  for (const { id, needs = [], mapInput, ...request } of steps) {
    if (typeof id !== "string" || !id.trim() || pending.has(id)) {
      throw new TypeError("each step needs a unique nonempty id");
    }
    if (typeof request.agent !== "string" || !request.agent.trim() || !Array.isArray(needs) ||
        (mapInput !== undefined && typeof mapInput !== "function")) {
      throw new TypeError("expected agent name and dependency array");
    }
    pending.set(id, { id, needs: [...needs], mapInput, request });
  }
  for (const { needs } of pending.values()) {
    if (needs.some(key => !pending.has(key))) throw new Error("unknown dependency");
  }
  const layers = [];
  while (pending.size) {
    const layer = [...pending.values()].filter(step => step.needs.every(key => !pending.has(key)));
    if (!layer.length) throw new Error("cyclic team workflow");
    layers.push(layer);
    for (const step of layer) pending.delete(step.id);
  }
  return layers;
}

export async function runTeam(client, steps, { concurrency = 4 } = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new TypeError("concurrency must be a positive integer");
  }
  const layers = plan(steps);
  const order = steps.map(step => step.id);
  const results = new Map();
  for (const layer of layers) {
    const queue = layer.values();
    async function worker() {
      for (const { id, needs, mapInput, request } of queue) {
        const blockedBy = needs.filter(key => results.get(key).status !== "completed");
        if (blockedBy.length) {
          results.set(id, { id, status: "skipped", blockedBy });
          continue;
        }
        let session;
        try {
          const inputs = Object.fromEntries(needs.map(key => [key, results.get(key).value]));
          const input = mapInput ? await mapInput(inputs) : request.input;
          session = await client.sessions.create({ ...request, input });
          const value = await session.result();
          results.set(id, { id, status: "completed", sessionId: session.id, value });
        } catch (error) {
          results.set(id, { id, status: "failed", sessionId: session?.id, error });
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, layer.length) }, worker));
  }
  return order.map(id => results.get(id));
}

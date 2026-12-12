// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { defineAgent, routedChat, type RoutingPolicy } from "@zyvor/fabric-agent";
import catalog from "./routing-policy.json" with { type: "json" };

const policy = catalog as RoutingPolicy; // Validated at runtime by routedChat.

export default defineAgent<{ text: string; task: string }>(async ctx => {
  const { task, text } = ctx.input;
  if (typeof text !== "string" || !["summary", "code"].includes(task)) {
    throw new TypeError("expected a text string and a summary or code task");
  }
  const instruction = task === "summary" ? "Summarize this text." : "Explain this code.";
  const messages = [
    { role: "system" as const, content: instruction },
    { role: "user" as const, content: text },
  ];
  // Example sizing heuristic only. Use the tokenizer for your deployment
  // and reserve space for any extra context the worker inserts.
  const inputTokens = new TextEncoder().encode(text + instruction).length + 128;
  const result = await routedChat(ctx, policy, messages, {
    inputTokens, maxTokens: 512, requires: [task],
  });
  return result.text;
});

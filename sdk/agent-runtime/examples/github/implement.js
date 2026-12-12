// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { candidate } from "../../src/github-plan.js";
import { ask } from "./model.js";

export default async function implement(ctx) {
  const { input, results } = ctx.input;
  const text = await ask(ctx, 'Implement the issue using the plan. Return only JSON of the form ' +
    '{"changes":[{"path":"src/example.mjs","content":"complete replacement text"}]}. ' +
    "Only modify the given sources. Do not edit tests or add dependencies.", { ...input, plan: results.plan });
  const { changes } = candidate(input.sources, JSON.parse(text));
  return { changes };
}

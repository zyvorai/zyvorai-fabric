// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { candidate, candidateDigest } from "../../src/github-plan.js";
import { ask } from "./model.js";

export default async function review(ctx) {
  const { input, results } = ctx.input;
  const { files, changes } = candidate(input.sources, results.implement);
  const text = await ask(ctx, "Independently review the proposed source replacements against the issue, " +
    "tests and plan. Check correctness, side effects and regressions. Reject unrelated changes. " +
    'Return JSON only, {"approved":true,"summary":"reason"} or use false for any concern.',
  { ...input, plan: results.plan, changes });
  const { approved, summary } = JSON.parse(text);
  if (typeof approved !== "boolean" || typeof summary !== "string" || !summary.trim()) {
    throw new Error("invalid review");
  }
  return { approved, summary, digest: candidateDigest(files, input.tests) };
}

// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { ask } from "./model.js";

export default async function plan(ctx) {
  const text = await ask(ctx, "Propose a minimal implementation plan and acceptance criteria " +
    "for the open issue. Only the source files can change. Return plain text.", ctx.input);
  if (!text.trim()) throw new Error("empty plan");
  return text;
}

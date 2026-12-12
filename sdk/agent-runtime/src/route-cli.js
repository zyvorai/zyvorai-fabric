// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { readFile } from "node:fs/promises";
import { routeModel, simulateRoutes } from "./routing.js";

async function readJson(path) {
  const source = await readFile(path, "utf8");
  try {
    return JSON.parse(source);
  } catch {
    throw new Error("invalid JSON in routing file");
  }
}

export async function routeCommand(args) {
  const [mode, policyPath, dataPath] = args;
  if (args.length !== 3 || !["explain", "simulate"].includes(mode)) {
    throw new Error("expected route explain POLICY REQUEST or route simulate POLICY TRACE");
  }
  const policy = await readJson(policyPath);
  const data = await readJson(dataPath);
  const report = mode === "explain" ? routeModel(policy, data) : simulateRoutes(policy, data);
  console.log(JSON.stringify(report, null, 2));
  const rejected = mode === "explain" ? !report.selected : report.rejected > 0;
  return rejected ? 2 : 0;
}

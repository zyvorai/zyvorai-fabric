// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import type { CreateSessionRequest, Fabric } from "./index.js";

export interface TeamStep extends CreateSessionRequest {
  id: string;
  needs?: string[];
  mapInput?: (values: Record<string, unknown>) => unknown;
}

export type TeamResult =
  | { id: string; status: "completed"; sessionId: string; value: unknown }
  | { id: string; status: "failed"; sessionId?: string; error: unknown }
  | { id: string; status: "skipped"; blockedBy: string[] };

export declare function runTeam(
  client: Fabric,
  steps: TeamStep[],
  options?: { concurrency?: number },
): Promise<TeamResult[]>;

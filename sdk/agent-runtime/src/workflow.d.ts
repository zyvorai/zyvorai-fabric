// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import type { CreateSessionRequest, Fabric } from "./index.js";

export interface WorkflowStep extends Omit<CreateSessionRequest, "request_id"> {
  id: string;
  priority?: number;
  needs?: string[];
  /** Forward only these direct dependencies in input.results. */
  collect?: string[];
}

export interface Workflow {
  steps: WorkflowStep[];
  concurrency?: number;
  agentLimits?: Record<string, number>;
}

export interface WorkflowJob {
  id: string;
  agent: string;
  status: "queued" | "starting" | "running" | "completed" | "failed" | "expired" | "cancelled" | "skipped";
  sessionId?: string;
  blockedBy?: string[];
}

export declare function validateWorkflow(plan: Workflow): {
  steps: number;
  concurrency: number;
  agentLimits: Record<string, number>;
  layers: string[][];
};
export declare function workflowStatus(checkpoint: string): { runId: string; jobs: WorkflowJob[] };
export declare function runWorkflow(client: Fabric, plan: Workflow, options: {
  checkpoint: string;
  resume?: boolean;
  signal?: AbortSignal;
}): Promise<{ runId: string; jobs: Array<WorkflowJob & { value?: unknown }> }>;

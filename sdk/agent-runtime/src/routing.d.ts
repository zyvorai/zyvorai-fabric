// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import type { AgentContext, AgentModel } from "./index.js";

export type RoutingStrategy = "cost" | "latency" | "quality";

export interface ModelProfile {
  id: string;
  contextTokens: number;
  outputLimit: number;
  inputMicrosPerK: number;
  outputMicrosPerK: number;
  quality: number;
  latencyMs: number;
  capabilities: string[];
  enabled?: boolean;
}

export interface RoutingPolicy {
  models: ModelProfile[];
  strategy?: RoutingStrategy;
  maxCostMicros?: number;
}

export interface RoutingRequest {
  inputTokens: number;
  maxTokens: number;
  requires?: string[];
  minQuality?: number;
  maxLatencyMs?: number;
  maxCostMicros?: number;
}

export interface RouteCandidate {
  id: string;
  costMicros: number;
  quality: number;
  latencyMs: number;
}

export type ExclusionReason = "disabled" | "context" | "output" | "capability" | "quality" | "latency" | "cost";

export interface RoutingDecision {
  strategy: RoutingStrategy;
  selected: RouteCandidate | null;
  eligible: RouteCandidate[];
  excluded: Array<{ id: string; reasons: ExclusionReason[] }>;
}

export declare function routeModel(policy: RoutingPolicy, request: RoutingRequest): RoutingDecision;
export declare function simulateRoutes(policy: RoutingPolicy, requests: RoutingRequest[]): {
  strategy: RoutingStrategy;
  total: number;
  rejected: number;
  costMicros: number;
  usage: Array<{ id: string; count: number; costMicros: number }>;
};
export declare function routedChat(
  ctx: Pick<AgentContext, "emit" | "model" | "isCancelled">,
  policy: RoutingPolicy,
  messages: Parameters<AgentModel["chat"]>[0],
  request: RoutingRequest,
): ReturnType<AgentModel["chat"]>;

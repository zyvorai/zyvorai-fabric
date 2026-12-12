// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * Client for fabricd's agent gateway (`/api/agent/*`): goals, threads, memory, schedules, tool servers
 * and usage. The server decides what each role may do and stamps the caller as the owner, so nothing
 * here passes a user id for a normal user.
 */
import { apiDelete, apiFetch, apiGet, apiPost, apiPut } from './client'
import { parseJsonResponse } from '../utils/parseJsonResponse'

const BASE = '/api/agent'

/** `agentPath('goals', id, 'plan')` -> `/api/agent/goals/<id>/plan`, each part encoded so it stays one segment. */
export function agentPath(...parts: (string | undefined)[]): string {
  return [BASE, ...parts.filter((p): p is string => !!p).map(encodeURIComponent)].join('/')
}

export interface GoalStep {
  id?: string
  title: string
  status?: string
}

export interface Goal {
  id: string
  title: string
  description: string
  agent: string
  user_id?: string
  session_id?: string
  status: string
  plan: GoalStep[]
  autorun: boolean
  created_at?: string
  updated_at?: string
}

export interface Thread {
  id: string
  agent?: string
  user_id: string
  title?: string
  created_at?: string
  updated_at?: string
  message_count?: number
  /** The run currently serving the thread, if any. */
  session_id?: string | null
}

export interface ThreadMessage {
  id: string
  seq: number
  role: 'user' | 'assistant' | 'system'
  text: string
  created_at?: string
  session_id?: string | null
}

export interface MemoryEntry {
  pinned?: boolean
  expires_at?: string | null
  tainted?: boolean
  id: string
  text: string
  status?: string
  created_at?: string
}

export interface MemoryView {
  proposals?: MemoryEntry[]
  enabled: boolean
  items?: MemoryEntry[]
  entries?: MemoryEntry[]
}

export interface Schedule {
  id: string
  agent: string
  cron: string
  user_id?: string | null
  next_run_at?: string
  enabled?: boolean
}

/** A tool server agents reach through the broker. The secret itself is never returned, only its name. */
export interface ToolServer {
  name: string
  url: string
  credential?: string | null
  /** Tool names a call may use. Empty means none can be called. */
  tools: string[]
  max_calls_per_minute?: number | null
  /** Per-tool rules on top of `tools`. */
  rules?: ToolRule[]
  /** When true the rules only record what they would have refused. */
  dry_run?: boolean
}

export type ToolRuleAction = 'deny' | 'require_justification'
export interface ToolRule {
  /** A tool name, or a prefix ending in `*`. */
  tool: string
  action: ToolRuleAction
}
export interface DryRunReport {
  server: string
  would_have_blocked: number
  by_tool: Record<string, number>
  items: { at: string; session_id?: string | null; tool?: string | null; would?: string | null }[]
}

export interface UsageView {
  usage: Record<string, unknown>
  limits: { max_runs_per_day?: number; max_artifacts?: number; max_model_calls_per_day?: number }
}

// Goals
export const listGoals = () => apiGet<{ items: Goal[] }>(agentPath('goals'))
export const getGoal = (id: string) => apiGet<Goal>(agentPath('goals', id))
export const createGoal = (body: { title: string; description?: string; agent: string }) =>
  apiPost<Goal>(agentPath('goals'), body)
export const planGoal = (id: string) => apiPost<Goal>(agentPath('goals', id, 'plan'))
export const acceptGoalPlan = (id: string) => apiPost<Goal>(agentPath('goals', id, 'plan', 'accept'))
export const rejectGoalPlan = (id: string) => apiPost<Goal>(agentPath('goals', id, 'plan', 'reject'))
export const advanceGoal = (id: string) => apiPost<Goal>(agentPath('goals', id, 'advance'))
export async function patchGoal(id: string, body: { status?: string; autorun?: boolean }): Promise<Goal> {
  const res = await apiFetch(agentPath('goals', id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`goal update failed (${res.status})`)
  return parseJsonResponse<Goal>(res)
}

// Threads
export const listThreads = () => apiGet<{ items: Thread[] }>(agentPath('threads'))
export const threadMessages = (id: string) => apiGet<{ items: ThreadMessage[] }>(agentPath('threads', id, 'messages'))
export const deleteThread = (id: string) => apiDelete(agentPath('threads', id))

// Memory
export const getMemory = () => apiGet<MemoryView>(agentPath('memory'))
export const saveKnowledgeNote = (text: string, pinned: boolean, days: number) =>
  apiPost<MemoryEntry>(agentPath("memory"), { text, kind: "note", pinned, expires_in_days: days })
export const setMemoryEnabled = (enabled: boolean) => apiPut<MemoryView>(agentPath('memory', 'settings'), { enabled })
export const acceptMemory = (id: string) => apiPost<MemoryView>(agentPath('memory', id, 'accept'))
export const rejectMemory = (id: string) => apiPost<MemoryView>(agentPath('memory', id, 'reject'))
export const deleteMemoryEntry = (id: string) => apiDelete(agentPath('memory', id))

// Schedules (changing them needs an admin)
export const listSchedules = () => apiGet<{ items: Schedule[] }>(agentPath('schedules'))
export const createSchedule = (body: { agent: string; cron: string; input?: unknown; user_id?: string }) =>
  apiPost<Schedule>(agentPath('schedules'), body)
export const deleteSchedule = (id: string) => apiDelete(agentPath('schedules', id))

// Tool servers (admin only)
export const listToolServers = () => apiGet<{ items: ToolServer[] }>(agentPath('tool-servers'))
export const deleteToolServer = (name: string) => apiDelete(agentPath('tool-servers', name))

// Usage and spend
/** Your usage since `since` (an ISO time), or all time when omitted. */
export const getUsage = (since?: string) =>
  apiGet<UsageView>(since ? `${agentPath('usage')}?since=${encodeURIComponent(since)}` : agentPath('usage'))
export const getModelUsage = () => apiGet<Record<string, unknown>>(agentPath('model-usage'))
/** One approved place a use case may send text: the endpoint, the model and which stored credential signs it. */
export interface ModelGrant {
  key: string
  use_case: string
  host: string
  base_url: string
  model: string
  credential: string
  approved_at: string
  approval_id?: string
}
/** Admin only. */
export const listModelGrants = () => apiGet<{ items: ModelGrant[] }>(agentPath('model-grants'))
/** Admin only. The next call that needs this combination asks for approval again. */
export const revokeModelGrant = (key: string) => apiDelete(agentPath('model-grants', key))

// Evals (admin only: a run starts real sessions that spend model budget)
export type EvalCheck =
  | { kind: 'completed' }
  | { kind: 'contains'; text: string }
  | { kind: 'not_contains'; text: string }
  | { kind: 'matches'; pattern: string }
  | { kind: 'json_equals'; pointer: string; value: unknown }
  | { kind: 'max_cost'; usd: number }

export interface EvalCase {
  name: string
  input?: unknown
  checks: EvalCheck[]
}

export interface EvalSet {
  id: string
  name: string
  agent: string
  cases: EvalCase[]
  created_at: string
  /** Runs again about every 24 hours against the live version. */
  nightly?: boolean
}

export interface EvalCaseResult {
  name: string
  passed: boolean
  session_id?: string | null
  cost: number
  checks: Array<{ check: EvalCheck; passed: boolean; detail?: string }>
  error?: string
}

export interface EvalRun {
  id: string
  eval_id: string
  agent: string
  agent_version: string
  status: 'running' | 'done'
  started_at: string
  finished_at?: string | null
  total: number
  results: EvalCaseResult[]
}

export const listEvals = () => apiGet<{ items: EvalSet[] }>(agentPath('evals'))
export const createEval = (body: { name: string; agent: string; cases: EvalCase[] }) =>
  apiPost<EvalSet>(agentPath('evals'), body)
export const deleteEval = (id: string) => apiDelete(agentPath('evals', id))
export const runEval = (id: string) => apiPost<EvalRun>(agentPath('evals', id, 'run'))
export const listEvalRuns = (evalId?: string) =>
  apiGet<{ items: EvalRun[] }>(evalId ? `${agentPath('eval-runs')}?eval_id=${encodeURIComponent(evalId)}` : agentPath('eval-runs'))

// Agent versions: every deployed version, and moving the live pointer (a promote, or a rollback to an older one).
import type { AgentRecord } from './agents'
export interface AgentVersions {
  live: string
  items: AgentRecord[]
}
export const listAgentVersions = (name: string) => apiGet<AgentVersions>(agentPath('agents', name, 'versions'))
/** `requireEval` makes the runtime refuse a version with no eval result or a clear drop (409 "eval gate: ..."). */
export const promoteAgentVersion = (name: string, version: string, requireEval = false) =>
  apiPost<AgentRecord>(agentPath('agents', name, 'promote'), requireEval ? { version, require_eval: true } : { version })

export interface HaltInfo { reason: string; at: string }
/** `all` is set while every agent is stopped; `agents` holds the ones paused by name. */
export interface HaltState { all: HaltInfo | null; agents: Record<string, HaltInfo> }
interface HaltResult { halt: HaltState; cancelled: number }

export const getHalt = () => apiGet<HaltState>(agentPath('halt'))
/** Stops every agent: no new session starts, and (unless `cancelRunning` is false) running ones are cancelled. */
export const haltAll = (reason: string, cancelRunning = true) =>
  apiPost<HaltResult>(agentPath('halt'), { reason, cancel_running: cancelRunning })
export const resumeAll = () => apiDelete(agentPath('halt'))
export const pauseAgent = (name: string, reason: string, cancelRunning = true) =>
  apiPost<HaltResult>(agentPath('agents', name, 'pause'), { reason, cancel_running: cancelRunning })
export const resumeAgent = (name: string) => apiDelete(agentPath('agents', name, 'pause'))

export type Rating = 'up' | 'down'
export interface RunFeedback {
  id: string
  session_id: string
  agent_version: string
  rating: Rating
  note?: string
  correction?: string
  user_id?: string
  at: string
}
export const getRunFeedback = (sessionId: string) =>
  apiGet<{ items: RunFeedback[] }>(`/api/sessions/${encodeURIComponent(sessionId)}/feedback`)
/** Rate a finished run. `correction` is text a good answer contains; it becomes a check if the run is saved as an eval case. */
export const rateRun = (sessionId: string, body: { rating: Rating; note?: string; correction?: string }) =>
  apiPost<RunFeedback>(`/api/sessions/${encodeURIComponent(sessionId)}/feedback`, body)
/** Admin: copy a finished run into an eval set (`eval_id`) or start a new set (`name`). */
export const saveRunAsEval = (sessionId: string, body: { eval_id?: string; name?: string; case_name?: string }) =>
  apiPost<EvalSet>(`/api/sessions/${encodeURIComponent(sessionId)}/save-as-eval`, body)
export async function setEvalNightly(id: string, nightly: boolean): Promise<EvalSet> {
  const res = await apiFetch(agentPath('evals', id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nightly }),
  })
  if (!res.ok) throw new Error(`eval update failed (${res.status})`)
  return parseJsonResponse<EvalSet>(res)
}

/** Admin: the signed evidence pack for a period (RFC 3339 `from` and `to`). Verify it with `POST /api/recordings/verify`. */
export const getEvidencePack = (from: string, to: string) =>
  apiGet<unknown>(`${agentPath('evidence')}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)

export type ShadowVerdict = 'same' | 'changed' | 'regressed' | 'improved' | 'unchanged' | 'error'
export interface ShadowItem {
  baseline_session: string
  baseline_version: string
  baseline_status: string
  baseline_cost: number
  candidate_session?: string | null
  candidate_status?: string | null
  candidate_cost: number
  verdict: ShadowVerdict
  similarity?: number | null
  cost_ratio?: number | null
  note?: string | null
}
export interface ShadowRun {
  id: string
  agent: string
  candidate_version: string
  status: 'running' | 'done'
  started_at: string
  finished_at?: string | null
  total: number
  items: ShadowItem[]
}
/** Admin: replay the agent's recent finished runs (made on other versions) on `version`; writes are refused during the replay. */
export const startShadowRun = (agent: string, version: string, limit?: number) =>
  apiPost<ShadowRun>(agentPath('agents', agent, 'shadow'), limit ? { version, limit } : { version })
export const listShadowRuns = (agent?: string) =>
  apiGet<{ items: ShadowRun[] }>(agentPath('shadow-runs') + (agent ? `?agent=${encodeURIComponent(agent)}` : ''))

/** Admin: replace a tool server's registration. The body is the whole server (url, credential, tools, limits, rules). */
export const putToolServer = (name: string, server: Omit<ToolServer, 'name'>) =>
  apiPut<ToolServer>(agentPath('tool-servers', name), server)
export const getToolDryRun = (name: string) => apiGet<DryRunReport>(agentPath('tool-servers', name, 'dry-run'))

export async function pinMemory(id: string, pinned: boolean) {
  const result = await apiFetch(agentPath('memory', id), {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned }),
  })
  if (!result.ok) throw new Error('Memory update failed (HTTP ' + result.status + ')')
  return parseJsonResponse<MemoryEntry>(result)
}

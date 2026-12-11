// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { ApprovalItem, AuditRow, SessionView } from '../api/agents'
import type { UsageView } from '../api/agentGateway'

/** An approval that has waited this long is flagged. */
export const OVERDUE_MS = 60 * 60 * 1000

export interface InboxItem {
  approval: ApprovalItem
  agent: string | null
  waitingMs: number
  overdue: boolean
}

const ts = (iso: string | null | undefined): number => {
  const t = Date.parse(iso ?? '')
  return Number.isNaN(t) ? 0 : t
}

/** Pending approvals, the longest-waiting first, and the most recent decisions. */
export function buildInbox(
  approvals: ApprovalItem[],
  sessions: SessionView[],
  now: number = Date.now(),
): { pending: InboxItem[]; decided: InboxItem[] } {
  const agentOf = new Map(sessions.map((s) => [s.id, s.agent]))
  const wrap = (approval: ApprovalItem): InboxItem => {
    const waitingMs = Math.max(0, now - ts(approval.created_at))
    return { approval, agent: agentOf.get(approval.session_id) ?? null, waitingMs, overdue: waitingMs >= OVERDUE_MS }
  }
  const pending = approvals.filter((a) => a.status === 'pending').map(wrap)
  pending.sort((a, b) => b.waitingMs - a.waitingMs)
  const decided = approvals
    .filter((a) => a.status !== 'pending')
    .map(wrap)
    .sort((a, b) => ts(b.approval.decided_at ?? b.approval.created_at) - ts(a.approval.decided_at ?? a.approval.created_at))
    .slice(0, 50)
  return { pending, decided }
}

export interface AuditFilter {
  query: string
  /** '' for every phase. */
  phase: string
}

/** Journal rows matching the phase and a text search over action, subject and session. */
export function filterAudit(rows: AuditRow[], f: AuditFilter): AuditRow[] {
  const q = f.query.trim().toLowerCase()
  return rows.filter((r) => {
    if (f.phase && r.phase.toLowerCase() !== f.phase) return false
    if (!q) return true
    return [r.action, r.subject ?? '', r.session_id ?? '', r.phase].some((v) => v.toLowerCase().includes(q))
  })
}

/** How many rows per phase, for the filter chips. */
export function phaseCounts(rows: AuditRow[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) {
    const p = r.phase.toLowerCase()
    out[p] = (out[p] ?? 0) + 1
  }
  return out
}

export type GaugeTone = 'ok' | 'warn' | 'bad'

export interface Gauge {
  key: string
  label: string
  used: number
  max: number | null
  /** 0 to 1, or null when there is no cap. */
  fraction: number | null
  tone: GaugeTone
}

function gauge(key: string, label: string, used: number, max: number | undefined): Gauge {
  const cap = typeof max === 'number' && max > 0 ? max : null
  const fraction = cap === null ? null : Math.min(1, used / cap)
  const tone: GaugeTone = fraction === null ? 'ok' : fraction >= 1 ? 'bad' : fraction >= 0.8 ? 'warn' : 'ok'
  return { key, label, used, max: cap, fraction, tone }
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** The three limits the runtime enforces, as gauges. Missing limits show as uncapped. */
export function usageGauges(view: UsageView): Gauge[] {
  const u = view.usage ?? {}
  const l = view.limits ?? {}
  return [
    gauge('runs', 'Runs (last 24 h)', num(u.runs), l.max_runs_per_day),
    gauge('model', 'Model calls (last 24 h)', num(u.model_calls), l.max_model_calls_per_day),
    gauge('artifacts', 'Stored results', num(u.artifacts), l.max_artifacts),
  ]
}

export interface SpendRow {
  host: string
  model: string
  calls: number
  failed: number
  tokens: number
  cost: number | null
}

/** One row per endpoint from `/model-usage`, tokens summed, cost only when the operator priced it. */
export function spendRows(raw: Record<string, unknown> | null | undefined): { rows: SpendRow[]; currency: string | null } {
  const items = Array.isArray(raw?.items) ? (raw!.items as Record<string, unknown>[]) : []
  const rows = items.map((i) => ({
    host: typeof i.host === 'string' ? i.host : '?',
    model: typeof i.model === 'string' ? i.model : '?',
    calls: num(i.calls),
    failed: num(i.failed),
    tokens: num(i.prompt_tokens) + num(i.completion_tokens),
    cost: typeof i.cost === 'number' ? i.cost : null,
  }))
  rows.sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.tokens - a.tokens)
  return { rows, currency: typeof raw?.currency === 'string' ? raw.currency : null }
}

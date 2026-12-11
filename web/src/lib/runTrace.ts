// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { AuditRow, SessionView } from '../api/agents'
import { TERMINAL } from './agentOverview'

export type StepKind = 'model' | 'tool' | 'egress' | 'approval' | 'other'
export type StepOutcome = 'ok' | 'failed' | 'denied' | 'waiting'

export interface TraceStep {
  key: string
  seq: number
  action: string
  kind: StepKind
  outcome: StepOutcome
  at: string
  subject?: string
  host?: string
  model?: string
  durationMs?: number
  promptTokens?: number
  completionTokens?: number
}

export interface TraceTotals {
  steps: number
  modelCalls: number
  tokens: number
  failed: number
  denied: number
  waiting: number
  /** First to last journal entry, in milliseconds. */
  spanMs: number
}

export interface Trace {
  steps: TraceStep[]
  totals: TraceTotals
}

export function kindOf(action: string): StepKind {
  if (action.startsWith('model.')) return 'model'
  if (action.startsWith('mcp.') || action.startsWith('tool.')) return 'tool'
  if (action.startsWith('egress') || action.startsWith('proxy') || action.startsWith('http')) return 'egress'
  if (action.includes('approval') || action.startsWith('changeset')) return 'approval'
  return 'other'
}

function detailOf(row: AuditRow): Record<string, unknown> {
  return row.detail && typeof row.detail === 'object' ? (row.detail as Record<string, unknown>) : {}
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const time = (iso: string): number => {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

const CLOSING = ['performed', 'failed', 'denied']

/**
 * Turn the session's journal into one step per action. A "planned" row opens a step and the next row
 * for the same action and subject closes it, so a model call shows once with its outcome, time and tokens.
 * Rows that were never planned (a single "performed" entry) become a step of their own.
 */
export function buildTrace(rows: AuditRow[]): Trace {
  const sorted = [...rows].sort((a, b) => a.seq - b.seq)
  const steps: TraceStep[] = []
  const open = new Map<string, TraceStep>()

  for (const row of sorted) {
    const phase = row.phase.toLowerCase()
    const d = detailOf(row)
    const id = `${row.action}\u0000${row.subject ?? ''}`
    const base = (): TraceStep => ({
      key: `s${row.seq}`,
      seq: row.seq,
      action: row.action,
      kind: kindOf(row.action),
      outcome: 'waiting',
      at: row.at,
      subject: row.subject ?? undefined,
      host: str(d.host),
      model: str(d.model),
    })

    if (phase === 'planned') {
      const step = base()
      open.set(id, step)
      steps.push(step)
      continue
    }
    if (phase === 'approved') continue // a gate that passed; the step that follows carries the outcome

    if (!CLOSING.includes(phase)) continue
    const step = open.get(id) ?? base()
    if (!open.has(id)) steps.push(step)
    open.delete(id)
    step.outcome = phase === 'performed' ? 'ok' : phase === 'failed' ? 'failed' : 'denied'
    step.host = step.host ?? str(d.host)
    step.model = step.model ?? str(d.model)
    step.promptTokens = num(d.prompt_tokens)
    step.completionTokens = num(d.completion_tokens)
    step.durationMs = num(d.latency_ms) ?? Math.max(0, time(row.at) - time(step.at))
  }

  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const totals: TraceTotals = {
    steps: steps.length,
    modelCalls: steps.filter((s) => s.kind === 'model' && s.action === 'model.call').length,
    tokens: steps.reduce((n, s) => n + (s.promptTokens ?? 0) + (s.completionTokens ?? 0), 0),
    failed: steps.filter((s) => s.outcome === 'failed').length,
    denied: steps.filter((s) => s.outcome === 'denied').length,
    waiting: steps.filter((s) => s.outcome === 'waiting').length,
    spanMs: first && last ? Math.max(0, time(last.at) - time(first.at)) : 0,
  }
  return { steps, totals }
}

export type RunStatusFilter = 'all' | 'active' | 'completed' | 'failed' | 'cancelled'

export interface RunFilter {
  status: RunStatusFilter
  agent: string
  query: string
}

/** Runs matching the filter, newest first. The query matches agent, id, owner and error text. */
export function filterRuns(sessions: SessionView[], f: RunFilter): SessionView[] {
  const q = f.query.trim().toLowerCase()
  return sessions
    .filter((s) => {
      if (f.status === 'active' && TERMINAL.includes(s.status)) return false
      if (f.status === 'completed' && s.status !== 'completed') return false
      if (f.status === 'failed' && s.status !== 'failed' && s.status !== 'expired') return false
      if (f.status === 'cancelled' && s.status !== 'cancelled') return false
      if (f.agent && s.agent !== f.agent) return false
      if (!q) return true
      return [s.agent, s.id, s.user_id ?? '', s.error ?? '', s.status].some((v) => v.toLowerCase().includes(q))
    })
    .sort((a, b) => time(b.created_at) - time(a.created_at))
}

/** How long a run took (or has been running), in milliseconds. */
export function runDurationMs(s: SessionView, now: number = Date.now()): number {
  const start = time(s.created_at)
  const end = TERMINAL.includes(s.status) ? time(s.updated_at) : now
  return Math.max(0, end - start)
}

/** "850 ms", "12 s", "4 m 05 s", "2 h 10 m". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} m ${String(s % 60).padStart(2, '0')} s`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`
}

export interface BarLayout {
  key: string
  /** 0..100 */
  left: number
  /** 0..100, never so thin it disappears */
  width: number
}

const MIN_BAR = 0.8

/** Place each step on a shared time axis, so slow steps and gaps are visible at a glance. */
export function layoutBars(steps: TraceStep[]): BarLayout[] {
  if (steps.length === 0) return []
  const origin = Math.min(...steps.map((s) => time(s.at)))
  const end = Math.max(...steps.map((s) => time(s.at) + (s.durationMs ?? 0)))
  const span = Math.max(1, end - origin)
  return steps.map((s) => {
    const left = Math.min(((time(s.at) - origin) / span) * 100, 100 - MIN_BAR)
    // Fit the bar inside the track, but never thinner than the sliver that keeps it visible.
    const width = Math.max(MIN_BAR, Math.min(((s.durationMs ?? 0) / span) * 100, 100 - left))
    return { key: s.key, left, width }
  })
}

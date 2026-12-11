// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { AgentRecord, ApprovalItem, SessionView } from '../api/agents'

export const TERMINAL = ['completed', 'failed', 'cancelled', 'expired']
const FAILED = ['failed', 'expired']

export interface AgentOverview {
  agents: number
  /** Runs that are not finished. */
  active: number
  /** Approvals waiting on a person. */
  pendingApprovals: number
  /** Runs that failed in the last 24 hours. */
  failedToday: number
  /** Runs that finished fine in the last 24 hours. */
  completedToday: number
  /** Share of today's finished runs that succeeded, 0..100, or null when nothing finished. */
  successRate: number | null
  /** Newest first. */
  recent: SessionView[]
}

function ts(s: string): number {
  const t = Date.parse(s)
  return Number.isNaN(t) ? 0 : t
}

export function summarizeAgents(
  agents: AgentRecord[],
  sessions: SessionView[],
  approvals: ApprovalItem[],
  now: number = Date.now(),
): AgentOverview {
  const dayAgo = now - 24 * 3600 * 1000
  const finishedToday = sessions.filter((s) => TERMINAL.includes(s.status) && ts(s.updated_at) >= dayAgo)
  const failedToday = finishedToday.filter((s) => FAILED.includes(s.status)).length
  const completedToday = finishedToday.filter((s) => s.status === 'completed').length
  const ended = failedToday + completedToday
  return {
    agents: agents.length,
    active: sessions.filter((s) => !TERMINAL.includes(s.status)).length,
    pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
    failedToday,
    completedToday,
    successRate: ended === 0 ? null : Math.round((completedToday / ended) * 100),
    recent: [...sessions].sort((a, b) => ts(b.created_at) - ts(a.created_at)).slice(0, 8),
  }
}

/** Short "3m ago" style label for a timestamp. */
export function ago(iso: string, now: number = Date.now()): string {
  const secs = Math.max(0, Math.round((now - ts(iso)) / 1000))
  if (secs < 60) return `${secs}s ago`
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`
  return `${Math.floor(secs / 86400)}d ago`
}

export interface AgentPulse {
  /** Runs still going, newest first. */
  active: SessionView[]
  /** Approvals waiting on a person, oldest first (the one that has waited longest). */
  pending: ApprovalItem[]
}

/** What is happening right now, for the navigation bar. */
export function pulseOf(sessions: SessionView[], approvals: ApprovalItem[]): AgentPulse {
  return {
    active: sessions.filter((s) => !TERMINAL.includes(s.status)).sort((a, b) => ts(b.created_at) - ts(a.created_at)),
    pending: approvals.filter((a) => a.status === 'pending').sort((a, b) => ts(a.created_at) - ts(b.created_at)),
  }
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { AgentRecord, ApprovalItem, SessionView } from '../api/agents'
import { ago, pulseOf, summarizeAgents } from './agentOverview'

const NOW = Date.parse('2026-03-02T12:00:00Z')
const iso = (minsAgo: number) => new Date(NOW - minsAgo * 60000).toISOString()
const session = (id: string, status: string, minsAgo: number): SessionView => ({
  id,
  agent: 'a',
  agent_version: '1',
  sandbox_id: 's',
  status,
  created_at: iso(minsAgo),
  updated_at: iso(minsAgo),
  last_event_seq: 0,
})
const approval = (status: string): ApprovalItem => ({
  id: status,
  session_id: 's',
  kind: 'changeset',
  prompt: 'p',
  status,
  created_at: iso(1),
})

describe('summarizeAgents', () => {
  it('counts active runs, pending approvals and todays outcomes', () => {
    const o = summarizeAgents(
      [{} as AgentRecord, {} as AgentRecord],
      [
        session('1', 'running', 5),
        session('2', 'completed', 30),
        session('3', 'completed', 60),
        session('4', 'failed', 90),
        session('5', 'completed', 60 * 30), // 30h ago: outside the window
      ],
      [approval('pending'), approval('approved'), approval('pending')],
      NOW,
    )
    expect(o.agents).toBe(2)
    expect(o.active).toBe(1)
    expect(o.pendingApprovals).toBe(2)
    expect(o.completedToday).toBe(2)
    expect(o.failedToday).toBe(1)
    expect(o.successRate).toBe(67)
  })
  it('has no success rate when nothing finished today', () => {
    expect(summarizeAgents([], [session('1', 'running', 1)], [], NOW).successRate).toBeNull()
  })
  it('lists the newest runs first, at most eight', () => {
    const many = Array.from({ length: 12 }, (_, i) => session(String(i), 'completed', i + 1))
    const o = summarizeAgents([], many, [], NOW)
    expect(o.recent).toHaveLength(8)
    expect(o.recent[0].id).toBe('0')
  })
  it('treats an unparseable time as oldest instead of crashing', () => {
    const bad = { ...session('x', 'completed', 1), created_at: 'nope', updated_at: 'nope' }
    expect(() => summarizeAgents([], [bad], [], NOW)).not.toThrow()
  })
})

describe('ago', () => {
  it('uses seconds, minutes, hours and days', () => {
    expect(ago(iso(0), NOW)).toBe('0s ago')
    expect(ago(iso(5), NOW)).toBe('5m ago')
    expect(ago(iso(180), NOW)).toBe('3h ago')
    expect(ago(iso(60 * 50), NOW)).toBe('2d ago')
  })
})

describe('pulseOf', () => {
  it('lists unfinished runs newest first and the longest-waiting approval first', () => {
    const p = pulseOf(
      [session('old', 'running', 30), session('new', 'creating', 2), session('done', 'completed', 1)],
      [{ ...approval('pending'), id: 'late', created_at: iso(1) }, { ...approval('pending'), id: 'early', created_at: iso(20) }, approval('approved')],
    )
    expect(p.active.map((s) => s.id)).toEqual(['new', 'old'])
    expect(p.pending.map((a) => a.id)).toEqual(['early', 'late'])
  })
  it('is empty when nothing is happening', () => {
    expect(pulseOf([], [])).toEqual({ active: [], pending: [] })
  })
})

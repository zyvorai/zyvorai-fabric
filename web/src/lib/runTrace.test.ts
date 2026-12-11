// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { AuditRow, SessionView } from '../api/agents'
import { buildTrace, filterRuns, formatDuration, kindOf, layoutBars, runDurationMs } from './runTrace'

let seq = 0
const row = (phase: string, action: string, at: string, detail: unknown = {}, subject?: string): AuditRow => ({
  seq: ++seq,
  at,
  phase,
  action,
  subject,
  detail,
  hash: 'h',
})
const T = (s: number) => new Date(Date.parse('2026-03-02T12:00:00Z') + s * 1000).toISOString()

describe('buildTrace', () => {
  it('pairs a planned action with its outcome and reads tokens and latency', () => {
    const t = buildTrace([
      row('planned', 'model.call', T(0), {}, 'uc'),
      row('performed', 'model.call', T(3), { latency_ms: 2500, prompt_tokens: 100, completion_tokens: 40, host: 'api.x', model: 'm1' }, 'uc'),
    ])
    expect(t.steps).toHaveLength(1)
    const s = t.steps[0]
    expect(s.outcome).toBe('ok')
    expect(s.kind).toBe('model')
    expect(s.durationMs).toBe(2500)
    expect(s.host).toBe('api.x')
    expect(t.totals.tokens).toBe(140)
    expect(t.totals.modelCalls).toBe(1)
  })
  it('uses the time between the rows when no latency is reported', () => {
    const t = buildTrace([row('planned', 'mcp.call', T(0)), row('performed', 'mcp.call', T(4))])
    expect(t.steps[0].durationMs).toBe(4000)
    expect(t.steps[0].kind).toBe('tool')
  })
  it('counts failed, denied and still-waiting steps', () => {
    const t = buildTrace([
      row('planned', 'model.call', T(0), {}, 'a'),
      row('failed', 'model.call', T(1), {}, 'a'),
      row('planned', 'egress.request', T(2), {}, 'b'),
      row('denied', 'egress.request', T(3), {}, 'b'),
      row('planned', 'changeset.apply', T(4)),
    ])
    expect(t.totals.failed).toBe(1)
    expect(t.totals.denied).toBe(1)
    expect(t.totals.waiting).toBe(1)
    expect(t.totals.spanMs).toBe(4000)
  })
  it('keeps a step that was never planned, and skips pure approval gates', () => {
    const t = buildTrace([row('approved', 'egress.request', T(0)), row('performed', 'notice.push', T(1))])
    expect(t.steps.map((s) => s.action)).toEqual(['notice.push'])
  })
  it('orders by sequence and survives odd detail', () => {
    const t = buildTrace([row('performed', 'x', T(5), 'not-an-object'), row('planned', 'x', T(0), null)])
    expect(t.steps.length).toBeGreaterThan(0)
  })
  it('is empty for no rows', () => {
    expect(buildTrace([])).toEqual({ steps: [], totals: { steps: 0, modelCalls: 0, tokens: 0, failed: 0, denied: 0, waiting: 0, spanMs: 0 } })
  })
})

describe('kindOf', () => {
  it('groups actions by prefix', () => {
    expect(kindOf('model.cache_hit')).toBe('model')
    expect(kindOf('egress.request')).toBe('egress')
    expect(kindOf('changeset.apply')).toBe('approval')
    expect(kindOf('whatever')).toBe('other')
  })
})

const run = (id: string, agent: string, status: string, created: number, over: Partial<SessionView> = {}): SessionView => ({
  id,
  agent,
  agent_version: '1',
  sandbox_id: 's',
  status,
  created_at: T(created),
  updated_at: T(created + 30),
  last_event_seq: 0,
  ...over,
})

describe('filterRuns', () => {
  const runs = [
    run('r1', 'invoice', 'running', 0),
    run('r2', 'pdf', 'completed', 10),
    run('r3', 'pdf', 'failed', 20, { error: 'model budget reached', user_id: 'ana' }),
    run('r4', 'log', 'cancelled', 30),
  ]
  const all = { status: 'all' as const, agent: '', query: '' }
  it('sorts newest first and filters by status group', () => {
    expect(filterRuns(runs, all).map((r) => r.id)).toEqual(['r4', 'r3', 'r2', 'r1'])
    expect(filterRuns(runs, { ...all, status: 'active' }).map((r) => r.id)).toEqual(['r1'])
    expect(filterRuns(runs, { ...all, status: 'failed' }).map((r) => r.id)).toEqual(['r3'])
  })
  it('filters by agent and by text across agent, owner and error', () => {
    expect(filterRuns(runs, { ...all, agent: 'pdf' })).toHaveLength(2)
    expect(filterRuns(runs, { ...all, query: 'BUDGET' }).map((r) => r.id)).toEqual(['r3'])
    expect(filterRuns(runs, { ...all, query: 'ana' }).map((r) => r.id)).toEqual(['r3'])
  })
})

describe('duration', () => {
  it('uses updated_at for finished runs and now for running ones', () => {
    const done = run('a', 'x', 'completed', 0)
    expect(runDurationMs(done)).toBe(30000)
    const live = run('b', 'x', 'running', 0)
    expect(runDurationMs(live, Date.parse(T(90)))).toBe(90000)
  })
  it('formats ms, seconds, minutes and hours', () => {
    expect(formatDuration(850)).toBe('850 ms')
    expect(formatDuration(12000)).toBe('12 s')
    expect(formatDuration(245000)).toBe('4 m 05 s')
    expect(formatDuration(7800000)).toBe('2 h 10 m')
  })
})

describe('layoutBars', () => {
  it('places steps on a shared axis and keeps every bar inside 0..100', () => {
    const t = buildTrace([
      row('planned', 'model.call', T(0)),
      row('performed', 'model.call', T(2), { latency_ms: 2000 }),
      row('planned', 'mcp.call', T(2)),
      row('performed', 'mcp.call', T(10), { latency_ms: 8000 }),
    ])
    const bars = layoutBars(t.steps)
    expect(bars).toHaveLength(2)
    expect(bars[0].left).toBe(0)
    expect(bars[1].left).toBeCloseTo(20)
    expect(bars[1].width).toBeCloseTo(80)
    for (const b of bars) expect(b.left + b.width).toBeLessThanOrEqual(100.0001)
  })
  it('gives an instant step a visible sliver and handles no steps', () => {
    const t = buildTrace([row('performed', 'notice.push', T(0)), row('performed', 'notice.push', T(5), {}, 'b')])
    expect(layoutBars(t.steps).every((b) => b.width >= 0.8)).toBe(true)
    expect(layoutBars([])).toEqual([])
  })
})

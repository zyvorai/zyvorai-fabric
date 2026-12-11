// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { ApprovalItem, AuditRow, SessionView } from '../api/agents'
import { buildInbox, filterAudit, OVERDUE_MS, phaseCounts, spendRows, usageGauges } from './governance'

const NOW = Date.parse('2026-03-02T12:00:00Z')
const iso = (minsAgo: number) => new Date(NOW - minsAgo * 60000).toISOString()
const approval = (id: string, status: string, minsAgo: number, over: Partial<ApprovalItem> = {}): ApprovalItem => ({
  id,
  session_id: 's1',
  kind: 'changeset',
  prompt: 'p',
  status,
  created_at: iso(minsAgo),
  ...over,
})
const session = { id: 's1', agent: 'invoice-check' } as SessionView

describe('buildInbox', () => {
  it('puts the longest-waiting pending approval first and flags overdue ones', () => {
    const { pending } = buildInbox(
      [approval('new', 'pending', 5), approval('old', 'pending', 120), approval('mid', 'pending', 30)],
      [session],
      NOW,
    )
    expect(pending.map((p) => p.approval.id)).toEqual(['old', 'mid', 'new'])
    expect(pending[0].overdue).toBe(true)
    expect(pending[0].waitingMs).toBeGreaterThanOrEqual(OVERDUE_MS)
    expect(pending[2].overdue).toBe(false)
    expect(pending[0].agent).toBe('invoice-check')
  })
  it('lists decisions newest first, capped, and tolerates an unknown session', () => {
    const many = Array.from({ length: 60 }, (_, i) => approval(`d${i}`, 'approved', i + 1, { session_id: 'gone', decided_at: iso(i + 1) }))
    const { decided } = buildInbox(many, [], NOW)
    expect(decided).toHaveLength(50)
    expect(decided[0].approval.id).toBe('d0')
    expect(decided[0].agent).toBeNull()
  })
  it('survives an unreadable time', () => {
    expect(() => buildInbox([approval('x', 'pending', 1, { created_at: 'nope' })], [], NOW)).not.toThrow()
  })
})

const row = (phase: string, action: string, subject?: string): AuditRow => ({ seq: 1, at: iso(1), phase, action, subject, hash: 'h' })

describe('audit filters', () => {
  const rows = [row('performed', 'model.call', 'uc'), row('denied', 'egress.request', 'evil.example'), row('planned', 'model.call')]
  it('filters by phase and by text', () => {
    expect(filterAudit(rows, { query: '', phase: 'denied' })).toHaveLength(1)
    expect(filterAudit(rows, { query: 'EVIL', phase: '' })).toHaveLength(1)
    expect(filterAudit(rows, { query: 'model', phase: 'planned' })).toHaveLength(1)
    expect(filterAudit(rows, { query: '', phase: '' })).toHaveLength(3)
  })
  it('counts rows per phase', () => {
    expect(phaseCounts(rows)).toEqual({ performed: 1, denied: 1, planned: 1 })
  })
})

describe('usageGauges', () => {
  it('turns usage and limits into gauges with a warning at 80% and a stop at 100%', () => {
    const g = usageGauges({
      usage: { runs: 8, model_calls: 100, artifacts: 3 },
      limits: { max_runs_per_day: 10, max_model_calls_per_day: 100, max_artifacts: 50 },
    })
    expect(g.find((x) => x.key === 'runs')).toMatchObject({ fraction: 0.8, tone: 'warn' })
    expect(g.find((x) => x.key === 'model')).toMatchObject({ fraction: 1, tone: 'bad' })
    expect(g.find((x) => x.key === 'artifacts')?.tone).toBe('ok')
  })
  it('shows a missing limit as uncapped and never divides by zero', () => {
    const g = usageGauges({ usage: { runs: 5 }, limits: { max_runs_per_day: 0 } })
    expect(g[0]).toMatchObject({ max: null, fraction: null, tone: 'ok' })
  })
  it('caps the fraction at 1 when usage exceeds the limit', () => {
    expect(usageGauges({ usage: { runs: 30 }, limits: { max_runs_per_day: 10 } })[0].fraction).toBe(1)
  })
})

describe('spendRows', () => {
  it('sums tokens, keeps cost only when priced and sorts by spend', () => {
    const { rows, currency } = spendRows({
      currency: 'USD',
      items: [
        { host: 'a', model: 'm1', calls: 2, failed: 0, prompt_tokens: 10, completion_tokens: 5 },
        { host: 'b', model: 'm2', calls: 1, failed: 1, prompt_tokens: 100, completion_tokens: 50, cost: 0.42 },
      ],
    })
    expect(currency).toBe('USD')
    expect(rows[0]).toMatchObject({ host: 'b', tokens: 150, cost: 0.42 })
    expect(rows[1]).toMatchObject({ host: 'a', tokens: 15, cost: null })
  })
  it('is empty for nothing', () => {
    expect(spendRows(null)).toEqual({ rows: [], currency: null })
  })
})

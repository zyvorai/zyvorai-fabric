// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { TriggerItem } from '../api/agents'
import { describeCron, splitMemory, unifyTriggers } from './triggers'

describe('describeCron', () => {
  it('words the common shapes', () => {
    expect(describeCron('*/15 * * * *')).toBe('Every 15 minutes')
    expect(describeCron('*/1 * * * *')).toBe('Every minute')
    expect(describeCron('5 * * * *')).toBe('Hourly at :05')
    expect(describeCron('30 9 * * *')).toBe('Daily at 09:30')
    expect(describeCron('0 8 * * 1')).toBe('Mondays at 08:00')
    expect(describeCron('0 8 * * 1-5')).toBe('Weekdays at 08:00')
  })
  it('leaves unusual or malformed expressions as written', () => {
    expect(describeCron('0 0 1 * *')).toBe('0 0 1 * *')
    expect(describeCron('nonsense')).toBe('nonsense')
  })
})

const trig = (over: Partial<TriggerItem>): TriggerItem => ({ id: 't1', use_case: 'csv-clean', kind: 'folder', enabled: true, runs: 3, ...over })

describe('unifyTriggers', () => {
  it('merges schedules and triggers, failing ones first, disabled last', () => {
    const list = unifyTriggers(
      [{ id: 's1', agent: 'log-triage', cron: '0 8 * * *', next_run_at: '2026-03-03T08:00:00Z' }, { id: 's2', agent: 'off', cron: '0 1 * * *', enabled: false }],
      [trig({ id: 'bad', last_error: 'dir missing' }), trig({ id: 'ok', dir: '/in', interval_seconds: 120 })],
    )
    expect(list[0].id).toBe('bad')
    expect(list[list.length - 1].id).toBe('s2')
  })
  it('describes folder and webhook triggers', () => {
    const [f, w] = unifyTriggers([], [trig({ dir: '/in', interval_seconds: 120 }), trig({ id: 'w', kind: 'webhook' })])
    const by = Object.fromEntries([f, w].map((x) => [x.id, x]))
    expect(by.t1.when).toBe('New files in /in, checked every 2 min')
    expect(by.w.when).toBe('When called')
    expect(by.w.source).toBe('trigger')
  })
})

describe('splitMemory', () => {
  it('separates proposals from kept notes and hides rejected ones', () => {
    const { proposed, kept } = splitMemory([
      { id: 'a', text: 'a', status: 'proposed', created_at: '2026-03-01T00:00:00Z' },
      { id: 'b', text: 'b', status: 'accepted', created_at: '2026-03-02T00:00:00Z' },
      { id: 'c', text: 'c', status: 'rejected' },
      { id: 'd', text: 'd' },
      { id: 'e', text: 'e', status: 'pending', created_at: '2026-03-05T00:00:00Z' },
    ])
    expect(proposed.map((e) => e.id)).toEqual(['e', 'a'])
    expect(kept.map((e) => e.id)).toEqual(['b', 'd'])
  })
})

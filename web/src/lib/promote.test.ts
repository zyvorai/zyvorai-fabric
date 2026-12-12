// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { EvalRun } from '../api/agentGateway'
import { latestRatePerVersion, promoteVerdict } from './promote'

const run = (version: string, passed: number, total: number, at: string, over: Partial<EvalRun> = {}): EvalRun => ({
  id: `${version}-${at}`,
  eval_id: 'e',
  agent: 'a',
  agent_version: version,
  status: 'done',
  started_at: at,
  total,
  results: Array.from({ length: total }, (_, i) => ({ name: `c${i}`, passed: i < passed, cost: 0, checks: [] })),
  ...over,
})

describe('latestRatePerVersion', () => {
  it('uses the newest finished run of each version and ignores other agents and unfinished runs', () => {
    const rates = latestRatePerVersion(
      [
        run('v1', 1, 4, '2026-12-01T00:00:00Z'),
        run('v1', 3, 4, '2026-12-02T00:00:00Z'),
        run('v2', 4, 4, '2026-12-03T00:00:00Z', { status: 'running' }),
        run('v3', 4, 4, '2026-12-03T00:00:00Z', { agent: 'other' }),
      ],
      'a',
    )
    expect(rates.get('v1')).toBe(75)
    expect(rates.has('v2')).toBe(false)
    expect(rates.has('v3')).toBe(false)
  })
})

describe('promoteVerdict', () => {
  const rates = new Map([['live', 90], ['good', 85], ['bad', 60]])
  it('flags a drop of at least the regression threshold', () => {
    expect(promoteVerdict(rates, 'live', 'bad')).toEqual({ kind: 'regression', rate: 60, liveRate: 90, drop: 30 })
  })
  it('accepts a small drop or an improvement', () => {
    expect(promoteVerdict(rates, 'live', 'good').kind).toBe('ok')
    expect(promoteVerdict(new Map([['live', 50], ['new', 80]]), 'live', 'new').kind).toBe('ok')
  })
  it('says so when the version was never evaluated, and does not block on a missing live baseline', () => {
    expect(promoteVerdict(rates, 'live', 'never').kind).toBe('unchecked')
    expect(promoteVerdict(new Map([['t', 70]]), 'live', 't')).toEqual({ kind: 'ok', rate: 70, liveRate: null })
  })
})

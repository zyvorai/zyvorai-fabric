// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { describe, expect, it } from 'vitest'
import type { ShadowRun, ShadowVerdict } from '../api/agentGateway'
import { costLabel, counts, headline } from './shadow'

const run = (verdicts: ShadowVerdict[], status: ShadowRun['status'] = 'done', total = verdicts.length): ShadowRun => ({
  id: 'r', agent: 'a', candidate_version: 'v2', status, started_at: '2026-01-01T00:00:00Z', total,
  items: verdicts.map((verdict, i) => ({
    baseline_session: `b${i}`, baseline_version: 'v1', baseline_status: 'completed', baseline_cost: 1,
    candidate_cost: 1, verdict,
  })),
})

describe('shadow run summary', () => {
  it('counts each verdict', () => {
    expect(counts(run(['same', 'same', 'changed', 'regressed']))).toMatchObject({ same: 2, changed: 1, regressed: 1, error: 0 })
  })
  it('says what to look at first', () => {
    expect(headline(run(['same', 'regressed']))).toMatch(/1 of 2 replays did not finish/)
    expect(headline(run(['same', 'changed']))).toMatch(/1 of 2 answers changed/)
    expect(headline(run(['same', 'same']))).toMatch(/same answer \(2 of 2\)/)
    expect(headline(run(['same'], 'running', 4))).toBe('Replaying: 1 of 4 done')
    expect(headline(run([]))).toBe('Nothing was replayed.')
  })
  it('formats cost ratios', () => {
    expect(costLabel(2.345)).toBe('2.3x')
    expect(costLabel(null)).toBe('–')
  })
})

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { EvalRun } from '../api/agentGateway'
import { CASES_TEMPLATE, checkLabel, parseCases, passRate, summarizeEval } from './evals'

const run = (id: string, version: string, minute: number, passes: boolean[], over: Partial<EvalRun> = {}): EvalRun => ({
  id,
  eval_id: 'e',
  agent: 'a',
  agent_version: version,
  status: 'done',
  started_at: new Date(Date.parse('2026-03-02T12:00:00Z') + minute * 60000).toISOString(),
  total: passes.length,
  results: passes.map((p, i) => ({ name: `case${i}`, passed: p, cost: 0, checks: [] })),
  ...over,
})

describe('passRate', () => {
  it('is the share of finished cases that passed, or null with none', () => {
    expect(passRate(run('r', 'v1', 0, [true, true, false, false]))).toBe(50)
    expect(passRate(run('r', 'v1', 0, []))).toBeNull()
  })
})

describe('summarizeEval', () => {
  it('is empty with no runs', () => {
    expect(summarizeEval([]).latest).toBeNull()
  })
  it('flags a drop against the previous agent version and names the cases that broke', () => {
    const s = summarizeEval([
      run('old', 'v1', 0, [true, true, true, true]),
      run('new', 'v2', 10, [true, false, true, false]),
    ])
    expect(s.latest?.id).toBe('new')
    expect(s.baseline?.id).toBe('old')
    expect(s.rate).toBe(50)
    expect(s.regression).toBe(50)
    expect(s.newlyFailing).toEqual(['case1', 'case3'])
  })
  it('compares against a different version, not an earlier run of the same one', () => {
    const s = summarizeEval([
      run('a', 'v1', 0, [true, true]),
      run('b', 'v2', 5, [false, false]),
      run('c', 'v2', 10, [true, true]),
    ])
    expect(s.baseline?.id).toBe('a')
    expect(s.regression).toBeNull()
  })
  it('does not call a small dip, or a run still going, a regression', () => {
    expect(summarizeEval([run('a', 'v1', 0, Array(20).fill(true)), run('b', 'v2', 5, [...Array(19).fill(true), false])]).regression).toBeNull()
    expect(summarizeEval([run('a', 'v1', 0, [true, true]), run('b', 'v2', 5, [false], { status: 'running', total: 2 })]).regression).toBeNull()
  })
})

describe('parseCases', () => {
  it('accepts the template', () => {
    expect('cases' in parseCases(CASES_TEMPLATE)).toBe(true)
  })
  it('says what is wrong', () => {
    expect(parseCases('{')).toEqual({ error: 'This is not valid JSON.' })
    expect(parseCases('[]')).toMatchObject({ error: expect.stringContaining('at least one case') })
    expect(parseCases('[{"checks":[]}]')).toMatchObject({ error: 'Case 1 needs a name.' })
    expect(parseCases('[{"name":"x","checks":[]}]')).toMatchObject({ error: 'Case 1 needs at least one check.' })
    expect(parseCases('[{"name":"x","checks":[{"kind":"nope"}]}]')).toMatchObject({ error: expect.stringContaining('unknown kind') })
  })
})

describe('checkLabel', () => {
  it('reads as a sentence', () => {
    expect(checkLabel({ kind: 'max_cost', usd: 0.5 })).toBe('Costs at most 0.5')
    expect(checkLabel({ kind: 'json_equals', pointer: '', value: 1 })).toBe('(whole result) equals 1')
  })
})

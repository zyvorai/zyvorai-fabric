// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import { compareTotals, diffSteps } from './runCompare'
import type { Trace, TraceStep } from './runTrace'

const step = (action: string, subject?: string): TraceStep => ({
  key: action + subject,
  seq: 0,
  action,
  kind: 'other',
  outcome: 'ok',
  at: '2026-01-01T00:00:00Z',
  subject,
})

const trace = (steps: number, failed = 0): Trace => ({
  steps: [],
  totals: { steps, modelCalls: 1, tokens: 10 * steps, failed, denied: 0, waiting: 0, spanMs: 2000 },
})

describe('diffSteps', () => {
  it('pairs shared steps and marks the ones only one run took', () => {
    const a = [step('model.call'), step('mcp.call', 'search'), step('http.get', 'x.com')]
    const b = [step('model.call'), step('http.get', 'x.com'), step('model.call', 'again')]
    expect(diffSteps(a, b).map((r) => r.kind)).toEqual(['same', 'only-a', 'same', 'only-b'])
  })
  it('handles an empty side', () => {
    expect(diffSteps([], [step('a')]).map((r) => r.kind)).toEqual(['only-b'])
    expect(diffSteps([step('a')], []).map((r) => r.kind)).toEqual(['only-a'])
    expect(diffSteps([], [])).toEqual([])
  })
})

describe('compareTotals', () => {
  it('reports b minus a and adds cost only when both are known', () => {
    const rows = compareTotals(trace(4), trace(6, 1))
    expect(rows.find((r) => r.label === 'Steps')?.delta).toBe(2)
    expect(rows.find((r) => r.label === 'Failed steps')?.delta).toBe(1)
    expect(rows.some((r) => r.label === 'Cost (USD)')).toBe(false)
    expect(compareTotals(trace(1), trace(1), 0.5, 0.2).at(-1)).toEqual({ label: 'Cost (USD)', a: 0.5, b: 0.2, delta: -0.3 })
  })
})

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import { goalPhase, stepProgress } from './goals'

const step = (status?: string) => ({ title: 't', status })

describe('goals', () => {
  it('reads the phase from status and plan', () => {
    expect(goalPhase({ status: 'open', plan: [] })).toBe('needs-plan')
    expect(goalPhase({ status: 'proposed', plan: [step()] })).toBe('plan-review')
    expect(goalPhase({ status: 'active', plan: [step()] })).toBe('running')
    expect(goalPhase({ status: 'completed', plan: [step('done')] })).toBe('done')
    expect(goalPhase({ status: 'cancelled', plan: [] })).toBe('stopped')
    expect(goalPhase({ status: 'something-new', plan: [] })).toBe('running')
  })

  it('counts finished steps', () => {
    expect(stepProgress([])).toBe('')
    expect(stepProgress([step('done'), step('pending'), step('completed')])).toBe('2 of 3')
  })
})

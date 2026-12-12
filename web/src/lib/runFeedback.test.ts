// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { describe, expect, it } from 'vitest'
import { feedbackProblem, needsCorrection, savedChecksSummary } from './runFeedback'

describe('run feedback helpers', () => {
  it('asks for a rating before anything else', () => {
    expect(feedbackProblem(null, '', '')).toMatch(/rating/)
    expect(feedbackProblem('up', '', '')).toBeNull()
  })

  it('limits the note and the correction', () => {
    expect(feedbackProblem('down', 'x'.repeat(2001), '')).toMatch(/correction/)
    expect(feedbackProblem('down', 'ok', 'y'.repeat(1001))).toMatch(/note/)
  })

  it('needs a correction only for a finished run rated down', () => {
    expect(needsCorrection('down', 'completed', '  ')).toBe(true)
    expect(needsCorrection('down', 'completed', 'total is 42')).toBe(false)
    expect(needsCorrection('down', 'failed', '')).toBe(false)
    expect(needsCorrection('up', 'completed', '')).toBe(false)
  })

  it('describes the checks the saved case will carry', () => {
    expect(savedChecksSummary('up', 'completed', '')).toEqual([
      'The run must finish.',
      'The run may cost at most twice what this one did.',
    ])
    expect(savedChecksSummary('down', 'completed', 'total is 42')[1]).toContain('total is 42')
    expect(savedChecksSummary('down', 'failed', '')).toEqual(['The run must finish.'])
  })
})

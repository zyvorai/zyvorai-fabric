// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { describe, expect, it } from 'vitest'
import { evidenceFileName, evidencePeriod, isoDay } from './evidencePack'

describe('evidence pack period', () => {
  it('includes the whole last day', () => {
    const p = evidencePeriod('2026-03-01', '2026-03-01')
    if ('error' in p) throw new Error(p.error)
    expect(Date.parse(p.to) - Date.parse(p.from)).toBeGreaterThanOrEqual(23 * 3600000)
  })
  it('refuses a missing, reversed or oversized period', () => {
    expect(evidencePeriod('', '2026-03-01')).toHaveProperty('error')
    expect(evidencePeriod('2026-03-05', '2026-03-01')).toHaveProperty('error')
    expect(evidencePeriod('2024-01-01', '2026-01-01')).toHaveProperty('error')
  })
  it('names the file after the period', () => {
    expect(evidenceFileName('2026-03-01', '2026-03-31')).toBe('sentra-evidence-2026-03-01-to-2026-03-31.json')
    expect(isoDay(new Date(2026, 2, 5))).toBe('2026-03-05')
  })
})

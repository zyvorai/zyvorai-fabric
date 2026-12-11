// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import { nextPreference, parsePreference, resolveTheme } from './theme'

describe('parsePreference', () => {
  it('keeps the three valid choices', () => {
    expect(parsePreference('light')).toBe('light')
    expect(parsePreference('dark')).toBe('dark')
    expect(parsePreference('system')).toBe('system')
  })
  it('treats a missing or unknown value as system, so first visits follow the OS', () => {
    expect(parsePreference(null)).toBe('system')
    expect(parsePreference(undefined)).toBe('system')
    expect(parsePreference('')).toBe('system')
    expect(parsePreference('midnight')).toBe('system')
  })
})

describe('resolveTheme', () => {
  it('follows the operating system only for system', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })
  it('an explicit choice always wins over the operating system', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

describe('nextPreference', () => {
  it('cycles system, light, dark and back', () => {
    expect(nextPreference('system')).toBe('light')
    expect(nextPreference('light')).toBe('dark')
    expect(nextPreference('dark')).toBe('system')
  })
})

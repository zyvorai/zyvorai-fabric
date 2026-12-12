// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import { groupByHost, isGrantKey } from './modelAccess'

const g = (host: string, approved_at: string, key = 'a'.repeat(64)) => ({
  key, use_case: 'summarise', host, base_url: `https://${host}`, model: 'm', credential: 'c', approved_at,
})

describe('modelAccess', () => {
  it('groups by host, alphabetical, newest first inside a host', () => {
    const out = groupByHost([g('b.com', '2026-01-01T00:00:00Z'), g('a.com', '2026-01-01T00:00:00Z'), g('b.com', '2026-02-01T00:00:00Z')])
    expect(out.map((x) => x.host)).toEqual(['a.com', 'b.com'])
    expect(out[1].grants.map((x) => x.approved_at)).toEqual(['2026-02-01T00:00:00Z', '2026-01-01T00:00:00Z'])
  })
  it('only accepts 64 hex characters as a key', () => {
    expect(isGrantKey('a'.repeat(64))).toBe(true)
    expect(isGrantKey('a'.repeat(63))).toBe(false)
    expect(isGrantKey('z'.repeat(64))).toBe(false)
  })
})

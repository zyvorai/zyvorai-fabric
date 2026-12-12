// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { expect, it } from 'vitest'
import { ancestry, grantBody, initialGrant, policyState, quotaRows, sameRevision, timeline, validScope } from './controlReview'
import type { SessionView, AuditRow, ApprovalItem } from '../api/agents'
import type { StoredPolicy } from './changesetPolicy'

it('uses the daily window for runs and calls, all time for stored results', () => {
  const day = { usage: { runs: 9, model_calls: 10, artifacts: 2 }, limits: { max_runs_per_day: 10 } }
  const all = { usage: { runs: 31, artifacts: 50 }, limits: { max_artifacts: 50 } }
  expect(quotaRows(day, all).map(g => [g.used, g.tone])).toEqual([[9,'warn'],[10,'ok'],[50,'bad']])
  expect(quotaRows(null, all).map(g => g.key)).toEqual(['artifacts'])
  expect(quotaRows(null, null)).toEqual([])
})

it('orders requests, audit records and decisions without mixing sessions or copying prompts', () => {
  const a = { id: 'approval', session_id: 'a', kind: 'change', status: 'approved', prompt: 'sensitive',
    created_at: '2026-01-01', decided_at: '2026-01-03' } as ApprovalItem
  const row = { seq: 1, session_id: 'a', at: '2026-01-02', phase: 'Prepared', action: 'staged' } as AuditRow
  const events = timeline('a', [a, { ...a, session_id: 'b' }], [row, { ...row, session_id: 'b' }])
  expect(events.map(e => e.state)).toEqual(['Requested', 'Prepared', 'approved'])
  expect(JSON.stringify(events)).not.toContain('sensitive')
})

it('orders parents before children and stops on missing or cyclic references', () => {
  const root = { id: 'a' } as SessionView
  const child = { id: 'b', parent_session_id: 'a' } as SessionView
  expect(ancestry(child, [child, root])).toEqual({ path: [root, child], incomplete: false })
  expect(ancestry(child, [child]).incomplete).toBe(true)
  expect(ancestry(child, [child, { ...root, parent_session_id: 'b' }]).incomplete).toBe(true)
})

it('only creates bounded additions with a server-calculated expiry', () => {
  const result = grantBody(initialGrant)
  expect(result).toMatchObject({ ttl_minutes: 15, kinds: ['added'], require_exit_code: 0, max_files: 1, max_bytes: 16384 })
  expect(result).not.toHaveProperty('expires_at')
  for (const change of [{ minutes: 1441 }, { minutes: 0 }, { files: 1.5 }, { bytes: 0 }, { files: 26 },
    { bytes: 1048577 }, ...['/', '/work', '/work/../x', '/work/a,b', '/work/.keys'].map(directory => ({ directory }))]) {
    expect(() => grantBody({ ...initialGrant, ...change })).toThrow()
  }
})

it('rejects invalid policy identifiers', () => {
  expect(validScope('ops-team.1')).toBe(true)
  for (const id of ['.', '..', 'a/b', '', 'a'.repeat(129)]) expect(validScope(id)).toBe(false)
})

it('distinguishes expired and standing grants and detects stale revisions', () => {
  const stored = { agent: 'a', user_id: 'u', updated_at: 't', policy: { version: 2 } } as StoredPolicy
  const timed = { ...stored, policy: { ...stored.policy, expires_at: '2026-01-01' } }
  expect(policyState(stored, 0)).toBe('Standing grant')
  expect(policyState(timed, 0)).toBe('Timed grant')
  expect(policyState(timed, Date.parse('2026-01-01'))).toBe('Expired')
  expect(sameRevision(null, stored)).toBe(false)
  expect(sameRevision(stored, { ...stored, updated_at: 'new' })).toBe(false)
  expect(sameRevision(stored, { ...stored, policy: { ...stored.policy, version: 3 } })).toBe(false)
  expect(sameRevision(stored, structuredClone(stored))).toBe(true)
})

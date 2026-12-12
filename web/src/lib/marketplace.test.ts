// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { expect, it } from 'vitest'
import { catalog, deployment, matches, problem, settingsFor } from './marketplace'
import type { AgentRecord } from '../api/agents'

it('matches all words across fields without relying on case or ordering', () => {
  expect(matches(' P95  latency ', 'Latency', 'p95 estimate')).toBe(true)
  expect(matches('p95 unknown', 'Latency', 'p95 estimate')).toBe(false)
  expect(matches('', 'anything')).toBe(true)
})

it('uses unique deployment defaults', () => {
  expect(new Set(catalog.map(item => settingsFor(item).name)).size).toBe(catalog.length)
})

it.each(catalog)('ships the exact reviewed bytes and no grants for $id', item => {
  const body = deployment(item, settingsFor(item), [])
  const bytes = Uint8Array.from(atob(body.bundle_base64), c => c.charCodeAt(0))
  expect(new TextDecoder().decode(bytes)).toBe(item.source)
  expect(item.source).toContain('export default function')
  expect(body.manifest).toMatchObject({
    runtime: 'node', credentials: [], allow_private_networks: false,
    egress_allow_hosts: [], egress_mode: 'deny', warm_pool_size: 0,
  })
})

it('rejects a name taken after opening review', () => {
  const settings = settingsFor(catalog[0])
  expect(problem(settings, [])).toBe('')
  expect(() => deployment(catalog[0], settings, [{ name: settings.name } as AgentRecord])).toThrow(/already/)
})

it('validates deployment limits, names and template before POST', () => {
  for (const change of [{ ttl: 29 }, { ttl: 3601 }, { limit: 0 }, { limit: 17 }, { limit: 1.1 },
    { template: '../path' }, { name: 'a/b' }, { name: '' }]) {
    expect(problem({ ...settingsFor(catalog[0]), ...change }, [])).toBeTruthy()
  }
})

it('sends the owner, request limit and guardrails only when they are set', () => {
  const plain = deployment(catalog[0], settingsFor(catalog[0]), []).manifest
  expect(plain).not.toHaveProperty('owner')
  expect(plain).not.toHaveProperty('sequence')
  expect(plain).not.toHaveProperty('guardrails')
  const set = { ...settingsFor(catalog[0]), owner: ' finance ', maxToolCalls: 50, injection: 'block' as const, pii: 'redact' as const }
  expect(deployment(catalog[0], set, []).manifest).toMatchObject({
    owner: 'finance', sequence: { max_tool_calls: 50 }, guardrails: { injection: 'block', pii: 'redact' },
  })
  for (const change of [{ maxToolCalls: -1 }, { maxToolCalls: 1.5 }, { owner: 'x'.repeat(121) }]) {
    expect(problem({ ...settingsFor(catalog[0]), ...change }, [])).toBeTruthy()
  }
})

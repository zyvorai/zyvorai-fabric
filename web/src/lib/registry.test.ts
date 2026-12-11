// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { AgentRecord, SessionView } from '../api/agents'
import { buildRegistry, reachOf, reachSummary } from './registry'

const T = (m: number) => new Date(Date.parse('2026-03-02T12:00:00Z') + m * 60000).toISOString()
const agent = (name: string, version: string, manifest: Partial<AgentRecord['manifest']> = {}): AgentRecord => ({
  name,
  version,
  digest_sha256: 'd',
  created_at: T(-1000),
  manifest: { template: 't', ...manifest },
})
const run = (agentName: string, version: string, status: string, at: number): SessionView => ({
  id: `${agentName}-${version}-${at}`,
  agent: agentName,
  agent_version: version,
  sandbox_id: 's',
  status,
  created_at: T(at),
  updated_at: T(at + 1),
  last_event_seq: 0,
})

describe('reachOf', () => {
  it('is sealed with no hosts and no secrets', () => {
    expect(reachOf(agent('a', '1')).tier).toBe('sealed')
  })
  it('is scoped with a few hosts or a secret', () => {
    expect(reachOf(agent('a', '1', { egress_allow_hosts: ['api.x'] })).tier).toBe('scoped')
    expect(reachOf(agent('a', '1', { credentials: ['gh'] })).tier).toBe('scoped')
  })
  it('is wide for private networks or many hosts', () => {
    expect(reachOf(agent('a', '1', { allow_private_networks: true })).tier).toBe('wide')
    expect(reachOf(agent('a', '1', { egress_allow_hosts: Array.from({ length: 10 }, (_, i) => `h${i}`) })).tier).toBe('wide')
  })
  it('describes what it can touch in one line', () => {
    expect(reachSummary(reachOf(agent('a', '1')))).toBe('no outside hosts · no secrets')
    expect(
      reachSummary(reachOf(agent('a', '1', { egress_allow_hosts: ['x'], credentials: ['a', 'b'], allow_private_networks: true }))),
    ).toBe('1 host · 2 secrets · private networks')
  })
})

describe('buildRegistry', () => {
  it('counts runs and success per agent and sorts by latest activity', () => {
    const entries = buildRegistry(
      [agent('quiet', '1'), agent('busy', '1')],
      [run('busy', '1', 'completed', 0), run('busy', '1', 'failed', 5), run('busy', '1', 'running', 9)],
    )
    expect(entries.map((e) => e.agent.name)).toEqual(['busy', 'quiet'])
    expect(entries[0]).toMatchObject({ runs: 3, completed: 1, failed: 1, active: 1, successRate: 50 })
    expect(entries[1]).toMatchObject({ runs: 0, successRate: null, lastRunAt: null })
  })
  it('tracks each version and marks the one deployed now, even before it has run', () => {
    const [e] = buildRegistry([agent('a', 'v2')], [run('a', 'v1', 'completed', 0)])
    expect(e.versions.map((v) => [v.version, v.current, v.runs])).toEqual([
      ['v1', false, 1],
      ['v2', true, 0],
    ])
  })
  it('flags a version that trails the previous one by 20 points or more', () => {
    const runs = [
      ...[0, 1, 2, 3].map((i) => run('a', 'v1', 'completed', i)),
      run('a', 'v2', 'completed', 10),
      run('a', 'v2', 'failed', 11),
      run('a', 'v2', 'failed', 12),
    ]
    const [e] = buildRegistry([agent('a', 'v2')], runs)
    expect(e.regression).toEqual({ from: 'v1', to: 'v2', drop: 67 })
  })
  it('does not flag with too few runs, an improvement or a small dip', () => {
    const few = buildRegistry([agent('a', 'v2')], [run('a', 'v1', 'completed', 0), run('a', 'v2', 'failed', 5)])
    expect(few[0].regression).toBeNull()
    const better = buildRegistry(
      [agent('a', 'v2')],
      [
        ...[0, 1, 2].map((i) => run('a', 'v1', 'failed', i)),
        ...[5, 6, 7].map((i) => run('a', 'v2', 'completed', i)),
      ],
    )
    expect(better[0].regression).toBeNull()
  })
})

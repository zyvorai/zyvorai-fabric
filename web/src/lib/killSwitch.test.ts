// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { describe, expect, it } from 'vitest'
import { agentControls, haltHeadline, isHalted, normaliseHalt } from './killSwitch'

const at = '2026-01-01T00:00:00Z'

describe('kill switch helpers', () => {
  it('tolerates a missing or partial response', () => {
    expect(normaliseHalt(null)).toEqual({ all: null, agents: {} })
    expect(normaliseHalt({ all: { reason: 'x', at } }).agents).toEqual({})
  })

  it('describes the state in one sentence', () => {
    expect(haltHeadline(normaliseHalt({}))).toBe('All agents are running')
    expect(haltHeadline(normaliseHalt({ agents: { a: { reason: 'r', at } } }))).toBe('1 agent is paused')
    expect(haltHeadline(normaliseHalt({ agents: { a: { reason: 'r', at }, b: { reason: 'r', at } } }))).toBe('2 agents are paused')
    expect(haltHeadline(normaliseHalt({ all: { reason: 'incident 7', at } }))).toBe('All agents are stopped: incident 7')
  })

  it('lists paused agents first and keeps a paused agent that was since removed', () => {
    const halt = normaliseHalt({ agents: { zed: { reason: 'r', at }, gone: { reason: 'r', at } } })
    expect(agentControls(['beta', 'alpha', 'zed'], halt).map(c => c.name)).toEqual(['gone', 'zed', 'alpha', 'beta'])
  })

  it('knows when anything is halted', () => {
    expect(isHalted(normaliseHalt({}))).toBe(false)
    expect(isHalted(normaliseHalt({ agents: { a: { reason: 'r', at } } }))).toBe(true)
  })
})

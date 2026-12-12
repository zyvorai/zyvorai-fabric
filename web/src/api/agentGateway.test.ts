// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it, vi } from 'vitest'
import { agentPath, promoteAgentVersion } from './agentGateway'

describe('agentPath', () => {
  it('joins the resource, id and action under the gateway', () => {
    expect(agentPath('goals')).toBe('/api/agent/goals')
    expect(agentPath('goals', 'abc', 'plan', 'accept')).toBe('/api/agent/goals/abc/plan/accept')
  })
  it('skips missing parts', () => {
    expect(agentPath('memory', undefined, 'x')).toBe('/api/agent/memory/x')
  })
  it('keeps an id inside its own segment', () => {
    expect(agentPath('goals', '../sessions')).toBe('/api/agent/goals/..%2Fsessions')
    expect(agentPath('tool-servers', 'a/b?x=1')).toBe('/api/agent/tool-servers/a%2Fb%3Fx%3D1')
  })
})

describe('promoteAgentVersion', () => {
  const sent = async (requireEval?: boolean) => {
    const calls: { url: string; body: unknown }[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body ?? 'null')) })
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    })
    await promoteAgentVersion('a', 'v1', requireEval)
    vi.unstubAllGlobals()
    return calls[0]
  }
  it('only asks the runtime to check evals when told to', async () => {
    expect((await sent())?.body).toEqual({ version: 'v1' })
    expect((await sent(true))?.body).toEqual({ version: 'v1', require_eval: true })
  })
})

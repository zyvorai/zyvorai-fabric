// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import { agentPath } from './agentGateway'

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

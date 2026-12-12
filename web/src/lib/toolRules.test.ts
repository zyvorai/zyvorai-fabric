// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { describe, expect, it } from 'vitest'
import type { ToolServer } from '../api/agentGateway'
import { policySummary, rulesProblem, serverBody, unreachableRules } from './toolRules'

const server: ToolServer = { name: 'files', url: 'https://mcp.example/rpc', credential: 'vault', tools: ['read_file', 'delete_file'], max_calls_per_minute: 30 }

describe('tool rules', () => {
  it('refuses blank and duplicate rules', () => {
    expect(rulesProblem([{ tool: ' ', action: 'deny' }])).toMatch(/needs a tool/)
    expect(rulesProblem([{ tool: 'a', action: 'deny' }, { tool: 'a ', action: 'deny' }])).toMatch(/twice/)
    expect(rulesProblem([{ tool: 'a', action: 'deny' }, { tool: 'a', action: 'require_justification' }])).toBeNull()
  })

  it('keeps everything else about the server when it builds the body', () => {
    const body = serverBody(server, [{ tool: ' delete_* ', action: 'deny' }], true)
    expect(body).toEqual({ url: server.url, credential: 'vault', tools: server.tools, max_calls_per_minute: 30,
      rules: [{ tool: 'delete_*', action: 'deny' }], dry_run: true })
    expect(serverBody({ ...server, rules: [{ tool: 'x', action: 'deny' }], dry_run: true }, [], false)).not.toHaveProperty('rules')
    expect(serverBody(server, [], false)).not.toHaveProperty('dry_run')
  })

  it('summarises the policy', () => {
    expect(policySummary(server)).toBe('No per-tool rules')
    expect(policySummary({ ...server, rules: [{ tool: 'x', action: 'deny' }] })).toBe('1 rule, enforced')
    expect(policySummary({ ...server, rules: [{ tool: 'x', action: 'deny' }, { tool: 'y', action: 'deny' }], dry_run: true })).toBe('2 rules, trying out (not enforced)')
  })

  it('spots rules for tools the server never lists', () => {
    expect(unreachableRules(server, [{ tool: 'delete_file', action: 'deny' }, { tool: 'drop_db', action: 'deny' }, { tool: 'x_*', action: 'deny' }])).toEqual(['drop_db'])
  })
})

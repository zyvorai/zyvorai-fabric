// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import type { AgentRecord } from '../api/agents'
import { branchError, buildTaskPrompt, codingAgents, parseRepo, readiness, specProblem, type TaskSpec } from './launch'

const agent = (name: string, manifest: Partial<AgentRecord['manifest']> = {}): AgentRecord => ({
  name,
  version: 'v1',
  digest_sha256: 'd',
  created_at: '2026-03-01T00:00:00Z',
  manifest: { template: 't', ...manifest },
})

describe('codingAgents', () => {
  it('keeps only agents that run a coding CLI', () => {
    const list = codingAgents([agent('a', { runtime: 'claude' }), agent('b'), agent('c', { runtime: 'node' }), agent('d', { runtime: 'gemini' })])
    expect(list.map((x) => x.name)).toEqual(['a', 'd'])
  })
})

describe('parseRepo', () => {
  it('reads host and path, ignoring .git and slashes', () => {
    expect(parseRepo('https://GitHub.com/acme/app.git/')).toEqual({ host: 'github.com', path: 'acme/app' })
  })
  it('refuses other schemes, embedded secrets and incomplete addresses', () => {
    expect(parseRepo('git@github.com:acme/app.git')).toHaveProperty('error')
    expect(parseRepo('http://github.com/acme/app')).toHaveProperty('error')
    expect(parseRepo('https://user:tok@github.com/acme/app')).toMatchObject({ error: expect.stringContaining('Remove the username') })
    expect(parseRepo('https://github.com/acme')).toHaveProperty('error')
    expect(parseRepo('')).toHaveProperty('error')
  })
})

describe('branchError', () => {
  it('accepts ordinary names and an empty optional one', () => {
    expect(branchError('feature/fix-login_2', true)).toBeNull()
    expect(branchError('', false)).toBeNull()
    expect(branchError('', true)).not.toBeNull()
  })
  it('refuses what git refuses', () => {
    for (const bad of ['has space', 'a..b', '-lead', 'trail/', 'x.lock', 'a~b', 'a//b', 'a@{b', 'end.']) {
      expect(branchError(bad, true), bad).not.toBeNull()
    }
  })
})

describe('readiness', () => {
  const repo = { host: 'github.com', path: 'acme/app' }
  it('blocks a pull request when the agent cannot reach GitHub or has no secret', () => {
    const r = readiness(agent('a', { runtime: 'claude' }), repo, 'pull_request')
    expect(r.blockers).toHaveLength(3)
  })
  it('is clear when hosts and a secret are granted, including wildcards', () => {
    const ok = agent('a', { runtime: 'claude', egress_allow_hosts: ['github.com', '*.github.com'], credentials: ['gh'] })
    expect(readiness(ok, repo, 'pull_request').blockers).toEqual([])
  })
  it('only needs the repository host when delivering as a changeset', () => {
    const r = readiness(agent('a', { egress_allow_hosts: ['github.com'] }), repo, 'changeset')
    expect(r.blockers).toEqual([])
    expect(r.notes[0]).toContain('approve')
  })
})

describe('buildTaskPrompt and specProblem', () => {
  const spec: TaskSpec = { repo: 'https://github.com/acme/app', base: '', branch: 'fix/login', task: 'Fix the login redirect loop on expired sessions.', delivery: 'pull_request' }
  it('states the repository, branch, task and how to deliver', () => {
    const p = buildTaskPrompt(spec)
    expect(p).toContain('Repository: https://github.com/acme/app')
    expect(p).toContain('Base branch: main')
    expect(p).toContain('Work on branch: fix/login')
    expect(p).toContain('open a pull request')
    expect(buildTaskPrompt({ ...spec, delivery: 'changeset' })).toContain('A person will review the diff')
  })
  it('reports the first problem in form order', () => {
    expect(specProblem(spec, '')).toBe('Choose an agent.')
    expect(specProblem({ ...spec, repo: 'nope' }, 'a')).toContain('https')
    expect(specProblem({ ...spec, base: 'a b' }, 'a')).toContain('Base branch')
    expect(specProblem({ ...spec, branch: 'a b' }, 'a')).toContain('Work branch')
    expect(specProblem({ ...spec, task: 'short' }, 'a')).toContain('Describe')
    expect(specProblem(spec, 'a')).toBeNull()
  })
})

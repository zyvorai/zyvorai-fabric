// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { AgentRecord } from '../api/agents'

export const CODING_RUNTIMES = ['claude', 'codex', 'gemini'] as const

export type Delivery = 'pull_request' | 'changeset'

export interface TaskSpec {
  repo: string
  base: string
  /** The branch the agent works on. Empty lets the agent choose. */
  branch: string
  task: string
  delivery: Delivery
}

/** Agents that run a coding CLI, the ones the launcher can drive. */
export function codingAgents(agents: AgentRecord[]): AgentRecord[] {
  return agents.filter((a) => (CODING_RUNTIMES as readonly string[]).includes(a.manifest?.runtime ?? ''))
}

export interface RepoRef {
  host: string
  path: string
}

/** An https repository address without embedded credentials, or why it is not one. */
export function parseRepo(input: string): RepoRef | { error: string } {
  const text = input.trim()
  if (!text) return { error: 'Enter the repository address.' }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { error: 'Use a full https address, such as https://github.com/acme/app.' }
  }
  if (url.protocol !== 'https:') return { error: 'Only https repository addresses are supported.' }
  if (url.username || url.password) return { error: 'Remove the username or token from the address. Secrets are attached by the platform, never typed here.' }
  const path = url.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')
  if (path.split('/').filter(Boolean).length < 2) return { error: 'The address needs an owner and a repository name.' }
  return { host: url.hostname.toLowerCase(), path }
}

/** Git's own rules for a branch name, in the cases people actually hit. */
export function branchError(name: string, required: boolean): string | null {
  const b = name.trim()
  if (!b) return required ? 'Enter a branch name.' : null
  if (b.length > 100) return 'Branch names are limited to 100 characters.'
  if (/[\s~^:?*[\\]/.test(b) || b.includes('..') || b.includes('@{')) return 'That branch name has characters git does not allow.'
  if (b.startsWith('-') || b.startsWith('/') || b.endsWith('/') || b.endsWith('.') || b.endsWith('.lock') || b.includes('//')) {
    return 'That is not a valid branch name.'
  }
  return null
}

export interface Readiness {
  /** Things that will stop the run from doing its job. */
  blockers: string[]
  /** Things worth knowing that do not stop it. */
  notes: string[]
}

/** Can this agent reach the repository and deliver as asked, given what its manifest allows? */
export function readiness(agent: AgentRecord | undefined, repo: RepoRef | null, delivery: Delivery): Readiness {
  const out: Readiness = { blockers: [], notes: [] }
  if (!agent) return out
  const hosts = (agent.manifest?.egress_allow_hosts ?? []).map((h) => h.toLowerCase())
  const allows = (host: string) => hosts.some((h) => h === host || (h.startsWith('*.') && host.endsWith(h.slice(1))))
  if (repo && !allows(repo.host)) out.blockers.push(`${agent.name} is not allowed to reach ${repo.host}, so it cannot clone the repository.`)
  if (delivery === 'pull_request') {
    const apiHost = repo?.host === 'github.com' ? 'api.github.com' : repo?.host
    if (apiHost && !allows(apiHost)) out.blockers.push(`${agent.name} cannot reach ${apiHost}, so it cannot open a pull request.`)
    if ((agent.manifest?.credentials?.length ?? 0) === 0) out.blockers.push(`${agent.name} has no stored secret, so it cannot push a branch.`)
  } else {
    out.notes.push('Nothing leaves the sandbox until you approve the changes.')
  }
  return out
}

/** The brief the agent receives. Everything the person typed is data in it, never instructions that widen access. */
export function buildTaskPrompt(spec: TaskSpec): string {
  const lines = [
    'You are working on a code change.',
    '',
    `Repository: ${spec.repo.trim()}`,
    `Base branch: ${spec.base.trim() || 'main'}`,
  ]
  if (spec.branch.trim()) lines.push(`Work on branch: ${spec.branch.trim()}`)
  lines.push('', 'Task:', spec.task.trim(), '')
  lines.push(
    spec.delivery === 'pull_request'
      ? 'When the work is done and checks pass, push the branch and open a pull request that explains what changed and why.'
      : 'When the work is done, leave your changes in the working tree and stop. A person will review the diff before anything is applied.',
  )
  lines.push('Ask for a decision instead of guessing when the task is ambiguous or needs access you were not given.')
  return lines.join('\n')
}

/** What is wrong with the form, in the order a person fills it in. */
export function specProblem(spec: TaskSpec, agentName: string): string | null {
  if (!agentName) return 'Choose an agent.'
  const repo = parseRepo(spec.repo)
  if ('error' in repo) return repo.error
  const base = branchError(spec.base || 'main', true)
  if (base) return `Base branch: ${base}`
  const branch = branchError(spec.branch, false)
  if (branch) return `Work branch: ${branch}`
  if (spec.task.trim().length < 10) return 'Describe the task in a sentence or two.'
  if (spec.task.length > 8000) return 'The task is too long. Keep it under 8000 characters.'
  return null
}

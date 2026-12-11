// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { AgentRecord, SessionView } from '../api/agents'
import { TERMINAL } from './agentOverview'

export interface VersionStat {
  version: string
  runs: number
  completed: number
  failed: number
  /** 0..100 over finished runs, or null when none finished. */
  successRate: number | null
  lastAt: string
  /** The version that is deployed now. */
  current: boolean
}

export type ReachTier = 'sealed' | 'scoped' | 'wide'

export interface Reach {
  hosts: number
  credentials: number
  privateNetworks: boolean
  tier: ReachTier
}

export interface Regression {
  from: string
  to: string
  /** Percentage points lost. */
  drop: number
}

export interface RegistryEntry {
  agent: AgentRecord
  runs: number
  active: number
  completed: number
  failed: number
  successRate: number | null
  lastRunAt: string | null
  versions: VersionStat[]
  reach: Reach
  regression: Regression | null
}

/** Fewest finished runs on each side before a drop in success rate is worth flagging. */
export const MIN_RUNS_FOR_REGRESSION = 3
/** Percentage points the current version must trail the previous one by. */
export const REGRESSION_POINTS = 20

const ts = (iso: string): number => {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

const rate = (completed: number, failed: number): number | null => {
  const ended = completed + failed
  return ended === 0 ? null : Math.round((completed / ended) * 100)
}

/** What an agent can reach beyond its sandbox: hosts it may call, secrets it can use, private networks. */
export function reachOf(agent: AgentRecord): Reach {
  const m = agent.manifest ?? ({} as AgentRecord['manifest'])
  const hosts = m.egress_allow_hosts?.length ?? 0
  const credentials = m.credentials?.length ?? 0
  const privateNetworks = !!m.allow_private_networks
  const tier: ReachTier = privateNetworks || hosts >= 10 ? 'wide' : hosts === 0 && credentials === 0 ? 'sealed' : 'scoped'
  return { hosts, credentials, privateNetworks, tier }
}

function versionStats(agent: AgentRecord, runs: SessionView[]): VersionStat[] {
  const by = new Map<string, SessionView[]>()
  for (const s of runs) by.set(s.agent_version, [...(by.get(s.agent_version) ?? []), s])
  if (!by.has(agent.version)) by.set(agent.version, [])
  return [...by.entries()]
    .map(([version, list]) => {
      const completed = list.filter((s) => s.status === 'completed').length
      const failed = list.filter((s) => s.status === 'failed' || s.status === 'expired').length
      const lastAt = list.reduce((m, s) => (ts(s.created_at) > ts(m) ? s.created_at : m), list[0]?.created_at ?? agent.created_at)
      return { version, runs: list.length, completed, failed, successRate: rate(completed, failed), lastAt, current: version === agent.version }
    })
    .sort((a, b) => ts(b.lastAt) - ts(a.lastAt))
}

function regressionOf(versions: VersionStat[]): Regression | null {
  const current = versions.find((v) => v.current)
  if (!current || current.successRate === null || current.completed + current.failed < MIN_RUNS_FOR_REGRESSION) return null
  const previous = versions.find(
    (v) => !v.current && v.successRate !== null && v.completed + v.failed >= MIN_RUNS_FOR_REGRESSION,
  )
  if (!previous || previous.successRate === null) return null
  const drop = previous.successRate - current.successRate
  return drop >= REGRESSION_POINTS ? { from: previous.version, to: current.version, drop } : null
}

/** One entry per deployed agent, with how it has actually performed, newest activity first. */
export function buildRegistry(agents: AgentRecord[], sessions: SessionView[]): RegistryEntry[] {
  return agents
    .map((agent) => {
      const runs = sessions.filter((s) => s.agent === agent.name)
      const completed = runs.filter((s) => s.status === 'completed').length
      const failed = runs.filter((s) => s.status === 'failed' || s.status === 'expired').length
      const versions = versionStats(agent, runs)
      return {
        agent,
        runs: runs.length,
        active: runs.filter((s) => !TERMINAL.includes(s.status)).length,
        completed,
        failed,
        successRate: rate(completed, failed),
        lastRunAt: runs.reduce<string | null>((m, s) => (m === null || ts(s.created_at) > ts(m) ? s.created_at : m), null),
        versions,
        reach: reachOf(agent),
        regression: regressionOf(versions),
      }
    })
    .sort((a, b) => ts(b.lastRunAt ?? b.agent.created_at) - ts(a.lastRunAt ?? a.agent.created_at))
}

export const REACH_LABEL: Record<ReachTier, string> = {
  sealed: 'Sealed',
  scoped: 'Scoped',
  wide: 'Wide reach',
}

/** One line saying what the agent can touch. */
export function reachSummary(r: Reach): string {
  const parts = [
    r.hosts === 0 ? 'no outside hosts' : `${r.hosts} host${r.hosts === 1 ? '' : 's'}`,
    r.credentials === 0 ? 'no secrets' : `${r.credentials} secret${r.credentials === 1 ? '' : 's'}`,
  ]
  if (r.privateNetworks) parts.push('private networks')
  return parts.join(' · ')
}

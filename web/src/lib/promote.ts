// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { EvalRun } from '../api/agentGateway'
import { EVAL_REGRESSION_POINTS, passRate } from './evals'

/** What the evals say about making a version live. Advice only: an admin can still go ahead. */
export type PromoteVerdict =
  | { kind: 'ok'; rate: number; liveRate: number | null }
  | { kind: 'regression'; rate: number; liveRate: number; drop: number }
  | { kind: 'unchecked'; reason: string }

/** The pass rate of the newest finished eval run per version of one agent. */
export function latestRatePerVersion(runs: EvalRun[], agent: string): Map<string, number> {
  const out = new Map<string, number>()
  const newest = [...runs]
    .filter((r) => r.agent === agent && r.status === 'done')
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
  for (const run of newest) {
    if (out.has(run.agent_version)) continue
    const rate = passRate(run)
    if (rate !== null) out.set(run.agent_version, rate)
  }
  return out
}

/** Compare the version about to go live with the one that is live now, using their latest evals. */
export function promoteVerdict(rates: Map<string, number>, live: string, target: string): PromoteVerdict {
  const rate = rates.get(target)
  if (rate === undefined) return { kind: 'unchecked', reason: 'No eval has run on this version.' }
  const liveRate = rates.get(live) ?? null
  if (liveRate !== null && liveRate - rate >= EVAL_REGRESSION_POINTS) {
    return { kind: 'regression', rate, liveRate, drop: liveRate - rate }
  }
  return { kind: 'ok', rate, liveRate }
}

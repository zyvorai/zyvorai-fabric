// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { Goal } from '../api/agentGateway'

export type GoalPhase = 'needs-plan' | 'plan-review' | 'running' | 'done' | 'stopped'

/** Where a goal is, in one word, from its status and plan. Unknown statuses read as running so they are never hidden. */
export function goalPhase(g: Pick<Goal, 'status' | 'plan'>): GoalPhase {
  const s = g.status.toLowerCase()
  if (['done', 'completed', 'complete'].includes(s)) return 'done'
  if (['cancelled', 'canceled', 'failed', 'paused', 'rejected', 'stopped'].includes(s)) return 'stopped'
  if (['proposed', 'plan_proposed', 'awaiting_plan', 'planned'].includes(s)) return g.plan.length ? 'plan-review' : 'needs-plan'
  if (['open', 'new', 'created'].includes(s) && g.plan.length === 0) return 'needs-plan'
  return 'running'
}

/** Finished steps out of all steps, as "2 of 5", or an empty string when there is no plan. */
export function stepProgress(plan: Goal['plan']): string {
  if (plan.length === 0) return ''
  const done = plan.filter((s) => ['done', 'completed', 'complete'].includes((s.status ?? '').toLowerCase())).length
  return `${done} of ${plan.length}`
}

export const PHASE_LABEL: Record<GoalPhase, string> = {
  'needs-plan': 'Needs a plan',
  'plan-review': 'Plan to review',
  running: 'In progress',
  done: 'Done',
  stopped: 'Stopped',
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { EvalCase, EvalCheck, EvalRun } from '../api/agentGateway'

/** Percentage points a run may trail the previous version's run by before it is called a regression. */
export const EVAL_REGRESSION_POINTS = 10

export function passRate(run: EvalRun): number | null {
  if (run.total === 0 || run.results.length === 0) return null
  return Math.round((run.results.filter((r) => r.passed).length / run.results.length) * 100)
}

export interface EvalSummary {
  latest: EvalRun | null
  /** The newest finished run against a different agent version than `latest`. */
  baseline: EvalRun | null
  rate: number | null
  /** Points lost against the baseline, when that is a regression. */
  regression: number | null
  /** Cases that passed on the baseline and fail now. */
  newlyFailing: string[]
}

/** Summarise one eval's runs (any order): its latest run and how it compares with the previous version. */
export function summarizeEval(runs: EvalRun[]): EvalSummary {
  const byNewest = [...runs].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
  const latest = byNewest[0] ?? null
  if (!latest) return { latest: null, baseline: null, rate: null, regression: null, newlyFailing: [] }
  const rate = passRate(latest)
  const baseline = byNewest.find((r) => r.status === 'done' && r.agent_version !== latest.agent_version) ?? null
  const baseRate = baseline ? passRate(baseline) : null
  const drop = rate !== null && baseRate !== null ? baseRate - rate : 0
  const passedBefore = new Set(baseline?.results.filter((r) => r.passed).map((r) => r.name) ?? [])
  const newlyFailing = latest.results.filter((r) => !r.passed && passedBefore.has(r.name)).map((r) => r.name)
  return {
    latest,
    baseline,
    rate,
    regression: latest.status === 'done' && drop >= EVAL_REGRESSION_POINTS ? drop : null,
    newlyFailing,
  }
}

export function checkLabel(c: EvalCheck): string {
  switch (c.kind) {
    case 'completed':
      return 'Run completes'
    case 'contains':
      return `Result contains “${c.text}”`
    case 'not_contains':
      return `Result does not contain “${c.text}”`
    case 'matches':
      return `Result matches /${c.pattern}/`
    case 'json_equals':
      return `${c.pointer || '(whole result)'} equals ${JSON.stringify(c.value)}`
    case 'max_cost':
      return `Costs at most ${c.usd}`
  }
}

export const CASES_TEMPLATE = JSON.stringify(
  [
    {
      name: 'Handles a normal request',
      input: { task: 'Summarise the attached report in one line' },
      checks: [{ kind: 'completed' }, { kind: 'not_contains', text: 'error' }, { kind: 'max_cost', usd: 0.5 }],
    },
  ],
  null,
  2,
)

const KINDS = ['completed', 'contains', 'not_contains', 'matches', 'json_equals', 'max_cost']

/** Parse the cases a person typed, with a message that says which case is wrong. */
export function parseCases(text: string): { cases: EvalCase[] } | { error: string } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { error: 'This is not valid JSON.' }
  }
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'Give a list with at least one case.' }
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i] as Partial<EvalCase> | null
    const at = `Case ${i + 1}`
    if (!c || typeof c !== 'object' || typeof c.name !== 'string' || !c.name.trim()) return { error: `${at} needs a name.` }
    if (!Array.isArray(c.checks) || c.checks.length === 0) return { error: `${at} needs at least one check.` }
    for (const k of c.checks as Array<{ kind?: unknown }>) {
      if (!k || typeof k.kind !== 'string' || !KINDS.includes(k.kind)) {
        return { error: `${at} has a check with an unknown kind. Use one of: ${KINDS.join(', ')}.` }
      }
    }
  }
  return { cases: raw as EvalCase[] }
}

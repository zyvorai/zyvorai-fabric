// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { ShadowRun, ShadowVerdict } from '../api/agentGateway'

export const VERDICT_LABEL: Record<ShadowVerdict, string> = {
  same: 'Same answer',
  changed: 'Answer changed',
  regressed: 'No longer finishes',
  improved: 'Now finishes',
  unchanged: 'Neither finishes',
  error: 'Could not replay',
}

export function counts(run: ShadowRun): Record<ShadowVerdict, number> {
  const out: Record<ShadowVerdict, number> = { same: 0, changed: 0, regressed: 0, improved: 0, unchanged: 0, error: 0 }
  for (const item of run.items) out[item.verdict] += 1
  return out
}

/** One sentence for the top of the result: what to look at first. */
export function headline(run: ShadowRun): string {
  const c = counts(run)
  const done = run.items.length
  if (run.status === 'running') return `Replaying: ${done} of ${run.total} done`
  if (done === 0) return 'Nothing was replayed.'
  const bad = c.regressed + c.error
  if (bad > 0) return `${bad} of ${done} replays did not finish or could not run. Look at those before making this version live.`
  if (c.changed > 0) return `Every replay finished. ${c.changed} of ${done} answers changed.`
  return `Every replay finished with the same answer (${done} of ${done}).`
}

/** "2.3x" for a cost ratio, or "–" when the old run had no cost. */
export function costLabel(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '–'
  return `${ratio.toFixed(1)}x`
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { Trace, TraceStep, TraceTotals } from './runTrace'

export type DiffKind = 'same' | 'only-a' | 'only-b'

export interface DiffRow {
  kind: DiffKind
  a?: TraceStep
  b?: TraceStep
}

/** What identifies a step across two runs: the action and what it touched, not when it ran. */
export const stepKey = (s: TraceStep): string => `${s.action}\u0000${s.subject ?? s.host ?? s.model ?? ''}`

/**
 * Line the two runs up step by step (longest common subsequence on `stepKey`). Steps in both runs come out as
 * one "same" row, the rest as "only-a" or "only-b", in the order they happened.
 */
export function diffSteps(a: TraceStep[], b: TraceStep[]): DiffRow[] {
  const n = a.length
  const m = b.length
  const len: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      len[i][j] = stepKey(a[i]) === stepKey(b[j]) ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
    }
  }
  const out: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (stepKey(a[i]) === stepKey(b[j])) {
      out.push({ kind: 'same', a: a[i], b: b[j] })
      i++
      j++
    } else if (len[i + 1][j] >= len[i][j + 1]) {
      out.push({ kind: 'only-a', a: a[i++] })
    } else {
      out.push({ kind: 'only-b', b: b[j++] })
    }
  }
  while (i < n) out.push({ kind: 'only-a', a: a[i++] })
  while (j < m) out.push({ kind: 'only-b', b: b[j++] })
  return out
}

export interface TotalsRow {
  label: string
  a: number
  b: number
  /** b minus a; for every row here, lower is better. */
  delta: number
}

/** The numbers worth comparing side by side. */
export function compareTotals(a: Trace, b: Trace, costA?: number, costB?: number): TotalsRow[] {
  const pick = (label: string, f: (t: TraceTotals) => number): TotalsRow => ({
    label,
    a: f(a.totals),
    b: f(b.totals),
    delta: f(b.totals) - f(a.totals),
  })
  const rows = [
    pick('Steps', (t) => t.steps),
    pick('Model calls', (t) => t.modelCalls),
    pick('Tokens', (t) => t.tokens),
    pick('Failed steps', (t) => t.failed),
    pick('Denied steps', (t) => t.denied),
    pick('Seconds', (t) => Math.round(t.spanMs / 100) / 10),
  ]
  if (costA !== undefined && costB !== undefined) {
    rows.push({ label: 'Cost (USD)', a: costA, b: costB, delta: Math.round((costB - costA) * 10000) / 10000 })
  }
  return rows
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

export const MAX_DAYS = 366

/** The period a date input pair means: from the start of `from` to the end of `to` (local time). */
export function evidencePeriod(from: string, to: string): { from: string; to: string } | { error: string } {
  const a = new Date(`${from}T00:00:00`)
  const b = new Date(`${to}T00:00:00`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return { error: 'Choose both dates.' }
  b.setDate(b.getDate() + 1)
  if (a >= b) return { error: 'The start date must be on or before the end date.' }
  if (b.getTime() - a.getTime() > MAX_DAYS * 86400000) return { error: `A pack covers at most ${MAX_DAYS} days.` }
  return { from: a.toISOString(), to: b.toISOString() }
}

export function evidenceFileName(from: string, to: string): string {
  return `sentra-evidence-${from}-to-${to}.json`
}

/** `YYYY-MM-DD` for a date, in local time. */
export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

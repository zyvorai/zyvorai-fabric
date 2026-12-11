// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { ReactNode } from 'react'

export type PillTone = 'ok' | 'bad' | 'idle' | 'live'

/** A small status label. The colour never carries the meaning alone: always pass the word. */
export function Pill({ tone = 'idle', children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={`sn-pill sn-pill-${tone}`}>{children}</span>
}

/** Pill tone for a session or approval status word. */
export function toneOfStatus(status: string): PillTone {
  const s = status.toLowerCase()
  if (['completed', 'approved', 'performed', 'success', 'passed', 'done'].includes(s)) return 'ok'
  if (['failed', 'denied', 'error', 'expired'].includes(s)) return 'bad'
  if (['running', 'live', 'active', 'planned'].includes(s)) return 'live'
  return 'idle'
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { TriggerItem } from '../api/agents'
import type { MemoryEntry, Schedule } from '../api/agentGateway'

export type TriggerKind = 'schedule' | 'webhook' | 'folder'

export interface UnifiedTrigger {
  key: string
  kind: TriggerKind
  agent: string
  /** What starts it, in words. */
  when: string
  enabled: boolean
  runs: number | null
  lastRunAt: string | null
  /** Shown in red when the last attempt failed. */
  error: string | null
  nextRunAt: string | null
  /** Where to delete it: schedules and triggers live behind different APIs. */
  source: 'schedule' | 'trigger'
  id: string
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const two = (n: string) => n.padStart(2, '0')

/** Plain words for the common cron shapes; anything else is shown as written. */
export function describeCron(cron: string): string {
  const f = cron.trim().split(/\s+/)
  if (f.length !== 5) return cron
  const [min, hour, dom, mon, dow] = f
  const num = (s: string) => /^\d+$/.test(s)
  if (min.startsWith('*/') && num(min.slice(2)) && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    const n = Number(min.slice(2))
    return n === 1 ? 'Every minute' : `Every ${n} minutes`
  }
  if (num(min) && hour === '*' && dom === '*' && mon === '*' && dow === '*') return `Hourly at :${two(min)}`
  if (num(min) && num(hour) && dom === '*' && mon === '*') {
    const at = `${two(hour)}:${two(min)}`
    if (dow === '*') return `Daily at ${at}`
    if (num(dow) && Number(dow) <= 7) return `${DAYS[Number(dow) % 7]}s at ${at}`
    if (dow === '1-5') return `Weekdays at ${at}`
  }
  return cron
}

function everySeconds(s: number): string {
  if (s % 3600 === 0) return `every ${s / 3600} h`
  if (s % 60 === 0) return `every ${s / 60} min`
  return `every ${s} s`
}

/** Schedules and use-case triggers as one list, those with a problem first, then by next or latest activity. */
export function unifyTriggers(schedules: Schedule[], triggers: TriggerItem[]): UnifiedTrigger[] {
  const out: UnifiedTrigger[] = [
    ...schedules.map<UnifiedTrigger>((s) => ({
      key: `s:${s.id}`,
      kind: 'schedule',
      agent: s.agent,
      when: describeCron(s.cron),
      enabled: s.enabled !== false,
      runs: null,
      lastRunAt: null,
      error: null,
      nextRunAt: s.next_run_at ?? null,
      source: 'schedule',
      id: s.id,
    })),
    ...triggers.map<UnifiedTrigger>((t) => ({
      key: `t:${t.id}`,
      kind: t.kind === 'webhook' ? 'webhook' : 'folder',
      agent: t.use_case,
      when:
        t.kind === 'webhook'
          ? t.cron
            ? describeCron(t.cron)
            : 'When called'
          : `New files in ${t.dir ?? 'a folder'}${t.interval_seconds ? `, checked ${everySeconds(t.interval_seconds)}` : ''}`,
      enabled: t.enabled,
      runs: t.runs,
      lastRunAt: t.last_run_at ?? null,
      error: t.last_error ?? null,
      nextRunAt: null,
      source: 'trigger',
      id: t.id,
    })),
  ]
  const when = (x: UnifiedTrigger) => Date.parse(x.nextRunAt ?? x.lastRunAt ?? '') || 0
  return out.sort((a, b) => Number(!!b.error) - Number(!!a.error) || Number(b.enabled) - Number(a.enabled) || when(b) - when(a))
}

export interface MemorySplit {
  proposed: MemoryEntry[]
  kept: MemoryEntry[]
}

const isProposed = (e: MemoryEntry) => ['proposed', 'pending'].includes((e.status ?? '').toLowerCase())
const isKept = (e: MemoryEntry) => !isProposed(e) && !['rejected', 'deleted'].includes((e.status ?? '').toLowerCase())

/** What the agent suggests remembering, apart from what is already kept. Rejected entries are hidden. */
export function splitMemory(items: MemoryEntry[], proposals: MemoryEntry[] = []): MemorySplit {
  const all = new Map(items.map(item => [item.id, item]))
  for (const entry of proposals) {
    if (!all.has(entry.id)) all.set(entry.id, { ...entry, status: entry.status ?? 'proposed' })
  }
  const entries = [...all.values()]
  const byNewest = (a: MemoryEntry, b: MemoryEntry) => (Date.parse(b.created_at ?? '') || 0) - (Date.parse(a.created_at ?? '') || 0)
  return {
    proposed: entries.filter(isProposed).sort(byNewest),
    kept: entries.filter(isKept).sort(byNewest),
  }
}

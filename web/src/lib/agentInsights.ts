// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import type { SessionView } from '../api/agents'
import { TERMINAL } from './agentOverview'

export const DAY = 86400000
export const failureHints = {
  Expired: 'Check the session lifetime and time spent waiting for approval.',
  Budget: 'Check call limits and spend in Usage and budgets.',
  Access: 'Review denied actions and credential grants in the audit journal.',
  Timeout: 'Check endpoint latency and the last successful step.',
  Capacity: 'Inspect worker availability, the warm pool and concurrency limits.',
  Runtime: 'Inspect the final session events and guest logs.',
}

export type Failure = keyof typeof failureHints

export function classify(s: SessionView): Failure | null {
  if (s.status === 'expired') return 'Expired'
  if (s.status !== 'failed') return null
  const message = s.error ?? ''
  if (/budget|quota|spend limit/i.test(message)) return 'Budget'
  if (/denied|forbidden|unauthori[sz]ed|credential|permission/i.test(message)) return 'Access'
  if (/timeout|timed out|deadline/i.test(message)) return 'Timeout'
  if (/capacity|warm pool|concurren|out of memory|no worker/i.test(message)) return 'Capacity'
  return 'Runtime'
}

function elapsed(s: SessionView) {
  const ms = Date.parse(s.updated_at) - Date.parse(s.created_at)
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}

export function summarize(rows: SessionView[]) {
  const success = rows.filter(s => s.status === 'completed')
  const failed = rows.filter(s => classify(s)).length
  const cancelled = rows.filter(s => s.status === 'cancelled').length
  const active = rows.filter(s => !TERMINAL.includes(s.status)).length
  const durations = success.map(elapsed).filter((n): n is number => n !== null).sort((a,b) => a-b)
  const percentile = (p: number) => durations[Math.ceil(durations.length * p) - 1] ?? null
  const total = success.length + failed
  return {
    runs: rows.length, completed: success.length, failed, cancelled, active,
    successRate: total ? success.length / total : null,
    samples: durations.length, p50: percentile(.5), p95: percentile(.95),
  }
}

export function analyze(sessions: SessionView[], agent: string, days: number, now: number) {
  const start = now - days * DAY
  const current: SessionView[] = [], previous: SessionView[] = []
  const count = days === 1 ? 24 : days
  const width = days * DAY / count
  const bins = Array.from({ length: count }, (_, i) => ({
    start: start + width * i, completed: 0, failed: 0, other: 0,
  }))
  let invalid = 0
  for (const session of sessions) {
    if (agent && session.agent !== agent) continue
    const t = Date.parse(session.created_at)
    if (!Number.isFinite(t) || t > now) { invalid++; continue }
    if (t < start - days * DAY) continue
    if (t < start) { previous.push(session); continue }
    current.push(session)
    const bin = bins[Math.min(count - 1, Math.floor((t - start) / width))]
    if (session.status === 'completed') bin.completed++
    else if (classify(session)) bin.failed++
    else bin.other++
  }
  const groups = new Map<string, SessionView[]>()
  const incidents = new Map<Failure, SessionView[]>()
  for (const s of current.sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const key = JSON.stringify([s.agent, s.agent_version])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(s)
    const category = classify(s)
    if (category) {
      if (!incidents.has(category)) incidents.set(category, [])
      incidents.get(category)!.push(s)
    }
  }
  const versions = [...groups.values()].map(rows => ({
    agent: rows[0].agent, version: rows[0].agent_version, recentId: rows[0].id, ...summarize(rows),
  })).sort((a,b) => b.runs - a.runs)
  const failures = [...incidents].map(([category, rows]) => ({
    category, count: rows.length, latestId: rows[0].id, agent: rows[0].agent, at: rows[0].created_at,
  })).sort((a,b) => b.count - a.count)
  return { start, now, days, agent, invalid, current: summarize(current), previous: summarize(previous), bins, versions, failures }
}

// The model journal counts failed calls separately from unpriced successful calls.
// A missing price or missing coverage counter is never a zero-cost sample.
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export function endpoints(raw: Record<string, unknown>) {
  if (!Array.isArray(raw.items)) throw new Error('Missing model usage rows')
  return raw.items.map((r: Record<string, unknown>) => {
    if (!r || typeof r.host !== 'string' || typeof r.model !== 'string' ||
        !valid(r.calls) || !valid(r.failed) || r.failed > r.calls) throw new Error('Invalid model usage row')
    const success = r.calls - r.failed
    const cost = typeof r.cost === 'number' && Number.isFinite(r.cost) && r.cost >= 0 ? r.cost : null
    const priced = cost !== null && valid(r.calls_unpriced) && r.calls_unpriced <= success
      ? success - r.calls_unpriced : 0
    return {
      host: r.host, model: r.model, calls: r.calls, failed: r.failed, success, priced,
      latency: valid(r.avg_latency_ms) ? r.avg_latency_ms : null,
      cost: priced ? cost : null,
      average: priced && cost !== null ? cost / priced : null,
    }
  })
}

export function forecast(rows: ReturnType<typeof endpoints>, daily: number, days: number) {
  if (!Number.isSafeInteger(daily) || daily < 1 || daily > 100000000 ||
      !Number.isSafeInteger(days) || days < 1 || days > 365) return null
  const priced = rows.reduce((n,r) => n + r.priced, 0)
  const success = rows.reduce((n,r) => n + r.success, 0)
  if (!priced || priced !== success) return null
  const total = rows.reduce((n,r) => n + (r.cost ?? 0), 0)
  const estimate = total / priced * daily * days
  return Number.isFinite(estimate) ? estimate : null
}

export function duration(ms: number | null) {
  if (ms === null) return '—'
  if (ms < 1000) return ms + ' ms'
  if (ms < 60000) return (ms / 1000).toFixed(1) + ' s'
  if (ms < 3600000) return (ms / 60000).toFixed(1) + ' min'
  return (ms / 3600000).toFixed(1) + ' h'
}

export function exportSummary(report: ReturnType<typeof analyze>) {
  const { current, previous, bins, agent, start, now, invalid } = report
  return JSON.stringify({
    agent: agent || null, start, now, invalid, current, previous, bins,
    versions: report.versions.map(({ recentId: _id, ...rest }) => rest),
    failures: report.failures.map(({ category, count }) => ({ category, count })),
  }, null, 2)
}

// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { expect, it } from 'vitest'
import type { SessionView } from '../api/agents'
import { analyze, classify, DAY, duration, endpoints, exportSummary, forecast, summarize } from './agentInsights'

const now = Date.UTC(2026, 0, 15)
function session(age: number, fields: Partial<SessionView> = {}): SessionView {
  return {
    id: 'private-session', agent: 'review', agent_version: 'v1', status: 'completed',
    sandbox_id: 'private-sandbox', last_event_seq: 1, input: 'private-input', user_id: 'private-user',
    created_at: new Date(now - age).toISOString(), updated_at: new Date(now - age + 100).toISOString(),
    ...fields,
  }
}

it('partitions adjacent windows exactly once, including the current instant', () => {
  const report = analyze([0, DAY, DAY + 1, DAY * 2, DAY * 2 + 1, -1].map(age => session(age)), '', 1, now)
  expect(report.current.runs).toBe(2)
  expect(report.previous.runs).toBe(2)
  expect(report.invalid).toBe(1)
  expect(report.bins).toHaveLength(24)
  expect(report.bins[0].completed).toBe(1)
  expect(report.bins[23].completed).toBe(1)
})

it('omits invalid times and filters before grouping versions', () => {
  const rows = [
    session(2), session(1, { agent_version: 'v2' }), session(3, { agent: 'test' }),
    session(4, { created_at: 'bad' }), session(5, { agent: 'test', created_at: 'bad' }),
  ]
  const report = analyze(rows, 'review', 7, now)
  expect(report.invalid).toBe(1)
  expect(report.versions.map(row => row.version)).toEqual(['v2', 'v1'])
  expect(report.bins).toHaveLength(7)
  expect(analyze(rows, '', 30, now).versions).toHaveLength(3)
})

it('counts expired as failed and excludes active and cancelled from success', () => {
  const rows = ['running', 'cancelled', 'hibernated', 'failed', 'expired', 'completed'].map(status => session(500, { status }))
  expect(summarize(rows)).toMatchObject({ active: 2, failed: 2, cancelled: 1, successRate: 1/3, samples: 1 })
  expect(summarize(rows.slice(0, 3)).successRate).toBeNull()
  const report = analyze(rows, '', 1, now)
  expect(report.bins.at(-1)).toMatchObject({ other: 3, failed: 2, completed: 1 })
})

it('uses nearest rank on completed sessions and ignores reversed timestamps', () => {
  const rows = Array.from({ length: 20 }, (_, i) => session(i + 1, { updated_at: new Date(now).toISOString() }))
  rows.push(session(0, { updated_at: new Date(now - 1).toISOString() }))
  rows.push(session(5, { updated_at: 'bad' }))
  expect(summarize(rows)).toMatchObject({ samples: 20, p50: 10, p95: 19 })
  expect(duration(null)).toBe('—')
  expect(duration(0)).toBe('0 ms')
  expect(duration(60000)).toBe('1.0 min')
})

it.each([
  ['model budget reached', 'Budget'], ['permission denied', 'Access'],
  ['deadline exceeded', 'Timeout'], ['No worker available', 'Capacity'], ['unknown', 'Runtime'],
])('suggests an investigation for %s', (error, category) => {
  expect(classify(session(0, { status: 'failed', error }))).toBe(category)
  expect(classify(session(0, { status: 'completed', error }))).toBeNull()
})

it('links to the most recent example but keeps session details out of exports', () => {
  const report = analyze([session(500, { status: 'failed' }),
    session(400, { id: 'private-new', status: 'failed', error: 'private-error' })], '', 1, now)
  expect(report.failures[0]).toMatchObject({ latestId: 'private-new', count: 2 })
  expect(exportSummary(report)).not.toContain('private-')
  expect(JSON.parse(exportSummary(report)).failures).toEqual([{ category: 'Runtime', count: 2 }])
})

const model = { host: 'local', model: 'fast', calls: 12, failed: 2, cost: 5, calls_unpriced: 0, avg_latency_ms: 123 }
it('weights projections by successful priced calls across models', () => {
  const rows = endpoints({ items: [model, { ...model, model: 'other', calls: 32, cost: 3 }] })
  expect(rows[0]).toMatchObject({ average: .5, priced: 10, latency: 123 })
  expect(forecast(rows, 100, 30)).toBeCloseTo(600)
  expect(forecast(rows.slice(0, 1), 100, 30)).toBe(1500)
})

it('distinguishes zero-cost calls from missing or partial pricing', () => {
  for (const change of [{ cost: undefined }, { calls_unpriced: undefined }, { calls_unpriced: 1 },
    { cost: -1 }, { calls_unpriced: 15 }, { calls: 2 }]) {
    expect(forecast(endpoints({ items: [{ ...model, ...change }] }), 1, 1)).toBeNull()
  }
  expect(forecast(endpoints({ items: [{ ...model, cost: 0 }] }), 1, 1)).toBe(0)
  expect(forecast([], 100, 30)).toBeNull()
})

it('rejects malformed counts and invalid planning horizons', () => {
  expect(() => endpoints({})).toThrow()
  expect(() => endpoints({ items: [{ ...model, failed: 13 }] })).toThrow()
  const rows = endpoints({ items: [model] })
  for (const [calls, days] of [[0,30], [100,366], [1.5,10], [NaN,3], [1,0]]) {
    expect(forecast(rows, calls, days)).toBeNull()
  }
})

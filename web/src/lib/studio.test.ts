// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { describe, expect, it, vi } from 'vitest'
import { importPlan, layers, monitor, rename, templates, validate, type Jobs, type Step } from './studio'

const original = templates['Review in parallel']
const plan = { ...original, steps: original.steps.map(s => ({ ...s, agent: 'ops' })) }

function setup(first = plan) {
  let snapshot: Jobs = new Map()
  const start = vi.fn(async (s: Step, _request: string) => ({ id: s.id, status: 'running' }))
  const read = vi.fn(async (_id: string) => ({ status: 'completed' }))
  const run = monitor(first, 'abc', { start, read }, jobs => { snapshot = jobs })
  return { start, read, run, status: (id: string) => snapshot.get(id)?.status }
}

describe('Studio plans', () => {
  it('updates every reference without mutating the template', () => {
    const next = rename(plan, 'tests', 'smoke')
    expect(next.steps[2].needs).toEqual(['review', 'smoke'])
    expect(plan.steps[2].needs).toEqual(['review', 'tests'])
    expect(layers(next.steps).map(row => row.length)).toEqual([2, 1])
    expect(importPlan(JSON.stringify(next))).toEqual(next)
  })
  it('blocks invalid plans before launch', () => {
    expect(validate(plan, ['other'])).toBeTruthy()
    expect(validate(plan, ['ops'])).toBe('')
    for (const invalid of [
      { ...plan, concurrency: 0 }, { ...plan, concurrency: 9 }, { ...plan, steps: [] },
      { ...plan, agentLimits: { ops: 1 } }, rename(plan, 'review', 'tests'),
      ...[{ needs: ['checklist'] }, { needs: ['absent'] }, { input: {} }, { input: ' ' },
        { id: '../x' }, { collect: ['tests'] }, { user_id: 'root' }]
        .map(change => ({ ...plan, steps: [{ ...plan.steps[0], ...change }, ...plan.steps.slice(1)] })),
    ]) expect(() => importPlan(JSON.stringify(invalid))).toThrow()
  })
})

describe('Studio monitoring', () => {
  it('waits for both prerequisites and starts each session only once', async () => {
    const { run, start, read } = setup()
    await run.tick()
    expect(start).toHaveBeenCalledTimes(2)
    read.mockResolvedValueOnce({ status: 'running' })
    await run.tick()
    expect(start).toHaveBeenCalledTimes(2)
    await run.tick()
    expect(start).toHaveBeenCalledTimes(3)
    expect(run.done()).toBe(false)
    await run.tick()
    expect(run.done()).toBe(true)
  })
  it('limits admission and freezes scheduling on stale status', async () => {
    const { run, start, read } = setup({ ...plan, concurrency: 1 })
    await run.tick()
    expect(start).toHaveBeenCalledTimes(1)
    read.mockRejectedValueOnce(new Error('offline'))
    await run.tick()
    expect(start).toHaveBeenCalledTimes(1)
    await run.tick()
    expect(start).toHaveBeenCalledTimes(2)
  })
  it.each(['failed', 'cancelled', 'expired'])('skips dependents on %s', async status => {
    const app = setup()
    await app.run.tick()
    app.read.mockResolvedValueOnce({ status })
    await app.run.tick()
    expect(app.status('checklist')).toBe('skipped')
    expect(app.status('tests')).toBe('completed')
    expect(app.run.done()).toBe(true)
  })
  it('requires explicit resume with the same request ID after a lost response', async () => {
    const { run, start, status } = setup()
    start.mockRejectedValueOnce(new Error('timeout'))
    await run.tick()
    await run.tick()
    expect(status('review')).toBe('uncertain')
    expect(start).toHaveBeenCalledTimes(1)
    run.resume()
    await run.tick()
    expect(start.mock.calls[0][1]).toBe('studio:abc:review')
    expect(start.mock.calls[1][1]).toBe(start.mock.calls[0][1])
  })
  it('prevents overlapping ticks and stops launching when detached mid-request', async () => {
    const { run, start } = setup()
    start.mockImplementationOnce(async s => { run.pause(); return { id: s.id, status: "running" } })
    const pending = run.tick()
    await run.tick()
    await pending
    expect(start.mock.calls.filter(([step]) => step.id === 'review')).toHaveLength(1)
    expect(start).toHaveBeenCalledTimes(1)
  })
})

// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export interface Step {
  id: string
  agent: string
  needs: string[]
  input: string
}

export interface Plan {
  steps: Step[]
  concurrency: number
}

export const templates: Record<string, Plan> = {
  'Review in parallel': {
    concurrency: 2,
    steps: [
      { id: 'review', agent: '', needs: [], input: 'Review the proposed change for correctness.' },
      { id: 'tests', agent: '', needs: [], input: 'Run the regression suite and fail on errors.' },
      { id: 'checklist', agent: '', needs: ['review', 'tests'], input: 'Prepare the release checklist.' },
    ],
  },
  'Deployment checks': {
    concurrency: 1,
    steps: [
      { id: 'health', agent: '', needs: [], input: 'Check service health. Fail if unhealthy.' },
      { id: 'smoke', agent: '', needs: ['health'], input: 'Run read-only smoke tests.' },
    ],
  },
  'Single task': { concurrency: 1, steps: [{ id: 'task', agent: '', needs: [], input: '' }] },
}

export function layers(steps: Step[]): Step[][] {
  const seen = new Set<string>()
  const rows: Step[][] = []
  while (seen.size < steps.length) {
    const ready = steps.filter(s => !seen.has(s.id) && s.needs.every(id => seen.has(id)))
    if (!ready.length) return []
    rows.push(ready)
    ready.forEach(s => seen.add(s.id))
  }
  return rows
}

export function validate(plan: Plan, agents?: string[]): string {
  if (!Number.isInteger(plan.concurrency) || plan.concurrency < 1 || plan.concurrency > 8) return 'Choose 1–8 parallel sessions.'
  if (!plan.steps.length || plan.steps.length > 24) return 'Choose 1–24 steps.'
  const ids = new Set<string>()
  for (const step of plan.steps) {
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(step.id) || ids.has(step.id)) return 'Use unique step IDs with 1–32 letters, numbers, underscores or hyphens.'
    ids.add(step.id)
    if (!step.agent.trim() || (agents && !agents.includes(step.agent))) return 'Select a deployed agent for ' + step.id + '.'
    if (!step.input.trim()) return 'Enter a task for ' + step.id + '.'
    if (new Set(step.needs).size !== step.needs.length) return 'Remove repeated dependencies.'
  }
  return layers(plan.steps).length ? '' : 'Check for missing dependencies or cycles.'
}

// Refuse unsupported SDK options instead of dropping limits or data mappings.
export function importPlan(text: string): Plan {
  const raw = JSON.parse(text)
  if (!raw || Object.keys(raw).some(k => !['steps', 'concurrency'].includes(k)) ||
      !Array.isArray(raw.steps) || !raw.steps.every((s: Step) => s &&
        Object.keys(s).every(k => ['id', 'agent', 'needs', 'input'].includes(k)) &&
        typeof s.id === 'string' && typeof s.agent === 'string' && typeof s.input === 'string' &&
        Array.isArray(s.needs) && s.needs.every(k => typeof k === 'string'))) {
    throw new Error('Use a Studio plan with text inputs, needs and concurrency.')
  }
  const error = validate(raw)
  if (error) throw new Error(error)
  return raw
}

export function rename(plan: Plan, from: string, to: string): Plan {
  return { ...plan, steps: plan.steps.map(s => ({
    ...s, id: s.id === from ? to : s.id, needs: s.needs.map(id => id === from ? to : id),
  })) }
}

export interface Job {
  status: string
  session?: string
  error?: string
}

export type Jobs = Map<string, Job>
export const failed = (status: string) => ['cancelled', 'failed', 'expired', 'skipped'].includes(status)
export const finished = (status: string) => failed(status) || status === 'completed'

interface Runtime {
  start: (step: Step, request: string) => Promise<{ id: string; status: string }>
  read: (id: string) => Promise<{ status: string }>
}

// The monitor owns one immutable plan. A single awaited cycle prevents
// overlapping polls and duplicates when a slow request spans several ticks.
export function monitor(plan: Plan, runId: string, api: Runtime, notify: (jobs: Jobs) => void) {
  const jobs: Jobs = new Map(plan.steps.map(s => [s.id, { status: 'queued' }]))
  let halted = false
  let polling = false
  function update(id: string, job: Job) {
    jobs.set(id, job)
    notify(new Map(jobs))
  }
  async function tick() {
    if (polling || halted) return
    polling = true
    try {
      await Promise.all([...jobs].map(async ([id, job]) => {
        if (!job.session || finished(job.status)) return
        try {
          const result = await api.read(job.session)
          update(id, { session: job.session, status: result.status })
        } catch {
          update(id, { ...job, error: 'Status unavailable. Retrying…' })
        }
      }))
      if ([...jobs.values()].some(job => job.error && job.session)) return
      let slots = plan.concurrency - [...jobs.values()].filter(j => j.session && !finished(j.status)).length
      for (const step of layers(plan.steps).flat()) {
        if (halted) return
        const state = jobs.get(step.id)!.status
        if (state !== 'queued' && state !== 'uncertain') continue
        const parents = step.needs.map(id => jobs.get(id)!.status)
        if (parents.some(failed)) {
          update(step.id, { status: 'skipped' })
          continue
        }
        if (!slots || !parents.every(s => s === 'completed')) continue
        update(step.id, { status: 'starting' })
        try {
          const session = await api.start(step, 'studio:' + runId + ':' + step.id)
          update(step.id, { session: session.id, status: session.status })
          if (!finished(session.status)) slots--
        } catch {
          halted = true
          update(step.id, { status: 'uncertain', error: 'Launch unconfirmed. Check Runs before retrying.' })
          return
        }
      }
    } finally {
      polling = false
    }
  }
  return {
    tick,
    pause: () => { halted = true },
    resume: () => { halted = false },
    done: () => [...jobs.values()].every(j => finished(j.status)),
  }
}

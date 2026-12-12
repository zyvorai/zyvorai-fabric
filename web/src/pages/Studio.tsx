// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Download, Plus, Play, Upload } from 'lucide-react'
import { createSession, getSession, listAgents } from '../api/agents'
import { useAuth } from '../contexts/AuthContext'
import { failed, finished, importPlan, layers, monitor, rename, templates, validate, type Jobs, type Plan, type Step } from '../lib/studio'
import '../styles/studio.css'

function Graph({ plan, jobs, selected, select }: {
  plan: Plan; jobs: Jobs; selected: string; select: (id: string) => void
}) {
  const columns = layers(plan.steps)
  const rows = Math.max(...columns.map(c => c.length))
  const positions = new Map<string, { x: number; y: number }>()
  columns.forEach((column, i) => column.forEach((step, j) => {
    positions.set(step.id, { x: 16 + i * 236, y: 16 + (j + (rows - column.length) / 2) * 100 })
  }))
  return <div className="studio-canvas" role="region" aria-label="Workflow dependencies" tabIndex={0}>
    <div style={{ width: columns.length * 236, height: rows * 100 + 12, position: 'relative', margin: 'auto' }}>
      <svg width="100%" height="100%" aria-hidden="true">
        <defs><marker id="studio-tip" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
          <path d="M0,0 L6,3 L0,6 Z" fill="currentColor" />
        </marker></defs>
        {plan.steps.flatMap(step => step.needs.map(parent => {
          const a = positions.get(parent)!
          const b = positions.get(step.id)!
          const x = a.x + 176, y = a.y + 38, end = b.y + 38
          return <path key={JSON.stringify([parent, step.id])} fill="none" stroke="currentColor" strokeWidth="1.6"
            markerEnd="url(#studio-tip)" d={`M${x} ${y} C${x + 28} ${y},${b.x - 28} ${end},${b.x - 3} ${end}`} />
        }))}
      </svg>
      {plan.steps.map(step => {
        const { x, y } = positions.get(step.id)!
        const status = jobs.get(step.id)?.status
        return <button key={step.id} className="studio-node" style={{ left: x, top: y }}
          title={step.id + ' · ' + (step.agent || 'Choose agent')} aria-pressed={selected === step.id}
          onClick={() => select(step.id)}>
          <strong>{step.id}</strong><span>{step.agent || 'Choose agent'}</span>
          <small>{status ?? (step.needs.length ? 'After ' + step.needs.join(', ') : 'Start')}</small>
        </button>
      })}
    </div>
  </div>
}

export default function Studio() {
  const { user } = useAuth()
  const { state } = useLocation()
  const [agents, setAgents] = useState<string[]>([])
  const [plan, setPlan] = useState<Plan>(() => typeof state?.deployment === 'string' && typeof state?.sample === 'string'
    ? { concurrency: 1, steps: [{ id: 'task', agent: state.deployment, input: state.sample, needs: [] }] }
    : templates['Review in parallel'])
  const [selected, select] = useState(plan.steps[0].id)
  const [error, setError] = useState('')
  const [registry, setRegistry] = useState('Loading deployments…')
  const [jobs, setJobs] = useState<Jobs>(new Map())
  const [paused, setPaused] = useState(false)
  const runner = useRef<ReturnType<typeof monitor> | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const running = jobs.size > 0
  const done = running && [...jobs.values()].every(j => finished(j.status))
  const step = plan.steps.find(s => s.id === selected)!
  const problem = validate(plan, agents)
  const blocked = [...jobs.values()].some(j => j.status === 'uncertain')
  const passed = [...jobs.values()].filter(j => j.status === 'completed').length

  useEffect(() => {
    let alive = true
    listAgents().then(({ items }) => {
      if (!alive) return
      setAgents(items.map(item => item.name).sort())
      setRegistry(items.length ? '' : 'Deploy an agent in Registry to start.')
    }).catch(() => { if (alive) setRegistry('Could not load deployments. Refresh to retry.') })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!running || done) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    const timer = window.setInterval(() => { void runner.current?.tick() }, 2500)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('beforeunload', warn)
      runner.current?.pause()
    }
  }, [running, done])

  function replace(next: Plan) {
    if (runner.current) return
    setPlan(next)
    select(next.steps[0].id)
    setError('')
  }

  function edit(change: Partial<Step>) {
    setPlan({ ...plan, steps: plan.steps.map(s => s === step ? { ...s, ...change } : s) })
  }

  function add() {
    let n = plan.steps.length + 1
    while (plan.steps.some(s => s.id === 'step-' + n)) n++
    const id = 'step-' + n
    setPlan({ ...plan, steps: [...plan.steps, { id, agent: '', input: '', needs: [selected] }] })
    select(id)
  }

  function launch() {
    if (problem || runner.current || !window.confirm('Start up to ' + plan.steps.length + ' billable sessions? Keep Studio open to schedule pending work.')) return
    const control = monitor(plan, crypto.randomUUID(), {
      start: (s, request_id) => createSession({
        agent: s.agent, input: s.input, request_id,
        ...(user?.role === 'admin' ? {} : { user_id: user?.id }),
      }),
      read: getSession,
    }, next => { if (runner.current === control) setJobs(next) })
    runner.current = control
    setJobs(new Map(plan.steps.map(s => [s.id, { status: 'queued' }])))
    void control.tick()
  }

  function detach() {
    if (!done && !window.confirm('Stop scheduling? Existing sessions will continue in Runs.')) return
    runner.current?.pause()
    runner.current = null
    setJobs(new Map())
    setPaused(false)
  }

  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }))
    a.download = 'studio-workflow.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return <div className="studio space-y-5">
    <header><h1 className="sn-page-title">Agent Studio</h1>
      <p className="sn-page-sub">Connect deployed agents, set the order of work and watch sessions run.</p>
    </header>
    <div className="studio-bar">
      <select className="sn-input" disabled={running} value="" aria-label="Load template" onChange={e => replace(templates[e.target.value])}>
        <option disabled value="">Load template</option>
        {Object.keys(templates).map(name => <option key={name}>{name}</option>)}
      </select>
      <input hidden ref={picker} type="file" accept=".json" onChange={async e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        try {
          if (file.size > 524288) throw new Error('Choose a plan under 512 KiB.')
          replace(importPlan(await file.text()))
        } catch (err) { setError(err instanceof SyntaxError ? 'Invalid JSON.' : String(err)) }
      }} />
      <button className="zf-btn" disabled={running} onClick={() => picker.current?.click()}><Upload size={16} />Import</button>
      <button className="zf-btn" disabled={!!validate(plan)} onClick={download}><Download size={16} />Export JSON</button>
      <label>Parallel limit <select disabled={running} value={plan.concurrency} onChange={e => setPlan({ ...plan, concurrency: Number(e.target.value) })}>
        {[1,2,3,4,5,6,7,8].map(n => <option key={n}>{n}</option>)}</select></label>
      {!running ? <button className="zf-btn zf-btn-primary" disabled={!!problem} onClick={launch}><Play size={16} />Run workflow</button> :
        <>
          {!done && <button className="zf-btn" onClick={() => {
            if (paused || blocked) {
              runner.current?.resume()
              void runner.current?.tick()
              setPaused(false)
            } else { runner.current?.pause(); setPaused(true) }
          }}>{blocked ? 'Retry launch' : paused ? 'Resume monitor' : 'Pause monitor'}</button>}
          <button className="zf-btn" onClick={detach}>{done ? 'Edit again' : 'Detach'}</button>
        </>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="studio-grid">
      <section className="glass-panel studio-main">
        <div className="studio-bar"><h2>Workflow · {plan.steps.length} steps</h2>
          <button className="zf-btn" disabled={running || plan.steps.length >= 24} onClick={add}><Plus size={16} />Add after selected</button>
        </div>
        <Graph plan={plan} jobs={jobs} selected={selected} select={select} />
        <p className="sn-page-sub">Arrows require successful completion. Each agent receives only its own task text.</p>
        {running && <div aria-live="polite">
          <h2>{done ? 'Finished' : blocked ? 'Action required' : paused ? 'Paused' : 'Monitoring'} · {passed}/{jobs.size} completed</h2>
          {[...jobs].map(([id, job]) => <div key={id} className="studio-row">
            <strong>{id}</strong><span className={failed(job.status) ? 'studio-failed' : ''}>{job.status}</span>
            {job.session && <Link className="auth-link" target="_blank" rel="noopener" to={'/app/runs/' + encodeURIComponent(job.session)}>View run ↗</Link>}
            {job.error && <span>{job.error}</span>}
          </div>)}
        </div>}
      </section>
      <fieldset className="glass-panel studio-editor" disabled={running}>
        <h2>Step settings</h2>
        <label>Step ID<input key={selected} className="sn-input" defaultValue={selected} onBlur={e => {
          const id = e.target.value.trim()
          if (id === selected) return
          if (!/^[a-zA-Z0-9_-]{1,32}$/.test(id) || plan.steps.some(s => s.id === id)) {
            e.target.value = selected
            setError('Use a unique ID of up to 32 letters, digits, underscores or hyphens.')
            return
          }
          setError('')
          setPlan(rename(plan, selected, id))
          select(id)
        }} /></label>
        <label>Deployment<select className="sn-input" value={step.agent} onChange={e => edit({ agent: e.target.value })}>
          <option value="">Choose agent</option>
          {step.agent && !agents.includes(step.agent) && <option disabled value={step.agent}>{step.agent} (unavailable)</option>}
          {agents.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label>Task text<textarea rows={5} className="sn-input" value={step.input} onChange={e => edit({ input: e.target.value })} /></label>
        <strong>Wait for</strong>
        {plan.steps.length === 1 && <span>No other steps</span>}
        {plan.steps.filter(s => s !== step).map(s => {
          const checked = step.needs.includes(s.id)
          const needs = checked ? step.needs.filter(id => id !== s.id) : [...step.needs, s.id]
          const cycle = !layers(plan.steps.map(item => item === step ? { ...item, needs } : item)).length
          return <label key={s.id}><input type="checkbox" checked={checked} disabled={cycle} onChange={() => edit({ needs })} /> {s.id}{cycle && ' (would cycle)'}</label>
        })}
        <button className="zf-btn" disabled={plan.steps.length === 1 || plan.steps.some(s => s.needs.includes(selected))}
          onClick={() => replace({ ...plan, steps: plan.steps.filter(s => s !== step) })}>Remove step</button>
        {plan.steps.some(s => s.needs.includes(selected)) && <small>Unlink dependent steps before removing this one.</small>}
      </fieldset>
    </div>
    <p role="status">{running ? 'Keep this tab open. Leaving stops scheduling and monitoring. Active sessions continue in Runs.' :
      registry || problem || 'Ready to run. Export saves all task text. Keep secrets out of prompts.'}</p>
  </div>
}

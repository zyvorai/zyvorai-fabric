// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, Check, Play, Plus, Trash2, X } from 'lucide-react'
import { listAgents, type AgentRecord } from '../api/agents'
import {
  createEval,
  deleteEval,
  listEvalRuns,
  listEvals,
  runEval,
  setEvalNightly,
  type EvalRun,
  type EvalSet,
} from '../api/agentGateway'
import { useAuth } from '../contexts/AuthContext'
import { useToastContext } from '../contexts/ToastContext'
import { ago } from '../lib/agentOverview'
import { CASES_TEMPLATE, checkLabel, parseCases, summarizeEval } from '../lib/evals'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'
import { Notice } from '../components/ui'

function NewEval({ agents, onCreated }: { agents: AgentRecord[]; onCreated: () => void }) {
  const toast = useToastContext()
  const [name, setName] = useState('')
  const [agent, setAgent] = useState(agents[0]?.name ?? '')
  const [text, setText] = useState(CASES_TEMPLATE)
  const [busy, setBusy] = useState(false)
  const parsed = useMemo(() => parseCases(text), [text])
  const problem = !name.trim() ? 'Give the eval a name.' : !agent ? 'Choose an agent.' : 'error' in parsed ? parsed.error : null

  const submit = async () => {
    if (problem || !('cases' in parsed)) return
    setBusy(true)
    try {
      await createEval({ name: name.trim(), agent, cases: parsed.cases })
      toast.success('Eval saved')
      onCreated()
    } catch (e) {
      toastFailure(toast, 'Could not save the eval', e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="glass-panel p-6 space-y-3">
      <h2 className="sn-section">New eval</h2>
      <div className="sn-filters">
        <label className="sn-search">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, for example Invoice basics" aria-label="Eval name" />
        </label>
        <select className="sn-select" value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Agent to test">
          {agents.map((a) => (
            <option key={a.name} value={a.name}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      <label className="sn-field-label" htmlFor="eval-cases">
        Cases. Each runs the agent once with its input, then every check must pass.
      </label>
      <textarea id="eval-cases" className="sn-code" rows={12} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      <p className="sn-hint">
        Checks: completed, contains, not_contains, matches (regular expression), json_equals (JSON pointer and value), max_cost.
      </p>
      {problem ? <p className="sn-note">{problem}</p> : null}
      <button type="button" className="zf-btn zf-btn-primary" disabled={busy || !!problem} onClick={() => void submit()}>
        <Plus className="w-4 h-4" aria-hidden /> Save eval
      </button>
    </section>
  )
}

function EvalCard({ set, runs, isAdmin, onChanged }: { set: EvalSet; runs: EvalRun[]; isAdmin: boolean; onChanged: () => void }) {
  const toast = useToastContext()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const s = useMemo(() => summarizeEval(runs), [runs])
  const running = s.latest?.status === 'running'

  const start = async () => {
    setBusy(true)
    try {
      await runEval(set.id)
      toast.success('Eval started. Each case runs one after another.')
      onChanged()
    } catch (e) {
      toastFailure(toast, 'Could not start the eval', e)
    } finally {
      setBusy(false)
    }
  }
  const toggleNightly = async (on: boolean) => {
    try {
      await setEvalNightly(set.id, on)
      toast.success(on ? 'This eval now runs about every 24 hours.' : 'Nightly runs are off.')
      onChanged()
    } catch (e) {
      toastFailure(toast, 'Could not change the schedule', e)
    }
  }
  const remove = async () => {
    if (!window.confirm(`Delete “${set.name}” and its past runs?`)) return
    try {
      await deleteEval(set.id)
      onChanged()
    } catch (e) {
      toastFailure(toast, 'Could not delete', e)
    }
  }

  return (
    <li className="glass-panel sn-card">
      <div className="sn-card-head">
        <div>
          <h2 className="sn-card-title">{set.name}</h2>
          <p className="sn-card-sub">
            {set.agent} · {set.cases.length} case{set.cases.length === 1 ? '' : 's'}
          </p>
        </div>
        <strong className="sn-eval-rate" data-bad={(s.rate !== null && s.rate < 100) || undefined}>
          {running ? 'Running…' : s.rate === null ? 'Not run' : `${s.rate}%`}
        </strong>
      </div>

      {s.regression !== null ? (
        <p className="sn-card-warn" role="alert">
          <AlertTriangle className="w-4 h-4" aria-hidden />
          {s.regression} points lower than on the previous version
          {s.newlyFailing.length ? `. Newly failing: ${s.newlyFailing.join(', ')}.` : '.'}
        </p>
      ) : null}

      {s.latest ? (
        <p className="sn-card-sub">
          Last run {ago(s.latest.started_at)} on version <code>{s.latest.agent_version.slice(0, 8)}</code>
          {running ? ` · ${s.latest.results.length} of ${s.latest.total} cases done` : ''}
        </p>
      ) : null}

      <div className="sn-card-actions">
        <button type="button" className="zf-btn zf-btn-primary zf-btn-sm" disabled={busy || running} onClick={() => void start()}>
          <Play className="w-3.5 h-3.5" aria-hidden /> Run
        </button>
        {s.latest ? (
          <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide results' : 'Results'}
          </button>
        ) : null}
        {isAdmin ? (
          <label className="sn-card-sub">
            <input type="checkbox" checked={!!set.nightly} onChange={e => void toggleNightly(e.target.checked)} /> Run nightly
          </label>
        ) : null}
        <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" aria-label={`Delete ${set.name}`} onClick={() => void remove()}>
          <Trash2 className="w-4 h-4" aria-hidden />
        </button>
      </div>

      {open && s.latest ? (
        <ul className="sn-eval-results">
          {s.latest.results.map((r) => (
            <li key={r.name} data-passed={r.passed}>
              <div className="sn-eval-case">
                {r.passed ? <Check className="w-4 h-4" aria-label="Passed" /> : <X className="w-4 h-4" aria-label="Failed" />}
                <strong>{r.name}</strong>
                {r.session_id ? (
                  <Link to={`/app/runs/${r.session_id}`} className="auth-link">
                    run
                  </Link>
                ) : null}
              </div>
              {r.error ? <p className="sn-trig-err">{r.error}</p> : null}
              {r.checks
                .filter((c) => !c.passed)
                .map((c, i) => (
                  <p key={i} className="sn-trig-err">
                    {checkLabel(c.check)}: {c.detail}
                  </p>
                ))}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  )
}

export default function Evals() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [sets, setSets] = useState<EvalSet[]>([])
  const [runs, setRuns] = useState<EvalRun[]>([])
  const [agents, setAgents] = useState<AgentRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    if (!isAdmin) return setLoaded(true)
    const [e, r, a] = await Promise.allSettled([listEvals(), listEvalRuns(), listAgents()])
    if (e.status === 'fulfilled') setSets(e.value.items ?? [])
    if (r.status === 'fulfilled') setRuns(r.value.items ?? [])
    if (a.status === 'fulfilled') setAgents(a.value.items ?? [])
    const failed = [e, r].find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined
    setError(failed ? formatUserError(failed.reason) : null)
    setLoaded(true)
  }, [isAdmin])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [load])

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-page-title">Evals</h1>
          <p className="sn-page-sub">Run an agent against known cases and see, version by version, whether it got better or worse.</p>
        </div>
        {isAdmin ? (
          <button type="button" className="zf-btn zf-btn-primary" onClick={() => setAdding(!adding)}>
            <Plus className="w-4 h-4" aria-hidden /> New eval
          </button>
        ) : null}
      </header>

      {!isAdmin ? (
        <p className="sn-empty">Evals start real runs that spend model budget, so only administrators can use them.</p>
      ) : (
        <>
          {error ? (
            <Notice tone="error">
              Could not load evals: {error}
            </Notice>
          ) : null}
          {adding ? (
            <NewEval
              agents={agents}
              onCreated={() => {
                setAdding(false)
                void load()
              }}
            />
          ) : null}
          {sets.length === 0 ? (
            <p className="sn-empty">{loaded ? 'No evals yet. Create one to start catching regressions.' : 'Loading…'}</p>
          ) : (
            <ul className="sn-cards">
              {sets.map((s) => (
                <EvalCard key={s.id} set={s} runs={runs.filter((r) => r.eval_id === s.id)} isAdmin={isAdmin} onChanged={() => void load()} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

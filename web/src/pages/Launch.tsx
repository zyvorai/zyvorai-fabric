// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Rocket } from 'lucide-react'
import { createSession, listAgents, type AgentRecord } from '../api/agents'
import { useAuth } from '../contexts/AuthContext'
import { useToastContext } from '../contexts/ToastContext'
import {
  buildTaskPrompt,
  codingAgents,
  parseRepo,
  readiness,
  specProblem,
  type Delivery,
  type TaskSpec,
} from '../lib/launch'
import { reachOf, reachSummary } from '../lib/registry'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'
import { Notice } from '../components/ui'

export default function Launch() {
  const toast = useToastContext()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [agents, setAgents] = useState<AgentRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [agentName, setAgentName] = useState('')
  const [spec, setSpec] = useState<TaskSpec>({ repo: '', base: 'main', branch: '', task: '', delivery: 'changeset' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    listAgents()
      .then((r) => {
        const coders = codingAgents(r.items ?? [])
        setAgents(coders)
        setAgentName((cur) => cur || coders[0]?.name || '')
      })
      .catch((e) => setLoadError(formatUserError(e)))
      .finally(() => setLoaded(true))
  }, [])

  const agent = agents.find((a) => a.name === agentName)
  const repo = useMemo(() => {
    const r = parseRepo(spec.repo)
    return 'error' in r ? null : r
  }, [spec.repo])
  const ready = useMemo(() => readiness(agent, repo, spec.delivery), [agent, repo, spec.delivery])
  const problem = specProblem(spec, agentName)
  const set = <K extends keyof TaskSpec>(k: K, v: TaskSpec[K]) => setSpec((s) => ({ ...s, [k]: v }))

  const launch = async () => {
    if (problem || ready.blockers.length) return
    setBusy(true)
    try {
      const session = await createSession({
        agent: agentName,
        input: buildTaskPrompt(spec),
        ...(user?.role === 'admin' ? {} : { user_id: user?.id }),
      })
      toast.success('Agent started')
      navigate(`/app/runs/${session.id}`)
    } catch (e) {
      toastFailure(toast, 'Could not start the agent', e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5 sn-launch">
      <header>
        <h1 className="sn-page-title">Launch a coding agent</h1>
        <p className="sn-page-sub">Give an agent a repository and a task. It works in its own sandbox and asks you before anything leaves it.</p>
      </header>

      {loadError ? (
        <Notice tone="error">
          Could not load agents: {loadError}
        </Notice>
      ) : null}

      {loaded && agents.length === 0 && !loadError ? (
        <div className="glass-panel p-6">
          <p className="sn-empty">
            No coding agents are deployed. Deploy an agent whose runtime is claude, codex or gemini from the{' '}
            <Link to="/app/agents" className="auth-link">
              Registry
            </Link>
            .
          </p>
        </div>
      ) : (
        <form
          className="glass-panel p-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void launch()
          }}
        >
          <label className="sn-field">
            <span>Agent</span>
            <select className="sn-select" value={agentName} onChange={(e) => setAgentName(e.target.value)}>
              {agents.map((a) => (
                <option key={a.name} value={a.name}>
                  {a.name} ({a.manifest?.runtime})
                </option>
              ))}
            </select>
            {agent ? <small>Can reach: {reachSummary(reachOf(agent))}</small> : null}
          </label>

          <label className="sn-field">
            <span>Repository</span>
            <input className="sn-input" value={spec.repo} onChange={(e) => set('repo', e.target.value)} placeholder="https://github.com/acme/app" inputMode="url" autoComplete="off" />
          </label>

          <div className="sn-field-row">
            <label className="sn-field">
              <span>Base branch</span>
              <input className="sn-input" value={spec.base} onChange={(e) => set('base', e.target.value)} autoComplete="off" />
            </label>
            <label className="sn-field">
              <span>Work branch (optional)</span>
              <input className="sn-input" value={spec.branch} onChange={(e) => set('branch', e.target.value)} placeholder="the agent picks one" autoComplete="off" />
            </label>
          </div>

          <label className="sn-field">
            <span>Task</span>
            <textarea className="sn-code" rows={6} value={spec.task} onChange={(e) => set('task', e.target.value)} placeholder="Fix the login redirect loop when a session has expired. Add a test." />
          </label>

          <fieldset className="sn-field">
            <legend>When it is done</legend>
            {(
              [
                ['changeset', 'Show me the changes', 'You review the diff and approve before anything is applied.'],
                ['pull_request', 'Open a pull request', 'It pushes a branch and opens a pull request for review.'],
              ] as Array<[Delivery, string, string]>
            ).map(([value, label, hint]) => (
              <label key={value} className="sn-radio">
                <input type="radio" name="delivery" checked={spec.delivery === value} onChange={() => set('delivery', value)} />
                <span>
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </fieldset>

          {ready.blockers.map((b) => (
            <p key={b} className="sn-note" role="alert">
              {b} Change what the agent may reach in the{' '}
              <Link to="/app/agents" className="auth-link">
                Registry
              </Link>
              .
            </p>
          ))}
          {ready.notes.map((n) => (
            <p key={n} className="sn-hint">
              {n}
            </p>
          ))}
          {problem && spec.task ? <p className="sn-hint">{problem}</p> : null}

          <button type="submit" className="zf-btn zf-btn-primary" disabled={busy || !!problem || ready.blockers.length > 0}>
            <Rocket className="w-4 h-4" aria-hidden /> Launch
          </button>
        </form>
      )}
    </div>
  )
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Check, Play, Plus, X } from 'lucide-react'
import {
  acceptGoalPlan,
  advanceGoal,
  createGoal,
  listGoals,
  planGoal,
  rejectGoalPlan,
  type Goal,
} from '../api/agentGateway'
import { useToastContext } from '../contexts/ToastContext'
import { ago } from '../lib/agentOverview'
import { PHASE_LABEL, goalPhase, stepProgress } from '../lib/goals'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'
import { Notice } from '../components/ui'

export default function Goals() {
  const toast = useToastContext()
  const [goals, setGoals] = useState<Goal[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState('')
  const [agent, setAgent] = useState('')

  const load = useCallback(async () => {
    try {
      setGoals((await listGoals()).items)
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await load()
    } catch (e) {
      toastFailure(toast, label, e)
    } finally {
      setBusy(false)
    }
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !agent.trim()) return
    void act('Could not create the goal', async () => {
      await createGoal({ title: title.trim(), agent: agent.trim() })
      setTitle('')
    })
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Goals</h1>
        <p className="sn-page-sub">Give an agent an outcome. It proposes a plan, you approve it, and it works through the steps.</p>
      </header>

      {error ? <Notice tone="error">Could not load goals: {error}</Notice> : null}

      <form className="glass-panel p-6 sn-goal-form" onSubmit={add}>
        <label>
          <span className="sn-section">What should get done</span>
          <input className="input-field text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Reconcile March invoices" />
        </label>
        <label>
          <span className="sn-section">Agent</span>
          <input className="input-field text-sm" value={agent} onChange={(e) => setAgent(e.target.value)} placeholder="invoice-check" />
        </label>
        <button type="submit" className="zf-btn zf-btn-primary" disabled={busy || !title.trim() || !agent.trim()}>
          <Plus className="w-4 h-4" aria-hidden /> Add goal
        </button>
      </form>

      <section className="space-y-3">
        {goals === null ? <p className="sn-empty">Loading…</p> : null}
        {goals?.length === 0 ? <p className="sn-empty">No goals yet.</p> : null}
        {goals?.map((g) => {
          const phase = goalPhase(g)
          return (
            <article key={g.id} className="glass-panel p-6 sn-goal">
              <div className="sn-goal-head">
                <h2 className="sn-section">{g.title}</h2>
                <span className="sn-row-meta">
                  {g.agent} · {PHASE_LABEL[phase]}
                  {stepProgress(g.plan) ? ` · ${stepProgress(g.plan)}` : ''}
                  {g.updated_at ? ` · ${ago(g.updated_at)}` : ''}
                </span>
              </div>
              {g.plan.length > 0 ? (
                <ol className="sn-goal-plan">
                  {g.plan.map((s, i) => (
                    <li key={s.id ?? i}>
                      {s.title}
                      {s.status ? <span className="sn-row-meta"> · {s.status}</span> : null}
                    </li>
                  ))}
                </ol>
              ) : null}
              <div className="sn-goal-actions">
                {phase === 'needs-plan' ? (
                  <button type="button" className="zf-btn zf-btn-sm" disabled={busy} onClick={() => void act('Could not ask for a plan', () => planGoal(g.id))}>
                    Ask for a plan
                  </button>
                ) : null}
                {phase === 'plan-review' ? (
                  <>
                    <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" disabled={busy} onClick={() => void act('Could not reject the plan', () => rejectGoalPlan(g.id))}>
                      <X className="w-4 h-4" aria-hidden /> Reject plan
                    </button>
                    <button type="button" className="zf-btn zf-btn-primary zf-btn-sm" disabled={busy} onClick={() => void act('Could not accept the plan', () => acceptGoalPlan(g.id))}>
                      <Check className="w-4 h-4" aria-hidden /> Approve plan
                    </button>
                  </>
                ) : null}
                {phase === 'running' ? (
                  <button type="button" className="zf-btn zf-btn-sm" disabled={busy} onClick={() => void act('Could not advance the goal', () => advanceGoal(g.id))}>
                    <Play className="w-4 h-4" aria-hidden /> Run next step
                  </button>
                ) : null}
              </div>
            </article>
          )
        })}
      </section>
    </div>
  )
}

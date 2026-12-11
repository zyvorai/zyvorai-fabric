// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, Bot, CheckCircle2, Play, Search, ShieldQuestion, XCircle } from 'lucide-react'
import {
  listAgents,
  listApprovals,
  listSessions,
  type AgentRecord,
  type ApprovalItem,
  type SessionView,
} from '../api/agents'
import { ago, summarizeAgents } from '../lib/agentOverview'
import { formatUserError } from '../utils/apiError'
import { Notice } from '../components/ui'

const POLL_MS = 5000

function StatusDot({ status }: { status: string }) {
  const tone =
    status === 'completed' ? 'ok' : status === 'failed' || status === 'expired' ? 'bad' : status === 'cancelled' ? 'idle' : 'live'
  return <span className={`sn-dot sn-dot-${tone}`} aria-hidden />
}

export default function AgentsOverview() {
  const [agents, setAgents] = useState<AgentRecord[]>([])
  const [sessions, setSessions] = useState<SessionView[]>([])
  const [approvals, setApprovals] = useState<ApprovalItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const [a, s, p] = await Promise.allSettled([listAgents(), listSessions(), listApprovals()])
    if (a.status === 'fulfilled') setAgents(a.value.items ?? [])
    if (s.status === 'fulfilled') setSessions(s.value.items ?? [])
    if (p.status === 'fulfilled') setApprovals(p.value ?? [])
    const failed = [a, s, p].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
    setError(failed ? formatUserError(failed.reason) : null)
    setLoaded(true)
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(t)
  }, [load])

  const o = summarizeAgents(agents, sessions, approvals)
  const pending = approvals.filter((a) => a.status === 'pending').slice(0, 5)
  const openPalette = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))

  return (
    <div className="space-y-6">
      <section className="glass-panel sn-hero relative overflow-hidden">
        <div className="relative max-w-3xl">
          <span className="sn-eyebrow">{o.active > 0 ? `${o.active} running now` : 'Agents ready'}</span>
          <h1 className="sn-headline">
            Hand it off. <span className="sn-gradient-text">Review what changed.</span>
          </h1>
          <p className="sn-lede">
            Launch coding agents in sealed sandboxes, watch every step, and approve only the changes you want.
          </p>
          <button type="button" className="sn-ask" onClick={openPalette}>
            <Search className="w-5 h-5" aria-hidden />
            <span>Ask Sentra to build, fix or explain…</span>
            <kbd className="text-[11px]">⌘K</kbd>
            <span className="sn-ask-go" aria-hidden>
              <ArrowRight className="w-4 h-4" />
            </span>
          </button>
          <div className="sn-chips">
            <Link to="/app/launch" className="sn-chip">
              <Play className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />
              Launch an agent
            </Link>
            <Link to="/app/agents" className="sn-chip">Browse registry</Link>
            <Link to="/app/runs" className="sn-chip">All runs</Link>
          </div>
        </div>
      </section>

      {error ? (
        <Notice tone="error">
          Some data could not be loaded: {error}
        </Notice>
      ) : null}

      <div className="sn-stats">
        <Link to="/app/sessions" className="sn-stat">
          <span className="sn-stat-label">Running now</span>
          <span className="sn-stat-value">{o.active}</span>
          <span className="sn-stat-note">{o.agents} agent{o.agents === 1 ? '' : 's'} deployed</span>
        </Link>
        <Link to="/app/approvals" className="sn-stat">
          <span className="sn-stat-label">Needs you</span>
          <span className="sn-stat-value" data-hot={o.pendingApprovals > 0 || undefined}>{o.pendingApprovals}</span>
          <span className="sn-stat-note">approvals waiting</span>
        </Link>
        <Link to="/app/merion/history" className="sn-stat">
          <span className="sn-stat-label">Success today</span>
          <span className="sn-stat-value">{o.successRate === null ? '–' : `${o.successRate}%`}</span>
          <span className="sn-stat-note">{o.completedToday} done · {o.failedToday} failed</span>
        </Link>
        <Link to="/app/agents" className="sn-stat">
          <span className="sn-stat-label">Agents</span>
          <span className="sn-stat-value">{o.agents}</span>
          <span className="sn-stat-note">in the registry</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <section className="glass-panel p-6 lg:col-span-2">
          <h2 className="sn-section">
            <ShieldQuestion className="w-4 h-4" aria-hidden /> Waiting for approval
          </h2>
          {pending.length === 0 ? (
            <p className="sn-empty">{loaded ? 'Nothing is waiting on you.' : 'Loading…'}</p>
          ) : (
            <ul className="sn-list">
              {pending.map((a) => (
                <li key={a.id}>
                  <Link to="/app/approvals" className="sn-row">
                    <span className="sn-row-main">
                      <strong>{a.subject || a.kind}</strong>
                      <span>{a.prompt}</span>
                    </span>
                    <span className="sn-row-meta">{ago(a.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass-panel p-6 lg:col-span-3">
          <h2 className="sn-section">
            <Bot className="w-4 h-4" aria-hidden /> Recent runs
          </h2>
          {o.recent.length === 0 ? (
            <p className="sn-empty">
              {loaded ? 'No runs yet. ' : 'Loading… '}
              {loaded ? <Link to="/app/launch" className="auth-link">Launch your first agent</Link> : null}
            </p>
          ) : (
            <ul className="sn-list">
              {o.recent.map((s) => (
                <li key={s.id}>
                  <Link to={`/app/runs/${s.id}`} className="sn-row">
                    <StatusDot status={s.status} />
                    <span className="sn-row-main">
                      <strong>{s.agent}</strong>
                      <span>
                        v{s.agent_version.slice(0, 8)} · {s.status}
                        {s.error ? ` · ${s.error}` : ''}
                      </span>
                    </span>
                    {s.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4 sn-ok" aria-hidden />
                    ) : s.status === 'failed' ? (
                      <XCircle className="w-4 h-4 sn-bad" aria-hidden />
                    ) : null}
                    <span className="sn-row-meta">{ago(s.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Link to="/app/infrastructure" className="sn-infra-link">
        Infrastructure: hosts, VMs, network and storage the agents run on <ArrowRight className="w-4 h-4" aria-hidden />
      </Link>
    </div>
  )
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertTriangle, History, Play, Plus } from 'lucide-react'
import { createSession, listAgents, listSessions, type AgentRecord, type SessionView } from '../api/agents'
import { useAuth } from '../contexts/AuthContext'
import { useToastContext } from '../contexts/ToastContext'
import { ago } from '../lib/agentOverview'
import { buildRegistry, REACH_LABEL, reachSummary } from '../lib/registry'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'
import DeployAgentModal from './agents/DeployAgentModal'
import VersionHistory from './registry/VersionHistory'
import { Notice } from '../components/ui'

export default function Registry() {
  const toast = useToastContext()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [agents, setAgents] = useState<AgentRecord[]>([])
  const [sessions, setSessions] = useState<SessionView[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [deploying, setDeploying] = useState(false)
  const [starting, setStarting] = useState<string | null>(null)
  const [history, setHistory] = useState<string | null>(null)
  const isAdmin = user?.role === 'admin'
  const canDeploy = isAdmin || user?.role === 'user'

  const load = useCallback(async () => {
    const [a, s] = await Promise.allSettled([listAgents(), listSessions()])
    if (a.status === 'fulfilled') setAgents(a.value.items ?? [])
    if (s.status === 'fulfilled') setSessions(s.value.items ?? [])
    setError(a.status === 'rejected' ? formatUserError(a.reason) : null)
    setLoaded(true)
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 10000)
    return () => clearInterval(t)
  }, [load])

  const entries = useMemo(() => buildRegistry(agents, sessions), [agents, sessions])

  const start = async (name: string) => {
    setStarting(name)
    try {
      const session = await createSession({ agent: name, ...(isAdmin ? {} : { user_id: user?.id }) })
      toast.success('Run started')
      navigate(`/app/runs/${session.id}`)
    } catch (e) {
      toastFailure(toast, 'Could not start the run', e)
    } finally {
      setStarting(null)
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-page-title">Registry</h1>
          <p className="sn-page-sub">Deployed agents, what each can reach, and how every version has actually performed.</p>
        </div>
        {canDeploy ? (
          <button type="button" className="zf-btn zf-btn-primary" onClick={() => setDeploying(true)}>
            <Plus className="w-4 h-4" aria-hidden /> Deploy agent
          </button>
        ) : null}
      </header>

      {error ? (
        <Notice tone="error">
          Could not load agents: {error}
        </Notice>
      ) : null}

      {entries.length === 0 ? (
        <p className="sn-empty">{loaded ? 'No agents are deployed yet.' : 'Loading…'}</p>
      ) : (
        <ul className="sn-cards">
          {entries.map((e) => {
            const m = e.agent.manifest
            return (
              <li key={e.agent.name} className="glass-panel sn-card">
                <div className="sn-card-head">
                  <div>
                    <h2 className="sn-card-title">{e.agent.name}</h2>
                    <p className="sn-card-sub">
                      {m?.runtime ?? 'node'} · {m?.template ?? 'custom'}
                    </p>
                    <p className="sn-card-sub">{m?.owner ? `Owner: ${m.owner}` : 'No owner set'}</p>
                  </div>
                  <span className={`sn-tier sn-tier-${e.reach.tier}`}>{REACH_LABEL[e.reach.tier]}</span>
                </div>

                <p className="sn-card-reach">Can reach: {reachSummary(e.reach)}</p>

                {e.regression ? (
                  <p className="sn-card-warn" role="alert">
                    <AlertTriangle className="w-4 h-4" aria-hidden />
                    Version {e.regression.to.slice(0, 8)} succeeds {e.regression.drop} points less often than{' '}
                    {e.regression.from.slice(0, 8)}.
                  </p>
                ) : null}

                <dl className="sn-card-stats">
                  <div>
                    <dt>Runs</dt>
                    <dd>{e.runs}</dd>
                  </div>
                  <div>
                    <dt>Success</dt>
                    <dd>{e.successRate === null ? '–' : `${e.successRate}%`}</dd>
                  </div>
                  <div>
                    <dt>Last run</dt>
                    <dd>{e.lastRunAt ? ago(e.lastRunAt) : 'never'}</dd>
                  </div>
                </dl>

                <ul className="sn-versions" aria-label="Versions">
                  {e.versions.slice(0, 4).map((v) => (
                    <li key={v.version} data-current={v.current || undefined}>
                      <code>{v.version.slice(0, 8)}</code>
                      <span>{v.current ? 'deployed' : 'earlier'}</span>
                      <span>{v.runs} run{v.runs === 1 ? '' : 's'}</span>
                      <span className="sn-version-rate">{v.successRate === null ? '–' : `${v.successRate}%`}</span>
                    </li>
                  ))}
                </ul>

                <div className="sn-card-actions">
                  {canDeploy ? (
                    <button
                      type="button"
                      className="zf-btn zf-btn-primary zf-btn-sm"
                      disabled={starting === e.agent.name}
                      onClick={() => void start(e.agent.name)}
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden /> Run
                    </button>
                  ) : null}
                  <Link to="/app/runs" className="zf-btn zf-btn-ghost zf-btn-sm">
                    All runs
                  </Link>
                  {isAdmin ? (
                    <button
                      type="button"
                      className="zf-btn zf-btn-ghost zf-btn-sm"
                      aria-expanded={history === e.agent.name}
                      onClick={() => setHistory(history === e.agent.name ? null : e.agent.name)}
                    >
                      <History className="w-3.5 h-3.5" aria-hidden /> Versions
                    </button>
                  ) : null}
                </div>
                {isAdmin && history === e.agent.name ? <VersionHistory entry={e} onChanged={() => void load()} /> : null}
              </li>
            )
          })}
        </ul>
      )}

      <DeployAgentModal
        open={deploying}
        onClose={() => setDeploying(false)}
        onDeployed={() => {
          setDeploying(false)
          void load()
        }}
      />
    </div>
  )
}

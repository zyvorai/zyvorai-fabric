// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Search } from 'lucide-react'
import { listSessions, type SessionView } from '../api/agents'
import { ago } from '../lib/agentOverview'
import { filterRuns, formatDuration, runDurationMs, type RunStatusFilter } from '../lib/runTrace'
import { formatUserError } from '../utils/apiError'

const STATUSES: { value: RunStatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Running' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
]

function tone(status: string): string {
  if (status === 'completed') return 'ok'
  if (status === 'failed' || status === 'expired') return 'bad'
  if (status === 'cancelled') return 'idle'
  return 'live'
}

export default function Runs() {
  const [sessions, setSessions] = useState<SessionView[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [status, setStatus] = useState<RunStatusFilter>('all')
  const [agent, setAgent] = useState('')
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await listSessions()
      setSessions(res.items ?? [])
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [load])

  const agents = useMemo(() => [...new Set(sessions.map((s) => s.agent))].sort(), [sessions])
  const rows = useMemo(() => filterRuns(sessions, { status, agent, query }), [sessions, status, agent, query])

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Runs</h1>
        <p className="sn-page-sub">Every agent run, newest first. Open one to see each step as a timeline.</p>
      </header>

      <div className="sn-filters">
        <div className="sn-seg" role="group" aria-label="Status">
          {STATUSES.map((s) => (
            <button
              key={s.value}
              type="button"
              className="sn-seg-btn"
              aria-pressed={status === s.value}
              onClick={() => setStatus(s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <select className="sn-select" value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="Agent">
          <option value="">All agents</option>
          {agents.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <label className="sn-search">
          <Search className="w-4 h-4" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search agent, owner, error…"
            aria-label="Search runs"
          />
        </label>
      </div>

      {error ? (
        <div className="sn-note" role="alert">
          Could not load runs: {error}
        </div>
      ) : null}

      <div className="glass-panel sn-table-wrap">
        <table className="sn-table">
          <thead>
            <tr>
              <th>Agent</th>
              <th>Status</th>
              <th>Started</th>
              <th>Duration</th>
              <th>Owner</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link to={`/app/runs/${s.id}`} className="sn-table-link">
                    {s.agent}
                  </Link>
                  <span className="sn-table-sub">v{s.agent_version.slice(0, 8)}</span>
                </td>
                <td>
                  <span className={`sn-pill sn-pill-${tone(s.status)}`}>{s.status}</span>
                  {s.error ? <span className="sn-table-sub">{s.error}</span> : null}
                </td>
                <td title={new Date(s.created_at).toLocaleString()}>{ago(s.created_at)}</td>
                <td>{formatDuration(runDurationMs(s))}</td>
                <td>{s.user_id ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <p className="sn-empty p-6">
            {!loaded ? 'Loading…' : sessions.length === 0 ? 'No runs yet.' : 'No runs match these filters.'}
          </p>
        ) : null}
      </div>
    </div>
  )
}

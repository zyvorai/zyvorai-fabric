// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Search } from 'lucide-react'
import { listSessions, type SessionView } from '../api/agents'
import { ago } from '../lib/agentOverview'
import { filterRuns, formatDuration, runDurationMs, type RunStatusFilter } from '../lib/runTrace'
import { formatUserError } from '../utils/apiError'
import { Notice, Pill, Segmented, type PillTone } from '../components/ui'

const STATUSES: { value: RunStatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Running' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
]

function tone(status: string): PillTone {
  if (status === 'completed') return 'ok'
  if (status === 'failed' || status === 'expired') return 'bad'
  if (status === 'cancelled') return 'idle'
  return 'live'
}

export default function Runs() {
  const navigate = useNavigate()
  const [picked, setPicked] = useState<string[]>([])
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

  /** Pick up to two; choosing a third drops the oldest pick. */
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)))

  const agents = useMemo(() => [...new Set(sessions.map((s) => s.agent))].sort(), [sessions])
  const rows = useMemo(() => filterRuns(sessions, { status, agent, query }), [sessions, status, agent, query])

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Runs</h1>
        <p className="sn-page-sub">Every agent run, newest first. Open one to see each step as a timeline.</p>
      </header>

      <div className="sn-filters">
        <Segmented
          label="Status"
          value={status}
          onChange={setStatus}
          options={STATUSES.map((s) => ({ value: s.value, label: s.label }))}
        />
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

      {picked.length > 0 ? (
        <div className="sn-pickbar" role="status">
          <span>{picked.length === 1 ? 'Pick one more run to compare' : '2 runs picked'}</span>
          <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" onClick={() => setPicked([])}>
            Clear
          </button>
          <button
            type="button"
            className="zf-btn zf-btn-primary zf-btn-sm"
            disabled={picked.length !== 2}
            onClick={() => navigate(`/app/runs/compare?a=${encodeURIComponent(picked[0])}&b=${encodeURIComponent(picked[1])}`)}
          >
            Compare
          </button>
        </div>
      ) : null}

      {error ? (
        <Notice tone="error">
          Could not load runs: {error}
        </Notice>
      ) : null}

      <div className="glass-panel sn-table-wrap">
        <table className="sn-table">
          <thead>
            <tr>
              <th>
                <span className="sr-only">Compare</span>
              </th>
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
                  <input
                    type="checkbox"
                    checked={picked.includes(s.id)}
                    onChange={() => toggle(s.id)}
                    aria-label={`Pick ${s.agent} run from ${ago(s.created_at)} to compare`}
                  />
                </td>
                <td>
                  <Link to={`/app/runs/${s.id}`} className="sn-table-link">
                    {s.agent}
                  </Link>
                  <span className="sn-table-sub">v{s.agent_version.slice(0, 8)}</span>
                </td>
                <td>
                  <Pill tone={tone(s.status)}>{s.status}</Pill>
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

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Search, ShieldAlert, ShieldCheck } from 'lucide-react'
import { listAudit, type AuditPage } from '../api/agents'
import { filterAudit, phaseCounts } from '../lib/governance'
import { formatUserError } from '../utils/apiError'

const PHASES = ['planned', 'approved', 'denied', 'performed', 'failed']

export default function AgentAudit() {
  const [page, setPage] = useState<AuditPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState('')
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    try {
      setPage(await listAudit(500))
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 10000)
    return () => clearInterval(t)
  }, [load])

  const rows = useMemo(() => [...(page?.items ?? [])].sort((a, b) => b.seq - a.seq), [page])
  const shown = useMemo(() => filterAudit(rows, { query, phase }), [rows, query, phase])
  const counts = useMemo(() => phaseCounts(rows), [rows])
  const chain = page?.chain

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Agent audit trail</h1>
        <p className="sn-page-sub">Every action an agent planned, was allowed or refused, and carried out. Entries are hash-chained.</p>
      </header>

      {chain ? (
        <div className={`sn-chain ${chain.chain_ok ? 'sn-chain-ok' : 'sn-chain-bad'}`} role={chain.chain_ok ? 'status' : 'alert'}>
          {chain.chain_ok ? <ShieldCheck className="w-5 h-5" aria-hidden /> : <ShieldAlert className="w-5 h-5" aria-hidden />}
          <span>
            {chain.chain_ok
              ? `Chain verified: ${chain.entries.toLocaleString()} entries, none altered.`
              : `Chain broken at entry ${chain.broken_at ?? '?'}. Entries after that point cannot be trusted.`}
          </span>
        </div>
      ) : null}

      {error ? (
        <div className="sn-note" role="alert">
          Could not load the audit trail: {error}
        </div>
      ) : null}

      <div className="sn-filters">
        <div className="sn-seg" role="group" aria-label="Phase">
          <button type="button" className="sn-seg-btn" aria-pressed={phase === ''} onClick={() => setPhase('')}>
            All ({rows.length})
          </button>
          {PHASES.filter((p) => counts[p]).map((p) => (
            <button key={p} type="button" className="sn-seg-btn" aria-pressed={phase === p} onClick={() => setPhase(p)}>
              {p} ({counts[p]})
            </button>
          ))}
        </div>
        <label className="sn-search">
          <Search className="w-4 h-4" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search action, subject, run…"
            aria-label="Search the audit trail"
          />
        </label>
      </div>

      <div className="glass-panel sn-table-wrap">
        <table className="sn-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Time</th>
              <th>Action</th>
              <th>Phase</th>
              <th>Run</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, 300).map((r) => (
              <tr key={r.seq}>
                <td>{r.seq}</td>
                <td title={r.at}>{new Date(r.at).toLocaleString()}</td>
                <td>
                  {r.action}
                  {r.subject ? <span className="sn-table-sub">{r.subject}</span> : null}
                </td>
                <td>
                  <span
                    className={`sn-pill sn-pill-${
                      r.phase === 'performed' || r.phase === 'approved' ? 'ok' : r.phase === 'denied' || r.phase === 'failed' ? 'bad' : 'idle'
                    }`}
                  >
                    {r.phase}
                  </span>
                </td>
                <td>
                  {r.session_id ? (
                    <Link to={`/app/runs/${r.session_id}`} className="auth-link">
                      {r.session_id.slice(0, 8)}
                    </Link>
                  ) : (
                    '–'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? <p className="sn-empty p-6">{page ? 'No entries match.' : 'Loading…'}</p> : null}
        {shown.length > 300 ? <p className="sn-empty p-4">Showing the newest 300 of {shown.length}. Narrow the search to see others.</p> : null}
      </div>
    </div>
  )
}

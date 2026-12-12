// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { getSession, listAudit, type AuditRow, type SessionView } from '../api/agents'
import { buildTrace, formatDuration, layoutBars, runDurationMs, TraceStep } from '../lib/runTrace'
import { TERMINAL } from '../lib/agentOverview'
import { formatUserError } from '../utils/apiError'
import { Notice } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import RunFeedback from './RunFeedback'

const KIND_LABEL: Record<TraceStep['kind'], string> = {
  model: 'Model',
  tool: 'Tool',
  egress: 'Network',
  approval: 'Approval',
  other: 'Action',
}

export default function RunDetail() {
  const { id = '' } = useParams<{ id: string }>()
  const { user } = useAuth()
  const [session, setSession] = useState<SessionView | null>(null)
  const [rows, setRows] = useState<AuditRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [chainOk, setChainOk] = useState<boolean | null>(null)

  const load = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([getSession(id), listAudit(1000, id)])
      setSession(s)
      setRows(a.items ?? [])
      setChainOk(a.chain?.chain_ok ?? null)
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  // Keep refreshing while the run is still going.
  const live = !!session && !TERMINAL.includes(session.status)
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => void load(), 3000)
    return () => clearInterval(t)
  }, [live, load])

  const trace = useMemo(() => buildTrace(rows), [rows])
  const bars = useMemo(() => layoutBars(trace.steps), [trace.steps])
  const slowest = useMemo(
    () => trace.steps.reduce<TraceStep | null>((m, s) => ((s.durationMs ?? 0) > (m?.durationMs ?? 0) ? s : m), null),
    [trace.steps],
  )

  return (
    <div className="space-y-5">
      <Link to="/app/runs" className="sn-back">
        <ArrowLeft className="w-4 h-4" aria-hidden /> All runs
      </Link>

      {error ? (
        <Notice tone="error">
          Could not load this run: {error}
        </Notice>
      ) : null}

      {session ? (
        <>
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="sn-page-title">{session.agent}</h1>
              <p className="sn-page-sub">
                {session.status}
                {live ? ' · updating live' : ''} · {formatDuration(runDurationMs(session))}
                {session.user_id ? ` · ${session.user_id}` : ''}
              </p>
            </div>
            <Link to={`/app/merion/${session.id}`} className="zf-btn zf-btn-primary">
              Open live view
            </Link>
          </header>

          {session.error ? (
            <Notice tone="error">
              {session.error}
            </Notice>
          ) : null}

          <div className="sn-stats">
            <div className="sn-stat">
              <span className="sn-stat-label">Steps</span>
              <span className="sn-stat-value">{trace.totals.steps}</span>
              <span className="sn-stat-note">{trace.totals.waiting} waiting</span>
            </div>
            <div className="sn-stat">
              <span className="sn-stat-label">Model calls</span>
              <span className="sn-stat-value">{trace.totals.modelCalls}</span>
              <span className="sn-stat-note">{trace.totals.tokens.toLocaleString()} tokens</span>
            </div>
            <div className="sn-stat">
              <span className="sn-stat-label">Problems</span>
              <span className="sn-stat-value" data-bad={trace.totals.failed + trace.totals.denied > 0 || undefined}>
                {trace.totals.failed + trace.totals.denied}
              </span>
              <span className="sn-stat-note">
                {trace.totals.failed} failed · {trace.totals.denied} denied
              </span>
            </div>
            <div className="sn-stat">
              <span className="sn-stat-label">Slowest step</span>
              <span className="sn-stat-value">{slowest?.durationMs ? formatDuration(slowest.durationMs) : '–'}</span>
              <span className="sn-stat-note">{slowest ? slowest.action : 'no timings yet'}</span>
            </div>
          </div>

          <section className="glass-panel p-6">
            <h2 className="sn-section">Timeline</h2>
            {trace.steps.length === 0 ? (
              <p className="sn-empty">No steps recorded yet.</p>
            ) : (
              <ol className="sn-trace" aria-label="Run steps">
                {trace.steps.map((s, i) => (
                  <li key={s.key} className="sn-trace-row" data-outcome={s.outcome}>
                    <span className="sn-trace-kind">{KIND_LABEL[s.kind]}</span>
                    <span className="sn-trace-name">
                      <strong>{s.action}</strong>
                      <span>
                        {[s.model, s.host, s.promptTokens !== undefined ? `${(s.promptTokens + (s.completionTokens ?? 0)).toLocaleString()} tokens` : '']
                          .filter(Boolean)
                          .join(' · ') || s.subject || ''}
                      </span>
                    </span>
                    <span className="sn-trace-track" aria-hidden>
                      <span
                        className="sn-trace-bar"
                        style={{ left: `${bars[i]?.left ?? 0}%`, width: `${bars[i]?.width ?? 1}%` }}
                      />
                    </span>
                    <span className="sn-trace-time">
                      {s.durationMs !== undefined ? formatDuration(s.durationMs) : '…'}
                      <span className="sn-trace-outcome">{s.outcome === 'ok' ? 'done' : s.outcome}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {chainOk === false ? (
              <p className="sn-note mt-4" role="alert">
                The audit chain for this run does not verify. Treat this timeline as unreliable and check the Audit trail.
              </p>
            ) : null}
          </section>

          {!live ? <RunFeedback sessionId={session.id} agent={session.agent} status={session.status} admin={user?.role === 'admin'} /> : null}
        </>
      ) : !error ? (
        <p className="sn-empty">Loading…</p>
      ) : null}
    </div>
  )
}

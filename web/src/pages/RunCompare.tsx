// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { getSession, listAudit, type SessionView } from '../api/agents'
import { compareTotals, diffSteps } from '../lib/runCompare'
import { buildTrace, formatDuration, runDurationMs, type Trace } from '../lib/runTrace'
import { formatUserError } from '../utils/apiError'
import { Notice, Pill } from '../components/ui'

interface Loaded {
  session: SessionView
  trace: Trace
}

async function load(id: string): Promise<Loaded> {
  const [session, audit] = await Promise.all([getSession(id), listAudit(1000, id)])
  return { session, trace: buildTrace(audit.items ?? []) }
}

/** Two runs side by side: who ran, how they ended, the totals, and which steps only one of them took. */
export default function RunCompare() {
  const [params] = useSearchParams()
  const aId = params.get('a') ?? ''
  const bId = params.get('b') ?? ''
  const [a, setA] = useState<Loaded | null>(null)
  const [b, setB] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!aId || !bId) return
    let cancelled = false
    Promise.all([load(aId), load(bId)])
      .then(([x, y]) => {
        if (cancelled) return
        setA(x)
        setB(y)
        setError(null)
      })
      .catch((e) => !cancelled && setError(formatUserError(e)))
    return () => {
      cancelled = true
    }
  }, [aId, bId])

  const totals = useMemo(() => (a && b ? compareTotals(a.trace, b.trace) : []), [a, b])
  const rows = useMemo(() => (a && b ? diffSteps(a.trace.steps, b.trace.steps) : []), [a, b])
  const changed = rows.filter((r) => r.kind !== 'same').length

  return (
    <div className="space-y-5">
      <header>
        <Link to="/app/runs" className="sn-back">
          <ArrowLeft className="w-4 h-4" aria-hidden /> Runs
        </Link>
        <h1 className="sn-page-title">Compare runs</h1>
        <p className="sn-page-sub">What changed between two runs: the totals, and the steps only one of them took.</p>
      </header>

      {!aId || !bId ? <Notice tone="error">Pick two runs on the Runs page, then choose Compare.</Notice> : null}
      {error ? <Notice tone="error">Could not load the runs: {error}</Notice> : null}
      {aId && bId && !a && !b && !error ? <p className="sn-empty">Loading…</p> : null}

      {a && b ? (
        <>
          <section className="sn-compare-heads">
            {[
              { tag: 'A', l: a },
              { tag: 'B', l: b },
            ].map(({ tag, l }) => (
              <div key={tag} className="glass-panel p-5">
                <span className="sn-row-meta">Run {tag}</span>
                <h2 className="sn-section">
                  <Link to={`/app/runs/${l.session.id}`} className="sn-table-link">
                    {l.session.agent}
                  </Link>{' '}
                  <code>v{l.session.agent_version.slice(0, 8)}</code>
                </h2>
                <p className="sn-row-meta">
                  <Pill tone={l.session.status === 'completed' ? 'ok' : l.session.status === 'failed' ? 'bad' : 'idle'}>
                    {l.session.status}
                  </Pill>{' '}
                  {formatDuration(runDurationMs(l.session))}
                </p>
              </div>
            ))}
          </section>

          <section className="glass-panel sn-table-wrap">
            <table className="sn-table">
              <thead>
                <tr>
                  <th>Totals</th>
                  <th>A</th>
                  <th>B</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {totals.map((t) => (
                  <tr key={t.label}>
                    <td>{t.label}</td>
                    <td>{t.a}</td>
                    <td>{t.b}</td>
                    <td data-trend={t.delta === 0 ? 'same' : t.delta < 0 ? 'better' : 'worse'}>
                      {t.delta === 0 ? 'same' : `${t.delta > 0 ? '+' : ''}${Math.round(t.delta * 10000) / 10000}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="glass-panel p-6">
            <h2 className="sn-section">
              Steps ({changed === 0 ? 'identical' : `${changed} differ`})
            </h2>
            {rows.length === 0 ? (
              <p className="sn-empty">Neither run recorded any steps.</p>
            ) : (
              <ul className="sn-diff" aria-label="Step differences">
                {rows.map((r, i) => {
                  const s = r.a ?? r.b!
                  return (
                    <li key={i} data-diff={r.kind}>
                      <span className="sn-diff-mark" aria-hidden>
                        {r.kind === 'same' ? '' : r.kind === 'only-a' ? '−' : '+'}
                      </span>
                      <span>
                        {s.action}
                        {s.subject ? <span className="sn-row-meta"> · {s.subject}</span> : null}
                      </span>
                      <span className="sn-row-meta">
                        {r.kind === 'same' ? 'both' : r.kind === 'only-a' ? 'only in A' : 'only in B'}
                        {r.kind === 'same' && r.a && r.b && r.a.outcome !== r.b.outcome ? ` · ${r.a.outcome} then ${r.b.outcome}` : ''}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  )
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { getModelUsage, getUsage, type UsageView } from '../api/agentGateway'
import { spendRows, usageGauges } from '../lib/governance'
import { useAuth } from '../contexts/AuthContext'
import { formatUserError } from '../utils/apiError'
import { Notice } from '../components/ui'

export default function Usage() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [usage, setUsage] = useState<UsageView | null>(null)
  const [spend, setSpend] = useState<Record<string, unknown> | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
      setUsage(await getUsage(since))
      if (isAdmin) setSpend(await getModelUsage())
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    }
  }, [isAdmin])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 15000)
    return () => clearInterval(t)
  }, [load])

  const gauges = useMemo(() => (usage ? usageGauges(usage) : []), [usage])
  const { rows, currency } = useMemo(() => spendRows(spend), [spend])

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Usage and budgets</h1>
        <p className="sn-page-sub">What you have used against the limits set for you.</p>
      </header>

      {error ? (
        <Notice tone="error">
          Could not load usage: {error}
        </Notice>
      ) : null}

      <div className="sn-stats">
        {gauges.map((g) => (
          <div key={g.key} className="sn-stat">
            <span className="sn-stat-label">{g.label}</span>
            <span className="sn-stat-value" data-bad={g.tone === 'bad' || undefined}>
              {g.used.toLocaleString()}
              {g.max !== null ? <span className="sn-of"> / {g.max.toLocaleString()}</span> : null}
            </span>
            <div
              className="sn-gauge"
              data-tone={g.tone}
              role="progressbar"
              aria-label={g.label}
              aria-valuemin={0}
              aria-valuemax={g.max ?? undefined}
              aria-valuenow={g.max === null ? undefined : Math.min(g.used, g.max)}
            >
              <span style={{ width: `${Math.round((g.fraction ?? 0) * 100)}%` }} />
            </div>
            <span className="sn-stat-note">
              {g.max === null ? 'No limit set' : g.tone === 'bad' ? 'Limit reached' : g.tone === 'warn' ? 'Close to the limit' : 'Within the limit'}
            </span>
          </div>
        ))}
      </div>

      {isAdmin ? (
        <section className="glass-panel p-6">
          <h2 className="sn-section">Model spend across all agents</h2>
          {rows.length === 0 ? (
            <p className="sn-empty">No model calls recorded yet.</p>
          ) : (
            <div className="sn-table-wrap">
              <table className="sn-table">
                <thead>
                  <tr>
                    <th>Endpoint</th>
                    <th>Model</th>
                    <th>Calls</th>
                    <th>Failed</th>
                    <th>Tokens</th>
                    <th>Cost{currency ? ` (${currency})` : ''}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.host}|${r.model}`}>
                      <td>{r.host}</td>
                      <td>{r.model}</td>
                      <td>{r.calls.toLocaleString()}</td>
                      <td>{r.failed}</td>
                      <td>{r.tokens.toLocaleString()}</td>
                      <td>{r.cost === null ? 'not priced' : r.cost.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  )
}

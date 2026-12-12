// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Download, RefreshCw } from 'lucide-react'
import { listSessions, type SessionView } from '../api/agents'
import { getModelUsage } from '../api/agentGateway'
import { useAuth } from '../contexts/AuthContext'
import { analyze, duration, endpoints, exportSummary, failureHints, forecast } from '../lib/agentInsights'
import '../styles/agent-insights.css'

type Report = ReturnType<typeof analyze>
const percent = (n: number | null) => n === null ? '—' : (100 * n).toFixed(1) + '%'
const timestamp = (ms: number) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function Volume({ report }: { report: Report }) {
  const { bins, days } = report
  const peak = Math.max(1, ...bins.map(b => b.completed + b.failed + b.other))
  const [focus, setFocus] = useState(bins.length - 1)
  const selected = bins[focus]
  return <section className="glass-panel insight-panel">
    <div className="insight-line"><h2>Session starts</h2><span>Peak · {peak} per {days === 1 ? 'hour' : 'day'}</span></div>
    <div className="insight-chart" role="group" aria-label="Session starts by interval">
      {bins.map((b,i) => <button key={b.start} onFocus={() => setFocus(i)} onClick={() => setFocus(i)}
        onMouseEnter={() => setFocus(i)} aria-pressed={focus === i}
        aria-label={timestamp(b.start) + ': ' + b.completed + ' completed, ' + b.failed + ' failed, ' + b.other + ' other'}>
        {(['other', 'failed', 'completed'] as const).map(k =>
          <span key={k} className={'insight-' + k} style={{ height: b[k] / peak * 100 + '%' }} />)}
      </button>)}
    </div>
    <div className="insight-line"><span>{timestamp(report.start)}</span><span>{timestamp(report.now)}</span></div>
    <div className="insight-legend" aria-live="polite">
      <strong>From {timestamp(selected.start)}</strong>
      <span><i className="insight-completed" />{selected.completed} completed</span>
      <span><i className="insight-failed" />{selected.failed} failed or expired</span>
      <span><i className="insight-other" />{selected.other} active or cancelled</span>
    </div>
  </section>
}

function Versions({ report }: { report: Report }) {
  const [picks, choose] = useState<string[]>([])
  const [sort, order] = useState<'runs' | 'failed' | 'p95'>('runs')
  const rows = [...report.versions].sort((a,b) => (b[sort] ?? -1) - (a[sort] ?? -1))
  return <section className="glass-panel insight-panel">
    <div className="insight-line"><h2>Agent versions</h2>
      <select className="sn-input" aria-label="Sort versions" value={sort} onChange={e => order(e.target.value as typeof sort)}>
        <option value="runs">Most runs</option><option value="failed">Most failures</option><option value="p95">Longest p95</option>
      </select>
    </div>
    <div className="insight-scroll" role="region" aria-label="Version performance" tabIndex={0}>
      <table><thead><tr><th>Compare</th><th>Agent</th><th>Version</th><th>Runs</th><th>Success</th><th>Failures</th><th>p50</th><th>p95</th><th>Timed</th></tr></thead>
        <tbody>{rows.map(row => {
          const checked = picks.includes(row.recentId)
          return <tr key={row.recentId}>
            <td><input type="checkbox" checked={checked} disabled={!checked && picks.length === 2}
              aria-label={'Compare ' + row.agent + ' ' + row.version}
              onChange={() => choose(checked ? picks.filter(id => id !== row.recentId) : [...picks, row.recentId])} /></td>
            <td><Link className="auth-link" to={'/app/runs/' + encodeURIComponent(row.recentId)}>{row.agent}</Link></td>
            <td>{row.version || 'Unknown'}</td><td>{row.runs}</td><td>{percent(row.successRate)}</td>
            <td>{row.failed}</td><td>{duration(row.p50)}</td><td>{duration(row.p95)}</td><td>{row.samples}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
    {picks.length === 2 ? <Link className="auth-link" to={'/app/runs/compare?' + new URLSearchParams({ a: picks[0], b: picks[1] })}>
      Compare latest runs ↗</Link> : <p>Select two rows to compare their latest runs in this window.</p>}
    <p>Timings use creation to last update for completed sessions, including wait time. Timed shows the sample size.</p>
  </section>
}

function CostPlanner({ raw }: { raw: Record<string, unknown> }) {
  const rows = useMemo(() => endpoints(raw), [raw])
  const [scope, select] = useState('')
  const [daily, setDaily] = useState('100')
  const [days, setDays] = useState('30')
  const key = (r: typeof rows[number]) => JSON.stringify([r.host, r.model])
  const visible = scope ? rows.filter(r => key(r) === scope) : rows
  const projected = forecast(visible, Number(daily), Number(days))
  const money = (n: number | null) => n === null ? '—' :
    n.toLocaleString(undefined, { maximumSignificantDigits: 6 }) + ' ' + (raw.currency || 'currency unspecified')
  const priced = visible.reduce((n, r) => n + r.priced, 0)
  const total = visible.reduce((n, r) => n + r.success, 0)
  return <section className="glass-panel insight-panel">
    <div className="insight-line"><h2>Model cost planner</h2><strong>Entire runtime journal</strong></div>
    <p>Independent of the session filters above. Estimates assume the same token mix and prices per successful call.</p>
    {!rows.length ? <p>No model usage recorded.</p> : <>
      <div className="insight-fields">
        <label>Model endpoint<select className="sn-input" value={scope} onChange={e => select(e.target.value)}>
          <option value="">All endpoints</option>
          {rows.map(r => <option key={key(r)} value={key(r)}>{r.host} · {r.model}</option>)}
        </select></label>
        <label>Successful calls per day<input className="sn-input" type="number" min="1" max="100000000" value={daily} onChange={e => setDaily(e.target.value)} /></label>
        <label>Days<input className="sn-input" type="number" min="1" max="365" value={days} onChange={e => setDays(e.target.value)} /></label>
      </div>
      <div className="insight-line"><strong>Priced calls · {priced} / {total}</strong>
        <output>{projected !== null ? 'Projected spend · ' + money(projected) :
          !total ? 'No successful calls' : total !== priced ? 'Projection unavailable with incomplete pricing' :
            'Enter 1–100,000,000 calls and 1–365 days, in whole numbers.'}</output></div>
      <div className="insight-scroll" role="region" aria-label="Model cost history" tabIndex={0}>
        <table><thead><tr><th>Host</th><th>Model</th><th>Calls</th><th>Failed</th><th>Mean latency</th><th>Priced</th><th>Known spend</th><th>Per priced call</th></tr></thead>
          <tbody>{visible.map(r => <tr key={key(r)}><td>{r.host}</td><td>{r.model}</td><td>{r.calls}</td>
            <td>{r.failed}</td><td>{duration(r.latency)}</td><td>{r.priced}/{r.success}</td>
            <td>{money(r.cost)}</td><td>{money(r.average)}</td></tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>
}

function save(report: Report) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([exportSummary(report)], { type: 'application/json' }))
  link.download = 'sentra-insights-' + report.now + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export default function AgentInsights() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const [data, setData] = useState<{ rows: SessionView[]; now: number }>()
  const [usage, setUsage] = useState<Record<string, unknown> | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(true)
  const [agent, select] = useState('')
  const [days, windowSize] = useState(7)
  const [auto, toggle] = useState(false)
  const pending = useRef(false)
  const load = useCallback(async () => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      const [runs, models] = await Promise.allSettled([listSessions(), admin ? getModelUsage() : Promise.resolve(null)])
      if (runs.status === 'fulfilled' && Array.isArray(runs.value?.items)) {
        setData({ rows: runs.value.items, now: Date.now() })
        setError(false)
      } else setError(true)
      setUsage(null)
      if (models.status === 'fulfilled' && models.value) {
        try { endpoints(models.value); setUsage(models.value) } catch { setUsage(null) }
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [admin])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!auto) return
    const timer = setInterval(() => { if (!document.hidden) void load() }, 30000)
    return () => clearInterval(timer)
  }, [auto, load])
  const report = useMemo(() => data && analyze(data.rows, agent, days, data.now), [data, agent, days])
  const names = [...new Set([...(data?.rows.map(r => r.agent) ?? []), ...(agent ? [agent] : [])])].sort()
  return <div className="insights space-y-5">
    <header className="insight-line"><div><h1 className="sn-page-title">Agent insights</h1>
      <p className="sn-page-sub">Compare execution windows, investigate failures and estimate model spend.</p></div>
      <button className="zf-btn" disabled={busy} onClick={load}><RefreshCw size={15} />Refresh</button>
    </header>
    <div className="insight-line">
      <select className="sn-input" aria-label="Agent" value={agent} onChange={e => select(e.target.value)}>
        <option value="">All agents</option>{names.map(name => <option key={name}>{name}</option>)}
      </select>
      <select className="sn-input" aria-label="Window" value={days} onChange={e => windowSize(Number(e.target.value))}>
        <option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
      </select>
      <label><input type="checkbox" checked={auto} onChange={e => toggle(e.target.checked)} /> Refresh every 30s</label>
      <button className="zf-btn" disabled={!report} onClick={() => report && save(report)}><Download size={15} />Export summary</button>
    </div>
    {error && <p role="alert">Refresh failed. {report ? 'Showing the previous session snapshot.' : 'Session data unavailable.'}</p>}
    {busy && !report && <p role="status">Loading sessions…</p>}
    {report && <>
      <p>Visible sessions by start time · {timestamp(report.now)} · Compared with the preceding {days === 1 ? '24 hours' : days + ' days'}.
        {report.invalid > 0 && ' Excluded invalid or future starts: ' + report.invalid}</p>
      <div className="sn-stats">
        {[
          ['Runs', report.current.runs, report.previous.runs],
          ['Success', percent(report.current.successRate), percent(report.previous.successRate)],
          ['Failed or expired', report.current.failed, report.previous.failed],
          ['p95 elapsed', duration(report.current.p95), duration(report.previous.p95)],
        ].map(([title, value, previous]) => <div className="sn-stat" key={title}>
          <span className="sn-stat-label">{title}</span><strong className="sn-stat-value">{value}</strong><span>Previous · {previous}</span>
        </div>)}
      </div>
      <p>Success excludes {report.current.active} active and {report.current.cancelled} cancelled sessions.</p>
      {report.current.runs === 0 ? <p className="sn-empty">No runs started in this window.</p> : <>
        <Volume key={days} report={report} />
        <Versions key={JSON.stringify([days,agent,report.now])} report={report} />
        <section className="glass-panel insight-panel">
          <h2>Failure diagnostics</h2>
          {!report.failures.length ? <p>No failed or expired runs in this window.</p> :
            <p>Suggested checks based on status and error text. Open the latest example to confirm the cause.</p>}
          {report.failures.map(f => <div className="insight-line insight-incident" key={f.category}>
            <strong>{f.category} · {f.count}</strong><span>{failureHints[f.category]}</span>
            <Link className="auth-link" to={'/app/runs/' + encodeURIComponent(f.latestId)}>{f.agent} · {timestamp(Date.parse(f.at))} ↗</Link>
          </div>)}
        </section>
      </>}
    </>}
    {admin && (usage ? <CostPlanner raw={usage} /> : !busy && <p role="alert">Model usage unavailable.</p>)}
  </div>
}

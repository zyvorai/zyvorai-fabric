// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { RefreshCw } from 'lucide-react'
import { listAgents, listApprovals, listAudit, listSessions, type SessionView } from '../api/agents'
import { getUsage } from '../api/agentGateway'
import { useAuth } from '../contexts/AuthContext'
import { buildInbox } from '../lib/governance'
import { ancestry, quotaRows, timeline, validScope } from '../lib/controlReview'
import TimedGrant from './TimedGrant'
import KillSwitch from './KillSwitch'
import EvidencePack from './EvidencePack'
import '../styles/governance.css'

async function snapshot() {
  const since = new Date(Date.now() - 86400000).toISOString()
  const [runs, agents, approvals, audit, day, all] = await Promise.allSettled([
    listSessions(), listAgents(), listApprovals(), listAudit(250), getUsage(since), getUsage(),
  ])
  const missing = [runs, agents, approvals, audit, day, all].flatMap((item, index) =>
    item.status === 'rejected' ? [['sessions', 'registry', 'approvals', 'audit', 'daily usage', 'storage usage'][index]] : [])
  return {
    sessions: runs.status === 'fulfilled' ? runs.value.items : [],
    agents: agents.status === 'fulfilled' ? agents.value.items : [],
    approvals: approvals.status === 'fulfilled' ? approvals.value : [],
    audit: audit.status === 'fulfilled' ? audit.value : null,
    gauges: quotaRows(day.status === 'fulfilled' ? day.value : null, all.status === 'fulfilled' ? all.value : null),
    missing, time: Date.now(),
  }
}

type Report = Awaited<ReturnType<typeof snapshot>>

function Review({ session, report, admin }: { session: SessionView; report: Report; admin: boolean }) {
  const { path, incomplete } = ancestry(session, report.sessions)
  const events = timeline(session.id, report.approvals, report.audit?.items ?? [])
  const [phase, filter] = useState('')
  const phases = [...new Set(events.map(e => e.state))]
  const visible = events.filter(e => !phase || phase === e.state)
  const agent = report.agents.find(a => a.name === session.agent)
  const owner = session.user_id
  return <div className="gov-grid">
    <section className="glass-panel gov-box">
      <div className="gov-line"><h2>{session.agent} · {session.status}</h2>
        <Link className="auth-link" to={'/app/runs/' + encodeURIComponent(session.id)}>Open run</Link>
      </div>
      <p>Session owner {owner || 'unassigned'} · Version {session.agent_version}</p>
      <h3>Delegation path</h3>
      {incomplete && <p>Some parent sessions are unavailable or linked in a cycle.</p>}
      <ol className="gov-path">{path.map(s => <li key={s.id}>
        <Link className="auth-link" to={'/app/runs/' + encodeURIComponent(s.id)}>{s.agent} · {s.id.slice(0, 8)}</Link>
      </li>)}</ol>
      <div className="gov-line"><h3>Approval and audit history</h3>
        <select aria-label="Decision or phase" className="sn-input" value={phase} onChange={e => filter(e.target.value)}>
          <option value="">All phases</option>{phases.map(p => <option key={p}>{p}</option>)}
        </select>
      </div>
      <p>Includes visible decisions and up to 250 recent audit entries across sessions.</p>
      <ol className="gov-events" tabIndex={0} aria-label="Recent governance events">{visible.map((event, i) => <li key={i}>
        <strong>{event.state} · {event.label}</strong>
        <div>{new Date(event.at).toLocaleString()} · {event.source}</div>
      </li>)}</ol>
      {!visible.length && <p>No matching activity in this snapshot.</p>}
      <div className="gov-line">
        <Link className="auth-link" to="/app/approvals">Review pending approvals</Link>
        <Link className="auth-link" to="/app/agent-audit">Open audit journal</Link>
      </div>
    </section>
    <div className="space-y-4">
      {agent && <section className="glass-panel gov-box">
        <h2>Live deployment limits</h2>
        <p>Version {agent.version} · {agent.manifest.template}</p>
        <p>Concurrent sessions · {agent.manifest.max_concurrent_sessions ?? 'Runtime default'}</p>
        <p>Lifetime · {agent.manifest.ttl_seconds ? agent.manifest.ttl_seconds + ' seconds' : 'Runtime default'}</p>
        <Link className="auth-link" to="/app/marketplace">Manage deployments</Link>
      </section>}
      {admin && agent && owner && validScope(owner) && validScope(session.agent) ?
        <TimedGrant owner={owner} agent={session.agent} /> :
        <section className="glass-panel gov-box">Policy management requires an administrator, a deployed agent and an identified session owner.</section>}
    </div>
  </div>
}

export default function Governance() {
  const { user } = useAuth()
  const [report, setReport] = useState<Report>()
  const [loading, setLoading] = useState(true)
  const [selected, select] = useState('')
  const [query, search] = useState('')
  const load = useCallback(async () => {
    setLoading(true)
    setReport(await snapshot())
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])
  if (!report) return <p role="status">Loading governance…</p>
  const { pending } = buildInbox(report.approvals, report.sessions, report.time)
  const matches = report.sessions.filter(s =>
    [s.id, s.agent, s.user_id, s.status].some(v => v?.toLowerCase().includes(query.trim().toLowerCase())))
  const current = matches.find(s => s.id === selected) ?? matches[0]
  const chain = report.audit?.chain
  return <div className="gov space-y-5">
    <header className="gov-line">
      <div><h1 className="sn-page-title">Agent governance</h1>
        <p className="sn-page-sub">Snapshot at {new Date(report.time).toLocaleTimeString()} · Refresh to check for changes.</p></div>
      <button className="zf-btn" disabled={loading} onClick={load}><RefreshCw size={16} />Refresh</button>
    </header>
    {report.missing.length > 0 && <p role="alert">Unavailable data · {report.missing.join(', ')}</p>}
    <KillSwitch agents={report.agents.map(a => a.name)} admin={user?.role === 'admin'} />
    {user?.role === 'admin' && <EvidencePack />}
    <div className="gov-line">
      <h2>Your execution quotas</h2>
      <Link className="auth-link" to="/app/usage">Usage and budgets</Link>
    </div>
    <div className="sn-stats">
      {report.gauges.map(g => <div key={g.key} className="sn-stat">
        <span className="sn-stat-label">{g.label}</span>
        <span className="sn-stat-value" data-bad={g.tone === 'bad' || undefined}>{g.used.toLocaleString()} / {g.max?.toLocaleString() ?? 'Uncapped'}</span>
        {g.fraction !== null && <progress aria-label={g.label} value={g.fraction} max={1} />}
      </div>)}
    </div>
    <div className="glass-panel gov-box">
      <div className="gov-line"><h2>Decision queue</h2>
        <strong role="status">{chain?.chain_ok === true ? 'Audit chain verified' :
          chain?.chain_ok === false ? 'Audit chain broken at ' + (chain.broken_at ?? 'unknown entry') : 'Audit chain unavailable'}</strong>
      </div>
      {!report.missing.includes('approvals') && <p>{pending.length} pending · {pending.filter(p => p.overdue).length} waiting at least an hour</p>}
      {pending.slice(0, 5).map(({ approval, agent, waitingMs }) => <div className="gov-line" key={approval.id}>
        <span>{agent ?? 'Unknown agent'} · {approval.kind} · {Math.floor(waitingMs / 60000)} min</span>
        {agent ? <button className="zf-btn" onClick={() => { search(''); select(approval.session_id) }}>Inspect session</button> :
          <Link className="auth-link" to="/app/approvals">Open approvals</Link>}
      </div>)}
      <Link className="auth-link" to="/app/approvals">All decisions</Link>
    </div>
    <div className="gov-line">
      <input type="search" aria-label="Filter sessions" placeholder="Agent, session, owner or status" className="sn-input"
        value={query} onChange={e => { search(e.target.value); select('') }} />
      <select className="sn-input" aria-label="Session to inspect" value={current?.id ?? ''} onChange={e => select(e.target.value)}>
        {matches.map(s => <option key={s.id} value={s.id}>{s.agent} · {s.user_id ?? 'unassigned'} · {s.id.slice(0, 8)}</option>)}
      </select>
    </div>
    {current ? <Review key={JSON.stringify([current.id, current.agent, current.user_id, report.time])}
      session={current} report={report} admin={user?.role === 'admin'} /> : <p>No matching sessions.</p>}
  </div>
}

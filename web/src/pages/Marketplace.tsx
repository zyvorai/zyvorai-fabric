// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Activity, Braces, Database, RefreshCw, Search } from 'lucide-react'
import { deployAgent, listAgents, listSessions, type AgentRecord, type SessionView } from '../api/agents'
import { useAuth } from '../contexts/AuthContext'
import { catalog, deployment, matches, problem, settingsFor, type Starter } from '../lib/marketplace'
import { buildRegistry, reachSummary, REACH_LABEL } from '../lib/registry'
import { formatUserError } from '../utils/apiError'
import VersionHistory from './registry/VersionHistory'
import '../styles/marketplace.css'

function Configure({ item, agents, onClose, onCreated }: {
  item: Starter
  agents: AgentRecord[]
  onClose: () => void
  onCreated: (record: AgentRecord) => void
}) {
  const [settings, update] = useState(() => settingsFor(item))
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const warning = problem(settings, agents)
  async function submit() {
    if (busy || warning) return
    if (!review) { setReview(true); return }
    setBusy(true)
    setError('')
    try {
      const fresh = await listAgents()
      const body = deployment(item, settings, fresh.items)
      onCreated(await deployAgent(body))
    } catch (e) {
      setError(formatUserError(e))
      setReview(false)
    } finally { setBusy(false) }
  }
  return <section className="glass-panel market-config">
    <div className="market-line">
      <h2>{review ? 'Review deployment' : item.title}</h2>
      <button className="zf-btn" disabled={busy} onClick={onClose}>Back to catalog</button>
    </div>
    <p>{item.summary}</p>
    <div className="market-grid">
      <fieldset disabled={busy || review}>
        <label>Deployment name<input className="sn-input" value={settings.name}
          onChange={e => update({ ...settings, name: e.target.value })} /></label>
        <label>FluxVM template<input className="sn-input" value={settings.template}
          onChange={e => update({ ...settings, template: e.target.value })} /></label>
        <label>Session lifetime in seconds<input className="sn-input" type="number" min={30} max={3600} value={settings.ttl || ''}
          onChange={e => update({ ...settings, ttl: Number(e.target.value) })} /></label>
        <label>Concurrent sessions<input className="sn-input" type="number" min={1} max={16} value={settings.limit || ''}
          onChange={e => update({ ...settings, limit: Number(e.target.value) })} /></label>
        <label>Owner (person or team, optional)<input className="sn-input" maxLength={120} value={settings.owner}
          onChange={e => update({ ...settings, owner: e.target.value })} /></label>
        <label>Most requests per session (0 for no limit)<input className="sn-input" type="number" min={0} max={100000} value={settings.maxToolCalls}
          onChange={e => update({ ...settings, maxToolCalls: Number(e.target.value) })} /></label>
        <label>Prompt-injection check on responses
          <select className="sn-input" value={settings.injection}
            onChange={e => update({ ...settings, injection: e.target.value as typeof settings.injection })}>
            <option value="off">Off</option><option value="flag">Record only</option><option value="block">Block the response</option>
          </select></label>
        <label>Personal data in responses
          <select className="sn-input" value={settings.pii}
            onChange={e => update({ ...settings, pii: e.target.value as typeof settings.pii })}>
            <option value="off">Off</option><option value="flag">Record only</option><option value="redact">Redact before the agent sees it</option>
          </select></label>
      </fieldset>
      <div>
        <h3>Requested access</h3>
        <p>Node runtime · No credentials · No allowed hosts · Private networks off · No warm pool{settings.maxToolCalls > 0 ? ` · At most ${settings.maxToolCalls} requests per session` : ''}{settings.injection !== 'off' ? ` · Injection check: ${settings.injection}` : ''}{settings.pii !== 'off' ? ` · Personal data: ${settings.pii}` : ''}</p>
        <h3>Sample task</h3>
        <pre>{item.sample}</pre>
        <details><summary>Inspect {item.id}.mjs</summary><pre>{item.source}</pre></details>
      </div>
    </div>
    {warning && <p role="status">{warning}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="market-line">
      {review ? <button className="zf-btn" disabled={busy} onClick={() => setReview(false)}>Edit settings</button> :
        <span>Deployment registers the agent. Starting sessions is a separate action.</span>}
      <button className="zf-btn zf-btn-primary" disabled={busy || !!warning} onClick={submit}>
        {busy ? 'Deploying…' : review ? 'Deploy agent' : 'Review deployment'}
      </button>
    </div>
  </section>
}

export default function Marketplace() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const canDeploy = admin || user?.role === 'user'
  const [agents, setAgents] = useState<AgentRecord[]>([])
  const [sessions, setSessions] = useState<SessionView[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statsMissing, setStatsMissing] = useState(false)
  const [query, search] = useState('')
  const [category, filter] = useState('All')
  const [installed, showInstalled] = useState(false)
  const [active, configure] = useState<Starter | null>(null)
  const [created, setCreated] = useState<{ record: AgentRecord; sample: string } | null>(null)
  const [history, expand] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    const [a, s] = await Promise.allSettled([listAgents(), listSessions()])
    if (a.status === 'fulfilled') setAgents(a.value.items ?? [])
    setError(a.status === 'rejected' ? formatUserError(a.reason) : '')
    setStatsMissing(s.status !== 'fulfilled')
    setSessions(s.status === 'fulfilled' ? s.value.items ?? [] : [])
    setLoading(false)
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  const items = catalog.filter(item => (category === 'All' || item.category === category) &&
    matches(query, item.title, item.summary, item.id, item.category))
  const entries = buildRegistry(agents, sessions).filter(({ agent }) =>
    matches(query, agent.name, agent.version, agent.manifest.template, agent.manifest.runtime || 'node'))
  function switchTab(value: boolean) {
    showInstalled(value)
    search('')
    filter('All')
    expand('')
    setCreated(null)
  }

  return <div className="market space-y-5">
    <header>
      <h1 className="sn-page-title">Agent Marketplace</h1>
      <p className="sn-page-sub">Choose a built-in template or manage agents deployed on this runtime.</p>
    </header>
    {active ? <Configure item={active} agents={agents} onClose={() => configure(null)} onCreated={record => {
      switchTab(true)
      setCreated({ record, sample: active.sample })
      configure(null)
      setAgents(prev => [record, ...prev.filter(a => a.name !== record.name)])
      search(record.name)
    }} /> : <>
      <div className="market-line">
        <div className="market-tabs">
          <button aria-pressed={!installed} onClick={() => switchTab(false)}>Templates · {catalog.length}</button>
          <button aria-pressed={installed} onClick={() => switchTab(true)}>Deployments · {agents.length}</button>
        </div>
        <button className="zf-btn" onClick={refresh} disabled={loading}><RefreshCw size={15} /> Refresh</button>
      </div>
      {error && <p role="alert">Registry unavailable. {error}</p>}
      {created && <div className="glass-panel market-line market-success" role="status">
        <strong>Deployed {created.record.name} · {created.record.version}</strong>
        <Link className="zf-btn zf-btn-primary" to="/app/studio"
          state={{ deployment: created.record.name, sample: created.sample }}>Open sample in Studio</Link>
      </div>}
      <div className="market-line">
        <label className="sn-search"><Search size={16} />
          <input aria-label="Search marketplace" type="search" placeholder={installed ? 'Name, version or runtime' : 'Search templates'}
            value={query} onChange={e => search(e.target.value)} />
        </label>
        {!installed && <select className="sn-input" aria-label="Category" value={category} onChange={e => filter(e.target.value)}>
          <option value="All">All categories</option>
          {[...new Set(catalog.map(item => item.category))].map(name => <option key={name}>{name}</option>)}
        </select>}
      </div>
      {!installed && !canDeploy && <p>Ask an operator with deployment access to install a template.</p>}
      {installed && statsMissing && <p>Session statistics unavailable.</p>}
      {!installed ? <div className="market-cards">
        {items.map(item => {
          const Icon = item.category === 'Operations' ? Activity : item.category === 'Data' ? Database : Braces
          return <article key={item.id} className="glass-panel market-card">
            <div className="market-kind"><Icon size={19} />{item.category}</div>
            <h2>{item.title}</h2><p>{item.summary}</p>
            <details><summary>Sample input</summary><pre>{item.sample}</pre></details>
            <button className="zf-btn" disabled={!canDeploy || loading || !!error} onClick={() => configure(item)}>Configure</button>
          </article>
        })}
      </div> : entries.map(entry => {
        const { agent, reach } = entry
        return <section key={agent.name} className="glass-panel market-deployment">
          <div className="market-line">
            <h2>{agent.name}</h2>
            <code>Live · {agent.version}</code>
          </div>
          <p>{agent.manifest.runtime || 'node'} · {agent.manifest.template} · {REACH_LABEL[reach.tier]} · {reachSummary(reach)}</p>
          {!statsMissing && <p>{entry.runs} runs · {entry.completed} completed · {entry.active} active · {entry.failed} failed</p>}
          <details><summary>Deployment digest</summary><pre>{agent.digest_sha256}</pre></details>
          <div className="market-line">
            {admin && !statsMissing && <button className="zf-btn" aria-expanded={history === agent.name}
              onClick={() => expand(history === agent.name ? '' : agent.name)}>Version history</button>}
            <Link className="auth-link" to="/app/agents">Open registry</Link>
          </div>
          {admin && !statsMissing && history === agent.name && <VersionHistory entry={entry} onChanged={refresh} />}
        </section>
      })}
      {!(installed ? entries : items).length && <p className="sn-empty">{loading ? 'Loading…' :
        installed && !agents.length ? 'No deployments available.' : 'No matches. Try a different search.'}</p>}
    </>}
  </div>
}

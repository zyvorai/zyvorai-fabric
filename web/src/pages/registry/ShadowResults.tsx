// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { listShadowRuns, type ShadowRun } from '../../api/agentGateway'
import { ago } from '../../lib/agentOverview'
import { costLabel, headline, VERDICT_LABEL } from '../../lib/shadow'

/** The latest replay of this agent's past runs on another version. Refreshes while it is going. */
export default function ShadowResults({ agent, refresh }: { agent: string; refresh: number }) {
  const [run, setRun] = useState<ShadowRun | null>(null)
  const running = run?.status === 'running'

  useEffect(() => {
    let live = true
    const load = () => listShadowRuns(agent).then(r => { if (live) setRun(r.items[0] ?? null) }).catch(() => { if (live) setRun(null) })
    void load()
    const timer = running ? setInterval(() => void load(), 4000) : undefined
    return () => { live = false; if (timer) clearInterval(timer) }
  }, [agent, refresh, running])

  if (!run) return null
  return <section className="sn-shadow" aria-label="Latest replay">
    <h3 className="sn-section">Replay of version <code>{run.candidate_version.slice(0, 8)}</code></h3>
    <p role="status">{headline(run)} Started {ago(run.started_at)}.</p>
    <table className="sn-table">
      <caption className="sr-only">Each past run replayed on this version</caption>
      <thead><tr><th scope="col">Past run</th><th scope="col">Result</th><th scope="col">Cost</th><th scope="col">Replay</th></tr></thead>
      <tbody>{run.items.map(item => <tr key={item.baseline_session}>
        <td><Link className="auth-link" to={`/app/runs/${item.baseline_session}`}>{item.baseline_version.slice(0, 8)} · {item.baseline_status}</Link></td>
        <td>{VERDICT_LABEL[item.verdict]}{item.note ? ` (${item.note})` : ''}</td>
        <td>{costLabel(item.cost_ratio)}</td>
        <td>{item.candidate_session ? <Link className="auth-link" to={`/app/runs/${item.candidate_session}`}>Open</Link> : '–'}</td>
      </tr>)}</tbody>
    </table>
    <p className="sn-card-sub">Writes are refused during a replay, so a tool that must write shows as not finishing.</p>
  </section>
}

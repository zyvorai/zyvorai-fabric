// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useCallback, useEffect, useState } from 'react'
import { OctagonAlert } from 'lucide-react'
import { getHalt, haltAll, pauseAgent, resumeAgent, resumeAll, type HaltState } from '../api/agentGateway'
import { agentControls, EMPTY_HALT, haltHeadline, normaliseHalt } from '../lib/killSwitch'
import { formatUserError } from '../utils/apiError'

/** Emergency stop for every agent, and a pause switch per agent. Anyone can read it; only an admin can change it. */
export default function KillSwitch({ agents, admin }: { agents: string[]; admin: boolean }) {
  const [halt, setHalt] = useState<HaltState>(EMPTY_HALT)
  const [loaded, setLoaded] = useState(false)
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try { setHalt(normaliseHalt(await getHalt())); setError('') }
    catch (e) { setError(formatUserError(e)) }
    finally { setLoaded(true) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function run(action: () => Promise<unknown>, done: (result: unknown) => string) {
    if (busy) return
    setBusy(true); setError(''); setNote('')
    try { const result = await action(); setNote(done(result)); setConfirming(false); setReason('') }
    catch (e) { setError(formatUserError(e)) }
    finally { setBusy(false); await load() }
  }
  const cancelled = (r: unknown) => {
    const n = (r as { cancelled?: number } | undefined)?.cancelled ?? 0
    return n ? `Stopped. ${n} running ${n === 1 ? 'session was' : 'sessions were'} cancelled.` : 'Stopped. Nothing was running.'
  }

  return <section className="glass-panel gov-box" aria-labelledby="kill-switch-title">
    <div className="gov-line">
      <h2 id="kill-switch-title"><OctagonAlert size={18} aria-hidden /> Emergency stop</h2>
      <strong role="status" data-bad={!!halt.all || undefined}>{loaded ? haltHeadline(halt) : 'Checking…'}</strong>
    </div>
    {error && <p role="alert">{error}</p>}
    {note && <p role="status">{note}</p>}
    {admin ? <>
      {halt.all ?
        <div className="gov-line">
          <span>Stopped {new Date(halt.all.at).toLocaleString()}. New sessions are refused until you resume.</span>
          <button className="zf-btn" disabled={busy} onClick={() => run(resumeAll, () => 'Agents can start sessions again.')}>Resume all agents</button>
        </div> :
        <div className="gov-line">
          <input className="sn-input" aria-label="Reason for stopping" placeholder="Reason (shown to anyone who tries to start a run)"
            maxLength={300} value={reason} onChange={e => setReason(e.target.value)} />
          {confirming ?
            <>
              <button className="zf-btn zf-btn-danger" disabled={busy}
                onClick={() => run(() => haltAll(reason.trim()), cancelled)}>Stop every agent now</button>
              <button className="zf-btn" disabled={busy} onClick={() => setConfirming(false)}>Keep running</button>
            </> :
            <button className="zf-btn zf-btn-danger" onClick={() => setConfirming(true)}>Stop all agents…</button>}
        </div>}
      {confirming && !halt.all && <p>This cancels every running session and refuses new ones, including scheduled and triggered runs.</p>}
    </> : <p>Only an administrator can stop or resume agents.</p>}
    <h3>Pause one agent</h3>
    {agents.length === 0 && !Object.keys(halt.agents).length ? <p>No agents are deployed.</p> :
      <ul className="gov-path">{agentControls(agents, halt).map(c => <li key={c.name}>
        <span>{c.name}{c.paused ? ` · paused: ${c.paused.reason}` : ''}</span>
        {admin && (c.paused ?
          <button className="zf-btn" disabled={busy} onClick={() => run(() => resumeAgent(c.name), () => `${c.name} resumed.`)}>Resume</button> :
          <button className="zf-btn" disabled={busy || !!halt.all}
            onClick={() => run(() => pauseAgent(c.name, reason.trim() || 'paused by an operator'), cancelled)}>Pause</button>)}
      </li>)}</ul>}
  </section>
}

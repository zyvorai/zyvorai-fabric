// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useEffect, useState } from 'react'
import { getChangesetPolicy, removeChangesetPolicy, setChangesetPolicy } from '../api/agents'
import { describePolicy, type StoredPolicy } from '../lib/changesetPolicy'
import { grantBody, initialGrant, policyState, sameRevision } from '../lib/controlReview'
import { formatUserError } from '../utils/apiError'

export default function TimedGrant({ owner, agent }: { owner: string; agent: string }) {
  const [grant, change] = useState(initialGrant)
  const [stored, setStored] = useState<StoredPolicy | null | undefined>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState(false)
  const [reload, refresh] = useState(0)
  const [now, clock] = useState(Date.now)

  useEffect(() => {
    let live = true
    setStored(undefined)
    setError('')
    setReview(false)
    getChangesetPolicy(owner, agent).then(value => { if (live) setStored(value) })
      .catch(e => { if (live) setError(formatUserError(e)) })
    const timer = setInterval(() => clock(Date.now()), 10000)
    return () => { live = false; clearInterval(timer) }
  }, [owner, agent, reload])

  async function apply() {
    if (stored === undefined || busy) return
    setBusy(true)
    setError('')
    try {
      const current = await getChangesetPolicy(owner, agent)
      if (!sameRevision(current, stored)) {
        setStored(current)
        throw new Error('The policy changed. Review the current settings again.')
      }
      if (current) {
        await removeChangesetPolicy(owner, agent)
        setStored(null)
      } else {
        setStored(await setChangesetPolicy(owner, agent, grantBody(grant)))
      }
      clock(Date.now())
    } catch (e) { setError(formatUserError(e)) }
    finally { setBusy(false); setReview(false) }
  }

  return <section className="glass-panel gov-box">
    <h2>Changeset auto-approval</h2>
    <p>Applies to every session for <strong>{owner}</strong> using <strong>{agent}</strong>.</p>
    {error && <p role="alert">{error}</p>}
    {stored === undefined ? <p>Policy unavailable or loading.</p> : <>
      <strong>{policyState(stored, now)}</strong>
      {stored ? <>
        <p>Version {stored.policy.version} · {describePolicy(stored)}</p>
        {stored.policy.expires_at && <p>Expires {new Date(stored.policy.expires_at).toLocaleString()}</p>}
        <details><summary>Stored policy</summary><pre>{JSON.stringify(stored.policy, null, 2)}</pre></details>
      </> : <>
        <p>Only added files from successful commands qualify. Hidden paths, .key and .pem files are excluded.</p>
        <fieldset disabled={review || busy}>
          <label>Guest folder<input className="sn-input" value={grant.directory}
            onChange={e => change({ ...grant, directory: e.target.value })} /></label>
          {(['minutes', 'files', 'bytes'] as const).map(key => <label key={key}>Maximum {key}
            <input type="number" min={1} className="sn-input" value={grant[key] || ''}
              onChange={e => change({ ...grant, [key]: Number(e.target.value) })} /></label>)}
        </fieldset>
      </>}
      {review ? <>
        <p>{stored ? 'Remove this policy for future changesets?' :
          `Allow up to ${grant.files} additions totaling ${grant.bytes} bytes per eligible changeset under ${grant.directory} for ${grant.minutes} minutes without manual approval?`}</p>
        <div className="gov-line">
          <button className="zf-btn" disabled={busy} onClick={() => setReview(false)}>Cancel</button>
          <button className="zf-btn zf-btn-primary" disabled={busy} onClick={apply}>{stored ? 'Confirm removal' : 'Confirm grant'}</button>
        </div>
      </> : <button className="zf-btn" onClick={() => {
        try {
          if (!stored) grantBody(grant)
          setError('')
          setReview(true)
        } catch (e) { setError(formatUserError(e)) }
      }}>{stored ? 'Review removal' : 'Review timed grant'}</button>}
    </>}
    <button className="zf-btn" disabled={busy} onClick={() => refresh(n => n + 1)}>Reload policy</button>
  </section>
}

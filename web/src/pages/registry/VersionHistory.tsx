// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  listAgentVersions,
  listEvalRuns,
  promoteAgentVersion,
  startShadowRun,
  type AgentVersions,
  type EvalRun,
} from '../../api/agentGateway'
import { useToastContext } from '../../contexts/ToastContext'
import { ago } from '../../lib/agentOverview'
import { latestRatePerVersion, promoteVerdict } from '../../lib/promote'
import type { RegistryEntry } from '../../lib/registry'
import { formatUserError } from '../../utils/apiError'
import { toastFailure } from '../../utils/toastError'
import { Notice, Pill } from '../../components/ui'
import ShadowResults from './ShadowResults'

/** Every deployed version of one agent, newest first. An admin can make any of them live (a rollback is
 *  making an older one live); the latest eval of each version is shown, and a version the evals do not back asks for a second click.
 *  The runtime enforces the same rule (`require_eval`), so a direct API call cannot skip it by accident. */
export default function VersionHistory({ entry, onChanged }: { entry: RegistryEntry; onChanged: () => void }) {
  const toast = useToastContext()
  const name = entry.agent.name
  const [data, setData] = useState<AgentVersions | null>(null)
  const [runs, setRuns] = useState<EvalRun[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [gateWhy, setGateWhy] = useState<string | null>(null)
  const [replays, setReplays] = useState(0)

  const load = useCallback(async () => {
    const [v, r] = await Promise.allSettled([listAgentVersions(name), listEvalRuns()])
    if (v.status === 'fulfilled') {
      setData(v.value)
      setError(null)
    } else {
      setError(formatUserError(v.reason))
    }
    if (r.status === 'fulfilled') setRuns(r.value.items ?? [])
  }, [name])

  useEffect(() => {
    void load()
  }, [load])

  const rates = useMemo(() => latestRatePerVersion(runs, name), [runs, name])
  const stats = useMemo(() => new Map(entry.versions.map((v) => [v.version, v])), [entry.versions])

  /** `enforce` asks the runtime to refuse a version the evals do not back; the override click sends it off. */
  const replay = async (version: string) => {
    setBusy(version)
    try {
      await startShadowRun(name, version)
      toast.success('Replaying recent runs on this version. Results appear below.')
      setReplays((n) => n + 1)
    } catch (e) {
      toastFailure(toast, 'Could not start the replay', e)
    } finally {
      setBusy(null)
    }
  }

  const promote = async (version: string, enforce: boolean) => {
    setBusy(version)
    try {
      await promoteAgentVersion(name, version, enforce)
      toast.success(`Version ${version.slice(0, 8)} is live`)
      setConfirm(null)
      setGateWhy(null)
      await load()
      onChanged()
    } catch (e) {
      const why = formatUserError(e)
      if (enforce && why.includes('eval gate')) {
        setConfirm(version)
        setGateWhy(why.replace(/^.*eval gate:\s*/, ''))
      } else {
        toastFailure(toast, 'Could not change the live version', e)
      }
    } finally {
      setBusy(null)
    }
  }

  if (error) return <Notice tone="error">Could not load versions: {error}</Notice>
  if (!data) return <p className="sn-empty">Loading…</p>

  return (
    <>
    <ul className="sn-history" aria-label={`Versions of ${name}`}>
      {data.items.map((v) => {
        const live = v.version === data.live
        const verdict = live ? null : promoteVerdict(rates, data.live, v.version)
        const stat = stats.get(v.version)
        const rate = rates.get(v.version)
        return (
          <li key={v.version} data-live={live || undefined}>
            <div className="sn-history-row">
              <code>{v.version.slice(0, 8)}</code>
              <span>{ago(v.created_at)}</span>
              <span>{stat ? `${stat.runs} run${stat.runs === 1 ? '' : 's'}` : 'no runs'}</span>
              <span title="Pass rate of the latest eval on this version">{rate === undefined ? 'no eval' : `eval ${rate}%`}</span>
              <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" disabled={busy !== null}
                title="Run this agent's recent finished runs again on this version (writes are refused) and compare"
                onClick={() => void replay(v.version)}>Replay recent runs</button>
              {live ? (
                <Pill tone="live">live</Pill>
              ) : (
                <button
                  type="button"
                  className="zf-btn zf-btn-ghost zf-btn-sm"
                  disabled={busy !== null}
                  onClick={() => {
                    if (confirm === v.version) void promote(v.version, false)
                    else if (verdict?.kind === 'regression') setConfirm(v.version)
                    else void promote(v.version, true)
                  }}
                >
                  {confirm === v.version ? 'Make live anyway' : 'Make live'}
                </button>
              )}
            </div>
            {confirm === v.version && gateWhy ? (
              <p className="sn-card-warn" role="alert">
                The runtime held this back: {gateWhy}.
              </p>
            ) : null}
            {!gateWhy && verdict?.kind === 'regression' && confirm === v.version ? (
              <p className="sn-card-warn" role="alert">
                Its latest eval passes {verdict.drop} points less often than the live version ({verdict.rate}% against{' '}
                {verdict.liveRate}%).
              </p>
            ) : null}
          </li>
        )
      })}
    </ul>
    <ShadowResults agent={name} refresh={replays} />
    </>
  )
}

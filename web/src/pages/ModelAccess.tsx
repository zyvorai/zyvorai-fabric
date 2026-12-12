// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ShieldOff } from 'lucide-react'
import { listModelGrants, revokeModelGrant, type ModelGrant } from '../api/agentGateway'
import { useToastContext } from '../contexts/ToastContext'
import { ago } from '../lib/agentOverview'
import { groupByHost, isGrantKey } from '../lib/modelAccess'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'
import { Notice } from '../components/ui'

/** Where agents are allowed to send text to a model. Each row was approved once; revoking it makes the next call ask again. */
export default function ModelAccess() {
  const toast = useToastContext()
  const [grants, setGrants] = useState<ModelGrant[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmKey, setConfirmKey] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setGrants((await listModelGrants()).items)
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const groups = useMemo(() => groupByHost(grants ?? []), [grants])

  const revoke = async (key: string) => {
    if (!isGrantKey(key)) return
    if (confirmKey !== key) {
      setConfirmKey(key)
      return
    }
    try {
      await revokeModelGrant(key)
      toast.success('Access revoked. The next call will ask for approval again.')
      setConfirmKey(null)
      await load()
    } catch (e) {
      toastFailure(toast, 'Could not revoke access', e)
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Model access</h1>
        <p className="sn-page-sub">
          Every place an agent may send text to a model, grouped by endpoint. Each was approved once. Revoke one and the next call asks again.
        </p>
      </header>

      {error ? <Notice tone="error">Could not load model access: {error}</Notice> : null}
      {grants === null && !error ? <p className="sn-empty">Loading…</p> : null}
      {grants?.length === 0 ? <p className="sn-empty">Nothing approved yet. The first call that needs a model will ask.</p> : null}

      {groups.map((grp) => (
        <section key={grp.host} className="glass-panel p-6">
          <h2 className="sn-section">{grp.host}</h2>
          <ul className="sn-grants">
            {grp.grants.map((g) => (
              <li key={g.key}>
                <div>
                  <strong>{g.use_case}</strong>
                  <span className="sn-row-meta">
                    {' '}
                    · {g.model} · credential {g.credential} · approved {ago(g.approved_at)}
                  </span>
                </div>
                <button
                  type="button"
                  className="zf-btn zf-btn-ghost zf-btn-sm"
                  aria-label={`Revoke ${g.use_case} on ${g.host}`}
                  onClick={() => void revoke(g.key)}
                >
                  <ShieldOff className="w-4 h-4" aria-hidden /> {confirmKey === g.key ? 'Revoke for good' : 'Revoke'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

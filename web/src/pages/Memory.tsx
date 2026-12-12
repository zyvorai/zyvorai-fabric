// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Check, Trash2, X } from 'lucide-react'
import {
  acceptMemory,
  deleteMemoryEntry,
  getMemory,
  pinMemory,
  rejectMemory,
  setMemoryEnabled,
  type MemoryView,
} from '../api/agentGateway'
import { useToastContext } from '../contexts/ToastContext'
import { ago } from '../lib/agentOverview'
import { splitMemory } from '../lib/triggers'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'
import { Notice } from '../components/ui'

export default function Memory() {
  const toast = useToastContext()
  const [view, setView] = useState<MemoryView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, search] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setView(await getMemory())
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const { proposed, kept } = useMemo(() => splitMemory(view?.items ?? view?.entries ?? [], view?.proposals), [view])
  const filtered = kept.filter(item => item.text.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await load()
    } catch (e) {
      toastFailure(toast, label, e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-page-title">Memory</h1>
          <p className="sn-page-sub">What agents remember about you between runs. Review suggestions before keeping them.</p>
        </div>
        {view ? (
          <label className="sn-switch">
            <input
              type="checkbox"
              checked={view.enabled}
              disabled={busy}
              onChange={(e) => void act('Could not change memory', () => setMemoryEnabled(e.target.checked))}
            />
            <span>{view.enabled ? 'Memory is on' : 'Memory is off'}</span>
          </label>
        ) : null}
      </header>

      <Link className="auth-link" to="/app/knowledge">Search local documents in Knowledge</Link>
      {error ? (
        <Notice tone="error">
          Could not load memory: {error}
        </Notice>
      ) : null}

      <section className="glass-panel p-6">
        <h2 className="sn-section">Suggested ({proposed.length})</h2>
        {proposed.length === 0 ? (
          <p className="sn-empty">{view ? 'No suggestions waiting.' : 'Loading…'}</p>
        ) : (
          <ul className="sn-mem">
            {proposed.map((e) => (
              <li key={e.id}>
                <span>{e.tainted && <strong>Untrusted source · </strong>}{e.text}</span>
                <span className="sn-row-meta">{e.created_at ? ago(e.created_at) : ''}</span>
                <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" disabled={busy} onClick={() => void act('Could not reject', () => rejectMemory(e.id))}>
                  <X className="w-4 h-4" aria-hidden /> Reject
                </button>
                <button type="button" className="zf-btn zf-btn-primary zf-btn-sm" disabled={busy} onClick={() => void act('Could not accept', () => acceptMemory(e.id))}>
                  <Check className="w-4 h-4" aria-hidden /> Keep
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="glass-panel p-6">
        <h2 className="sn-section">Remembered ({kept.length})</h2>
        <input type="search" className="sn-input" aria-label="Search remembered notes" placeholder="Search remembered notes"
          value={query} onChange={e => search(e.target.value)} />
        {filtered.length === 0 ? (
          <p className="sn-empty">{view ? query ? 'No matching notes.' : 'Nothing remembered yet.' : 'Loading…'}</p>
        ) : (
          <ul className="sn-mem">
            {filtered.map((e) => (
              <li key={e.id}>
                <span>{e.tainted && <strong>Untrusted source · </strong>}{e.text}
                  {e.expires_at && <small className="block">Expires {new Date(e.expires_at).toLocaleString()}</small>}
                </span>
                <button className="zf-btn zf-btn-sm" disabled={busy} onClick={() => void act('Could not update pin', () => pinMemory(e.id, !e.pinned))}>
                  {e.pinned ? 'Unpin' : 'Pin'}
                </button>
                <span className="sn-row-meta">{e.created_at ? ago(e.created_at) : ''}</span>
                <button
                  type="button"
                  className="zf-btn zf-btn-ghost zf-btn-sm"
                  aria-label="Forget this"
                  disabled={busy}
                  onClick={() => void act('Could not forget', () => deleteMemoryEntry(e.id))}
                >
                  <Trash2 className="w-4 h-4" aria-hidden /> Forget
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Check, ChevronDown, X } from 'lucide-react'
import {
  decideApproval,
  getSessionCockpit,
  listApprovals,
  listSessions,
  type ApprovalItem,
  type SessionView,
} from '../api/agents'
import { ChangesetDiff } from '../components/merion/ChangesetDiff'
import { ago } from '../lib/agentOverview'
import { buildInbox, type InboxItem } from '../lib/governance'
import { formatDuration } from '../lib/runTrace'
import { useToastContext } from '../contexts/ToastContext'
import { toastFailure } from '../utils/toastError'
import { formatUserError } from '../utils/apiError'

type Tab = 'pending' | 'decided'

function ApprovalCard({
  item,
  onDecided,
}: {
  item: InboxItem
  onDecided: () => void
}) {
  const toast = useToastContext()
  const { approval: a } = item
  const [open, setOpen] = useState(false)
  const [planned, setPlanned] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const toggle = async () => {
    const next = !open
    setOpen(next)
    if (next && planned === null && a.kind === 'changeset') {
      setLoading(true)
      try {
        const cockpit = await getSessionCockpit(a.session_id)
        setPlanned(cockpit.pending_approvals?.find((p) => p.id === a.id)?.planned_action ?? false)
      } catch (e) {
        toastFailure(toast, 'Could not load the changes', e)
        setPlanned(false)
      } finally {
        setLoading(false)
      }
    }
  }

  const decide = async (decision: 'approved' | 'denied') => {
    setBusy(true)
    try {
      await decideApproval(a.id, { decision, comment: `console ${decision}` })
      toast.success(decision === 'approved' ? 'Approved' : 'Denied')
      onDecided()
    } catch (e) {
      toastFailure(toast, 'Approval decision failed', e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="glass-panel sn-appr" data-overdue={item.overdue || undefined}>
      <div className="sn-appr-head">
        <div className="sn-appr-main">
          <strong>{a.subject || a.kind}</strong>
          <span>{a.prompt}</span>
          <span className="sn-appr-meta">
            {item.agent ? <Link to={`/app/runs/${a.session_id}`} className="auth-link">{item.agent}</Link> : 'unknown agent'} ·
            waiting {formatDuration(item.waitingMs)}
            {item.overdue ? ' · overdue' : ''}
          </span>
        </div>
        <div className="sn-appr-actions">
          <button type="button" className="zf-btn zf-btn-ghost" onClick={() => void toggle()} aria-expanded={open}>
            Review <ChevronDown className="w-4 h-4" aria-hidden />
          </button>
          <button type="button" className="zf-btn zf-btn-ghost" disabled={busy} onClick={() => void decide('denied')}>
            <X className="w-4 h-4" aria-hidden /> Deny
          </button>
          <button type="button" className="zf-btn zf-btn-primary" disabled={busy} onClick={() => void decide('approved')}>
            <Check className="w-4 h-4" aria-hidden /> Approve
          </button>
        </div>
      </div>
      {open ? (
        <div className="sn-appr-body">
          {loading ? <p className="sn-empty">Loading the changes…</p> : null}
          {!loading && planned ? <ChangesetDiff planned={planned} /> : null}
          {!loading && planned === false ? (
            <p className="sn-empty">
              {a.kind === 'changeset' ? 'No change details are available for this approval.' : 'This approval has no file changes to show.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

export default function Approvals() {
  const [approvals, setApprovals] = useState<ApprovalItem[]>([])
  const [sessions, setSessions] = useState<SessionView[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [tab, setTab] = useState<Tab>('pending')

  const load = useCallback(async () => {
    const [a, s] = await Promise.allSettled([listApprovals(), listSessions()])
    if (a.status === 'fulfilled') setApprovals(a.value ?? [])
    if (s.status === 'fulfilled') setSessions(s.value.items ?? [])
    setError(a.status === 'rejected' ? formatUserError(a.reason) : null)
    setLoaded(true)
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [load])

  const inbox = useMemo(() => buildInbox(approvals, sessions), [approvals, sessions])
  const list = tab === 'pending' ? inbox.pending : inbox.decided

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Approvals</h1>
        <p className="sn-page-sub">What your agents want to do and are waiting on you for. The longest wait comes first.</p>
      </header>

      <div className="sn-seg" role="group" aria-label="Show">
        <button type="button" className="sn-seg-btn" aria-pressed={tab === 'pending'} onClick={() => setTab('pending')}>
          Waiting ({inbox.pending.length})
        </button>
        <button type="button" className="sn-seg-btn" aria-pressed={tab === 'decided'} onClick={() => setTab('decided')}>
          Decided
        </button>
      </div>

      {error ? (
        <div className="sn-note" role="alert">
          Could not load approvals: {error}
        </div>
      ) : null}

      {list.length === 0 ? (
        <p className="sn-empty">
          {!loaded ? 'Loading…' : tab === 'pending' ? 'Nothing is waiting on you.' : 'No decisions yet.'}
        </p>
      ) : tab === 'pending' ? (
        <ul className="sn-appr-list">
          {list.map((i) => (
            <ApprovalCard key={i.approval.id} item={i} onDecided={() => void load()} />
          ))}
        </ul>
      ) : (
        <div className="glass-panel sn-table-wrap">
          <table className="sn-table">
            <thead>
              <tr>
                <th>What</th>
                <th>Agent</th>
                <th>Decision</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ approval: a, agent }) => (
                <tr key={a.id}>
                  <td>
                    {a.subject || a.kind}
                    <span className="sn-table-sub">{a.prompt}</span>
                  </td>
                  <td>{agent ?? '–'}</td>
                  <td>
                    <span className={`sn-pill sn-pill-${a.status === 'approved' ? 'ok' : a.status === 'denied' ? 'bad' : 'idle'}`}>
                      {a.status}
                    </span>
                  </td>
                  <td>{ago(a.decided_at ?? a.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

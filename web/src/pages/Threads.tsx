// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Search, Trash2 } from 'lucide-react'
import { deleteThread, listThreads, threadMessages, type Thread, type ThreadMessage } from '../api/agentGateway'
import { useToastContext } from '../contexts/ToastContext'
import { ago } from '../lib/agentOverview'
import { ROLE_LABEL, filterThreads, sortThreads, threadTitle } from '../lib/threads'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'
import { Notice } from '../components/ui'

/** Conversations people have had with agents. Pick one to read it; the run behind a message is one click away. */
export default function Threads() {
  const toast = useToastContext()
  const [threads, setThreads] = useState<Thread[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ThreadMessage[] | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setThreads((await listThreads()).items)
      setError(null)
    } catch (e) {
      setError(formatUserError(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!openId) return
    let cancelled = false
    setMessages(null)
    threadMessages(openId)
      .then((r) => !cancelled && setMessages(r.items))
      .catch((e) => {
        if (cancelled) return
        setMessages([])
        toastFailure(toast, 'Could not load the conversation', e)
      })
    return () => {
      cancelled = true
    }
  }, [openId, toast])

  const rows = useMemo(() => filterThreads(sortThreads(threads ?? []), query), [threads, query])
  const open = threads?.find((t) => t.id === openId) ?? null

  const remove = async (id: string) => {
    if (confirmId !== id) {
      setConfirmId(id)
      return
    }
    try {
      await deleteThread(id)
      setConfirmId(null)
      if (openId === id) setOpenId(null)
      await load()
    } catch (e) {
      toastFailure(toast, 'Could not delete the conversation', e)
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Conversations</h1>
        <p className="sn-page-sub">Chats people have had with agents. Open one to read it.</p>
      </header>

      <label className="sn-search">
        <Search className="w-4 h-4" aria-hidden />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, agent, owner…" aria-label="Search conversations" />
      </label>

      {error ? <Notice tone="error">Could not load conversations: {error}</Notice> : null}

      <div className="sn-threads">
        <section className="glass-panel sn-table-wrap" aria-label="Conversations">
          {threads === null ? <p className="sn-empty p-6">Loading…</p> : null}
          {threads && rows.length === 0 ? <p className="sn-empty p-6">{threads.length === 0 ? 'No conversations yet.' : 'No conversations match.'}</p> : null}
          <ul className="sn-thread-list">
            {rows.map((t) => (
              <li key={t.id} data-open={t.id === openId || undefined}>
                <button type="button" className="sn-thread-pick" aria-pressed={t.id === openId} onClick={() => setOpenId(t.id)}>
                  <span className="sn-thread-title">{threadTitle(t)}</span>
                  <span className="sn-row-meta">
                    {t.agent ?? 'agent'} · {t.user_id}
                    {t.message_count !== undefined ? ` · ${t.message_count} message${t.message_count === 1 ? '' : 's'}` : ''}
                    {t.updated_at ? ` · ${ago(t.updated_at)}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="glass-panel p-6" aria-label="Transcript">
          {!open ? (
            <p className="sn-empty">Pick a conversation to read it.</p>
          ) : (
            <>
              <div className="sn-goal-head">
                <h2 className="sn-section">{threadTitle(open)}</h2>
                <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" onClick={() => void remove(open.id)}>
                  <Trash2 className="w-4 h-4" aria-hidden /> {confirmId === open.id ? 'Delete for good' : 'Delete'}
                </button>
              </div>
              {messages === null ? <p className="sn-empty">Loading…</p> : null}
              {messages?.length === 0 ? <p className="sn-empty">No messages.</p> : null}
              <ol className="sn-transcript">
                {messages?.map((m) => (
                  <li key={m.id} data-role={m.role}>
                    <span className="sn-row-meta">
                      {ROLE_LABEL[m.role]}
                      {m.created_at ? ` · ${ago(m.created_at)}` : ''}
                      {m.session_id ? (
                        <>
                          {' · '}
                          <Link to={`/app/runs/${m.session_id}`} className="sn-table-link">
                            run
                          </Link>
                        </>
                      ) : null}
                    </span>
                    <p>{m.text}</p>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Calendar, FolderOpen, Trash2, Webhook } from 'lucide-react'
import { deleteTrigger, listTriggers, type TriggerItem } from '../api/agents'
import { deleteSchedule, listSchedules, type Schedule } from '../api/agentGateway'
import { useAuth } from '../contexts/AuthContext'
import { useToastContext } from '../contexts/ToastContext'
import { ago } from '../lib/agentOverview'
import { unifyTriggers, type TriggerKind, type UnifiedTrigger } from '../lib/triggers'
import { formatUserError } from '../utils/apiError'
import { toastFailure } from '../utils/toastError'

const ICON = { schedule: Calendar, webhook: Webhook, folder: FolderOpen } as const
const KIND_LABEL: Record<TriggerKind, string> = { schedule: 'Schedule', webhook: 'Webhook', folder: 'Folder' }

function until(iso: string): string {
  const ms = Date.parse(iso) - Date.now()
  if (Number.isNaN(ms)) return ''
  if (ms <= 0) return 'due now'
  const m = Math.round(ms / 60000)
  return m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.round(m / 60)} h` : `in ${Math.round(m / 1440)} d`
}

export default function Triggers() {
  const toast = useToastContext()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [triggers, setTriggers] = useState<TriggerItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const [s, t] = await Promise.allSettled([listSchedules(), listTriggers()])
    if (s.status === 'fulfilled') setSchedules(s.value.items ?? [])
    if (t.status === 'fulfilled') setTriggers(t.value.items ?? [])
    const failed = [s, t].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
    setError(failed ? formatUserError(failed.reason) : null)
    setLoaded(true)
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 15000)
    return () => clearInterval(timer)
  }, [load])

  const list = useMemo(() => unifyTriggers(schedules, triggers), [schedules, triggers])

  const remove = async (t: UnifiedTrigger) => {
    if (!window.confirm(`Delete this ${KIND_LABEL[t.kind].toLowerCase()} for ${t.agent}? Runs it already started are not affected.`)) return
    try {
      await (t.source === 'schedule' ? deleteSchedule(t.id) : deleteTrigger(t.id))
      toast.success('Deleted')
      void load()
    } catch (e) {
      toastFailure(toast, 'Could not delete', e)
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="sn-page-title">Triggers</h1>
        <p className="sn-page-sub">What starts your agents without you: schedules, webhooks and watched folders.</p>
      </header>

      {error ? (
        <div className="sn-note" role="alert">
          Some triggers could not be loaded: {error}
        </div>
      ) : null}

      {list.length === 0 ? (
        <p className="sn-empty">{loaded ? 'Nothing starts an agent automatically yet.' : 'Loading…'}</p>
      ) : (
        <ul className="sn-trigs">
          {list.map((t) => {
            const Icon = ICON[t.kind]
            const canDelete = t.source === 'trigger' || isAdmin
            return (
              <li key={t.key} className="glass-panel sn-trig" data-off={!t.enabled || undefined}>
                <Icon className="w-5 h-5 sn-trig-icon" aria-hidden />
                <div className="sn-trig-main">
                  <strong>{t.agent}</strong>
                  <span>{t.when}</span>
                  {t.error ? <span className="sn-trig-err">Last attempt failed: {t.error}</span> : null}
                </div>
                <div className="sn-trig-meta">
                  <span className="sn-pill sn-pill-idle">{KIND_LABEL[t.kind]}</span>
                  {!t.enabled ? <span className="sn-pill sn-pill-idle">paused</span> : null}
                  <span>
                    {t.nextRunAt
                      ? `Next ${until(t.nextRunAt)}`
                      : t.lastRunAt
                        ? `Last ${ago(t.lastRunAt)} · ${t.runs ?? 0} runs`
                        : t.runs === null
                          ? ''
                          : 'Never run'}
                  </span>
                </div>
                {canDelete ? (
                  <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm" aria-label={`Delete trigger for ${t.agent}`} onClick={() => void remove(t)}>
                    <Trash2 className="w-4 h-4" aria-hidden />
                  </button>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

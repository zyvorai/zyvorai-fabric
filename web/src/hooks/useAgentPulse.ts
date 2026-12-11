// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useState } from 'react'
import { listApprovals, listSessions } from '../api/agents'
import { pulseOf, type AgentPulse } from '../lib/agentOverview'

const EMPTY: AgentPulse = { active: [], pending: [] }

/** Running agents and waiting approvals, refreshed every few seconds while the tab is visible. */
export function useAgentPulse(intervalMs = 5000): AgentPulse {
  const [pulse, setPulse] = useState<AgentPulse>(EMPTY)

  useEffect(() => {
    let alive = true
    const tick = async () => {
      if (document.visibilityState === 'hidden') return
      const [s, a] = await Promise.allSettled([listSessions(), listApprovals()])
      if (!alive) return
      // Keep the last good answer for a source that failed, so one blip does not blank the bar.
      setPulse((prev) =>
        pulseOf(
          s.status === 'fulfilled' ? (s.value.items ?? []) : prev.active,
          a.status === 'fulfilled' ? (a.value ?? []) : prev.pending,
        ),
      )
    }
    void tick()
    const t = setInterval(() => void tick(), intervalMs)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [intervalMs])

  return pulse
}

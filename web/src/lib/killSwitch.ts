// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { HaltInfo, HaltState } from '../api/agentGateway'

export const EMPTY_HALT: HaltState = { all: null, agents: {} }

/** Normalises what the runtime returns, so a missing field never breaks the page. */
export function normaliseHalt(raw: Partial<HaltState> | null | undefined): HaltState {
  return { all: raw?.all ?? null, agents: raw?.agents ?? {} }
}

export interface AgentControl {
  name: string
  paused: HaltInfo | null
}

/** One row per deployed agent, paused ones first, then by name. */
export function agentControls(names: string[], halt: HaltState): AgentControl[] {
  const unique = [...new Set([...names, ...Object.keys(halt.agents)])]
  return unique
    .map(name => ({ name, paused: halt.agents[name] ?? null }))
    .sort((a, b) => Number(!!b.paused) - Number(!!a.paused) || a.name.localeCompare(b.name))
}

/** The sentence at the top of the card. */
export function haltHeadline(halt: HaltState): string {
  if (halt.all) return `All agents are stopped: ${halt.all.reason}`
  const n = Object.keys(halt.agents).length
  if (n) return `${n} ${n === 1 ? 'agent is' : 'agents are'} paused`
  return 'All agents are running'
}

export function isHalted(halt: HaltState): boolean {
  return !!halt.all || Object.keys(halt.agents).length > 0
}

// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { Thread, ThreadMessage } from '../api/agentGateway'

const when = (t: Thread): number => Date.parse(t.updated_at ?? t.created_at ?? '') || 0

/** Most recently active first. */
export function sortThreads(threads: Thread[]): Thread[] {
  return [...threads].sort((a, b) => when(b) - when(a))
}

/** The title, or the start of the first message's worth of context when a client never named the thread. */
export function threadTitle(t: Thread): string {
  const title = t.title?.trim()
  return title ? title : `Conversation with ${t.agent ?? 'an agent'}`
}

/** Threads matching a search over title, agent and owner. */
export function filterThreads(threads: Thread[], query: string): Thread[] {
  const q = query.trim().toLowerCase()
  if (!q) return threads
  return threads.filter((t) => [threadTitle(t), t.agent, t.user_id].some((v) => (v ?? '').toLowerCase().includes(q)))
}

export const ROLE_LABEL: Record<ThreadMessage['role'], string> = {
  user: 'User',
  assistant: 'Agent',
  system: 'System',
}

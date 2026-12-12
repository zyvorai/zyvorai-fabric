// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import type { ApprovalItem, AuditRow, SessionView } from '../api/agents'
import type { UsageView } from '../api/agentGateway'
import type { StoredPolicy } from './changesetPolicy'
import { usageGauges } from './governance'

export function quotaRows(day: UsageView | null, all: UsageView | null) {
  const daily = day ? usageGauges(day).filter(g => g.key !== 'artifacts') : []
  const stored = all ? usageGauges(all).filter(g => g.key === 'artifacts') : []
  return [...daily, ...stored]
}

export function timeline(id: string, approvals: ApprovalItem[], rows: AuditRow[]) {
  const events = rows.filter(r => r.session_id === id).map(r => ({
    at: r.at, label: r.action, state: r.phase, source: 'Audit ' + r.seq,
  }))
  for (const item of approvals.filter(a => a.session_id === id)) {
    events.push({ at: item.created_at, label: item.kind, state: 'Requested', source: item.id })
    if (item.decided_at) events.push({ at: item.decided_at, label: item.kind, state: item.status, source: item.id })
  }
  return events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

export function ancestry(session: SessionView, sessions: SessionView[]) {
  const byId = new Map(sessions.map(s => [s.id, s]))
  const path = [session]
  const visited = new Set([session.id])
  let parent = session.parent_session_id
  while (parent) {
    const item = byId.get(parent)
    if (!item || visited.has(parent)) return { path, incomplete: true }
    path.unshift(item)
    visited.add(parent)
    parent = item.parent_session_id
  }
  return { path, incomplete: false }
}

export function validScope(value: string) {
  return /^[a-zA-Z0-9._-]{1,128}$/.test(value) && value !== '.' && value !== '..'
}

export interface Grant {
  directory: string
  minutes: number
  files: number
  bytes: number
}

export const initialGrant: Grant = { directory: '/work/reports', minutes: 15, files: 1, bytes: 16384 }

export function grantBody(grant: Grant) {
  const { directory, minutes, files, bytes } = grant
  if (!/^\/work(?:\/[a-zA-Z0-9_-]+)+$/.test(directory)) throw new Error('Select a subdirectory of /work using simple folder names.')
  for (const [label, n, max] of [['Minutes', minutes, 1440], ['Files', files, 25], ['Bytes', bytes, 1048576]] as const) {
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(label + ' must be a whole number from 1 to ' + max + '.')
  }
  return {
    id: 'studio-timed-additions', paths: [directory], kinds: ['added'], max_files: files,
    max_bytes: bytes, require_exit_code: 0, ttl_minutes: minutes,
    deny_globs: ['*/.*', '*.key', '*.pem'],
  }
}

export function policyState(p: StoredPolicy | null, now: number) {
  if (!p) return 'No stored grant'
  if (!p.policy.expires_at) return 'Standing grant'
  const expires = Date.parse(p.policy.expires_at)
  if (!Number.isFinite(expires)) return 'Unknown expiry'
  return expires <= now ? 'Expired' : 'Timed grant'
}

export function sameRevision(a: StoredPolicy | null, b: StoredPolicy | null) {
  if (!a || !b) return a === b
  return a.user_id === b.user_id && a.agent === b.agent && a.updated_at === b.updated_at &&
    a.policy.version === b.policy.version
}

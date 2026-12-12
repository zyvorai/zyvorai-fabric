// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import type { AgentRecord } from '../api/agents'
import logs from '../catalog/log-summary.mjs?raw'
import latency from '../catalog/latency.mjs?raw'
import shape from '../catalog/json-shape.mjs?raw'
import lines from '../catalog/unique-lines.mjs?raw'
import checklist from '../catalog/checklist.mjs?raw'
import commits from '../catalog/commits.mjs?raw'

export interface Starter {
  id: string
  title: string
  category: string
  summary: string
  sample: string
  source: string
}

export const catalog: Starter[] = [
  { id: 'log-summary', title: 'Log summary', category: 'Operations', source: logs,
    summary: 'Count severity levels without copying log messages into the result.',
    sample: 'INFO started\nWARN slow response\nERROR unavailable' },
  { id: 'latency', title: 'Latency percentiles', category: 'Operations', source: latency,
    summary: 'Calculate nearest-rank p50, p95 and p99 from milliseconds.',
    sample: '24, 38, 45, 42, 102, 256' },
  { id: 'json-shape', title: 'JSON field profile', category: 'Data', source: shape,
    summary: 'Find missing fields and mixed types across JSON records.',
    sample: '[{"id":1,"tag":"ok"},{"id":"2"}]' },
  { id: 'unique-lines', title: 'Unique lines', category: 'Data', source: lines,
    summary: 'Trim lines and remove blanks and duplicates in first-seen order.',
    sample: 'Pune\nKolkata\nPune' },
  { id: 'checklist', title: 'Checklist tracker', category: 'Engineering', source: checklist,
    summary: 'Extract open items and count completed Markdown checkboxes.',
    sample: '- [x] Build\n- [ ] Review' },
  { id: 'commits', title: 'Release digest', category: 'Engineering', source: commits,
    summary: 'Group conventional commit subjects and flag breaking change markers.',
    sample: 'feat: add search\nfix(ui): focus input\nfeat(api)!: change schema' },
]

export function matches(query: string, ...fields: string[]) {
  const text = fields.join(' ').toLowerCase()
  return query.trim().toLowerCase().split(/\s+/).every(word => text.includes(word))
}

export interface Settings {
  name: string
  template: string
  ttl: number
  limit: number
  /** Who answers for this agent; empty for nobody yet. */
  owner: string
  /** Circuit breaker: refuse brokered requests past this many in a session. 0 for no limit. */
  maxToolCalls: number
  /** What to do when a response tells the agent to ignore its instructions. */
  injection: 'off' | 'flag' | 'block'
  /** What to do when a response carries email addresses, social security or card numbers. */
  pii: 'off' | 'flag' | 'redact'
}

export function settingsFor(item: Starter): Settings {
  return { name: 'market-' + item.id, template: 'node22-agent', ttl: 300, limit: 2, owner: '', maxToolCalls: 0, injection: 'off', pii: 'off' }
}

export function problem(settings: Settings, agents: AgentRecord[]) {
  const { name, template, ttl, limit } = settings
  if (!/^[a-z][a-z0-9_-]{0,62}$/.test(name)) return 'Use a lowercase name starting with a letter, up to 63 characters.'
  if (agents.some(a => a.name === name)) return 'This name is already deployed. Choose a new name or open Deployments.'
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(template)) return 'Enter a registered Node template name.'
  if (!Number.isInteger(ttl) || ttl < 30 || ttl > 3600) return 'Choose a lifetime of 30–3600 seconds.'
  if (!Number.isInteger(limit) || limit < 1 || limit > 16) return 'Choose a session limit of 1–16.'
  const { owner, maxToolCalls } = settings
  if (owner.trim().length > 120 || Array.from(owner).some(c => c.charCodeAt(0) < 32)) return 'The owner is at most 120 characters of plain text.'
  if (!Number.isInteger(maxToolCalls) || maxToolCalls < 0 || maxToolCalls > 100000) return 'Choose a request limit of 0 (none) to 100000.'
  return ''
}

export function deployment(item: Starter, settings: Settings, agents: AgentRecord[]) {
  const error = problem(settings, agents)
  if (error) throw new Error(error)
  const bytes = new TextEncoder().encode(item.source)
  return {
    name: settings.name,
    bundle_base64: btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')),
    manifest: {
      runtime: 'node' as const, template: settings.template, runtime_port: 8080,
      ttl_seconds: settings.ttl, max_concurrent_sessions: settings.limit,
      credentials: [], egress_allow_hosts: [], allow_private_networks: false,
      egress_mode: 'deny', warm_pool_size: 0,
      ...(settings.owner.trim() ? { owner: settings.owner.trim() } : {}),
      ...(settings.maxToolCalls > 0 ? { sequence: { max_tool_calls: settings.maxToolCalls } } : {}),
      ...(settings.injection !== 'off' || settings.pii !== 'off'
        ? { guardrails: { injection: settings.injection, pii: settings.pii } } : {}),
    },
  }
}

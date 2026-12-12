// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { ToolRule, ToolRuleAction, ToolServer } from '../api/agentGateway'

export const MAX_RULES = 64

export const ACTION_LABEL: Record<ToolRuleAction, string> = {
  deny: 'Refuse',
  require_justification: 'Require a reason',
}

/** Why the rules cannot be saved, or null. Mirrors the runtime's checks. */
export function rulesProblem(rules: ToolRule[]): string | null {
  if (rules.length > MAX_RULES) return `At most ${MAX_RULES} rules.`
  if (rules.some(r => !r.tool.trim())) return 'Every rule needs a tool name or a prefix ending in *.'
  const seen = new Set<string>()
  for (const r of rules) {
    const key = `${r.tool.trim()}|${r.action}`
    if (seen.has(key)) return `“${r.tool.trim()}” appears twice with the same action.`
    seen.add(key)
  }
  return null
}

/** The registration to send: the server as it is, with the edited rules (blank rules dropped) and dry-run flag. */
export function serverBody(server: ToolServer, rules: ToolRule[], dryRun: boolean): Omit<ToolServer, 'name'> {
  const { name: _name, rules: _rules, dry_run: _dry, ...rest } = server
  void _name; void _rules; void _dry
  const clean = rules.map(r => ({ tool: r.tool.trim(), action: r.action }))
  return { ...rest, ...(clean.length ? { rules: clean } : {}), ...(dryRun ? { dry_run: true } : {}) }
}

/** One line for the table: what the policy does today. */
export function policySummary(server: ToolServer): string {
  const n = server.rules?.length ?? 0
  if (n === 0) return 'No per-tool rules'
  const base = `${n} rule${n === 1 ? '' : 's'}`
  return server.dry_run ? `${base}, trying out (not enforced)` : `${base}, enforced`
}

/** Tools named by a rule that the server does not list: they can never be called, so the rule does nothing. */
export function unreachableRules(server: ToolServer, rules: ToolRule[]): string[] {
  return rules
    .map(r => r.tool.trim())
    .filter(t => t && !t.endsWith('*') && !server.tools.includes(t))
}

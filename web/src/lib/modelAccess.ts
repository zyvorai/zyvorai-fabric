// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { ModelGrant } from '../api/agentGateway'

export interface HostGroup {
  host: string
  grants: ModelGrant[]
}

/** Grants grouped by the host the text goes to, hosts alphabetical, newest approval first within a host. */
export function groupByHost(grants: ModelGrant[]): HostGroup[] {
  const by = new Map<string, ModelGrant[]>()
  for (const g of grants) by.set(g.host, [...(by.get(g.host) ?? []), g])
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([host, list]) => ({
      host,
      grants: list.sort((a, b) => Date.parse(b.approved_at) - Date.parse(a.approved_at)),
    }))
}

/** A grant key is a 64-character hex digest; the gateway refuses anything else, so check before sending. */
export const isGrantKey = (k: string): boolean => /^[0-9a-fA-F]{64}$/.test(k)

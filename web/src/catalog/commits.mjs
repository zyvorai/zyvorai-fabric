// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export default function run({ input }) {
  if (typeof input !== 'string') throw new Error('Expected one commit subject per line')
  const groups = new Map()
  const breaking = []
  for (const subject of input.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
    const match = subject.match(/^([a-z]+)(?:\([^)]+\))?(!)?:\s+(.+)/)
    const kind = match?.[1] ?? 'other'
    if (!groups.has(kind)) groups.set(kind, [])
    groups.get(kind).push(subject)
    if (match?.[2]) breaking.push(subject)
  }
  return { groups: Object.fromEntries(groups), breaking }
}

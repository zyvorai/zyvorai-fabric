// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export default function run({ input }) {
  if (typeof input !== 'string') throw new Error('Expected log text')
  const counts = { fatal: 0, error: 0, warn: 0, info: 0, other: 0 }
  const lines = input.split(/\r?\n/).filter(line => line.trim())
  for (const line of lines) {
    const level = line.match(/\b(fatal|error|warn(?:ing)?|info)\b/i)?.[0].toLowerCase()
    counts[level === 'warning' ? 'warn' : level ?? 'other']++
  }
  return { lines: lines.length, counts }
}

// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export default function run({ input }) {
  if (typeof input !== 'string') throw new Error('Expected lines of text')
  const lines = input.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  const unique = [...new Set(lines)]
  return { duplicates: lines.length - unique.length, lines: unique }
}

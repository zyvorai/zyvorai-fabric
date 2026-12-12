// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export default function run({ input }) {
  if (typeof input !== 'string') throw new Error('Expected Markdown text')
  const pending = []
  let complete = 0
  for (const line of input.split(/\r?\n/)) {
    const task = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/)
    if (!task) continue
    if (task[1] === ' ') pending.push(task[2])
    else complete++
  }
  return { complete, pending, total: complete + pending.length }
}

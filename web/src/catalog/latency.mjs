// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export default function run({ input }) {
  if (typeof input !== 'string' || !input.trim()) throw new Error('Expected milliseconds')
  const values = input.trim().split(/[\s,]+/).map(Number)
  if (values.some(x => !Number.isFinite(x) || x < 0)) throw new Error('Expected nonnegative milliseconds')
  values.sort((a, b) => a - b)
  const percentile = p => values[Math.ceil(p * values.length / 100) - 1]
  return { count: values.length, min: values[0], p50: percentile(50), p95: percentile(95),
    p99: percentile(99), max: values.at(-1), unit: 'ms' }
}

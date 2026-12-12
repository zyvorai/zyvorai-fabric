// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export default function run({ input }) {
  if (typeof input !== 'string') throw new Error('Expected JSON text')
  const data = JSON.parse(input)
  const rows = Array.isArray(data) ? data : [data]
  const fields = new Map()
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Expected records')
    for (const [key, value] of Object.entries(row)) {
      const field = fields.get(key) ?? { count: 0, types: new Set() }
      field.count++
      field.types.add(value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)
      fields.set(key, field)
    }
  }
  return { rows: rows.length, fields: [...fields].map(([key, field]) => ({
    key, missing: rows.length - field.count, types: [...field.types].sort(),
  })) }
}

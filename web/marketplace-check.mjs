// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import assert from 'node:assert/strict'
import logs from './src/catalog/log-summary.mjs'
import latency from './src/catalog/latency.mjs'
import profile from './src/catalog/json-shape.mjs'
import lines from './src/catalog/unique-lines.mjs'
import tasks from './src/catalog/checklist.mjs'
import commits from './src/catalog/commits.mjs'

assert.deepEqual(logs({ input: 'ERROR private\nwarning test\r\nInfo x\nother\n' }).counts,
  { error: 1, warn: 1, info: 1, fatal: 0, other: 1 })
assert.equal(latency({ input: '100, 4, 2' }).p50, 4)
assert.throws(() => latency({ input: '-1, 2' }))
assert.deepEqual(profile({ input: '[{"a":1},{},{"a":null}]' }).fields,
  [{ key: 'a', types: ['null', 'number'], missing: 1 }])
assert.deepEqual(lines({ input: ' α \nα\nb' }), { lines: ['α', 'b'], duplicates: 1 })
assert.deepEqual(tasks({ input: '- [X] complete\n* [ ] left' }), { total: 2, complete: 1, pending: ['left'] })
assert.deepEqual(commits({ input: 'fix(scope)!: change\nother' }).breaking, ['fix(scope)!: change'])
console.log('Six marketplace bundles passed')

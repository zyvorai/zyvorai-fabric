// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { expect, it } from 'vitest'
import { byteCount, indexDocuments, MAX_FILE, memoryText, readDocuments, search, validateCollection } from './knowledge'
import { seal, unseal } from './knowledgeArchive'
import { splitMemory } from './triggers'

const docs = [
  { title: 'One', text: 'GPU allocation' },
  { title: 'Two', text: 'gpu scheduling allocation' },
  { title: 'Three', text: 'allocation quota' },
  { title: 'Four', text: 'network interfaces' },
]

it('normalizes imported line endings and rejects ambiguous titles', () => {
  expect(validateCollection([{ title: ' X ', text: 'a\r\nb' }])).toEqual([{ title: 'X', text: 'a\nb' }])
  expect(() => validateCollection([...docs, { title: 'Ｏne ', text: 'other' }])).toThrow(/Duplicate/)
  for (const value of [null, [{}], [{ title: 'x\ny', text: 'a' }], [{ title: 'x', text: '\0' }]]) {
    expect(() => validateCollection(value)).toThrow()
  }
})

it('enforces UTF-8 byte, total and file count limits', () => {
  const full = 'é'.repeat(MAX_FILE / 2)
  expect(() => validateCollection([{ title: 'x', text: full + 'x' }])).toThrow(/KiB/)
  expect(() => validateCollection(Array.from({ length: 9 }, (_, i) => ({ title: String(i), text: full })))).toThrow(/MiB/)
  expect(() => validateCollection(Array(65).fill(docs[0]))).toThrow(/64/)
})

it('rejects mixed batches with invalid encoding or file type', async () => {
  const good = new File(['hello'], 'HELLO.MD')
  expect(await readDocuments([good])).toEqual([{ title: good.name, text: 'hello' }])
  await expect(readDocuments([good, new File([new Uint8Array([255])], 'bad.txt')])).rejects.toThrow()
  await expect(readDocuments([new File(['hello'], 'file.pdf')])).rejects.toThrow(/TXT/)
})

it('preserves surrogate pairs and passage numbers at hard boundaries', () => {
  const text = 'a'.repeat(1099) + '🌐' + 'b'.repeat(1100)
  const { passages } = indexDocuments([{ title: 'Test', text }])
  expect(passages.map(p => p.part)).toEqual([1, 2, 3])
  expect(passages.map(p => p.text).join('')).toBe(text)
  expect(passages[1].text.startsWith('🌐')).toBe(true)
})

it('ranks direct matches first and only expands from multiple hits on request', () => {
  const index = indexDocuments(docs)
  expect(search(index, 'ＧＰＵ gpu', false).hits.map(h => h.p.title)).toEqual(['One', 'Two'])
  const result = search(index, 'gpu', true)
  expect(result.expansions).toEqual(['allocation'])
  expect(result.hits.map(h => h.p.title)).toEqual(['One', 'Two', 'Three'])
  expect(result.hits[2].context).toBeGreaterThan(0)
  expect(search(index, 'quota', true).hits).toHaveLength(1)
  expect(search(index, 'absent', true).hits).toHaveLength(0)
  expect(search(index, '', false).hits).toHaveLength(4)
})

it('labels excerpts and counts the entire note in bytes', () => {
  const note = memoryText('test.md', 2, '  a\tb 📝 ')
  expect(note).toBe('Source: test.md · passage 2\na b 📝')
  expect(byteCount(note)).toBeGreaterThan(note.length)
})

it('combines inline and separate proposals without duplicating active items', () => {
  const item = { id: '1', text: 'kept' }
  const pending = { id: '2', text: 'pending', status: 'pending' }
  expect(splitMemory([item, pending]).proposed).toEqual([pending])
  const split = splitMemory([item], [item, { id: '3', text: 'new' }])
  expect(split.kept).toEqual([item])
  expect(split.proposed).toEqual([{ id: '3', text: 'new', status: 'proposed' }])
})

it('requires a passphrase and a recognized envelope', async () => {
  await expect(seal(docs, 'short')).rejects.toThrow(/passphrase/)
  await expect(unseal(new Blob(['x'.repeat(100)]), 'secret')).rejects.toThrow(/format/)
})

it('randomizes exports, round trips selection and rejects changed bytes and wrong keys', async () => {
  const secret = 'test phrase for fixtures'
  const selected = docs.slice(1)
  const archive = await seal(selected, secret)
  const bytes = new Uint8Array(await archive.arrayBuffer())
  expect(bytes).not.toEqual(new Uint8Array(await (await seal(selected, secret)).arrayBuffer()))
  expect(await unseal(archive, secret)).toEqual(selected)
  await expect(unseal(archive, secret + '!')).rejects.toThrow(/Cannot open/)
  bytes[bytes.length - 1] ^= 1
  await expect(unseal(new Blob([bytes]), secret)).rejects.toThrow(/Cannot open/)
}, 15000)

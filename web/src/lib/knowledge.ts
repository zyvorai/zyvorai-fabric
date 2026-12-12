// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
export interface DocumentText {
  title: string
  text: string
}

export const MAX_FILE = 256 * 1024
export const MAX_BYTES = 2 * 1024 * 1024
export const MAX_DOCUMENTS = 64
const encoder = new TextEncoder()
export const byteCount = (s: string) => encoder.encode(s).length

export function validateCollection(raw: unknown): DocumentText[] {
  if (!Array.isArray(raw) || raw.length > MAX_DOCUMENTS) throw new Error('Choose up to 64 documents.')
  const titles = new Set<string>()
  let total = 0
  return raw.map(doc => {
    if (typeof doc?.text !== 'string' || typeof doc.title !== 'string') throw new Error('Invalid document.')
    const title = doc.title.trim()
    const text = doc.text.replace(/\r\n?/g, '\n').trim()
    if (!title || title.length > 160 || /[\p{Cc}\p{Cf}]/u.test(title)) throw new Error('Use a plain title of 1–160 characters.')
    if (!text || /\p{Cc}/u.test(text.replace(/[\t\n]/g, ''))) throw new Error('Choose nonempty UTF-8 text files.')
    const identity = title.normalize('NFKC').toLowerCase()
    if (titles.has(identity)) throw new Error('Duplicate title. Rename the document or remove the existing copy.')
    titles.add(identity)
    const bytes = byteCount(text)
    total += bytes
    if (bytes > MAX_FILE || total > MAX_BYTES) throw new Error('Limit each document to 256 KiB and the collection to 2 MiB.')
    return { title, text }
  })
}

export async function readDocuments(files: File[]) {
  if (files.length > MAX_DOCUMENTS || files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) {
    throw new Error('Choose up to 64 files totaling at most 2 MiB.')
  }
  const result = []
  for (const file of files) {
    if (file.size > MAX_FILE || !/\.(txt|md|markdown|csv|json|log)$/i.test(file.name)) {
      throw new Error('Choose TXT, Markdown, CSV, JSON or log files up to 256 KiB each.')
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    result.push({ title: file.name, text })
  }
  return validateCollection(result)
}

function words(text: string) {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}_]+/gu) ?? []
}

function vector(text: string) {
  const counts = new Map<string, number>()
  for (const word of words(text)) counts.set(word, (counts.get(word) ?? 0) + 1)
  return counts
}

interface Passage {
  title: string
  part: number
  text: string
  counts: Map<string, number>
  length: number
}

export function indexDocuments(docs: DocumentText[]) {
  const passages: Passage[] = []
  const frequency = new Map<string, number>()
  let length = 0
  for (const doc of docs) {
    let part = 0
    let offset = 0
    while (offset < doc.text.length) {
      let end = Math.min(offset + 1100, doc.text.length)
      if (end < doc.text.length) {
        const boundary = Math.max(doc.text.lastIndexOf('\n', end), doc.text.lastIndexOf(' ', end))
        if (boundary > offset + 550) end = boundary
        if (/[\uD800-\uDBFF]/.test(doc.text[end - 1])) end--
      }
      const text = doc.text.slice(offset, end).trim()
      offset = end
      if (!text) continue
      const counts = vector(doc.title + ' ' + text)
      for (const term of counts.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1)
      const size = [...counts.values()].reduce((n, c) => n + c, 0)
      length += size
      passages.push({ title: doc.title, part: ++part, text, counts, length: size })
    }
  }
  return { passages, frequency, mean: length / passages.length || 1 }
}

export type Index = ReturnType<typeof indexDocuments>

// BM25 term weights plus optional local query expansion. Terms shared by
// multiple direct hits can surface passages that use related vocabulary.
export function search(index: Index, query: string, related: boolean) {
  const { passages, frequency, mean } = index
  const terms = [...new Set(words(query))].slice(0, 24)
  const idf = (term: string) => Math.log((passages.length + 1) / ((frequency.get(term) ?? 0) + .5))
  function score(p: Passage, keys: string[]) {
    let sum = 0
    for (const key of keys) {
      const count = p.counts.get(key) ?? 0
      if (count) sum += idf(key) * count * 2.2 / (count + 1.2 * (.25 + .75 * p.length / mean))
    }
    return sum
  }
  const ranked = passages.map(p => ({ p, direct: score(p, terms), context: 0 }))
  const expansions: string[] = []
  if (related && terms.length) {
    const shared = new Map<string, number>()
    const seeds = ranked.filter(r => r.direct > 0).sort((a,b) => b.direct - a.direct).slice(0, 8)
    for (const { p } of seeds) {
      for (const key of p.counts.keys()) {
        if (key.length > 2 && !terms.includes(key)) shared.set(key, (shared.get(key) ?? 0) + 1)
      }
    }
    expansions.push(...[...shared].filter(([key, n]) => n >= 2 && frequency.get(key)! < passages.length)
      .sort(([a, x], [b, y]) => y * idf(b) - x * idf(a)).slice(0, 5).map(([key]) => key))
    for (const row of ranked) if (!row.direct) row.context = score(row.p, expansions)
  }
  const hits = ranked.filter(r => !query.trim() || r.direct || r.context)
    .sort((a,b) => b.direct - a.direct || b.context - a.context)
  return { hits, expansions }
}

export function memoryText(title: string, part: number, excerpt: string) {
  return ('Source: ' + title + ' · passage ' + part + '\n' + excerpt.trim()).replace(/\t/g, ' ')
}

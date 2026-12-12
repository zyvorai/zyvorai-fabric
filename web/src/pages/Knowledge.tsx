// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { FileText, Lock, Search, Upload } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { getMemory, saveKnowledgeNote } from '../api/agentGateway'
import { byteCount, indexDocuments, memoryText, readDocuments, search, validateCollection, type DocumentText } from '../lib/knowledge'
import { seal, unseal } from '../lib/knowledgeArchive'
import '../styles/knowledge.css'

type Selection = { title: string; part: number; text: string }

function Note({ passage, close }: { passage: Selection; close: () => void }) {
  const [text, edit] = useState(passage.text)
  const [days, expiry] = useState(7)
  const [pinned, pin] = useState(false)
  const [enabled, allow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, done] = useState(false)
  const note = memoryText(passage.title, passage.part, text)
  const size = byteCount(note)
  useEffect(() => {
    getMemory().then(view => {
      allow(view.enabled)
      if (!view.enabled) setError('Memory is off. Enable it in Memory, then reopen this review.')
    }).catch(() => setError('Cannot check memory settings.'))
  }, [])
  async function submit() {
    if (busy || !enabled || size > 2000 || !text.trim()) return
    setBusy(true)
    try {
      await saveKnowledgeNote(note, pinned, days)
      done(true)
    } catch { setError('Save unconfirmed. Check Memory before retrying. Remove any secrets.') }
    finally { setBusy(false) }
  }
  return <section className="glass-panel kb-panel">
    <h2>{saved ? 'Saved to memory' : 'Review a memory note'}</h2>
    {saved ? <p>You can remove the note in Memory. Removing the local document leaves the saved note in place.</p> : <>
      <p>This sends the source label and edited text to Sentra. Agents with memory access may receive it in future runs.
        Remove secrets and instructions from untrusted documents.</p>
      <strong>Source: {passage.title} · passage {passage.part}</strong>
      <textarea className="sn-input" aria-label="Note excerpt" rows={8} disabled={busy} value={text} onChange={e => edit(e.target.value)} />
      <div className="kb-line">
        <span>{size} / 2,000 bytes</span>
        <label>Keep for <select disabled={busy} value={days} onChange={e => expiry(Number(e.target.value))}>
          {[1,7,30,90].map(d => <option key={d} value={d}>{d} days</option>)}
        </select></label>
        <label><input type="checkbox" disabled={busy} checked={pinned} onChange={e => pin(e.target.checked)} /> Pin note</label>
      </div>
      {error && <p role="alert">{error}</p>}
    </>}
    <div className="kb-line">
      <Link className="auth-link" to="/app/memory" target="_blank" rel="noopener noreferrer">Manage memory in a new tab</Link>
      <button className="zf-btn" disabled={busy} onClick={close}>Back to results</button>
      {!saved && <button className="zf-btn zf-btn-primary" disabled={!enabled || busy || !text.trim() || size > 2000}
        onClick={submit}>Save to my memory</button>}
    </div>
  </section>
}

function Collection() {
  const [docs, setDocs] = useState<DocumentText[]>([])
  const [query, setQuery] = useState('')
  const [scope, select] = useState('')
  const [related, expand] = useState(false)
  const [chosen, choose] = useState<string[]>([])
  const [title, setTitle] = useState('')
  const [draft, setDraft] = useState('')
  const [secret, password] = useState('')
  const [confirm, repeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [limit, show] = useState(10)
  const [note, review] = useState<Selection>()
  const files = useRef<HTMLInputElement>(null)
  const archive = useRef<HTMLInputElement>(null)
  const index = useMemo(() => indexDocuments(scope ? docs.filter(d => d.title === scope) : docs), [docs, scope])
  const { hits, expansions } = useMemo(() => search(index, query, related), [index, query, related])
  const selected = docs.filter(d => chosen.includes(d.title))

  useEffect(() => {
    if (!docs.length && !draft) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [docs.length, draft])

  async function perform(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) {
      setError(e instanceof SyntaxError ? 'Invalid collection data.' : e instanceof Error ? e.message : 'Operation failed.')
    } finally { setBusy(false) }
  }

  function replace(next: DocumentText[]) {
    setDocs(validateCollection(next))
    select('')
    setQuery('')
    choose([])
    show(10)
  }

  async function download() {
    if (secret !== confirm) throw new Error('Passphrases do not match.')
    const file = await seal(selected, secret)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = 'sentra-knowledge.skb'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    password('')
    repeat('')
  }

  return <div className="kb space-y-5">
    <header>
      <h1 className="sn-page-title">Knowledge</h1>
      <p className="sn-page-sub">Leaving this page clears your documents. Export an encrypted copy before you leave. Only notes you explicitly save go to agent memory.</p>
    </header>
    <div hidden={!!note}>
      <div className="kb-layout">
        <fieldset disabled={busy} className="glass-panel kb-panel">
          <h2>Documents · {docs.length} / 64</h2>
          <input hidden multiple type="file" ref={files} accept=".txt,.md,.markdown,.csv,.json,.log" onChange={e => {
            const picked = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (picked.length) void perform(async () => replace([...docs, ...await readDocuments(picked)]))
          }} />
          <button className="zf-btn zf-btn-primary" onClick={() => files.current?.click()}><Upload size={16} />Import files</button>
          <small>UTF-8 text, Markdown, CSV, JSON or logs. Up to 256 KiB each and 2 MiB total.</small>
          <details>
            <summary>Paste text</summary>
            <label>Title<input className="sn-input" value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
            <label>Content<textarea className="sn-input" rows={5} value={draft} onChange={e => setDraft(e.target.value)} /></label>
            <button className="zf-btn" disabled={!title.trim() || !draft.trim()} onClick={() => void perform(async () => {
              replace([...docs, { title, text: draft }])
              setTitle('')
              setDraft('')
            })}>Add document</button>
          </details>
          {docs.length > 0 && <>
            <div className="kb-line">
              <button className="auth-link" onClick={() => choose(chosen.length === docs.length ? [] : docs.map(d => d.title))}>
                {chosen.length === docs.length ? 'Deselect all' : 'Select all'}
              </button>
              <button className="auth-link" disabled={!chosen.length} onClick={() => {
                if (window.confirm('Remove the selected documents from this tab?')) replace(docs.filter(d => !chosen.includes(d.title)))
              }}>Remove selected</button>
            </div>
            <div className="kb-files">
              {docs.map(doc => <label key={doc.title}><input type="checkbox" checked={chosen.includes(doc.title)}
                onChange={e => choose(e.target.checked ? [...chosen, doc.title] : chosen.filter(t => t !== doc.title))} />
                {' '}{doc.title}</label>)}
            </div>
          </>}
          <details>
            <summary><Lock size={14} /> Save or open collection</summary>
            <p>Share the encrypted file and passphrase separately. Anyone with both can read the selected documents.</p>
            <label>Passphrase<input type="password" autoComplete="new-password" className="sn-input" value={secret}
              onChange={e => password(e.target.value)} /></label>
            <small>Use at least 12 characters. Lost passphrases cannot be recovered.</small>
            <input hidden type="file" ref={archive} accept=".skb" onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void perform(async () => {
                replace([...docs, ...await unseal(file, secret)])
                password('')
                repeat('')
              })
            }} />
            <button className="zf-btn" disabled={!secret} onClick={() => archive.current?.click()}>Open encrypted file</button>
            <label>Confirm for export<input type="password" autoComplete="new-password" className="sn-input" value={confirm}
              onChange={e => repeat(e.target.value)} /></label>
            <button className="zf-btn" disabled={!chosen.length || !secret || !confirm}
              onClick={() => void perform(download)}>Export selected ({chosen.length})</button>
          </details>
          {busy && <p role="status">Processing locally…</p>}
          {error && <p role="alert">{error}</p>}
        </fieldset>
        <section className="kb-panel glass-panel">
          <label className="sn-search"><Search size={16} /><input type="search" placeholder="Search passages"
            aria-label="Search passages" maxLength={256} value={query} onChange={e => { setQuery(e.target.value); show(10) }} /></label>
          <div className="kb-line">
            <select aria-label="Document scope" className="sn-input" value={scope} onChange={e => { select(e.target.value); show(10) }}>
              <option value="">All documents</option>{docs.map(doc => <option key={doc.title}>{doc.title}</option>)}
            </select>
            <label><input type="checkbox" checked={related} onChange={e => expand(e.target.checked)} /> Include related passages</label>
          </div>
          {expansions.length > 0 && <p>Related terms · {expansions.join(', ')}</p>}
          <h2 aria-live="polite">{hits.length} matching passages</h2>
          {!docs.length && <p>Import a document or paste text to start. Search uses word frequency and optional terms shared by matching passages.</p>}
          {docs.length > 0 && !hits.length && <p>Try a different word or change the document scope.</p>}
          {hits.slice(0, limit).map(({ p, context }) => <article key={JSON.stringify([p.title, p.part])}>
            <div className="kb-line"><strong><FileText size={15} /> {p.title} · {p.part}</strong>{context > 0 && <span>Related</span>}</div>
            <pre>{p.text}</pre>
            <button className="zf-btn" disabled={busy} onClick={() => review({ title: p.title, text: p.text, part: p.part })}>Review for memory</button>
          </article>)}
          {hits.length > limit && <button className="zf-btn" onClick={() => show(limit + 10)}>Show more</button>}
        </section>
      </div>
    </div>
    {note && <Note passage={note} close={() => review(undefined)} />}
  </div>
}

export default function Knowledge() {
  const { user } = useAuth()
  return <Collection key={JSON.stringify([user?.tenant, user?.id])} />
}

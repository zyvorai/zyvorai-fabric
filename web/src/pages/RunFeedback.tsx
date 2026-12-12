// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { useCallback, useEffect, useState } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import {
  getRunFeedback, listEvals, rateRun, saveRunAsEval, type EvalSet, type Rating, type RunFeedback as Feedback,
} from '../api/agentGateway'
import { feedbackProblem, MAX_CORRECTION, MAX_NOTE, needsCorrection, savedChecksSummary } from '../lib/runFeedback'
import { formatUserError } from '../utils/apiError'
import { useToastContext } from '../contexts/ToastContext'

/** Rate a finished run, and (admins) copy it into an eval set so the same input is checked after every change. */
export default function RunFeedback({ sessionId, agent, status, admin }: { sessionId: string; agent: string; status: string; admin: boolean }) {
  const toast = useToastContext()
  const [mine, setMine] = useState<Feedback | null>(null)
  const [rating, setRating] = useState<Rating | null>(null)
  const [note, setNote] = useState('')
  const [correction, setCorrection] = useState('')
  const [sets, setSets] = useState<EvalSet[]>([])
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const items = (await getRunFeedback(sessionId)).items
      const last = items[items.length - 1] ?? null
      setMine(last)
      if (last) { setRating(last.rating); setNote(last.note ?? ''); setCorrection(last.correction ?? '') }
    } catch (e) { setError(formatUserError(e)) }
  }, [sessionId])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!admin) return
    listEvals().then(r => setSets(r.items.filter(s => s.agent === agent))).catch(() => setSets([]))
  }, [admin, agent])

  async function submit() {
    const problem = feedbackProblem(rating, correction, note)
    if (problem || !rating) { setError(problem ?? ''); return }
    setBusy(true); setError('')
    try {
      await rateRun(sessionId, { rating, note: note.trim() || undefined, correction: correction.trim() || undefined })
      toast.success('Thanks. Your rating is saved.')
      await load()
    } catch (e) { setError(formatUserError(e)) } finally { setBusy(false) }
  }

  async function save() {
    setBusy(true); setError('')
    try {
      const set = await saveRunAsEval(sessionId, target ? { eval_id: target } : {})
      toast.success(`Saved to “${set.name}” (${set.cases.length} ${set.cases.length === 1 ? 'case' : 'cases'}).`)
      setTarget(set.id)
      setSets(prev => prev.some(s => s.id === set.id) ? prev.map(s => s.id === set.id ? set : s) : [...prev, set])
    } catch (e) { setError(formatUserError(e)) } finally { setBusy(false) }
  }

  const blocked = needsCorrection(mine?.rating, status, mine?.correction)
  return <section className="glass-panel p-6 space-y-3" aria-labelledby="run-feedback-title">
    <h2 className="sn-section" id="run-feedback-title">Was this run good?</h2>
    <div className="gov-line" role="group" aria-label="Rating">
      <button type="button" className="zf-btn" aria-pressed={rating === 'up'} onClick={() => setRating('up')}><ThumbsUp size={16} aria-hidden /> Good</button>
      <button type="button" className="zf-btn" aria-pressed={rating === 'down'} onClick={() => setRating('down')}><ThumbsDown size={16} aria-hidden /> Not good</button>
    </div>
    {rating === 'down' && <label className="block">
      <span className="sn-stat-label">What a good answer contains (becomes a check)</span>
      <textarea className="sn-input" rows={3} maxLength={MAX_CORRECTION} value={correction} onChange={e => setCorrection(e.target.value)} />
    </label>}
    {rating && <label className="block">
      <span className="sn-stat-label">Note (optional)</span>
      <input className="sn-input" maxLength={MAX_NOTE} value={note} onChange={e => setNote(e.target.value)} />
    </label>}
    {error && <p role="alert">{error}</p>}
    <div className="gov-line">
      <button type="button" className="zf-btn zf-btn-primary" disabled={busy || !rating} onClick={() => void submit()}>{mine ? 'Update rating' : 'Save rating'}</button>
      {mine && <span className="sn-card-sub">Rated {mine.rating === 'up' ? 'good' : 'not good'}</span>}
    </div>
    {admin && <div className="space-y-2">
      <h3 className="sn-stat-label">Keep as a regression test</h3>
      <ul>{savedChecksSummary(mine?.rating, status, mine?.correction).map(line => <li key={line}>{line}</li>)}</ul>
      {blocked && <p>Save a correction above first: this run finished, but it was rated not good.</p>}
      <div className="gov-line">
        <select className="sn-input" aria-label="Eval set" value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">New set for {agent}</option>
          {sets.map(s => <option key={s.id} value={s.id}>{s.name} ({s.cases.length})</option>)}
        </select>
        <button type="button" className="zf-btn" disabled={busy || blocked} onClick={() => void save()}>Save as eval case</button>
      </div>
    </div>}
  </section>
}

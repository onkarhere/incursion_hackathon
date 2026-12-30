import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Building2, CalendarDays, Check, Clock, Download, FileText, Loader2, MapPin, RotateCcw, ShieldAlert, ShieldCheck, Star, User } from 'lucide-react'
import { useApp, fmtDate, fmtTime } from '../store.jsx'
import { navigate } from '../App.jsx'
import { Btn, StatusBadge } from '../components/ui.jsx'
import { CATEGORIES } from '../data.js'

const UI_STATUS = {
  FILED: 'filed', ASSIGNED: 'assigned', IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'awaiting_verification', DISPUTED: 'disputed', VERIFIED_RESOLVED: 'verified',
}
const STATUS_LABEL = {
  FILED: 'Filed · awaiting assignment', ASSIGNED: 'Assigned to an officer', IN_PROGRESS: 'Work in progress',
  AWAITING_CITIZEN_VERIFICATION: 'Awaiting citizen verification', DISPUTED: 'Closure disputed · under review', VERIFIED_RESOLVED: 'Verified resolved',
}
const DISPUTE_REASONS = [
  ['WORK_NOT_DONE', 'Work is not done'],
  ['PARTIALLY_FIXED', 'Only partially fixed'],
  ['PROBLEM_RETURNED', 'Problem has returned'],
]
const nice = (value = '') => value.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
const sizeLabel = (bytes) => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

function errorMessage(error) {
  if (error?.status === 403) return 'Your account is not permitted to view this grievance.'
  if (error?.status === 404) return 'This grievance was not found or is not available to your account.'
  if (error?.kind === 'network') return 'The service could not be reached. Check your connection and retry.'
  return error?.message || 'The grievance could not be loaded. Please retry.'
}

function VerifySheet({ grievance, onClose, onSubmit }) {
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    if (pending) return
    setPending(true); setError('')
    const result = await onSubmit('verification', { expectedVersion: grievance.version, rating, ...(comment.trim() ? { comment: comment.trim() } : {}) })
    setPending(false)
    if (result.ok) setDone(true)
    else setError(result.message)
  }
  return <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-labelledby="verify-title">
    <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-surface p-6 text-ink shadow-2xl sm:rounded-[28px]"><div className="flex items-center justify-between"><h2 id="verify-title" className="font-serif text-2xl font-semibold">Confirm the fix</h2><button onClick={onClose} className="rounded-full px-3 py-2 text-sm text-muted hover:bg-surface2" disabled={pending}>Close</button></div>
      {done ? <div className="animate-pop py-8 text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-sagesoft text-sage"><Check className="h-8 w-8" strokeWidth={2.8} /></span><p className="mt-4 font-serif text-2xl font-semibold">Verified Resolved</p><p className="mt-1 text-sm text-muted">Your response is recorded with the resolution attempt.</p><Btn variant="dark" className="mt-5" onClick={onClose}>Done</Btn></div> : <>
        <p className="mt-3 text-sm leading-relaxed text-muted">You are confirming the officer’s resolution claim for <strong className="text-ink">{grievance.trackingId}</strong>.</p><p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Rate the resolution</p><div className="mt-2 flex gap-1.5" role="radiogroup" aria-label="Rating">{[1,2,3,4,5].map((n) => <button key={n} onClick={() => setRating(n)} aria-label={`${n} star`} aria-checked={rating === n} role="radio" className="grid h-11 w-11 place-items-center rounded-xl active:bg-surface2"><Star className={'h-8 w-8 ' + (n <= rating ? 'fill-[#e8a552] text-clay' : 'text-line')} /></button>)}</div><label htmlFor="verify-note" className="mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">Comment (optional)</label><textarea id="verify-note" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What was fixed?" className="mt-1.5 w-full resize-none rounded-2xl border border-line bg-bg px-4 py-3 text-base leading-relaxed text-ink outline-none focus:border-clay sm:text-sm" />
        {error && <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}<button onClick={submit} disabled={pending} className="mt-5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-sage px-6 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} {pending ? 'Saving response…' : 'Confirm & Verify Resolution'}</button>
      </>}
    </div>
  </div>
}

function DisputeSheet({ grievance, onClose, onSubmit }) {
  const [reasonCode, setReasonCode] = useState('')
  const [explanation, setExplanation] = useState('')
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    if (pending || !reasonCode) return
    setPending(true); setError('')
    const result = await onSubmit('disputes', { expectedVersion: grievance.version, reasonCode, ...(explanation.trim() ? { explanation: explanation.trim() } : {}) })
    setPending(false)
    if (result.ok) setDone(true)
    else setError(result.message)
  }
  return <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-labelledby="dispute-title">
    <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-surface p-6 text-ink shadow-2xl sm:rounded-[28px]"><div className="flex items-center justify-between"><h2 id="dispute-title" className="font-serif text-2xl font-semibold">Dispute this closure</h2><button onClick={onClose} className="rounded-full px-3 py-2 text-sm text-muted hover:bg-surface2" disabled={pending}>Close</button></div>
      {done ? <div className="animate-pop py-8 text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-dangersoft text-danger"><RotateCcw className="h-8 w-8" /></span><p className="mt-4 font-serif text-2xl font-semibold">Closure Disputed</p><p className="mt-1 text-sm text-muted">Your dispute is recorded with this resolution attempt.</p><Btn variant="dark" className="mt-5" onClick={onClose}>Done</Btn></div> : <>
        <p className="mt-3 text-sm leading-relaxed text-muted">Choose the reason that best describes the issue with the officer’s claim.</p><div className="mt-4 grid gap-2">{DISPUTE_REASONS.map(([value, label]) => <button key={value} type="button" onClick={() => setReasonCode(value)} aria-pressed={reasonCode === value} className={'min-h-[44px] rounded-2xl border px-4 text-left text-sm font-medium transition ' + (reasonCode === value ? 'border-clay bg-[var(--amber-soft)] text-ink' : 'border-line bg-bg text-ink hover:border-clay/50')}>{label}</button>)}</div><label htmlFor="dispute-explanation" className="mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">Additional explanation (optional)</label><textarea id="dispute-explanation" rows={3} maxLength={1000} value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Tell us what is still wrong…" className="mt-1.5 w-full resize-none rounded-2xl border border-line bg-bg px-4 py-3 text-base leading-relaxed text-ink outline-none focus:border-clay sm:text-sm" />
        {error && <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}<button onClick={submit} disabled={!reasonCode || pending} className="mt-5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-danger px-6 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />} {pending ? 'Submitting dispute…' : 'Submit Dispute'}</button><p className="mt-3 text-center text-xs text-muted">Silence is never approval. No reply keeps the case unverified.</p>
      </>}
    </div>
  </div>
}

export default function ComplaintDetails({ id }) {
  const { apiRequest, session, refreshCitizenGrievances } = useApp()
  const [state, setState] = useState({ userId: null, status: 'loading', grievance: null, error: null })
  const [sheet, setSheet] = useState(null)
  const [downloadError, setDownloadError] = useState('')
  const [downloading, setDownloading] = useState(null)
  const responseInFlight = useRef(false)
  const loadRevision = useRef(0)
  const userId = session.user?.id

  const refresh = useCallback(async () => {
    if (!userId || session.user?.role !== 'CITIZEN') return null
    const revision = ++loadRevision.current
    try {
      const response = await apiRequest(`/api/grievances/${encodeURIComponent(id)}`)
      const grievance = response?.data
      if (!grievance?.id || !Array.isArray(grievance.timeline) || !Array.isArray(grievance.resolutionAttempts)) throw new Error('The grievance response was incomplete.')
      if (revision !== loadRevision.current) return null
      setState({ userId, status: 'ready', grievance, error: null })
      return grievance
    } catch (error) {
      if (revision === loadRevision.current) setState({ userId, status: 'error', grievance: null, error: errorMessage(error) })
      return null
    }
  }, [apiRequest, id, session.user?.role, userId])

  useEffect(() => {
    if (!userId || session.user?.role !== 'CITIZEN') {
      loadRevision.current += 1
      setState({ userId: null, status: 'error', grievance: null, error: 'Sign in as the citizen who filed this grievance to view its private details.' })
      return undefined
    }
    setState({ userId, status: 'loading', grievance: null, error: null })
    void refresh()
    return () => { loadRevision.current += 1 }
  }, [id, refresh, session.user?.role, userId])

  const submitResponse = async (kind, payload) => {
    if (responseInFlight.current) return { ok: false, message: 'A response is already being submitted.' }
    responseInFlight.current = true
    try {
      await apiRequest(`/api/grievances/${encodeURIComponent(id)}/${kind}`, { method: 'POST', body: payload })
      await refresh()
      void refreshCitizenGrievances()
      return { ok: true }
    } catch (error) {
      if (error?.status === 409) {
        await refresh()
        if (error.code === 'NO_PENDING_ATTEMPT') return { ok: false, message: 'There is no resolution attempt awaiting a response. The latest grievance details have been loaded.' }
        if (error.code === 'NOT_AWAITING_RESPONSE') return { ok: false, message: 'This grievance is no longer awaiting a response. Its latest status has been loaded.' }
        return { ok: false, message: 'The grievance changed while you were responding. Its latest status is loaded; review it before trying again.' }
      }
      return { ok: false, message: errorMessage(error) }
    } finally { responseInFlight.current = false }
  }

  const downloadEvidence = async (item) => {
  if (downloading) return

  setDownloading(item.id)
  setDownloadError('')

  try {
    // First try the signed Supabase download URL.
    try {
      const response = await apiRequest(
        `/api/evidence/${encodeURIComponent(item.id)}/url`
      )

      const downloadUrl = response?.data?.item?.url

      if (!downloadUrl) {
        throw new Error('The server did not return a download URL.')
      }

      const link = document.createElement('a')
      link.href = downloadUrl
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      link.remove()

    } catch (signedUrlError) {
      // Fall back to the existing backend download route.
      const blob = await apiRequest(
        `/api/evidence/${encodeURIComponent(item.id)}`,
        { responseType: 'blob' }
      )

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = item.filename
      document.body.appendChild(link)
      link.click()
      link.remove()

      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  } catch (error) {
    setDownloadError(errorMessage(error))
  } finally {
    setDownloading(null)
  }
}

  const grievance = state.userId === userId ? state.grievance : null
  if (state.status === 'loading' || (userId && state.userId !== userId)) return <div className="min-h-screen bg-bg px-5 py-24 text-center text-muted" role="status"><Loader2 className="mx-auto h-7 w-7 animate-spin text-clay" /><p className="mt-3 text-sm">Loading grievance details…</p></div>
  if (state.status === 'error' || !grievance) return <div className="min-h-screen bg-bg px-5 py-10 text-ink"><div className="mx-auto max-w-[620px]"><a href="#/track" className="inline-flex items-center gap-3 text-[19px] font-semibold"><ArrowLeft className="h-6 w-6" /> Complaint Details</a><div className="mt-8 rounded-3xl border border-line bg-surface p-8 text-center"><p className="font-serif text-2xl font-semibold">{state.error?.includes('Sign in') ? 'Sign in required' : 'Complaint unavailable'}</p><p className="mt-2 text-sm text-muted">{state.error}</p><Btn variant="clay" className="mt-5" onClick={() => { void refresh() }}>Retry</Btn><button onClick={() => navigate('track')} className="mt-3 block w-full text-sm font-semibold text-clay">Search public tracking</button></div></div></div>

  const category = CATEGORIES.find((item) => item.id === grievance.category)?.label || nice(grievance.category)
  const pendingAttempt = grievance.status === 'AWAITING_CITIZEN_VERIFICATION'
    ? [...grievance.resolutionAttempts].reverse().find((attempt) => attempt.status === 'SUBMITTED') : null
  const responseHistory = grievance.resolutionAttempts.filter((attempt) => attempt.verification || attempt.dispute)

  return <div className="complaint-details relative -mb-28 min-h-screen bg-bg pb-28 text-ink md:mb-0 md:pb-0"><div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-[#2a1d14] to-transparent" /><div className="relative mx-auto max-w-[1240px] px-5 pb-12 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
    <div className="flex items-center gap-3"><a href={'#/track/' + encodeURIComponent(grievance.trackingId)} aria-label="Back to public tracking" className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10"><ArrowLeft className="h-5 w-5" /></a><h1 className="whitespace-nowrap text-[19px] font-semibold md:font-serif md:text-[28px]">Complaint Details</h1><span className="ml-auto whitespace-nowrap font-serif text-[13px] font-bold tracking-wide text-clay md:text-[16px]">{grievance.trackingId}</span></div>
    <div className="mt-5 grid gap-5 md:grid-cols-2 lg:grid-cols-[1.15fr_1fr] lg:gap-6">
      <div className="order-1 grid grid-cols-2 gap-3 md:col-start-1 md:row-start-1">{['Before', 'After'].map((label) => <div key={label} className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-[22px] border border-line bg-gradient-to-br from-[#4a3527] to-[#241a14] text-muted"><div className="text-center"><MapPin className="mx-auto h-6 w-6" /><p className="mt-1 text-xs">No {label.toLowerCase()} photo recorded</p></div><div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-6 text-center"><span className="text-[13px] font-semibold text-white">{label}</span></div></div>)}</div>
      <div className="order-2 md:col-start-1 md:row-start-2"><div className="flex items-start justify-between gap-3"><h2 className="font-serif text-[26px] font-semibold leading-tight md:text-[30px] lg:text-[34px]">{grievance.title}</h2><StatusBadge status={UI_STATUS[grievance.status] || 'filed'} className="mt-1 shrink-0 px-3 py-1 text-[11.5px]" /></div><p className="mt-1.5 text-[13.5px] text-muted">Filed {fmtDate(grievance.filedAt)} · {category}</p><p className="mt-3 text-[14.5px] leading-relaxed text-muted">{grievance.description}</p>{grievance.location && <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-line bg-surface px-4 py-3"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div className="min-w-0 text-[13px] leading-relaxed text-muted"><p className="font-semibold text-ink">{[grievance.location.address, grievance.location.landmark, grievance.location.city].filter(Boolean).join(', ') || (grievance.location.latitude != null ? 'Shared GPS location' : 'Location not supplied')}</p>{grievance.location.latitude != null && grievance.location.longitude != null && <a href={`https://www.google.com/maps?q=${grievance.location.latitude},${grievance.location.longitude}`} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-clay hover:underline">GPS {grievance.location.latitude}, {grievance.location.longitude} · Open in Maps</a>}</div></div>}</div>
      <div className="order-3 space-y-4 rounded-[24px] border border-line bg-surface p-5 md:col-start-2 md:row-start-1"><div className="flex items-start gap-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-clay"><User className="h-5 w-5" /></span><div><p className="text-[12px] text-muted">Current status</p><p className="text-[15px] font-semibold">{STATUS_LABEL[grievance.status] || grievance.status}</p></div></div><div className="flex items-start gap-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-clay"><Building2 className="h-5 w-5" /></span><div><p className="text-[12px] text-muted">Department</p><p className="text-[15px] font-semibold">{grievance.department || 'Not assigned'}</p></div></div><div className="flex items-start gap-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-clay"><Clock className="h-5 w-5" /></span><div><p className="text-[12px] text-muted">Record updated</p><p className="text-[15px] font-semibold">{fmtDate(grievance.updatedAt)}</p></div></div></div>
      <div className="order-4 space-y-4 md:col-start-2 md:row-start-2">{pendingAttempt ? <div className="rounded-[24px] border border-[#e8a552]/40 bg-[#2a1e12] p-5"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-clay" /><p className="text-[15px] font-bold">Was this really resolved?</p></div><p className="mt-2 text-[13.5px] leading-relaxed text-[#e0cdbd]"><span className="font-semibold text-ink">Officer’s claim:</span> {pendingAttempt.claimText}</p><p className="mt-1 text-[12px] text-muted">Attempt {pendingAttempt.attemptNumber} · submitted {fmtDate(pendingAttempt.submittedAt)}. The case stays unverified until you respond.</p><div className="mt-4 grid gap-2.5 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2"><button onClick={() => setSheet('verify')} className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-[#58b07f] px-5 text-sm font-bold text-[#0e1a12] transition hover:opacity-90"><Check className="h-4 w-4" strokeWidth={3} /> Yes, it’s fixed</button><button onClick={() => setSheet('dispute')} className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-full border border-[#e0675a]/60 bg-transparent px-5 text-sm font-bold text-[#f08b7f] transition hover:bg-[#e0675a] hover:text-white"><ShieldAlert className="h-4 w-4" /> No, still not fixed</button></div></div> : <div className="rounded-[24px] border border-line bg-surface p-5"><p className="text-[15px] font-bold">{grievance.status === 'VERIFIED_RESOLVED' ? 'Verified Resolved' : grievance.status === 'DISPUTED' ? 'Closure Disputed' : 'No resolution claim awaiting your response'}</p><p className="mt-1 text-[13.5px] leading-relaxed text-muted">{grievance.status === 'DISPUTED' ? 'Your dispute remains in the response history. A new officer resolution attempt is required before you can respond again.' : grievance.status === 'VERIFIED_RESOLVED' ? 'Your confirmation is recorded in the response history below.' : 'This grievance has not received a resolution claim that is eligible for citizen verification.'}</p></div>}
        {grievance.sla?.deadlineAt && <div className="flex items-center gap-4 rounded-[24px] border border-line bg-surface p-5"><CalendarDays className="h-5 w-5 shrink-0 text-clay" /><div><p className="text-[12px] text-muted">Department resolution deadline</p><p className="text-[17px] font-bold">{fmtDate(grievance.sla.deadlineAt)}</p><p className="text-[11px] text-muted">SLA begins at first assignment. Citizen verification waiting time is separate.</p></div></div>}</div>
      <div className="order-5 space-y-6 md:col-start-1 md:row-start-3"><div><p className="text-[15px] font-bold">Officer actions</p>{grievance.actions?.length ? <div className="mt-3 space-y-2">{grievance.actions.map((action) => <div key={action.id} className="rounded-2xl border border-line bg-surface px-4 py-3"><p className="text-[13.5px] font-semibold">{nice(action.actionType)}</p><p className="mt-1 text-[12px] text-muted">{fmtDate(action.createdAt)}</p>{action.note && <p className="mt-1 text-[13px] leading-relaxed text-muted">{action.note}</p>}</div>)}</div> : <p className="mt-3 text-sm text-muted">No officer actions recorded yet.</p>}</div>
        <div><p className="text-[15px] font-bold">Resolution attempts and citizen responses</p>{grievance.resolutionAttempts.length ? <div className="mt-3 space-y-3">{grievance.resolutionAttempts.map((attempt) => <div key={attempt.id} className="rounded-2xl border border-line bg-surface p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[13.5px] font-semibold">Attempt {attempt.attemptNumber}</p><span className="rounded-full bg-surface2 px-3 py-1 text-[11px] text-clay">{nice(attempt.status)}</span></div><p className="mt-1 text-[11.5px] text-muted">Submitted {fmtDate(attempt.submittedAt)}{attempt.officer ? ` · ${attempt.officer}` : ''}</p><p className="mt-2 text-[13px] leading-relaxed text-muted">{attempt.claimText}</p>{attempt.verification && <div className="mt-3 rounded-xl border border-[#58b07f]/25 bg-[#1b2e23] p-3"><p className="text-xs font-semibold text-[#8fb39d]">Citizen verified · {fmtDate(attempt.verification.respondedAt)}</p>{attempt.verification.note && <p className="mt-1 text-[13px]">{attempt.verification.note}</p>}{attempt.verification.rating != null && <p className="mt-1 text-xs text-muted">Rating: {attempt.verification.rating}/5</p>}</div>}{attempt.dispute && <div className="mt-3 rounded-xl border border-[#e0675a]/25 bg-[#3a1f1c] p-3"><p className="text-xs font-semibold text-[#f08b7f]">Citizen dispute · {fmtDate(attempt.dispute.createdAt)} · {nice(attempt.dispute.reasonCode)}</p>{attempt.dispute.explanation && <p className="mt-1 text-[13px]">{attempt.dispute.explanation}</p>}</div>}</div>)}</div> : <p className="mt-3 text-sm text-muted">No resolution attempts recorded yet.</p>}</div>
        {responseHistory.length > 0 && <p className="text-xs leading-relaxed text-muted">Each citizen response remains attached to its original resolution attempt.</p>}</div>
      <div className="order-6 space-y-6 md:col-start-2 md:row-start-3"><div><p className="text-[15px] font-bold">Evidence on record</p>{downloadError && <p role="alert" className="mt-2 text-sm text-[#f08b7f]">{downloadError}</p>}{grievance.evidence?.length ? <div className="mt-3 space-y-2">{grievance.evidence.map((item) => <div key={item.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#1f2a44] text-[#8fb0e8]"><FileText className="h-4 w-4" /></span><div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-semibold">{item.filename}</p><p className="text-[11.5px] text-muted">{sizeLabel(item.sizeBytes)} · {item.mediaType}</p></div><button onClick={() => { void downloadEvidence(item) }} disabled={Boolean(downloading)} aria-label={`Download ${item.filename}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-clay hover:bg-white/5 disabled:opacity-50">{downloading === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}</button></div>)}</div> : <p className="mt-3 text-sm text-muted">No evidence files are attached to this grievance.</p>}</div>
        <div><div className="flex items-center justify-between"><p className="text-[15px] font-bold">Lifecycle timeline</p></div>{grievance.timeline.length ? <ol className="mt-3">{grievance.timeline.map((event, index) => <li key={`${event.type}-${event.createdAt}-${index}`} className={'relative flex gap-4 ' + (index === grievance.timeline.length - 1 ? 'pb-1' : 'pb-5')}>{index < grievance.timeline.length - 1 && <span className="absolute left-[10px] top-6 h-full w-[2px] bg-line" />}<span className="relative z-10 mt-1 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-2 border-[#e8a552] bg-surface2"><Check className="h-3 w-3 text-clay" strokeWidth={3} /></span><div className="min-w-0 flex-1"><p className="text-[14px] font-medium">{event.publicTitle || nice(event.type)}</p><p className="text-[12.5px] text-muted">{fmtTime(event.createdAt)}</p>{event.publicNote && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{event.publicNote}</p>}</div></li>)}</ol> : <p className="mt-3 text-sm text-muted">No lifecycle events recorded.</p>}</div>
        {grievance.assignments?.length > 0 && <div><p className="text-[15px] font-bold">Department assignment history</p><div className="mt-3 space-y-2">{grievance.assignments.map((assignment, index) => <div key={`${assignment.assignedAt}-${index}`} className="rounded-2xl border border-line bg-surface p-3"><p className="text-[13px] font-semibold">{assignment.department}</p><p className="mt-1 text-[11.5px] text-muted">Assigned {fmtDate(assignment.assignedAt)}{assignment.endedAt ? ` · ended ${fmtDate(assignment.endedAt)}` : ' · current'}</p>{assignment.handoffReason && <p className="mt-1 text-[12px] text-muted">{assignment.handoffReason}</p>}</div>)}</div></div>}</div>
      <div className="order-7 md:col-span-2"><a href={'#/track/' + encodeURIComponent(grievance.trackingId)} className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full border border-line px-5 text-sm font-semibold hover:bg-white/5">Track this complaint status <ArrowRight className="h-4 w-4" /></a><p className="mt-3 text-center text-[12px] leading-relaxed text-muted md:text-left">Resolved is an officer’s claim. Verified Resolved means you confirmed that claim.</p></div>
    </div>
  </div>{sheet === 'verify' && pendingAttempt && <VerifySheet key={pendingAttempt.id} grievance={grievance} onClose={() => setSheet(null)} onSubmit={submitResponse} />}{sheet === 'dispute' && pendingAttempt && <DisputeSheet key={pendingAttempt.id} grievance={grievance} onClose={() => setSheet(null)} onSubmit={submitResponse} />}</div>
}

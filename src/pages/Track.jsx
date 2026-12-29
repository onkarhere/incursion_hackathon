import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Building2, CalendarDays, Check, Clock, FileText, Loader2, Search, ShieldCheck } from 'lucide-react'
import { useApp, fmtDate, timeAgo } from '../store.jsx'
import { navigate } from '../App.jsx'
import { StatusStamp, Btn, SectionLabel } from '../components/ui.jsx'
import { CATEGORIES } from '../data.js'
import { getPublicTracking } from '../api/publicTracking.js'
import { parseRetryAfter } from '../api/client.js'

const UI_STATUS = {
  FILED: 'filed', ASSIGNED: 'assigned', IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'awaiting_verification', DISPUTED: 'disputed', VERIFIED_RESOLVED: 'verified',
}
const STATUS_TEXT = {
  FILED: 'Filed · awaiting assignment', ASSIGNED: 'Assigned to an officer', IN_PROGRESS: 'Work in progress',
  AWAITING_CITIZEN_VERIFICATION: 'Officer resolution claim · awaiting citizen verification',
  DISPUTED: 'Resolution disputed · follow-up required', VERIFIED_RESOLVED: 'Verified resolved by the citizen',
}

function SearchPanel({ go }) {
  const { session, citizenGrievances, refreshCitizenGrievances } = useApp()
  const [q, setQ] = useState('')
  const submit = (e) => {
    e.preventDefault()
    if (q.trim()) go(q.trim().toUpperCase())
  }
  const ownsList = session.user?.role === 'CITIZEN' && citizenGrievances.userId === session.user.id
  const recent = ownsList ? citizenGrievances.items : []

  return (
    <>
      <div className="flex items-center gap-3">
        <a href="#/" aria-label="Go home" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2 md:hidden"><ArrowLeft className="h-5 w-5" /></a>
        <div><h1 className="text-[19px] font-semibold text-ink md:font-serif md:text-[26px]">Track Complaint</h1><p className="mt-1 hidden text-[13px] leading-relaxed text-muted md:block">Enter a tracking ID to see public status and updates.</p></div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-muted md:hidden">Enter your tracking ID to see public status and updates.</p>
      <form onSubmit={submit} className="mt-4 flex gap-2">
        <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. GR-2026-123456" aria-label="Tracking ID" className="h-12 w-full rounded-full border border-line bg-bg pl-11 pr-3 text-base font-medium uppercase tracking-wide text-ink outline-none placeholder:normal-case placeholder:text-[14px] placeholder:tracking-normal focus:border-clay md:h-11 md:text-sm" /></div>
        <Btn variant="dark" as="button" type="submit" className="h-12 min-w-[76px] px-5 md:h-11 md:px-6" disabled={!q.trim()}>Track</Btn>
      </form>

      <div className="mt-7 flex items-center justify-between gap-3 md:mt-6"><h2 className="text-[11.5px] font-semibold uppercase tracking-[0.16em] text-muted">Your Recent Complaints</h2>{ownsList && citizenGrievances.status === 'error' && <button onClick={() => { void refreshCitizenGrievances() }} className="text-xs font-semibold text-clay hover:underline">Retry</button>}</div>
      {!session.user && <p className="mt-3 text-sm text-muted">Sign in as a citizen to see your recent complaints. Tracking by ID is public.</p>}
      {session.user?.role === 'CITIZEN' && citizenGrievances.status === 'loading' && <p className="mt-3 text-sm text-muted" role="status">Loading your complaints…</p>}
      {ownsList && citizenGrievances.status === 'error' && <p className="mt-3 text-sm text-danger" role="alert">{citizenGrievances.error}</p>}
      {ownsList && citizenGrievances.status === 'ready' && !recent.length && <p className="mt-3 text-sm text-muted">No grievances filed yet.</p>}
      <div className="no-scrollbar mt-3 space-y-2.5 md:max-h-[430px] md:overflow-y-auto md:pr-0.5 lg:max-h-[520px]">
        {recent.map((g) => <a key={g.id} href={'#/complaint/' + encodeURIComponent(g.id)} className="flex items-center gap-3 rounded-2xl border border-line bg-bg p-3 transition hover:border-clay/50">
          <div className="h-11 w-12 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#d9b18a] to-[#8a5a34]"><img src={CATEGORIES.find((c) => c.id === g.category)?.image || '/img/thumb-road.jpg'} alt="" className="h-full w-full object-cover" /></div>
          <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-semibold text-ink">{g.title}</p><p className="truncate text-[11.5px] text-muted">{g.trackingId} · {timeAgo(g.updatedAt || g.createdAt)}</p></div>
          <StatusStamp status={UI_STATUS[g.status] || 'filed'} className="shrink-0 px-2 py-0.5 text-[9.5px] tracking-[0.12em]" />
        </a>)}
      </div>
    </>
  )
}

function PublicDetail({ trackingId }) {
  const { session, citizenGrievances } = useApp()
  const [result, setResult] = useState({ query: trackingId, status: 'loading', data: null, error: null })
  const [retry, setRetry] = useState(0)
  const [clock, setClock] = useState(Date.now())
  useEffect(() => {
    let active = true
    setResult({ query: trackingId, status: 'loading', data: null, error: null })
    getPublicTracking(trackingId)
      .then((response) => {
        if (active) setResult({ query: trackingId, status: 'ready', data: response?.data || null, error: null })
      })
      .catch((error) => {
        if (!active) return
        const retryAfterMs = error?.status === 429 ? parseRetryAfter(error.retryAfter) : null
        const message = error?.status === 404 ? 'No record matches this tracking ID. Check it and try again.'
          : error?.status === 429 ? 'Tracking is temporarily rate limited.'
            : error?.kind === 'network' ? 'The tracking service could not be reached. Check your connection and retry.'
              : 'Tracking could not be loaded right now. Please retry.'
        setResult({ query: trackingId, status: error?.status === 404 ? 'not-found' : 'error', data: null, error: message,
          statusCode: error?.status, retryAt: retryAfterMs === null ? null : Date.now() + retryAfterMs })
      })
    return () => { active = false }
  }, [trackingId, retry])

  useEffect(() => {
    if (result.retryAt == null || result.retryAt <= Date.now()) return undefined
    const updateClock = () => setClock(Date.now())
    updateClock()
    const timer = window.setInterval(() => {
      updateClock()
      if (Date.now() >= result.retryAt) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [result.retryAt])

  const data = result.data
  const retrySeconds = result.retryAt == null ? 0 : Math.max(0, Math.ceil((result.retryAt - clock) / 1000))
  const rateLimited = result.statusCode === 429
  const own = session.user?.role === 'CITIZEN' && citizenGrievances.userId === session.user.id
    ? citizenGrievances.items.find((item) => item.trackingId?.toUpperCase() === trackingId.toUpperCase()) : null
  const timeline = useMemo(() => data?.events || [], [data])

  if (result.query !== trackingId || result.status === 'loading') return <div className="flex min-h-[420px] flex-col items-center justify-center text-center"><Loader2 className="h-8 w-8 animate-spin text-clay" /><p className="mt-3 text-sm text-muted" role="status">Loading public tracking…</p></div>
  if (result.status !== 'ready' || !data) return <div className="animate-rise"><div className="flex items-center gap-3"><a href="#/track" aria-label="Back to search" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2 md:hidden"><ArrowLeft className="h-5 w-5" /></a><h1 className="text-[19px] font-semibold text-ink md:hidden">Track Complaint</h1></div><div className="mt-5 rounded-[24px] border border-danger/30 bg-dangersoft p-6 text-center md:mt-0"><p className="font-serif text-xl font-semibold text-ink">{result.status === 'not-found' ? 'No grievance found' : 'Tracking unavailable'}</p><p className="mt-1 text-sm text-muted">{rateLimited ? (retrySeconds > 0 ? `Too many tracking requests. You can retry in ${retrySeconds} second${retrySeconds === 1 ? '' : 's'}.` : result.retryAt == null ? 'The service has temporarily limited tracking requests. Wait before retrying.' : 'The wait period has ended. You can retry now.') : result.error}</p><Btn variant="dark" className="mt-4" disabled={rateLimited && retrySeconds > 0} onClick={() => result.status === 'not-found' ? navigate('track') : setRetry((n) => n + 1)}>{result.status === 'not-found' ? 'Try another ID' : rateLimited && retrySeconds > 0 ? `Retry in ${retrySeconds}s` : 'Retry'}</Btn></div></div>

  const uiStatus = UI_STATUS[data.status] || 'filed'
  const pendingCitizen = data.status === 'AWAITING_CITIZEN_VERIFICATION'
  return <div className="animate-rise">
    <div className="flex items-center justify-between"><div className="flex items-center gap-3"><a href="#/track" aria-label="Back to search" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2 md:hidden"><ArrowLeft className="h-5 w-5" /></a><div className="hidden md:block"><SectionLabel>Public status</SectionLabel></div></div>{own && <a href={'#/complaint/' + encodeURIComponent(own.id)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-clay hover:underline">Private details <ArrowRight className="h-3.5 w-3.5" /></a>}</div>
    <div className="mt-5 flex items-center gap-4 rounded-[24px] border border-line bg-bg p-4 md:p-5"><div className="grid h-[70px] w-[74px] shrink-0 place-items-center rounded-2xl bg-surface2 text-clay"><FileText className="h-7 w-7" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-serif text-[15.5px] font-bold tracking-wide text-ink md:text-[17px]">{data.trackingId}</span><StatusStamp status={uiStatus} className="ml-auto shrink-0 px-1.5 py-0.5 text-[9px] tracking-[0.08em] md:px-3 md:py-1 md:text-[11px] md:tracking-[0.16em]" /></div><p className="mt-1 text-sm font-medium text-ink">{STATUS_TEXT[data.status] || data.status}</p><p className="mt-1 text-xs text-muted">Filed {fmtDate(data.filedAt)}</p></div></div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4"><Building2 className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div><p className="text-[11px] text-muted">Department</p><p className="text-sm font-semibold text-ink">{data.department || 'Not assigned'}</p></div></div><div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div><p className="text-[11px] text-muted">Last updated</p><p className="text-sm font-semibold text-ink">{fmtDate(data.updatedAt)}</p></div></div></div>
    {pendingCitizen && <div className="mt-4 flex items-start gap-3 rounded-2xl border border-clay/30 bg-[var(--amber-soft)] p-4"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><p className="text-sm leading-relaxed text-ink">An officer has submitted a resolution claim. The grievance remains unverified until you respond.</p></div>}
    {data.status === 'VERIFIED_RESOLVED' && <div className="mt-4 flex items-start gap-3 rounded-2xl border border-sage/30 bg-sagesoft p-4"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sage" /><p className="text-sm leading-relaxed text-ink">The citizen verified the resolution. This is distinct from an officer’s resolution claim.</p></div>}
    <div className="mt-6"><div className="flex items-center justify-between"><p className="text-[15px] font-bold text-ink">Public timeline</p><span className="text-xs text-muted">{timeline.length} update{timeline.length === 1 ? '' : 's'}</span></div>{timeline.length ? <ol className="relative mt-3 pl-1">{timeline.map((event, i) => <li key={`${event.type}-${event.createdAt}-${i}`} className={'relative flex gap-4 ' + (i === timeline.length - 1 ? 'pb-1' : 'pb-5')}>{i < timeline.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-20px)] w-[2px] bg-line" />}<span className="relative z-10 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-sage text-white"><Check className="h-3.5 w-3.5" strokeWidth={3} /></span><div className="min-w-0 flex-1"><p className="text-[15px] font-semibold text-ink">{event.title || event.type}</p><p className="mt-0.5 text-[13px] text-muted">{fmtDate(event.createdAt)}</p></div></li>)}</ol> : <p className="mt-3 rounded-2xl border border-line bg-bg p-4 text-sm text-muted">No public updates are available yet.</p>}</div>
  </div>
}

function EmptyDetail() { return <div className="flex min-h-[420px] flex-col items-center justify-center px-6 text-center"><span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay"><Search className="h-6 w-6" /></span><p className="mt-4 font-serif text-2xl font-semibold text-ink">Track any grievance</p><p className="mt-1 max-w-[340px] text-[13.5px] leading-relaxed text-muted">Search a tracking ID to see its public status and timeline. Public tracking does not show citizen identity or exact location.</p></div> }

export default function Track({ id }) {
  const showDetail = Boolean(id)
  return <div className="mx-auto w-full max-w-[1200px] pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10"><div className="grid items-start gap-5 md:grid-cols-[300px_1fr] lg:grid-cols-[370px_1fr] lg:gap-6"><aside className={(showDetail ? 'hidden md:block ' : '') + 'min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:sticky md:top-[86px] md:p-6'}><SearchPanel go={(value) => navigate('track/' + encodeURIComponent(value))} /></aside><section className={(showDetail ? '' : 'hidden md:block ') + 'min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:p-7 lg:p-9'}>{showDetail ? <PublicDetail trackingId={id} /> : <EmptyDetail />}</section></div></div>
}

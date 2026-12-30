import { uploadEvidenceDirect } from '../api/evidence.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, Briefcase, Building2, CalendarDays, Check, Clock, FileText, Hourglass, MapPin, RefreshCw, ShieldAlert, ShieldCheck, Upload, UserRound } from 'lucide-react'
import { useApp, fmtDate, timeAgo } from '../store.jsx'
import { navigate } from '../App.jsx'
import { SectionLabel } from '../components/ui.jsx'
import { CATEGORIES } from '../data.js'


const PAGE_SIZE = 100
const MAX_FILE_SIZE = 10 * 1024 * 1024
const MAX_FILES_PER_UPLOAD = 4
const MAX_EVIDENCE_PER_GRIEVANCE = 10
const FILTERS = [
  { id: '', label: 'All' },
  { id: 'ASSIGNED', label: 'Assigned' },
  { id: 'IN_PROGRESS', label: 'In progress' },
  { id: 'AWAITING_CITIZEN_VERIFICATION', label: 'Awaiting citizen' },
  { id: 'DISPUTED', label: 'Disputed' },
  { id: 'VERIFIED_RESOLVED', label: 'Verified resolved' },
]
const STATUS_VIEW = {
  ASSIGNED: { label: 'Assigned', tone: 'blue', ui: 'assigned' },
  IN_PROGRESS: { label: 'In progress', tone: 'amber', ui: 'in_progress' },
  AWAITING_CITIZEN_VERIFICATION: { label: 'Awaiting citizen', tone: 'blue', ui: 'resolved' },
  DISPUTED: { label: 'Disputed', tone: 'danger', ui: 'disputed' },
  VERIFIED_RESOLVED: { label: 'Verified resolved', tone: 'sage', ui: 'verified' },
}
const ACTION_TYPES = [
  ['SITE_INSPECTION', 'Site inspection'],
  ['REPAIR_WORK', 'Repair work'],
  ['MAINTENANCE', 'Maintenance'],
  ['SAFETY_MEASURE', 'Safety measure'],
  ['FOLLOW_UP', 'Follow-up'],
  ['OTHER', 'Other'],
]
const FILE_TYPES = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.pdf', 'application/pdf'],
])

function categoryLabel(value) {
  return CATEGORIES.find((category) => category.id === String(value || '').toLowerCase())?.label || value || 'Uncategorised'
}

function dateLabel(value) {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not recorded' : fmtDate(date.toISOString())
}

function formatSize(value) {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes < 0) return 'Size unavailable'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function StatusPill({ status }) {
  const item = STATUS_VIEW[status] || { label: status || 'Unknown', tone: 'blue' }
  const tone = {
    sage: 'bg-sagesoft text-sage',
    amber: 'bg-ambersoft text-amber',
    blue: 'bg-bluesoft text-blue',
    danger: 'bg-dangersoft text-danger',
  }[item.tone]
  return <span className={'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ' + tone}>{item.label}</span>
}

function Kpi({ icon: Icon, value, label, tone = 'clay' }) {
  const tones = {
    sage: 'bg-sagesoft text-sage', amber: 'bg-ambersoft text-amber', blue: 'bg-bluesoft text-blue',
    danger: 'bg-dangersoft text-danger', clay: 'bg-[var(--amber-soft)] text-clay',
  }
  return <div className="flex items-center gap-3 rounded-[22px] border border-line bg-surface p-4 shadow-card lg:gap-4 lg:p-5">
    <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-full lg:h-11 lg:w-11 ' + tones[tone]}><Icon className="h-[18px] w-[18px] lg:h-5 lg:w-5" strokeWidth={2.2} /></span>
    <div className="min-w-0"><p className="font-serif text-[24px] font-bold leading-none text-ink lg:text-[28px]">{value}</p><p className="mt-1 text-[12px] leading-tight text-muted lg:text-[13px]">{label}</p></div>
  </div>
}

function EvidenceMeta({ item }) {
  return <span className="inline-flex max-w-full items-center gap-2 rounded-xl border border-line bg-bg px-3 py-2 text-[12px] text-ink">
    <FileText className="h-3.5 w-3.5 shrink-0 text-blue" />
    <span className="min-w-0 truncate">{item.original_filename || item.filename}</span>
    <span className="shrink-0 text-muted">{formatSize(item.size_bytes ?? item.sizeBytes)}</span>
  </span>
}

function EvidencePicker({ label, files, uploaded, error, disabled, onFiles, totalCount }) {
  const inputId = `evidence-${label.toLowerCase().replaceAll(' ', '-')}`
  return <div className="mt-3 rounded-2xl border border-line bg-bg p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-xs font-semibold text-ink">{label} evidence (optional)</p><p className="mt-0.5 text-[11px] text-muted">JPG, PNG or PDF · up to 10 MB each · four per upload</p></div>
      <label htmlFor={inputId} className={'inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-4 text-xs font-semibold text-ink hover:border-clay ' + (disabled ? 'pointer-events-none opacity-50' : '')}>
        <Upload className="h-4 w-4" /> Choose files
      </label>
      <input id={inputId} type="file" multiple accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="sr-only" disabled={disabled} onChange={(event) => onFiles(Array.from(event.target.files || []), event)} />
    </div>
    {(files.length > 0 || uploaded.length > 0) && <div className="mt-3 space-y-2">
      {files.map((file, index) => <p key={`${file.name}-${file.lastModified}-${index}`} className="text-[11px] text-muted">Selected: {file.name} · {formatSize(file.size)}</p>)}
      {uploaded.map((item) => <div key={item.id}><EvidenceMeta item={item} /><p className="mt-1 text-[10.5px] text-amber">Uploaded; waiting to be linked when this form is submitted.</p></div>)}
    </div>}
    {error && <p className="mt-2 text-xs text-danger" role="alert">{error}</p>}
    <p className="mt-2 text-[10.5px] text-muted">{totalCount}/{MAX_EVIDENCE_PER_GRIEVANCE} evidence files used or staged for this grievance.</p>
  </div>
}

function validateSelectedFiles(files, totalBefore) {
  if (!files.length) return 'Choose at least one file.'
  if (files.length > MAX_FILES_PER_UPLOAD) return 'Choose no more than four files for one upload.'
  if (totalBefore + files.length > MAX_EVIDENCE_PER_GRIEVANCE) return 'A grievance may have at most ten evidence files.'
  for (const file of files) {
    if (!file.size) return `${file.name} is empty.`
    if (file.size > MAX_FILE_SIZE) return `${file.name} is larger than 10 MB.`
    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    const expectedType = FILE_TYPES.get(extension)
    if (!expectedType || file.type !== expectedType) return `${file.name} must be a JPG, PNG or PDF with a matching file type.`
  }
  return ''
}

function EvidenceList({ items, empty = 'No evidence recorded.' }) {
  return items.length ? <div className="mt-2 flex flex-wrap gap-2">{items.map((item) => <EvidenceMeta key={item.id} item={item} />)}</div> : <p className="mt-1 text-xs text-muted">{empty}</p>
}

function CasePanel({ grievance, officerName, onBack, onRefresh }) {
  const { apiRequest } = useApp()
  const [actionType, setActionType] = useState(ACTION_TYPES[0][0])
  const [note, setNote] = useState('')
  const [claimText, setClaimText] = useState('')
  const [actionFiles, setActionFiles] = useState([])
  const [attemptFiles, setAttemptFiles] = useState([])
  const [actionEvidence, setActionEvidence] = useState([])
  const [attemptEvidence, setAttemptEvidence] = useState([])
  const [actionFileError, setActionFileError] = useState('')
  const [attemptFileError, setAttemptFileError] = useState('')
  const [busy, setBusy] = useState('')
  const [busyLabel, setBusyLabel] = useState('')
  const [notice, setNotice] = useState(null)
  const [actionResult, setActionResult] = useState(null)
  const [attemptResult, setAttemptResult] = useState(null)
  const busyRef = useRef(false)
  const g = grievance
  const currentAssignment = [...(g.assignments || [])].reverse().find((assignment) => !assignment.ended_at)
  const allowedForAction = ['ASSIGNED', 'IN_PROGRESS', 'DISPUTED'].includes(g.status)
  const allowedForAttempt = ['ASSIGNED', 'IN_PROGRESS'].includes(g.status)
  const knownIds = new Set((g.evidence || []).map((item) => item.id))
  const allStaged = [...actionEvidence, ...attemptEvidence].filter((item, index, list) => list.findIndex((other) => other.id === item.id) === index)
  const evidenceCount = new Set([...knownIds, ...allStaged.map((item) => item.id)]).size
  const totalEvidenceCount = evidenceCount + actionFiles.length + attemptFiles.length
  const verificationsByAttempt = useMemo(() => groupBy(g.citizenVerifications || [], 'resolution_attempt_id'), [g.citizenVerifications])
  const disputesByAttempt = useMemo(() => groupBy(g.disputes || [], 'resolution_attempt_id'), [g.disputes])

  useEffect(() => {
    const attached = new Set((g.evidence || []).filter((item) => item.officer_action_id || item.resolution_attempt_id).map((item) => item.id))
    if (attached.size) {
      setActionEvidence((items) => items.filter((item) => !attached.has(item.id)))
      setAttemptEvidence((items) => items.filter((item) => !attached.has(item.id)))
    }
  }, [g.evidence])

  function setWorkflowFiles(workflow, next) {
    if (workflow === 'action') setActionFiles(next)
    else setAttemptFiles(next)
  }

  function onSelectFiles(workflow, selected, event) {
    event.target.value = ''
    const current = workflow === 'action' ? actionFiles : attemptFiles
    const combined = [...current, ...selected]
    const otherFiles = workflow === 'action' ? attemptFiles.length : actionFiles.length
    const totalBefore = evidenceCount + otherFiles + current.length
    const error = combined.length > MAX_FILES_PER_UPLOAD
      ? 'Choose no more than four files for one upload.'
      : validateSelectedFiles(selected, totalBefore)
    if (error) {
      workflow === 'action' ? setActionFileError(error) : setAttemptFileError(error)
      return
    }
    workflow === 'action' ? setActionFileError('') : setAttemptFileError('')
    setWorkflowFiles(workflow, combined)
  }

 async function uploadEvidence(workflow) {
  const files = workflow === 'action' ? actionFiles : attemptFiles
  const alreadyUploaded = workflow === 'action' ? actionEvidence : attemptEvidence

  if (!files.length) return alreadyUploaded

  setBusyLabel('Uploading evidence…')

  const returned = []

  for (const file of files) {
    try {
      let item = completedEvidenceUploads.current.get(file)

      if (!item) {
        item = await uploadEvidenceDirect({
          preparePath: `/api/officer/grievances/${encodeURIComponent(g.id)}/evidence/prepare`,
          finalizePath: `/api/officer/grievances/${encodeURIComponent(g.id)}/evidence/finalize`,
          file,
        })

        completedEvidenceUploads.current.set(file, item)
      }

      returned.push(item)
    } catch (error) {
      throw error
    }
  }

  const combined = [...alreadyUploaded, ...returned]

  if (workflow === 'action') {
    setActionEvidence(combined)
    setActionFiles([])
    setActionFileError('')
  } else {
    setAttemptEvidence(combined)
    setAttemptFiles([])
    setAttemptFileError('')
  }

  setNotice({
    tone: 'amber',
    text: `${returned.length} evidence file${returned.length === 1 ? '' : 's'} uploaded. They are not linked until the ${workflow === 'action' ? 'action' : 'resolution attempt'} is submitted.`,
  })

  return combined
}

  function failMutation(error, workflow, evidenceWasUploaded, phase) {
    if (error?.status === 409) {
      setNotice({ tone: 'danger', text: 'This grievance changed while you were working. The latest record is being loaded. Review it before retrying; your text and uploaded evidence are retained.' })
      onRefresh()
      return
    }
    if (error?.status === 0) {
      setNotice({ tone: 'danger', text: phase === 'upload'
        ? 'The server did not confirm the evidence upload. The latest record is being loaded; inspect the evidence list before retrying.'
        : 'The server did not confirm this submission. The latest record is being loaded; check its history before retrying to avoid a duplicate.' })
      onRefresh()
      return
    }
    const name = workflow === 'action' ? 'action' : 'resolution attempt'
    const text = phase === 'upload'
      ? `Evidence upload failed; the ${name} was not submitted. Selected files are retained. ${error?.message || 'Try the upload again.'}`
      : `${evidenceWasUploaded ? 'Evidence is uploaded and retained, but the ' : 'The '}${name} was not confirmed. ${error?.message || 'Try again after reviewing the grievance.'}`
    setNotice({ tone: 'danger', text })
  }

  async function submitAction(event) {
    event.preventDefault()
    if (busyRef.current || !allowedForAction || !note.trim()) return
    busyRef.current = true
    setBusy('action')
    setNotice(null)
    let uploaded = actionEvidence.length > 0
    let phase = 'upload'
    try {
      const evidence = await uploadEvidence('action')
      uploaded = uploaded || evidence.length > 0
      phase = 'submit'
      setBusyLabel('Recording action…')
      const response = await apiRequest(`/api/officer/grievances/${encodeURIComponent(g.id)}/actions`, {
        method: 'POST',
        body: { actionType, note: note.trim(), evidenceIds: evidence.map((item) => item.id), expectedVersion: g.version },
      })
      const result = response?.data
      if (!result?.id || !Number.isInteger(result.version)) throw new Error('The server did not confirm the action record.')
      setActionResult(result)
      setNote('')
      setActionFiles([])
      setActionEvidence([])
      setNotice({ tone: 'sage', text: 'Officer action recorded by the server.' })
      onRefresh()
    } catch (error) {
      failMutation(error, 'action', uploaded, phase)
    } finally {
      busyRef.current = false
      setBusy('')
      setBusyLabel('')
    }
  }

  async function submitAttempt(event) {
    event.preventDefault()
    if (busyRef.current || !allowedForAttempt || claimText.trim().length < 8) return
    busyRef.current = true
    setBusy('attempt')
    setNotice(null)
    let uploaded = attemptEvidence.length > 0
    let phase = 'upload'
    try {
      const evidence = await uploadEvidence('attempt')
      uploaded = uploaded || evidence.length > 0
      phase = 'submit'
      setBusyLabel('Submitting resolution attempt…')
      const response = await apiRequest(`/api/officer/grievances/${encodeURIComponent(g.id)}/resolution-attempts`, {
        method: 'POST',
        body: { claimText: claimText.trim(), evidenceIds: evidence.map((item) => item.id), expectedVersion: g.version },
      })
      const result = response?.data
      if (!result?.id || !Number.isInteger(result.version) || result.grievanceStatus !== 'AWAITING_CITIZEN_VERIFICATION') {
        throw new Error('The server did not confirm a resolution attempt awaiting citizen verification.')
      }
      setAttemptResult(result)
      setClaimText('')
      setAttemptFiles([])
      setAttemptEvidence([])
      setNotice({ tone: 'sage', text: `Resolution attempt ${result.attemptNumber} submitted. It is awaiting citizen verification.` })
      onRefresh()
    } catch (error) {
      failMutation(error, 'attempt', uploaded, phase)
    } finally {
      busyRef.current = false
      setBusy('')
      setBusyLabel('')
    }
  }

  const location = [g.location?.address, g.location?.landmark, g.location?.city].filter(Boolean).join(', ')
    || (Number.isFinite(g.location?.latitude) && Number.isFinite(g.location?.longitude) ? `${g.location.latitude}, ${g.location.longitude}` : 'No location provided')

  return <div className="animate-rise">
    <div className="flex items-center gap-3 md:hidden">
      <button onClick={onBack} aria-label="Back to case list" className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2"><ArrowLeft className="h-5 w-5" /></button>
      <span className="text-[13px] font-semibold uppercase tracking-[0.14em] text-muted">Case file</span>
    </div>

    <div className="mt-4 flex flex-wrap items-center gap-2 md:mt-0">
      <span className="font-serif text-[15px] font-bold tracking-wide text-clay lg:text-[17px]">{g.trackingId}</span>
      <StatusPill status={g.status} />
      <span className="ml-auto rounded-full border border-line bg-bg px-3 py-1 text-[11px] font-semibold text-muted">Version {g.version}</span>
    </div>
    <h2 className="mt-2 font-serif text-[26px] font-semibold leading-tight text-ink lg:text-[30px]">{g.title}</h2>
    <p className="mt-1 text-sm text-muted">{categoryLabel(g.category)} · {g.department}</p>
    <p className="mt-3 whitespace-pre-wrap text-[14.5px] leading-relaxed text-muted lg:text-[15px]">{g.description}</p>

    <div className="mt-5 grid gap-3 sm:grid-cols-2">
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4"><UserRound className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div><p className="text-[11.5px] text-muted">Current officer</p><p className="text-sm font-semibold text-ink">{currentAssignment?.officer || officerName || 'Assigned officer'}</p></div></div>
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4"><Building2 className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div><p className="text-[11.5px] text-muted">Department</p><p className="text-sm font-semibold text-ink">{g.department || 'Not recorded'}</p></div></div>
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div><p className="text-[11.5px] text-muted">Filed</p><p className="text-sm font-semibold text-ink">{dateLabel(g.filedAt)}</p></div></div>
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div><p className="text-[11.5px] text-muted">Location</p><p className="text-sm font-semibold text-ink">{location}</p></div></div>
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-bg p-4 sm:col-span-2"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-clay" /><div><p className="text-[11.5px] text-muted">Department resolution clock</p><p className="text-sm font-semibold text-ink">Started {dateLabel(g.sla?.startedAt)} · deadline {dateLabel(g.sla?.deadlineAt)}</p><p className="mt-0.5 text-[11px] text-muted">{g.sla?.stoppedAt ? `Stopped ${dateLabel(g.sla.stoppedAt)} after the first submitted resolution attempt.` : 'The clock has not stopped.'}</p></div></div>
    </div>

    {g.status === 'DISPUTED' && <div className="mt-4 flex items-start gap-2 rounded-2xl border border-danger/20 bg-dangersoft p-4 text-sm text-danger"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-semibold">Citizen disputed the latest resolution attempt.</p><p className="mt-1 text-xs">Review the dispute history below, record follow-up work, then submit another resolution attempt.</p></div></div>}
    {notice && <div className={'mt-4 flex items-start gap-2 rounded-2xl border p-4 text-sm ' + (notice.tone === 'sage' ? 'border-sage/30 bg-sagesoft text-sage' : notice.tone === 'amber' ? 'border-amber/30 bg-ambersoft text-amber' : 'border-danger/20 bg-dangersoft text-danger')} role={notice.tone === 'danger' ? 'alert' : 'status'}>
      {notice.tone === 'sage' ? <Check className="mt-0.5 h-4 w-4 shrink-0" /> : notice.tone === 'amber' ? <Upload className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}{notice.text}
    </div>}
    {busy && <p className="mt-3 text-xs font-medium text-muted" role="status">{busyLabel}</p>}

    {allowedForAction && <form onSubmit={submitAction} className="mt-5 rounded-[24px] border border-line bg-surface2 p-5">
      <p className="text-[15px] font-bold text-ink">{g.status === 'DISPUTED' ? 'Record follow-up work' : 'Record an officer action'}</p>
      <p className="mt-1 text-[13px] text-muted">The action and note are recorded with the current assignment and grievance version.</p>
      <label className="mt-4 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Action type</label>
      <select value={actionType} onChange={(event) => setActionType(event.target.value)} disabled={Boolean(busy)} className="mt-1.5 min-h-11 w-full rounded-2xl border border-line bg-bg px-4 text-sm text-ink outline-none focus:border-clay">
        {ACTION_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <label className="mt-3 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted" htmlFor="officer-action-note">Action note</label>
      <textarea id="officer-action-note" value={note} onChange={(event) => setNote(event.target.value.slice(0, 5000))} maxLength={5000} minLength={1} required rows={3} placeholder="What work was performed or what follow-up is planned?" disabled={Boolean(busy)} className="mt-1.5 w-full resize-y rounded-2xl border border-line bg-bg px-4 py-3 text-sm leading-relaxed text-ink outline-none focus:border-clay" />
      <EvidencePicker label="Action" files={actionFiles} uploaded={actionEvidence} error={actionFileError} disabled={Boolean(busy)} onFiles={(files, event) => onSelectFiles('action', files, event)} totalCount={totalEvidenceCount} />
      <button type="submit" disabled={Boolean(busy) || !note.trim()} className="mt-3 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-semibold text-brandink transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">{busy === 'action' ? 'Saving action…' : 'Save action update'} <ArrowRight className="h-4 w-4" /></button>
      {actionResult && <p className="mt-2 text-xs text-sage">Last confirmed action: {actionResult.actionType} · version {actionResult.version}.</p>}
    </form>}

    {allowedForAttempt && <form onSubmit={submitAttempt} className="mt-3 rounded-[24px] border border-dashed border-clay/50 bg-bg p-5">
      <p className="text-[15px] font-bold text-ink">Submit resolution attempt</p>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">The citizen must verify or dispute this attempt. The officer cannot close the grievance.</p>
      <label className="mt-3 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted" htmlFor="resolution-claim">Resolution claim</label>
      <textarea id="resolution-claim" value={claimText} onChange={(event) => setClaimText(event.target.value.slice(0, 5000))} maxLength={5000} minLength={8} required rows={3} placeholder="Describe the result and evidence for the citizen (at least 8 characters)." disabled={Boolean(busy)} className="mt-1.5 w-full resize-y rounded-2xl border border-line bg-surface px-4 py-3 text-sm leading-relaxed text-ink outline-none focus:border-clay" />
      <EvidencePicker label="Resolution" files={attemptFiles} uploaded={attemptEvidence} error={attemptFileError} disabled={Boolean(busy)} onFiles={(files, event) => onSelectFiles('attempt', files, event)} totalCount={totalEvidenceCount} />
      <button type="submit" disabled={Boolean(busy) || claimText.trim().length < 8} className="mt-3 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#f0c79d] px-6 text-sm font-semibold text-[#4a2a12] transition hover:bg-[#eab984] disabled:cursor-not-allowed disabled:opacity-40">{busy === 'attempt' ? 'Submitting attempt…' : 'Submit for citizen verification'} <ShieldCheck className="h-4 w-4" /></button>
      {attemptResult && <p className="mt-2 text-xs text-sage">Attempt {attemptResult.attemptNumber} confirmed as {attemptResult.status}.</p>}
    </form>}
    {g.status === 'DISPUTED' && !allowedForAttempt && <p className="mt-3 rounded-2xl bg-bg p-4 text-xs text-muted">Record follow-up action first. The server moves a disputed grievance back to in-progress before a subsequent attempt can be submitted.</p>}
    {g.status === 'AWAITING_CITIZEN_VERIFICATION' && <div className="mt-5 flex items-start gap-3 rounded-[24px] border border-[#e8b37c]/50 bg-[var(--amber-soft)] p-5"><Hourglass className="mt-0.5 h-5 w-5 shrink-0 text-clay" /><div><p className="text-[15px] font-bold text-ink">Awaiting citizen verification</p><p className="mt-1 text-[13px] leading-relaxed text-ink/80">The latest attempt is pending a citizen response. No officer action is available in this status.</p></div></div>}
    {g.status === 'VERIFIED_RESOLVED' && <div className="mt-5 flex items-start gap-3 rounded-[24px] border border-sage/30 bg-sagesoft p-5"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sage" /><div><p className="text-[15px] font-bold text-ink">Verified resolved by the citizen</p><p className="mt-1 text-[13px] text-ink/80">This record is read-only in the officer workspace.</p></div></div>}

    <div className="mt-6 space-y-5">
      <section><h3 className="text-sm font-bold text-ink">Assignment history</h3>{g.assignments?.length ? <ol className="mt-2 space-y-2">{g.assignments.map((assignment) => <li key={assignment.id} className="rounded-2xl border border-line bg-bg px-4 py-3"><p className="text-sm font-semibold text-ink">{assignment.department} · {assignment.officer}</p><p className="mt-1 text-[11px] text-muted">Assigned {dateLabel(assignment.assigned_at)}{assignment.ended_at ? ` · Ended ${dateLabel(assignment.ended_at)}` : ' · Current'}</p>{assignment.handoff_reason && <p className="mt-1 text-xs text-muted">Hand-off: {assignment.handoff_reason}</p>}</li>)}</ol> : <p className="mt-1 text-xs text-muted">No assignment history returned.</p>}</section>

      <section><h3 className="text-sm font-bold text-ink">Officer action history</h3>{g.actions?.length ? <ol className="mt-2 space-y-2">{g.actions.map((action) => {
        const evidence = (g.evidence || []).filter((item) => item.officer_action_id === action.id)
        return <li key={action.id} className="rounded-2xl border border-line bg-bg p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-ink">{action.action_type}</p><p className="text-[11px] text-muted">{dateLabel(action.created_at)}</p></div><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted">{action.note}</p><EvidenceList items={evidence} empty="No evidence linked to this action." /></li>
      })}</ol> : <p className="mt-1 text-xs text-muted">No officer actions recorded.</p>}</section>

      <section><h3 className="text-sm font-bold text-ink">Resolution attempts and citizen responses</h3>{g.resolutionAttempts?.length ? <ol className="mt-2 space-y-3">{g.resolutionAttempts.map((attempt) => {
        const verifications = verificationsByAttempt.get(attempt.id) || []
        const disputes = disputesByAttempt.get(attempt.id) || []
        const evidence = (g.evidence || []).filter((item) => item.resolution_attempt_id === attempt.id)
        const attemptViewStatus = disputes.length || verifications.some((item) => item.outcome === 'DISPUTE') ? 'DISPUTED' : verifications.some((item) => item.outcome === 'ACCEPT') ? 'VERIFIED_RESOLVED' : 'AWAITING_CITIZEN_VERIFICATION'
        return <li key={attempt.id} className="rounded-2xl border border-line bg-bg p-4"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-ink">Attempt {attempt.attempt_number}</p><StatusPill status={attemptViewStatus} /><span className="ml-auto text-[11px] text-muted">{dateLabel(attempt.submitted_at)}</span></div><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted">{attempt.claim_text}</p><EvidenceList items={evidence} empty="No evidence linked to this attempt." />
          {verifications.map((verification) => <div key={verification.id} className="mt-3 rounded-xl border border-sage/20 bg-sagesoft p-3"><p className="text-xs font-semibold text-sage">Citizen response: {verification.outcome}</p><p className="mt-1 text-xs text-ink">{verification.note || 'No comment provided.'}{verification.rating != null ? ` · rating ${verification.rating}/5` : ''}</p><p className="mt-1 text-[10.5px] text-muted">{dateLabel(verification.responded_at)}</p></div>)}
          {disputes.map((dispute) => <div key={dispute.id} className="mt-3 rounded-xl border border-danger/20 bg-dangersoft p-3"><p className="text-xs font-semibold text-danger">Citizen dispute: {String(dispute.reason_code || 'Reason not recorded').replaceAll('_', ' ')}</p><p className="mt-1 text-xs text-ink">{dispute.explanation || 'No additional explanation provided.'}</p><p className="mt-1 text-[10.5px] text-muted">{dateLabel(dispute.created_at)}{dispute.followup_deadline_at ? ` · follow-up deadline ${dateLabel(dispute.followup_deadline_at)}` : ''}</p></div>)}
        </li>
      })}</ol> : <p className="mt-1 text-xs text-muted">No resolution attempts recorded.</p>}</section>

      <section><h3 className="text-sm font-bold text-ink">Evidence on record</h3><EvidenceList items={g.evidence || []} empty="No evidence files recorded." />{g.evidence?.length > 0 && <p className="mt-2 text-[10.5px] text-muted">Files are labelled by their action or resolution attempt above. Evidence without an association has not yet been submitted with a record.</p>}</section>
    </div>
  </div>
}

function groupBy(items, key) {
  const grouped = new Map()
  for (const item of items) {
    const id = item[key]
    if (!id) continue
    grouped.set(id, [...(grouped.get(id) || []), item])
  }
  return grouped
}

export default function Officer({ id }) {
  const completedEvidenceUploads = useRef(new WeakMap())
  const { apiRequest, session } = useApp()
  const userId = session.user?.id || ''
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [queueOwnerId, setQueueOwnerId] = useState('')
  const [queueState, setQueueState] = useState({ loading: true, error: '' })
  const [detail, setDetail] = useState(null)
  const [detailOwnerId, setDetailOwnerId] = useState('')
  const [detailState, setDetailState] = useState({ loading: false, error: '' })
  const [detailRevision, setDetailRevision] = useState(0)

  useEffect(() => {
    setItems([])
    setTotal(0)
    setQueueOwnerId('')
    setDetail(null)
    setDetailOwnerId('')
  }, [userId])

  useEffect(() => {
    let active = true
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) })
    if (filter) params.set('status', filter)
    setQueueState({ loading: true, error: '' })
    apiRequest(`/api/officer/grievances?${params.toString()}`)
      .then((response) => {
        const data = response?.data
        if (!Array.isArray(data?.items) || !Number.isInteger(data?.total)) throw new Error('The officer queue response was invalid.')
        if (!active) return
        setItems(data.items)
        setTotal(data.total)
        setQueueOwnerId(userId)
        setQueueState({ loading: false, error: '' })
      })
      .catch((error) => {
        if (!active) return
        setItems([])
        setTotal(0)
        setQueueOwnerId(userId)
        setQueueState({ loading: false, error: error?.message || 'Could not load your assigned grievances.' })
      })
    return () => { active = false }
  }, [apiRequest, filter, page, revision, userId])

  useEffect(() => {
    if (!id) {
      setDetail(null)
      setDetailOwnerId('')
      setDetailState({ loading: false, error: '' })
      return
    }
    let active = true
    const canKeepExisting = detailOwnerId === userId && detail?.id?.toLowerCase() === id.toLowerCase()
    if (!canKeepExisting) {
      setDetail(null)
      setDetailOwnerId('')
    }
    setDetailState({ loading: true, error: '' })
    apiRequest(`/api/officer/grievances/${encodeURIComponent(id)}`)
      .then((response) => {
        if (!response?.data?.id || response.data.id.toLowerCase() !== id.toLowerCase()) throw new Error('The grievance detail response was invalid.')
        if (!active) return
        setDetail(response.data)
        setDetailOwnerId(userId)
        setDetailState({ loading: false, error: '' })
      })
      .catch((error) => {
        if (!active) return
        if (!canKeepExisting) {
          setDetail(null)
          setDetailOwnerId(userId)
        }
        setDetailState({ loading: false, error: error?.message || 'Could not load this grievance.' })
      })
    return () => { active = false }
  }, [apiRequest, id, detailRevision, userId])

  const visibleItems = queueOwnerId === userId ? items : []
  const visibleDetail = detailOwnerId === userId ? detail : null
  const refresh = () => {
    setRevision((value) => value + 1)
    if (id) setDetailRevision((value) => value + 1)
  }
  const filterChanged = (value) => {
    setFilter(value)
    setPage(0)
  }
  const currentFilterLabel = FILTERS.find((item) => item.id === filter)?.label || 'All'
  const activeCount = visibleItems.filter((item) => ['ASSIGNED', 'IN_PROGRESS', 'DISPUTED'].includes(item.status)).length
  const overdueCount = visibleItems.filter((item) => item.overdue).length
  const waitingCount = visibleItems.filter((item) => item.status === 'AWAITING_CITIZEN_VERIFICATION').length
  const verifiedCount = visibleItems.filter((item) => item.status === 'VERIFIED_RESOLVED').length
  const displayName = session.user?.displayName || session.user?.email || 'Officer'
  const initials = displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return <div className="mx-auto w-full max-w-[1280px] px-5 pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
    <SectionLabel>Officer workspace</SectionLabel>
    <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="font-serif text-[30px] font-semibold leading-[1.08] tracking-tight text-ink md:text-[38px] lg:text-[44px]">Cases that need action.</h1><p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-muted lg:text-[15px]">Review cases assigned to you, record work and evidence, and submit resolution attempts for citizen verification.</p></div>
      <div className="flex items-center gap-3 rounded-full border border-line bg-surface py-2 pl-2 pr-4 shadow-card"><span className="grid h-9 w-9 place-items-center rounded-full bg-brand font-serif text-sm font-bold text-brandink">{initials}</span><div className="leading-tight"><p className="text-[13px] font-semibold text-ink">{displayName}</p><p className="text-[11px] text-muted">Signed-in officer</p></div></div>
    </div>

    {!queueState.loading && !queueState.error && total > 0 && <div className={(id ? 'hidden md:grid ' : 'grid ') + 'mt-6 grid-cols-2 gap-3 md:mt-7 lg:grid-cols-4 lg:gap-4'}>
      <Kpi icon={Briefcase} value={activeCount} label="Open on this page" tone="clay" />
      <Kpi icon={AlertTriangle} value={overdueCount} label="Overdue on this page" tone={overdueCount ? 'danger' : 'sage'} />
      <Kpi icon={Hourglass} value={waitingCount} label="Awaiting citizen" tone="amber" />
      <Kpi icon={ShieldCheck} value={verifiedCount} label="Verified resolved" tone="sage" />
    </div>}

    <div className="mt-6 grid items-start gap-5 md:grid-cols-[300px_1fr] lg:grid-cols-[370px_1fr] lg:gap-6">
      <aside className={(id ? 'hidden md:block ' : '') + 'min-w-0 rounded-[28px] border border-line bg-surface p-4 shadow-card md:sticky md:top-[86px] lg:p-5'}>
        <div className="flex items-center justify-between"><p className="text-[15px] font-bold text-ink">Assigned cases</p><button type="button" onClick={refresh} disabled={queueState.loading} aria-label="Refresh assigned cases" className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface2 disabled:opacity-50"><RefreshCw className={'h-4 w-4 ' + (queueState.loading ? 'animate-spin' : '')} /></button></div>
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">{FILTERS.map((item) => <button key={item.id || 'all'} type="button" onClick={() => filterChanged(item.id)} aria-pressed={filter === item.id} className={'inline-flex min-h-[38px] shrink-0 items-center rounded-full border px-3.5 text-[12px] font-semibold transition ' + (filter === item.id ? 'border-brand bg-brand text-brandink' : 'border-line bg-bg text-ink hover:border-clay')}>{item.label}</button>)}</div>
        {queueState.loading && <p className="rounded-2xl bg-bg px-4 py-6 text-center text-[13px] text-muted" role="status">Loading assigned cases…</p>}
        {!queueState.loading && queueState.error && <div className="rounded-2xl border border-danger/20 bg-dangersoft p-4" role="alert"><p className="text-[13px] text-danger">{queueState.error}</p><button type="button" onClick={refresh} className="mt-3 rounded-full border border-danger/30 px-4 py-2 text-xs font-semibold text-danger">Try again</button></div>}
        {!queueState.loading && !queueState.error && visibleItems.length === 0 && <p className="rounded-2xl bg-bg px-4 py-6 text-center text-[13px] leading-relaxed text-muted">{total ? `No cases match ${currentFilterLabel.toLowerCase()} on this page.` : 'No grievances are currently assigned to you.'}</p>}
        {!queueState.loading && !queueState.error && visibleItems.length > 0 && <div className="no-scrollbar mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-0.5 lg:max-h-[620px]">{visibleItems.map((item) => {
          const selected = id === item.id
          return <a key={item.id} href={'#/officer/' + encodeURIComponent(item.id)} className={'flex items-center gap-3 rounded-2xl border p-3 transition ' + (selected ? 'border-clay bg-[var(--amber-soft)]' : 'border-line bg-bg hover:border-clay/50')}>
            <div className="grid h-11 w-12 shrink-0 place-items-center rounded-xl bg-surface2 text-clay"><FileText className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-semibold text-ink">{item.title}</p><p className="truncate text-[11px] text-muted">{item.trackingId} · {categoryLabel(item.category)}</p><div className="mt-1.5 flex flex-wrap items-center gap-2"><StatusPill status={item.status} />{item.overdue && <span className="text-[10.5px] font-semibold text-danger">Overdue</span>}</div><p className="mt-1 text-[10.5px] text-muted">{item.slaDeadlineAt ? `Deadline ${dateLabel(item.slaDeadlineAt)}` : 'No deadline recorded'} · updated {timeAgo(item.updatedAt)}</p></div>
          </a>
        })}</div>}
        {!queueState.loading && !queueState.error && total > PAGE_SIZE && <div className="mt-3 flex items-center justify-between border-t border-line pt-3"><span className="text-[10.5px] text-muted">Page {page + 1} of {totalPages} · {total} total</span><div className="flex gap-1"><button type="button" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0} aria-label="Previous page" className="grid h-8 w-8 place-items-center rounded-full border border-line disabled:opacity-40"><ArrowLeft className="h-3.5 w-3.5" /></button><button type="button" onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))} disabled={page + 1 >= totalPages} aria-label="Next page" className="grid h-8 w-8 place-items-center rounded-full border border-line disabled:opacity-40"><ArrowRight className="h-3.5 w-3.5" /></button></div></div>}
      </aside>

      <section className={(id ? '' : 'hidden md:block ') + 'min-w-0 rounded-[28px] border border-line bg-surface p-5 shadow-card md:p-6 lg:p-8'}>
        {id && detailState.loading && !visibleDetail && <p className="py-16 text-center text-sm text-muted" role="status">Loading grievance details…</p>}
        {id && !detailState.loading && detailState.error && !visibleDetail && <div className="py-12 text-center" role="alert"><p className="text-sm text-danger">{detailState.error}</p><button type="button" onClick={refresh} className="mt-4 rounded-full border border-line px-5 py-2.5 text-sm font-semibold text-ink">Reload grievance</button></div>}
        {id && visibleDetail && detailState.loading && <p className="mb-3 text-xs text-muted" role="status">Refreshing the latest grievance record…</p>}
        {id && visibleDetail && detailState.error && !detailState.loading && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/20 bg-dangersoft p-3 text-xs text-danger" role="alert"><span>Could not refresh this record: {detailState.error}</span><button type="button" onClick={refresh} className="rounded-full border border-danger/30 px-3 py-1.5 font-semibold">Retry</button></div>}
        {id && visibleDetail && <CasePanel key={visibleDetail.id} grievance={visibleDetail} officerName={displayName} onBack={() => navigate('officer')} onRefresh={refresh} />}
        {!id && <div className="flex min-h-[320px] flex-col items-center justify-center px-6 text-center lg:min-h-[460px]"><span className="grid h-14 w-14 place-items-center rounded-full bg-surface2 text-clay"><FileText className="h-6 w-6" /></span><p className="mt-4 font-serif text-2xl font-semibold text-ink">Pick a case to start</p><p className="mt-1 max-w-[330px] text-[13.5px] leading-relaxed text-muted">Select a grievance assigned to you to review its history, record work or submit a resolution attempt.</p></div>}
      </section>
    </div>
    <p className="mt-5 text-center text-[11.5px] text-muted md:hidden">Looking for citizen pages? <a href="#/track" className="font-semibold text-clay">Open Track</a></p>
  </div>
}

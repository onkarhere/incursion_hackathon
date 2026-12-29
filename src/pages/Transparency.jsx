import { useState } from 'react'
import { ArrowRight, BarChart3, Clock3, ShieldAlert, ShieldCheck, Users } from 'lucide-react'
import { Donut, SectionLabel } from '../components/ui.jsx'
import { usePublicTransparency } from '../hooks/usePublicTransparency.js'

const TABS = ['Overview', 'Departments', 'Trends']
const STATUS_LABELS = {
  FILED: 'Filed', ASSIGNED: 'Assigned', IN_PROGRESS: 'In progress',
  AWAITING_CITIZEN_VERIFICATION: 'Pending citizen verification', DISPUTED: 'Disputed', VERIFIED_RESOLVED: 'Verified resolved',
}

function shownCount(cell) {
  if (!cell || cell.suppressed || cell.count === null) return 'Withheld'
  return cell.count.toLocaleString()
}

function rateText(metric) {
  return !metric || metric.rate === null ? 'Not enough public data' : `${metric.rate.toFixed(1)}%`
}

function rateSample(metric, unit) {
  if (!metric || metric.numerator === null || metric.denominator === null) return 'Numerator and denominator withheld for privacy.'
  return `${metric.numerator.toLocaleString()} / ${metric.denominator.toLocaleString()} ${unit}`
}

function durationText(metric) {
  if (!metric || metric.hours === null) return 'Not enough public data'
  return metric.hours < 24 ? `${metric.hours.toFixed(1)} hours` : `${(metric.hours / 24).toFixed(1)} days`
}

function monthLabel(month) {
  const date = new Date(`${month}-01T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? month : new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(date)
}

function MetricCard({ icon: Icon, title, value, detail, tone = 'clay' }) {
  const tones = { clay: 'text-clay bg-[var(--amber-soft)]', sage: 'text-sage bg-sagesoft', amber: 'text-amber bg-ambersoft', danger: 'text-danger bg-dangersoft' }
  return <div className="rounded-[24px] border border-line bg-surface p-5 shadow-card"><span className={'grid h-10 w-10 place-items-center rounded-full ' + tones[tone]}><Icon className="h-5 w-5" /></span><p className="mt-3 font-serif text-3xl font-bold text-ink">{value}</p><p className="mt-1 text-[13px] font-semibold text-ink">{title}</p>{detail && <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{detail}</p>}</div>
}

function DeptRow({ department, max }) {
  return <div className="flex items-center gap-3 py-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface2 text-[11px] font-bold text-ink">{department.code.slice(0, 3)}</span><div className="min-w-0 flex-1"><div className="flex items-baseline justify-between gap-2"><p className="truncate text-sm font-semibold text-ink">{department.name}</p><p className="font-serif text-[17px] font-bold text-ink">{department.count.toLocaleString()}</p></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface2"><div className="h-full rounded-full bg-gradient-to-r from-[#e2b486] to-[#b06a2f]" style={{ width: `${Math.max(2, department.count / max * 100)}%` }} /></div><p className="mt-1 text-[10.5px] text-muted">Grievances routed to this department</p></div></div>
}

function MonthlyBars({ title, description, rows, field }) {
  const values = rows.map((row) => row[field].count).filter((count) => count !== null)
  const max = Math.max(1, ...values)
  return <div className="rounded-[26px] border border-line bg-surface p-5 shadow-card"><p className="text-[15px] font-bold text-ink">{title}</p><p className="mt-1 text-xs text-muted">{description}</p><div className="no-scrollbar mt-4 overflow-x-auto"><div className="grid min-w-[620px] grid-cols-12 gap-2">
    {rows.map((row) => {
      const cell = row[field]
      const height = cell.count === null || cell.count === 0 ? 0 : Math.max(4, cell.count / max * 72)
      return <div key={row.month} title={`${monthLabel(row.month)}: ${cell.suppressed ? 'withheld for privacy' : cell.count}`} className="flex min-w-0 flex-col items-center"><div className="flex h-[76px] w-full items-end justify-center rounded-t-lg bg-bg"><div className={cell.suppressed ? 'w-3/5 rounded-t-md border border-dashed border-muted/50 bg-surface2' : 'w-3/5 rounded-t-md bg-gradient-to-t from-[#b06a2f] to-[#e2b486]'} style={{ height: cell.suppressed ? 18 : height }} /></div><p className="mt-1 text-[10px] font-semibold text-ink">{cell.suppressed ? '—' : cell.count}</p><p className="mt-0.5 whitespace-nowrap text-[9px] text-muted">{monthLabel(row.month)}</p></div>
    })}
  </div></div><p className="mt-3 text-[10.5px] text-muted">If any month is below the public minimum, the full series is withheld to prevent cross-month inference.</p></div>
}

function LoadingState() {
  return <div className="mt-6 rounded-[26px] border border-line bg-surface px-5 py-16 text-center text-sm text-muted" role="status">Loading privacy-safe aggregate data…</div>
}

function ErrorState({ message, onRetry }) {
  return <div className="mt-6 rounded-[26px] border border-danger/20 bg-dangersoft p-6 text-center" role="alert"><p className="text-sm text-danger">{message}</p><button type="button" onClick={onRetry} className="mt-4 rounded-full border border-danger/30 px-5 py-2.5 text-sm font-semibold text-danger">Retry</button></div>
}

export default function Transparency() {
  const [tab, setTab] = useState('Overview')
  const { status, data, error, retry } = usePublicTransparency()

  return <div className="mx-auto w-full max-w-[1240px] px-5 pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
    <div className="md:rounded-[32px] md:border md:border-line md:bg-surface md:p-8 md:shadow-card lg:p-10">
      <div className="flex items-center justify-between"><div><h1 className="text-[22px] font-bold text-ink lg:font-serif lg:text-[34px] lg:font-semibold">Transparency</h1><p className="mt-1 hidden text-sm text-muted lg:block">Privacy-protected aggregates from recorded grievance lifecycle events. No individual case details are displayed.</p></div><span className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface2 text-ink"><BarChart3 className="h-5 w-5" /></span></div>
      <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
  Counts below the minimum public sample size are withheld. Rates and durations are shown only when their full sample can be reported safely. Department totals count grievances by their routed department.
</p>

      <div className="mt-5 inline-flex w-full rounded-full border border-line bg-surface2 p-1 sm:w-auto" role="tablist">{TABS.map((item) => <button key={item} role="tab" aria-selected={tab === item} onClick={() => setTab(item)} className={'flex-1 rounded-full px-5 py-2.5 text-[13.5px] font-semibold transition sm:flex-none ' + (tab === item ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}>{item}</button>)}</div>

      {status === 'loading' && <LoadingState />}
      {status === 'error' && <ErrorState message={error} onRetry={retry} />}
      {status === 'ready' && data && <>
        {data.totalGrievances.count === 0 && <div className="mt-5 rounded-2xl border border-line bg-surface2 p-4 text-sm text-muted" role="status">No grievance records are available yet. Aggregate measures will appear as records are created.</div>}
        {data.totalGrievances.suppressed && <div className="mt-5 rounded-2xl border border-line bg-surface2 p-4 text-sm text-muted" role="status">Records exist, but the total is withheld because the current group is below the public reporting threshold.</div>}

        {tab === 'Overview' && <div className="animate-rise mt-5">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-[1.05fr_1fr] lg:gap-5">
            <div className="rounded-[26px] border border-line bg-surface p-6 shadow-card"><div className="flex items-center gap-6">
              {data.verifiedClosureRate.rate === null ? <div className="grid h-[134px] w-[134px] shrink-0 place-items-center rounded-full border-[14px] border-surface2 text-center text-xs text-muted">Insufficient<br />safe sample</div> : <Donut value={data.verifiedClosureRate.rate} size={134} label="verified" />}
              <div className="space-y-4"><div><p className="text-[15px] font-bold text-ink">Verified closure rate</p><p className="text-[13px] font-semibold text-sage">{rateText(data.verifiedClosureRate)}</p><p className="mt-1 text-[11px] text-muted">{rateSample(data.verifiedClosureRate, 'grievances')}</p><p className="mt-1 text-[11px] text-muted">Grievances with at least one citizen acceptance / grievances with at least one submitted attempt.</p></div><div><p className="font-serif text-[24px] font-bold leading-none text-ink">{durationText(data.averageHoursToFirstResolutionAttempt)}</p><p className="mt-1 text-[12.5px] text-muted">Average time from initial assignment to first resolution attempt</p>{data.averageHoursToFirstResolutionAttempt.sampleSize !== null && <p className="mt-1 text-[10.5px] text-muted">{data.averageHoursToFirstResolutionAttempt.sampleSize} grievances in the sample.</p>}</div></div>
            </div><p className="mt-5 border-t border-line pt-4 text-[12px] leading-relaxed text-muted">Department resolution time ends at the first submitted resolution attempt. Citizen verification waiting time is not included.</p></div>
            <div className="rounded-[26px] border border-line bg-surface p-5 shadow-card"><p className="text-[16px] font-bold text-ink">Lifecycle totals</p><p className="text-[12px] text-muted">Current records by backend status</p><div className="mt-3 grid grid-cols-2 gap-2">{data.lifecycleCounts.map((cell) => <div key={cell.status} className="rounded-2xl bg-bg px-3 py-3"><p className="text-[11px] text-muted">{STATUS_LABELS[cell.status] || cell.status}</p><p className="mt-1 font-serif text-2xl font-bold text-ink">{shownCount(cell)}</p></div>)}</div></div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2"><MetricCard icon={Users} title="Total grievances" value={shownCount(data.totalGrievances)} detail="All recorded lifecycle states" /><MetricCard icon={ShieldAlert} title="Dispute rate" value={rateText(data.disputeRate)} detail={`${rateSample(data.disputeRate, 'resolution attempts')}. Disputed attempts / all submitted attempts.`} tone="danger" /></div>
          <div className="mt-4 rounded-[26px] border border-line bg-surface p-5 shadow-card"><div className="flex items-center justify-between"><div><p className="text-[16px] font-bold text-ink">Department grievance counts</p><p className="text-[12px] text-muted">Routed department totals passing the privacy threshold</p></div><button type="button" onClick={() => setTab('Departments')} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink hover:text-clay">View all <ArrowRight className="h-3.5 w-3.5" /></button></div>{data.departments.length ? <div className="mt-2 divide-y divide-line">{data.departments.slice(0, 2).map((department) => <DeptRow key={department.code} department={department} max={Math.max(...data.departments.map((item) => item.count))} />)}</div> : <p className="mt-3 rounded-2xl bg-bg p-4 text-sm text-muted">No department total has enough records for public display.</p>}{data.departmentCountsWithheld && <p className="mt-2 text-[11px] text-muted">Some department totals are withheld for privacy.</p>}</div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">{[ ['Monthly grievances filed', 'grievancesFiled'], ['Resolution attempts submitted', 'resolutionAttemptsSubmitted'] ].map(([title, field]) => <MonthlyBars key={field} title={title} description="Last 12 calendar months, including the current UTC month. Counts use recorded timestamps; small counts are withheld." rows={data.monthly} field={field} />)}</div>
        </div>}

        {tab === 'Departments' && <div className="animate-rise mt-5 space-y-4"><div className="rounded-[26px] border border-line bg-surface p-6 shadow-card"><div className="flex items-center justify-between"><p className="text-[16px] font-bold text-ink">Department grievance counts</p><span className="text-xs text-muted">Routed department</span></div>{data.departments.length ? <div className="mt-2 divide-y divide-line">{data.departments.map((department) => <DeptRow key={department.code} department={department} max={Math.max(...data.departments.map((item) => item.count))} />)}</div> : <p className="mt-4 rounded-2xl bg-bg p-4 text-sm text-muted">No department total has enough records for public display.</p>}{data.departmentCountsWithheld && <p className="mt-3 text-xs text-muted">One or more department totals are withheld because their group is below the public reporting threshold.</p>}</div><div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-4"><MetricCard icon={Users} title="All grievances" value={shownCount(data.totalGrievances)} detail="Across all lifecycle statuses" /><MetricCard icon={ShieldCheck} title="Verified closure rate" value={rateText(data.verifiedClosureRate)} detail={rateSample(data.verifiedClosureRate, 'grievances')} tone="sage" /><MetricCard icon={ShieldAlert} title="Dispute rate" value={rateText(data.disputeRate)} detail={rateSample(data.disputeRate, 'resolution attempts')} tone="danger" /></div></div>}

        {tab === 'Trends' && <div className="animate-rise mt-5 space-y-4"><SectionLabel>Recorded monthly activity</SectionLabel><p className="-mt-2 text-xs text-muted">The reporting cohort is the last {data.trendWindow?.months ?? 12} calendar months, including the current month in {data.trendWindow?.timezone ?? 'UTC'}. Grievances are grouped by filing month; resolution attempts by submission month. These are counts, not performance scores.</p><div className="grid gap-4 lg:grid-cols-2"><MonthlyBars title="Grievances filed" description="Filing timestamp by UTC calendar month" rows={data.monthly} field="grievancesFiled" /><MonthlyBars title="Resolution attempts" description="Attempt submission timestamp by UTC calendar month" rows={data.monthly} field="resolutionAttemptsSubmitted" /></div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><MetricCard icon={Clock3} title="Average time to first resolution attempt" value={durationText(data.averageHoursToFirstResolutionAttempt)} detail="From first persisted assignment to attempt one; waiting for citizen verification is excluded." /><MetricCard icon={ShieldCheck} title="Verified closure rate" value={rateText(data.verifiedClosureRate)} detail={rateSample(data.verifiedClosureRate, 'grievances')} tone="sage" /></div></div>}
      </>}
      <p className="mt-5 text-center text-[10.5px] text-muted">Public aggregates only · minimum group size {data?.minimumSampleSize ?? 5} · individual grievance details are not included</p>
    </div>
  </div>
}

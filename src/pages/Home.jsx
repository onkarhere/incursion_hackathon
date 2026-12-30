import { ArrowRight, Search, Check, Clock, BarChart3, Landmark, FileText, Users, Cog, ShieldCheck, CheckCircle2, UserRound } from 'lucide-react'
import { navigate } from '../App.jsx'
import { SectionLabel, Logo, StatusStamp } from '../components/ui.jsx'
import { usePublicTransparency } from '../hooks/usePublicTransparency.js'
import { useApp, timeAgo } from '../store.jsx'

const STEPS = [
  { n: '1. Report', d: 'File a grievance and get a unique tracking ID.', icon: FileText, bg: '#f5e3d1', fg: '#5a3418' },
  { n: '2. Assign', d: 'Department and officer are recorded; SLA starts.', icon: Users, bg: '#ece8fb', fg: '#3d3480' },
  { n: '3. Act + Evidence', d: 'Officer records actions with supporting proof.', icon: Cog, bg: '#e2f1ea', fg: '#2c5f47' },
  { n: '4. Verify', d: 'Citizen confirms or disputes the closure.', icon: ShieldCheck, bg: '#fbe6dd', fg: '#7a3a24' },
  { n: '5. Resolved', d: 'Only when verified by the citizen.', icon: CheckCircle2, bg: '#e6f2dc', fg: '#3a6326' },
]


function HowItWorksPanel() {
  return (
    <>
      {/* Compact vertical lifecycle for mobile and tablet */}
      <div className="lg:hidden">
        <div className="relative mx-auto max-w-[540px] rounded-[34px] border border-[#f2e0cf] bg-[#fbf1e5] p-5 pb-7 shadow-[0_18px_40px_-24px_rgba(120,80,45,0.35)] dark:border-line dark:bg-surface2 sm:p-8 sm:pb-9">
          <div className="absolute bottom-[30px] left-[29px] top-[30px] w-[2px] rounded-full bg-[#e2d0bd] dark:bg-line sm:left-[33px]" />
          <ol className="relative">
            {STEPS.map((s, i) => {
              const Icon = s.icon
              const last = i === STEPS.length - 1
              return (
                <li key={s.n} className={'relative z-10 flex items-center gap-4 sm:gap-5 ' + (last ? '-ml-3 mt-4 rounded-[24px] border border-[#d3e5c2] bg-[#e9f3dd] py-4 pl-3 pr-5 shadow-[0_12px_26px_-16px_rgba(47,109,70,0.45)] dark:border-sage/30 dark:bg-[#223227] sm:mt-5 sm:py-5 sm:pl-4 sm:pr-7' : '[&:not(:first-child)]:mt-3 sm:[&:not(:first-child)]:mt-4')}>
                  <span className="relative z-10 grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full" style={{ backgroundColor: s.bg, color: s.fg }}>
                    <Icon className="h-6 w-6 sm:h-7 sm:w-7" strokeWidth={last ? 2.6 : 1.9} />
                  </span>
                  <div className={'min-w-0 flex-1 rounded-[24px] px-5 py-4 ' + (last ? '' : 'bg-[#fffaf4] shadow-[0_10px_24px_-14px_rgba(120,80,45,0.3)] ring-1 ring-[#f1e0cf]/80 dark:bg-surface dark:ring-line')}>
                    <p className={'text-[15.5px] font-bold sm:text-[18px] ' + (last ? 'text-[#1f4a31] dark:text-[#d5ecd9]' : 'text-ink')}>{s.n}</p>
                    <p className={'mt-0.5 text-[13px] leading-snug sm:text-[14.5px] ' + (last ? 'text-[#4f6d59] dark:text-muted' : 'text-muted')}>{s.d}</p>
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
      </div>

      {/* Five-step horizontal lifecycle for desktop */}
      <div className="hidden w-full items-center gap-2 lg:flex">
        {STEPS.map((s, i) => {
          const Icon = s.icon
          return (
            <div key={s.n} className="contents">
              <div className="flex min-h-[210px] min-w-0 flex-1 flex-col rounded-[28px] px-5 py-6" style={{ backgroundColor: s.bg, color: s.fg }}>
                <Icon className="mb-6 h-8 w-8 shrink-0" strokeWidth={1.9} />
                <p className="text-[17px] font-bold leading-tight text-[#241914]">{s.n}</p>
                <p className="mt-2 text-[14px] leading-snug text-[#4b4039]">{i === 0 ? 'File a grievance and get a tracking ID.' : i === 1 ? 'Department and officer are assigned.' : i === 2 ? 'Officer completes work and uploads proof.' : i === 3 ? 'Citizen verifies the work.' : 'Complaint officially closed.'}</p>
              </div>
              {i < STEPS.length - 1 && <ArrowRight className="h-4 w-4 shrink-0 text-[#a99c91]" />}
            </div>
          )
        })}
      </div>
    </>
  )
}


function homeStats(status, data) {
  const unavailable = status === 'error' ? 'Unavailable' : '…'
  const rate = data?.verifiedClosureRate?.rate
  const total = data?.totalGrievances
  const duration = data?.averageHoursToFirstResolutionAttempt?.hours
  return [
    { value: status === 'ready' ? (rate === null ? 'Withheld' : `${rate.toFixed(1)}%`) : unavailable, label: 'Verified closure rate', icon: Check, tone: 'sage' },
    { value: status === 'ready' ? (duration === null ? 'Insufficient data' : duration < 24 ? `${duration.toFixed(1)} hrs` : `${(duration / 24).toFixed(1)} days`) : unavailable, label: 'Time to first attempt', icon: Clock, tone: 'amber' },
    { value: status === 'ready' ? (total?.count === null ? 'Withheld' : total?.count?.toLocaleString() ?? '0') : unavailable, label: 'Total grievances', icon: BarChart3, tone: 'blue' },
    { value: status === 'ready' ? String(data.departments.length) : unavailable, label: 'Departments with reportable totals', icon: Landmark, tone: 'clay' },
  ]
}

const ACTIVITY_STATUS = {
  FILED: 'filed',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'awaiting_verification',
  DISPUTED: 'disputed',
  VERIFIED_RESOLVED: 'verified',
}

const ACTIVITY_IMAGES = {
  roads: '/img/cat-roads.jpg',
  water: '/img/cat-water.jpg',
  electricity: '/img/cat-electricity.jpg',
  garbage: '/img/cat-garbage.jpg',
  traffic: '/img/cat-traffic.jpg',
  posters: '/img/cat-posters.jpg',
  other: '/img/cat-other.jpg',
}

const ACTIVITY_SUBTITLE = {
  FILED: 'Complaint filed',
  ASSIGNED: 'Assigned to department',
  IN_PROGRESS: 'Work in progress',
  AWAITING_CITIZEN_VERIFICATION: 'Awaiting Citizen Verification',
  DISPUTED: 'Disputed by Citizen',
  VERIFIED_RESOLVED: 'Verified by Citizen',
}

function RecentActivity({ session, citizenGrievances, onLogin }) {
  const isCitizen = session.status === 'authenticated' && session.user?.role === 'CITIZEN'

  if (session.status === 'loading') {
    return <p className="py-5 text-sm text-muted">Loading recent activity…</p>
  }

  if (session.status === 'unavailable') {
    return <p className="py-5 text-sm text-muted">Your activity is temporarily unavailable.</p>
  }

  if (!isCitizen) {
    return (
      <div className="py-6 text-center">
        <p className="text-sm text-muted">Sign in as a citizen to see your recent grievances.</p>
        <button onClick={onLogin} className="mt-3 text-sm font-semibold text-clay hover:underline">
          Sign in <ArrowRight className="inline h-3.5 w-3.5" />
        </button>
      </div>
    )
  }

  if (citizenGrievances.status === 'loading' || citizenGrievances.status === 'idle') {
    return <p className="py-5 text-sm text-muted">Loading your grievances…</p>
  }

  if (citizenGrievances.status === 'error') {
    return <p className="py-5 text-sm text-danger">Could not load your recent activity.</p>
  }

  const items = [...citizenGrievances.items]
    .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
    .slice(0, 3)

  if (!items.length) {
    return (
      <div className="py-6 text-center">
        <p className="text-sm text-muted">No grievances filed yet.</p>
        <a href="#/file" className="mt-2 inline-block text-sm font-semibold text-clay hover:underline">
          File your first grievance <ArrowRight className="inline h-3.5 w-3.5" />
        </a>
      </div>
    )
  }

  return (
    <div className="divide-y divide-line">
      {items.map((g) => {
        const stampStatus = ACTIVITY_STATUS[g.status] || 'filed'
        return (
          <a
            key={g.id}
            href={`#/complaint/${g.id}`}
            className="group flex items-center gap-3 py-3.5 sm:gap-4"
          >
            <div className="h-[46px] w-[64px] shrink-0 overflow-hidden rounded-xl bg-surface2 sm:h-[52px] sm:w-[74px]">
              <img
                src={ACTIVITY_IMAGES[g.category] || ACTIVITY_IMAGES.other}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover transition group-hover:scale-105"
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-ink sm:text-[15px]">{g.title}</p>
              <p className="truncate text-[12px] text-muted sm:text-[13px]">
                {ACTIVITY_SUBTITLE[g.status] || 'Grievance updated'}
              </p>
            </div>

            <div className="hidden shrink-0 sm:block">
              <StatusStamp status={stampStatus} />
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1 sm:hidden">
              <span className="text-[11px] text-muted">{timeAgo(g.updatedAt || g.createdAt)}</span>
              <StatusStamp status={stampStatus} className="px-2 py-0.5 text-[9px] tracking-[0.12em]" />
            </div>

            <span className="hidden shrink-0 text-[11px] text-muted sm:block">
              {timeAgo(g.updatedAt || g.createdAt)}
            </span>
          </a>
        )
      })}
    </div>
  )
}
export default function Home({ onLogin, onDemo }) {
  const { session, citizenGrievances } = useApp()
  const transparency = usePublicTransparency()
  const stats = homeStats(transparency.status, transparency.data)

  return (
    <>
      {/* ---------------------------- MOBILE HOME ---------------------------- */}
      <div className="relative overflow-hidden pb-6 md:hidden">
        <div className="absolute right-[-30px] top-[96px] h-[300px] w-[240px] overflow-hidden rounded-bl-[60px] sm:right-0 sm:w-[320px]">
          <img src="/img/hero-building.jpg" alt="" className="h-full w-full object-cover object-[70%_center] [mask-image:linear-gradient(to_left,black_55%,transparent_100%)]" />
        </div>
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-gradient-to-b from-[#f7e7da]/80 via-[#f9ede2]/40 to-bg" />

        <div className="relative flex items-center justify-between px-5 pt-5">
          <Logo />
          <a href="#/profile" aria-label="Open profile" className="relative rounded-full p-2 text-ink">
            <UserRound className="h-[22px] w-[22px]" />
          </a>
        </div>

        <div className="relative px-5 pt-8">
          <h1 className="max-w-[290px] font-serif text-[34px] font-semibold leading-[1.08] tracking-tight text-ink">
            A grievance isn’t closed until the citizen says it is.
          </h1>
          <p className="mt-4 max-w-[250px] text-[14px] leading-relaxed text-muted">Track every step. Verify every resolution. Restore public trust.</p>
          <div className="mt-6 flex flex-col items-start gap-3">
            <button onClick={() => navigate('file')} className="inline-flex items-center gap-3 rounded-full bg-brand px-7 py-3.5 text-[15px] font-semibold text-brandink">
              File a Grievance <ArrowRight className="h-4 w-4" />
            </button>
            <button onClick={() => navigate('track')} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-7 py-3.5 text-[15px] font-semibold text-ink">
              Track Complaint
            </button>
                        <button
              onClick={onDemo}
              className="inline-flex items-center gap-2 rounded-full border border-clay/40 bg-surface/80 px-7 py-3.5 text-[15px] font-semibold text-clay"
            >
              Explore Demo <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="relative mx-4 mt-8 grid grid-cols-3 rounded-[26px] border border-line bg-surface/90 px-2 py-5 shadow-card backdrop-blur">
          {stats.slice(0, 3).map((s, i) => {
            const Icon = s.icon
            const iconBg = { sage: 'bg-sagesoft text-sage', amber: 'bg-ambersoft text-amber', blue: 'bg-bluesoft text-blue' }[s.tone]
            return (
              <div key={s.label} className={'flex flex-col items-center px-1 text-center ' + (i < 2 ? 'border-r border-line' : '')}>
                <span className={'mb-2 grid h-8 w-8 place-items-center rounded-full ' + iconBg}>
                  <Icon className="h-4 w-4" strokeWidth={2.4} />
                </span>
                <span className="font-serif text-[22px] font-bold leading-none text-ink">{s.value}</span>
                <span className="mt-1.5 text-[11px] leading-tight text-muted">{s.label}</span>
              </div>
            )
          })}
        </div>

        <div className="relative mx-4 mt-4 rounded-[26px] border border-line bg-surface/90 px-4 py-3 shadow-card backdrop-blur">
          <div className="flex items-center justify-between py-2">
            <span className="text-[15px] font-semibold uppercase tracking-[0.12em] text-ink">Recent Activity</span>
            <a href="#/profile" className="inline-flex items-center gap-1 text-[13px] font-medium text-ink">
              View all <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
          <RecentActivity session={session} citizenGrievances={citizenGrievances} onLogin={onLogin} />
        </div>
      </div>

      {/* ---------------------------- DESKTOP HOME ---------------------------- */}
      <div className="hidden md:block">
        <section className="relative">
          <div className="relative mx-auto max-w-[1536px] overflow-hidden">
            <div className="absolute inset-y-0 right-0 w-[64%] lg:w-[60%]">
              <img src="/img/hero-building.jpg" alt="Indian government building at sunrise" className="h-full w-full object-cover object-[60%_center]" />
              <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/40 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-bg to-transparent" />
            </div>

            <div className="relative mx-auto max-w-[1280px] px-6 pb-32 pt-10 lg:px-8 lg:pb-36 lg:pt-16">
              <div className="max-w-[980px]">
                <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-4 py-2 text-[13px] font-medium text-ink backdrop-blur">
                  Civic Governance. Reimagined.
                </span>
                <h1 className="mt-6 font-serif text-[44px] font-semibold leading-[1.06] tracking-[-0.02em] text-ink lg:mt-7 lg:text-[62px] xl:text-[66px]">
                  A grievance isn’t closed
                  <br />
                  until the <em className="italic text-clay" style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}>citizen</em> says it is.
                </h1>
                <p className="mt-5 max-w-[440px] text-[17px] leading-relaxed text-muted lg:mt-6 lg:text-[19px]">
                  Track every step. Verify every resolution.
                  <br />
                  Restore public trust.
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3 lg:mt-8 lg:gap-4">
                  <button onClick={() => navigate('file')} className="inline-flex min-h-[50px] items-center gap-3 rounded-full bg-brand px-6 text-[14.5px] font-semibold text-brandink transition hover:opacity-90 lg:px-8 lg:text-[15px]">
                    File a Grievance <ArrowRight className="h-4 w-4" />
                  </button>
                  <button onClick={() => navigate('track')} className="inline-flex min-h-[50px] items-center gap-2.5 rounded-full border border-ink/25 bg-surface/60 px-6 text-[14.5px] font-semibold text-ink backdrop-blur transition hover:bg-surface lg:px-8 lg:text-[15px]">
                    <Search className="h-4 w-4" /> Track Your Complaint
                  </button>
                                    <button
                    onClick={onDemo}
                    className="inline-flex min-h-[50px] items-center gap-2 rounded-full border border-clay/40 bg-surface/80 px-6 text-[14.5px] font-semibold text-clay backdrop-blur transition hover:bg-surface lg:px-8 lg:text-[15px]"
                  >
                    Explore Demo <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="absolute bottom-[92px] right-8 hidden w-[290px] items-center gap-4 rounded-3xl border border-line bg-surface/90 p-5 shadow-soft backdrop-blur-md lg:flex">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sage text-white">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[15px] font-bold text-ink">Resolved ≠ Verified</p>
                  <p className="text-[12.5px] text-muted">Two statuses. One trusted system.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="relative z-10 mx-auto -mt-16 max-w-[1400px] px-6 lg:-mt-20">
          <div className="grid grid-cols-4 rounded-[30px] border border-line bg-surface px-2 py-6 shadow-soft lg:px-4 lg:py-7">
            {stats.map((s, i) => {
              const Icon = s.icon
              const iconBg = { sage: 'bg-sagesoft text-sage', amber: 'bg-ambersoft text-amber', blue: 'bg-bluesoft text-blue', clay: 'bg-[var(--amber-soft)] text-clay' }[s.tone]
              return (
                <div key={s.label} className={'flex min-w-0 flex-col items-center justify-center gap-2 px-2 text-center lg:flex-row lg:gap-4 lg:text-left ' + (i < 3 ? 'border-r border-line' : '')}>
                  <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-full lg:h-11 lg:w-11 ' + iconBg}>
                    <Icon className="h-[18px] w-[18px] lg:h-5 lg:w-5" strokeWidth={2.2} />
                  </span>
                  <div>
                    <p className="font-serif text-[24px] font-bold leading-none text-ink lg:text-[28px]">{s.value}</p>
                    <p className="mt-1.5 text-[12px] leading-tight text-muted lg:text-[13px]">{s.label}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section id="how-it-works" className="mx-auto max-w-[1280px] px-6 pb-16 pt-16 lg:px-8 lg:pt-24">
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[260px_1fr] lg:gap-10">
            <div>
              <SectionLabel>How it works</SectionLabel>
              <h2 className="mt-4 font-serif text-[32px] font-semibold leading-[1.1] text-ink lg:text-[38px]">
                One Platform.
                <br />
                One Lifecycle.
              </h2>
              <p className="mt-3 max-w-[420px] text-[15px] leading-relaxed text-muted lg:max-w-[230px] lg:text-[15px]">A transparent journey, from complaint to verified resolution.</p>
              <button onClick={() => navigate('transparency')} className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 text-[14px] font-semibold text-clay hover:underline lg:mt-4">
                Learn More <ArrowRight className="h-4 w-4" />
              </button>
            </div>
           <HowItWorksPanel />
          </div>

          <div className="mt-12 grid grid-cols-1 gap-5 lg:mt-14 lg:grid-cols-[1.15fr_1fr] lg:gap-6">
            <div className="rounded-[28px] border border-line bg-surface p-5 shadow-card lg:p-7">
              <div className="flex items-center justify-between">
                <SectionLabel>Recent Activity</SectionLabel>
                <a href="#/profile" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink hover:text-clay">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </div>
              <div className="mt-3">
                <RecentActivity session={session} citizenGrievances={citizenGrievances} onLogin={onLogin} />
              </div>
            </div>

            <a href="#/transparency" className="group relative flex min-h-[250px] flex-col justify-center overflow-hidden rounded-[28px] bg-[#2a1a12] p-7 text-white shadow-soft lg:min-h-0 lg:p-9">
              <img src="/img/india-map.jpg" alt="" className="absolute inset-y-0 right-0 h-full w-[62%] object-cover opacity-90 transition duration-500 group-hover:scale-[1.03]" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#2a1a12] via-[#2a1a12]/85 to-transparent" />
              <div className="relative max-w-[340px]">
                <h3 className="font-serif text-[28px] font-medium leading-[1.12] text-[#fdf3e7] lg:text-[32px]">
                  A More Transparent
                  <br />&amp; Accountable India
                </h3>
                <p className="mt-3 text-[14px] leading-relaxed text-[#e2cdb9]">Together, let’s build a governance system that works for the people.</p>
                <span className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#f2d2ad] px-6 py-3 text-[14px] font-semibold text-[#3a2114]">
                  Explore Transparency <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </a>
          </div>
        </section>
      </div>
    </>
  )
}

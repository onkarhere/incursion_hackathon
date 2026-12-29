import { useState } from 'react'
import { ChevronRight, ClipboardList, Bell, Settings, Info, HelpCircle, ArrowRight, Moon, Sun, RotateCcw, LogOut, Check, Briefcase } from 'lucide-react'
import { useApp, timeAgo } from '../store.jsx'
import { navigate } from '../App.jsx'
import { StatusBadge } from '../components/ui.jsx'
import { CATEGORIES } from '../data.js'

const UI_STATUS = {
  FILED: 'filed',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in_progress',
  AWAITING_CITIZEN_VERIFICATION: 'awaiting_verification',
  DISPUTED: 'disputed',
  VERIFIED_RESOLVED: 'verified',
}

function Row({ icon: Icon, label, badge, open, onClick, children, href }) {
  const inner = (
    <>
      <Icon className="h-[22px] w-[22px] shrink-0 text-ink" strokeWidth={1.9} />
      <span className="flex-1 text-[15px] font-medium text-ink">{label}</span>
      {badge > 0 && <span className="grid h-6 min-w-6 place-items-center rounded-full bg-danger px-1.5 text-[12px] font-bold text-white">{badge}</span>}
      <ChevronRight className={'h-[18px] w-[18px] text-muted transition ' + (open ? 'rotate-90' : '')} />
    </>
  )
  return (
    <div className="border-b border-line last:border-b-0">
      {href ? (
        <a href={href} className="flex min-h-[60px] w-full items-center gap-4 py-4 text-left">{inner}</a>
      ) : (
        <button onClick={onClick} aria-expanded={open} className="flex min-h-[60px] w-full items-center gap-4 py-4 text-left">{inner}</button>
      )}
      {open && <div className="animate-rise pb-4 pl-[38px] pr-1">{children}</div>}
    </div>
  )
}

export default function Profile({ onLogin }) {
  const { state, dispatch, session, signOut, citizenGrievances, refreshCitizenGrievances } = useApp()
  const [open, setOpen] = useState('')
  const dark = state.theme === 'dark'
  const toggle = (key) => {
    const next = open === key ? '' : key
    setOpen(next)
  }
  const user = session.user
  const ownsList = user?.role === 'CITIZEN' && citizenGrievances.userId === user.id
  const complaints = ownsList ? citizenGrievances.items : []
  const total = ownsList ? citizenGrievances.total : 0
  const verified = complaints.filter((g) => g.status === 'VERIFIED_RESOLVED').length
  const active = Math.max(0, total - verified)

  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pb-10 pt-5 md:px-6 md:pt-8 lg:px-8 lg:pt-10">
      <div className="grid items-start gap-5 md:grid-cols-[300px_1fr] lg:grid-cols-[360px_1fr] lg:gap-6">
        {/* LEFT: identity + activity */}
        <aside className="min-w-0 overflow-hidden rounded-[28px] border border-line bg-surface shadow-card md:sticky md:top-[86px]">
          <div className="relative h-[180px] md:h-[200px]">
            <div className="absolute inset-0 bg-gradient-to-br from-[#f7e9dc] via-[#f1dcc9] to-[#e7c3a0]" />
            <img src="/img/profile-building.jpg" alt="" className="absolute right-0 top-0 h-full w-[46%] object-cover [mask-image:linear-gradient(to_left,black_50%,transparent_100%)]" />
            <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-surface/90 to-transparent" />
            <div className="absolute left-5 top-6">
              <span className="grid h-[78px] w-[78px] place-items-center rounded-full border-4 border-surface bg-[#e9d6c6] text-[#3a2114] shadow-card">
                <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
                  <circle cx="32" cy="24" r="12" fill="#3a2114" />
                  <path d="M10 60c2-13 10-20 22-20s20 7 22 20z" fill="#3a2114" />
                </svg>
              </span>
            </div>
          </div>

          <div className="p-5 md:p-5 lg:p-6">
            <h1 className="font-serif text-[27px] font-semibold leading-tight text-ink lg:text-[30px]">{user?.displayName || 'Guest profile'}</h1>
            {user && <p className="mt-0.5 text-[14px] text-muted">{user.email} · {user.role}</p>}
            {!user && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-bg px-4 py-3">
                <p className="text-[13px] text-muted">Demo citizen profile.</p>
                <button onClick={onLogin} className="min-h-[40px] rounded-full bg-brand px-5 text-[13px] font-semibold text-brandink hover:opacity-90">Sign in</button>
              </div>
            )}

            <button onClick={() => toggle('complaints')} className="mt-4 flex w-full flex-col rounded-[24px] border border-line bg-bg p-5 text-left">
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-bold text-ink">Your Activity</span>
                <ArrowRight className="h-4 w-4 text-muted" />
              </div>
              <div className="mt-4 grid grid-cols-3">
                <div className="text-center">
                  <p className="font-serif text-[26px] font-bold leading-none text-ink">{total}</p>
                  <p className="mt-1.5 text-[12px] text-muted">Total</p>
                </div>
                <div className="border-x border-line text-center">
                  <span className="mx-auto grid h-8 w-8 place-items-center rounded-full bg-sagesoft font-serif text-[17px] font-bold text-sage">{verified}</span>
                  <p className="mt-1 text-[12px] text-muted">Verified</p>
                </div>
                <div className="text-center">
                  <span className="text-[22px] font-bold leading-8 text-clay">{active}</span>
                  <p className="mt-1 text-[12px] text-muted">In Progress</p>
                </div>
              </div>
            </button>
          </div>
        </aside>

        {/* RIGHT: menu */}
        <section className="min-w-0">
          <div className="rounded-[28px] border border-line bg-surface px-5 shadow-card md:px-7">
            <Row icon={ClipboardList} label="My Complaints" open={open === 'complaints'} onClick={() => toggle('complaints')}>
              <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                {citizenGrievances.status === 'loading' && <p className="py-3 text-[13px] text-muted">Loading your grievances…</p>}
                {citizenGrievances.status === 'error' && <div className="rounded-2xl border border-danger/30 bg-bg p-3"><p className="text-[13px] text-danger">{citizenGrievances.error}</p><button onClick={() => { void refreshCitizenGrievances() }} className="mt-2 text-xs font-semibold text-clay hover:underline">Try again</button></div>}
                {citizenGrievances.status === 'ready' && complaints.length === 0 && <p className="py-3 text-[13px] text-muted">No grievances filed yet.</p>}
                {complaints.map((g) => (
                  <a key={g.id} href={'#/complaint/' + encodeURIComponent(g.id)} aria-label={`Open grievance ${g.trackingId}`} className="flex items-center gap-3 rounded-2xl border border-line bg-bg p-3 transition hover:border-clay/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay">
                    <div className="h-10 w-11 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#d9b18a] to-[#8a5a34]">
                      <img src={CATEGORIES.find((category) => category.id === g.category)?.image || '/img/thumb-road.jpg'} alt="" className="h-full w-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-ink">{g.title}</p>
                      <p className="text-[11.5px] text-muted">{g.trackingId} · {timeAgo(g.updatedAt || g.createdAt)}</p>
                    </div>
                    <StatusBadge status={UI_STATUS[g.status] || 'filed'} short className="h-6 shrink-0 px-2 text-[10.5px]" />
                  </a>
                ))}
              </div>
            </Row>

            {user?.role === 'OFFICER' && <Row icon={Briefcase} label="Officer Workspace" href="#/officer" />}
            {user?.role === 'ASSIGNER' && <Row icon={Briefcase} label="Assignment Workspace" href="#/assignments" />}

            <Row icon={Bell} label="Notifications" open={open === 'notifications'} onClick={() => toggle('notifications')}>
              <p className="text-[13px] leading-relaxed text-muted">Live notifications are not available yet. Use My Complaints for current server-recorded grievance statuses.</p>
            </Row>

            <Row icon={Settings} label="Settings" open={open === 'settings'} onClick={() => toggle('settings')}>
              <div className="space-y-2">
                <button onClick={() => dispatch({ type: 'THEME', theme: dark ? 'light' : 'dark' })} className="flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-line bg-bg px-4 py-3 text-[13.5px] font-medium text-ink">
                  <span className="flex items-center gap-2">{dark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />} Dark mode</span>
                  <span className={'relative h-6 w-11 rounded-full transition ' + (dark ? 'bg-clay' : 'bg-line')}>
                    <span className={'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ' + (dark ? 'left-[22px]' : 'left-0.5')} />
                  </span>
                </button>
                <button
                  onClick={() => {
                    dispatch({ type: 'RESET' })
                    setOpen('')
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-line bg-bg px-4 py-3 text-[13.5px] font-medium text-ink"
                >
                  <span className="flex items-center gap-2"><RotateCcw className="h-4 w-4" /> Reset local demo examples</span>
                  <ChevronRight className="h-4 w-4 text-muted" />
                </button>
                <p className="px-1 text-[10.5px] leading-relaxed text-muted">This resets local prototype examples only. It does not change server grievances.</p>
                {user && (
                  <button
                    onClick={() => {
                      void signOut()
                      navigate('')
                    }}
                    className="flex min-h-[48px] w-full items-center gap-2 rounded-2xl border border-line bg-bg px-4 py-3 text-[13.5px] font-medium text-danger"
                  >
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                )}
              </div>
            </Row>

            <Row icon={Info} label="About The Loop" open={open === 'about'} onClick={() => toggle('about')}>
              <p className="text-[13px] leading-relaxed text-muted">
                The Loop separates two statuses that are often merged: <strong className="text-ink">Resolved</strong> (the officer says it is fixed) and <strong className="text-ink">Verified Resolved</strong> (the citizen confirms it). Every transfer, deadline and closure is logged for audit.
              </p>
              <ul className="mt-3 space-y-1.5 text-[13px] text-muted">
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-sage" /> SLA clock with escalation; transfers do not reset it</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-sage" /> Citizen closure check and dispute history</li>
                <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-sage" /> Privacy-safe public dashboard</li>
              </ul>
              <a href="#/transparency" className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-clay hover:underline">
                Open public transparency <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </Row>

            <Row icon={HelpCircle} label="Help & Support" open={open === 'help'} onClick={() => toggle('help')}>
              <div className="space-y-3 text-[13px] leading-relaxed text-muted">
                <p><strong className="text-ink">How do I track a complaint?</strong> Open Track and enter your tracking ID, like GR-2026-78432.</p>
                <p><strong className="text-ink">Why does my case say Resolved but not Verified?</strong> The officer has claimed a fix. Only your confirmation changes it to Verified Resolved.</p>
                <p><strong className="text-ink">What if the fix is not real?</strong> Open the complaint and choose “No, still not fixed”. The case reopens and the dispute stays in history.</p>
                <p className="text-[12px]">Prototype help line: 1800-DEMO-LOOP · Team Paradox, Incursion 2027.</p>
              </div>
            </Row>
          </div>

          <div className="mt-4 hidden gap-4 lg:grid lg:grid-cols-2">
            <div className="rounded-[24px] border border-line bg-surface p-5 shadow-card">
              <p className="text-[14px] font-bold text-ink">Two statuses, never merged</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                <span className="font-semibold text-blue">Resolved</span> is the officer’s claim. <span className="font-semibold text-sage">Verified Resolved</span> is your confirmation. Silence never closes a case.
              </p>
            </div>
            <div className="rounded-[24px] border border-line bg-surface p-5 shadow-card">
              <p className="text-[14px] font-bold text-ink">Server-recorded grievances</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{citizenGrievances.status === 'loading' ? 'Loading your grievance count…' : citizenGrievances.status === 'error' ? 'Your grievance count could not be loaded.' : `${total} grievance${total === 1 ? '' : 's'} in your authenticated complaint history.`}</p>
              <button type="button" onClick={() => setOpen('complaints')} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-clay hover:underline">
                Open My Complaints <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <p className="mt-5 text-center text-[11.5px] text-muted md:text-left">The Loop · prototype with synthetic data · Team Paradox</p>
        </section>
      </div>
    </div>
  )
}

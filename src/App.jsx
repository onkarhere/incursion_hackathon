import { useEffect, useRef, useState } from 'react'
import { Sun, Moon, Home as HomeIcon, Search, BarChart3, User, LogOut, BriefcaseBusiness } from 'lucide-react'
import { useApp } from './store.jsx'
import { Logo, Sheet, Btn } from './components/ui.jsx'
import Home from './pages/Home.jsx'
import FileGrievance from './pages/FileGrievance.jsx'
import Track from './pages/Track.jsx'
import ComplaintDetails from './pages/ComplaintDetails.jsx'
import Transparency from './pages/Transparency.jsx'
import Profile from './pages/Profile.jsx'
import Officer from './pages/Officer.jsx'
import Assignments from './pages/Assignments.jsx'

export function navigate(to) {
  if (location.hash === '#/' + to) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    return
  }
  location.hash = '#/' + to
}

function useRoute() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onHash = () => {
      setHash(location.hash)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return hash.replace(/^#\/?/, '')
}

function navigationFor(role) {
  const nav = [{ label: 'Home', to: '' }, { label: 'Track', to: 'track' }, { label: 'Transparency', to: 'transparency' }]
  if (role === 'CITIZEN') nav.splice(1, 0, { label: 'File Grievance', to: 'file' })
  if (role === 'OFFICER') nav.push({ label: 'Officer Workspace', to: 'officer' })
  if (role === 'ASSIGNER') nav.push({ label: 'Assignments', to: 'assignments' })
  nav.push({ label: 'About', to: 'about' })
  return nav
}
function Header({ route, onLogin, onDemo, onAbout }) {
  const { state, session, dispatch } = useApp()
  const dark = state.theme === 'dark'
  const nav = navigationFor(session.user?.role)
  const accountRoute = session.user?.role === 'OFFICER' ? 'officer'
    : session.user?.role === 'ASSIGNER' ? 'assignments'
      : session.user?.role === 'OVERSIGHT' ? 'transparency' : 'profile'
  return (
    <header className="sticky top-0 z-40 hidden border-b border-line/70 bg-bg/85 backdrop-blur-md md:block">
      <div className="mx-auto flex h-[66px] max-w-[1280px] items-center justify-between px-6 lg:h-[76px] lg:px-8">
        <Logo />
        <nav className="flex items-center gap-4 lg:gap-8" aria-label="Main">
          {nav.map((n) => {
            const active = n.to === 'about' ? false : n.to === '' ? route === '' || route.startsWith('complaint') : route === n.to || (n.to === 'track' && route.startsWith('track')) || (n.to === 'officer' && route.startsWith('officer'))
            return (
              <a
                key={n.label}
                href={'#/' + n.to}
                onClick={(e) => {
                  if (n.to === 'about') {
                    e.preventDefault()
                    onAbout()
                  }
                }}
                className={'relative whitespace-nowrap py-2 text-[13.5px] font-medium transition lg:text-[15px] ' + (active ? 'text-ink' : 'text-muted hover:text-ink')}
              >
                {n.label}
                {active && <span className="absolute -bottom-0.5 left-1/2 h-[3px] w-7 -translate-x-1/2 rounded-full bg-clay lg:w-9" />}
              </a>
            )
          })}
        </nav>
        <div className="flex items-center gap-2 lg:gap-4">
          <button
            onClick={() => dispatch({ type: 'THEME', theme: dark ? 'light' : 'dark' })}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title="Toggle theme"
            className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-surface2"
          >
            {dark ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
          </button>
          {session.user ? (
            <a href={'#/' + accountRoute} aria-label="Open account workspace" className="flex items-center gap-2 rounded-full bg-brand py-1.5 pl-1.5 pr-1.5 text-sm font-semibold text-brandink hover:opacity-90 lg:pr-4">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-clay text-xs font-bold text-white">{(session.user.displayName || session.user.email)[0].toUpperCase()}</span>
              <span className="hidden lg:inline">{(session.user.displayName || session.user.email).split(' ')[0]}</span>
            </a>
          ) : (
            <div className="flex items-center gap-2">
              <button onClick={onDemo} className="h-10 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink transition hover:bg-surface2">
                Explore Demo
              </button>
              <button onClick={onLogin} className="h-10 rounded-full bg-brand px-5 text-sm font-semibold text-brandink transition hover:opacity-90 lg:px-7">
                Login
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

function MobileNav({ route, role }) {
  const tabs = [
    { label: 'Home', to: '', icon: HomeIcon, match: (r) => r === '' || r.startsWith('complaint') || r === 'file' },
    { label: 'Track', to: 'track', icon: Search, match: (r) => r.startsWith('track') || r.startsWith('officer') },
    { label: 'Transparency', to: 'transparency', icon: BarChart3, match: (r) => r.startsWith('transparency') },
    role === 'OVERSIGHT'
      ? null
      : role === 'OFFICER'
      ? { label: 'Workspace', to: 'officer', icon: BriefcaseBusiness, match: (r) => r.startsWith('officer') }
      : role === 'ASSIGNER'
        ? { label: 'Assignments', to: 'assignments', icon: BriefcaseBusiness, match: (r) => r.startsWith('assignments') }
        : { label: 'Profile', to: 'profile', icon: User, match: (r) => r.startsWith('profile') },
  ]
  const visibleTabs = tabs.filter(Boolean)
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md md:hidden" aria-label="Main navigation">
      <div className={'mx-auto grid max-w-md px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 ' + (visibleTabs.length === 3 ? 'grid-cols-3' : 'grid-cols-4')}>
        {visibleTabs.map((t) => {
          const active = t.match(route)
          const Icon = t.icon
          return (
            <a key={t.label} href={'#/' + t.to} className={'flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[11px] font-medium ' + (active ? 'text-clay' : 'text-muted')}>
              <span className={'grid h-8 w-12 place-items-center rounded-full ' + (active ? 'bg-[var(--amber-soft)]' : '')}>
                <Icon className="h-[21px] w-[21px]" strokeWidth={active ? 2.4 : 1.9} />
              </span>
              {t.label}
            </a>
          )
        })}
      </div>
    </nav>
  )
}

function LoginSheet({ open, onClose }) {
  const { signIn } = useApp()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [errorId, setErrorId] = useState('')
  const submit = async (event) => {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    setErrorId('')
    try {
      await signIn(email.trim(), password)
      setPassword('')
      onClose(true)
    } catch (err) {
      setError(err?.code === 'INVALID_CREDENTIALS'
        ? 'Email or password is incorrect.'
        : err?.code === 'RATE_LIMITED'
          ? 'Too many login attempts. Try again later.'
          : err?.kind === 'validation'
            ? 'Enter a valid email and password.'
            : err?.message || 'Unable to sign in. Check the connection and try again.')
      setErrorId(err?.requestId || '')
    } finally {
      setPending(false)
    }
  }
  return (
    <Sheet open={open} onClose={() => onClose()} title="Welcome to The Loop">
      <p className="mb-5 text-sm text-muted">
        Sign in with the email and password for your provisioned synthetic account.
      </p>
      <form onSubmit={submit}>
        <label htmlFor="login-email" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Email</label>
        <input id="login-email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className="mb-4 w-full rounded-2xl border border-line bg-bg px-4 py-3 text-base text-ink outline-none focus:border-clay sm:text-sm" />
        <label htmlFor="login-password" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">Password</label>
        <input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mb-4 w-full rounded-2xl border border-line bg-bg px-4 py-3 text-base text-ink outline-none focus:border-clay sm:text-sm" />
        {error && <p role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}{errorId && <span className="mt-1 block text-xs">Request ID: {errorId}</span>}</p>}
        <Btn variant="dark" as="button" type="submit" className="w-full" disabled={!email.trim() || !password || pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Btn>
      </form>
      <p className="mt-3 text-center text-xs text-muted">Synthetic accounts only · no public registration</p>
    </Sheet>
  )
}

function DemoSheet({ open, onClose }) {
  const { enterDemo } = useApp()
  const [step, setStep] = useState('role')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const officerAccounts = [
    { label: 'Pune Municipal Corporation', short: 'PMC', key: 'OFFICER_PMC' },
    { label: 'MSEDCL · Electricity', short: 'MSEDCL', key: 'OFFICER_MSEDCL' },
    { label: 'Water Supply Board', short: 'Water Supply', key: 'OFFICER_WATER' },
    { label: 'Solid Waste Department', short: 'Garbage', key: 'OFFICER_GARBAGE' },
    { label: 'Traffic Police', short: 'Traffic', key: 'OFFICER_TRAFFIC' },
    { label: 'General Administration', short: 'Administration', key: 'OFFICER_ADMIN' },
  ]

  const close = () => {
    if (pending) return
    setStep('role')
    setError('')
    onClose()
  }

  const launch = async (demoKey, destination) => {
    if (pending) return

    setPending(true)
    setError('')

    try {
      await enterDemo(demoKey)
      setStep('role')
      onClose()
      navigate(destination)
    } catch (err) {
      setError(
        err?.code === 'RATE_LIMITED'
          ? 'Too many demo requests. Please wait a moment and try again.'
          : err?.message || 'Unable to open this demo workspace. Please try again.'
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <Sheet open={open} onClose={close} title="Explore The Loop">
      <p className="mb-5 text-sm leading-relaxed text-muted">
        Enter a workspace using a synthetic demo identity. No password or registration required.
      </p>

      {step === 'role' ? (
        <div className="space-y-3">
          <button
            type="button"
            disabled={pending}
            onClick={() => void launch('CITIZEN', 'profile')}
            className="w-full rounded-2xl border border-line bg-surface p-4 text-left transition hover:border-clay hover:bg-surface2"
          >
            <span className="block font-semibold text-ink">Citizen</span>
            <span className="mt-1 block text-sm text-muted">File grievances, track progress and verify resolutions.</span>
          </button>

          <button
            type="button"
            disabled={pending}
            onClick={() => setStep('officer')}
            className="w-full rounded-2xl border border-line bg-surface p-4 text-left transition hover:border-clay hover:bg-surface2"
          >
            <span className="block font-semibold text-ink">Officer</span>
            <span className="mt-1 block text-sm text-muted">Choose a department and explore its officer workspace.</span>
          </button>

          <button
            type="button"
            disabled={pending}
            onClick={() => void launch('ASSIGNER', 'assignments')}
            className="w-full rounded-2xl border border-line bg-surface p-4 text-left transition hover:border-clay hover:bg-surface2"
          >
            <span className="block font-semibold text-ink">Assigner</span>
            <span className="mt-1 block text-sm text-muted">Review unassigned grievances and allocate officers.</span>
          </button>

          <button
            type="button"
            disabled={pending}
            onClick={() => void launch('OVERSIGHT', 'transparency')}
            className="w-full rounded-2xl border border-line bg-surface p-4 text-left transition hover:border-clay hover:bg-surface2"
          >
            <span className="block font-semibold text-ink">Oversight</span>
            <span className="mt-1 block text-sm text-muted">Explore transparency and accountability reporting.</span>
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            onClick={() => {
              setStep('role')
              setError('')
            }}
            className="mb-4 text-sm font-semibold text-clay hover:underline"
          >
            ← Back to roles
          </button>

          <p className="mb-3 text-sm font-semibold text-ink">Choose an officer department</p>

          <div className="space-y-2">
            {officerAccounts.map((account) => (
              <button
                key={account.key}
                type="button"
                disabled={pending}
                onClick={() => void launch(account.key, 'officer')}
                className="flex w-full items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-left text-sm font-medium text-ink transition hover:border-clay hover:bg-surface2 disabled:opacity-50"
              >
                <span>{account.label}</span>
                <span className="text-xs text-muted">{account.short} →</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {pending && (
        <p className="mt-4 text-center text-sm text-muted" role="status">
          Opening demo workspace…
        </p>
      )}

      {error && (
        <p className="mt-4 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <p className="mt-5 text-center text-xs text-muted">
        Synthetic demonstration data · No public registration
      </p>
    </Sheet>
  )
}

function AccessNotice({ role, required }) {
  return <section className="mx-auto max-w-xl px-5 py-20 text-center"><div className="rounded-[28px] border border-line bg-surface p-8 shadow-card"><h1 className="font-serif text-3xl font-semibold">Workspace unavailable</h1><p className="mt-3 text-sm leading-relaxed text-muted">This route is for {required}. You are signed in as {role}.</p><a href="#/" className="mt-6 inline-flex rounded-full bg-brand px-5 py-3 text-sm font-semibold text-brandink">Return home</a></div></section>
}

export default function App() {
  const route = useRoute()
  const { state, session, signOut, retrySession } = useApp()
  const [loginOpen, setLoginOpen] = useState(false)
  const [demoOpen, setDemoOpen] = useState(false)
  const loginDismissed = useRef(false)
  const returnTo = useRef('profile')

 const openLogin = (target = 'profile') => {
  loginDismissed.current = false
  returnTo.current = target
  setLoginOpen(true)
}

const closeLogin = (success = false) => {
  setLoginOpen(false)

  if (success) {
    loginDismissed.current = false
    navigate(returnTo.current || 'profile')
  } else {
    loginDismissed.current = true
    navigate('')
  }
}

  const seg = route.split('/')
  const roleForRoute = route === 'file' || route === 'profile' || seg[0] === 'complaint' ? 'CITIZEN'
    : route === 'officer' || route.startsWith('officer/') ? 'OFFICER'
      : route === 'assignments' ? 'ASSIGNER' : null
useEffect(() => {
  if (session.status === 'loading' || session.status === 'unavailable' || !roleForRoute) return

  if (!session.user) {
    navigate('')

    if (!loginDismissed.current) {
      returnTo.current = route
      setLoginOpen(true)
    }
  }
}, [route, session.status, session.user, roleForRoute])
  let page
if (session.status === 'loading') {
  page = <div className="mx-auto max-w-xl px-5 py-24 text-center text-sm text-muted" role="status">Restoring session…</div>
} else if (session.status === 'unavailable' && roleForRoute) {
  page = (
    <section className="mx-auto max-w-xl px-5 py-24 text-center">
      <div className="rounded-[28px] border border-line bg-surface p-8 shadow-card">
        <h1 className="font-serif text-3xl font-semibold">Session temporarily unavailable</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          We couldn't verify your session because the server or connection is temporarily unavailable.
          Your account has not been signed out. Please try again.
        </p>
        <button
          type="button"
          onClick={() => void retrySession()}
          className="mt-6 rounded-full bg-brand px-6 py-3 text-sm font-semibold text-brandink transition hover:opacity-90"
        >
          Retry session
        </button>
      </div>
    </section>
  )
} else if (route === '') page = (
    <Home
      onLogin={() => openLogin('profile')}
      onDemo={() => setDemoOpen(true)}
    />
  )
  else if (route === 'file') page = <FileGrievance />
  else if (seg[0] === 'track') page = <Track id={seg[1] ? decodeURIComponent(seg[1]) : ''} />
  else if (seg[0] === 'complaint') page = <ComplaintDetails id={decodeURIComponent(seg[1] || '')} />
  else if (route === 'transparency') page = <Transparency />
  else if (route === 'profile') page = <Profile onLogin={() => openLogin('profile')} />
  else if (route === 'assignments') page = session.user?.role === 'ASSIGNER' ? <Assignments /> : <AccessNotice role={session.user?.role || 'Guest'} required="ASSIGNER" />
  else if (seg[0] === 'officer') page = session.user?.role === 'OFFICER' ? <Officer id={seg[1] ? decodeURIComponent(seg[1]) : ''} /> : <AccessNotice role={session.user?.role || 'Guest'} required="OFFICER" />
  else page = (
    <Home
      onLogin={() => openLogin('profile')}
      onDemo={() => setDemoOpen(true)}
    />
  )

  if (roleForRoute && (session.status === 'authenticated' || session.status === 'unauthenticated')) {
    if (!session.user) page = <Home onLogin={() => openLogin(route)} />
    else if (session.user.role !== roleForRoute) page = <AccessNotice role={session.user.role} required={roleForRoute} />
  }

  const onAbout = () => {
    if (route !== '') {
      navigate('')
      setTimeout(() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' }), 120)
    } else {
      document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })
    }
  }

  return (
    <div className="min-h-screen bg-bg text-ink">
      <a href="#/" className="sr-only focus:not-sr-only">Skip to content</a>
      <Header
        route={route}
        onLogin={() => openLogin('profile')}
        onDemo={() => setDemoOpen(true)}
        onAbout={onAbout}
      />
      <main className="pb-28 md:pb-0">{page}</main>

      <footer className="hidden border-t border-line bg-bg2/60 md:block">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-7 text-[13px] text-muted lg:px-8 lg:text-sm">
          <div className="flex items-center gap-3">
            <Logo compact />
            <span>The Loop · Team Paradox · Incursion 2027 · Glass Wall GW-3</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#/transparency" className="hover:text-ink">Transparency</a>
            {session.user?.role === 'OFFICER' && <a href="#/officer" className="hover:text-ink">Officer Workspace</a>}
            {session.user?.role === 'ASSIGNER' && <a href="#/assignments" className="hover:text-ink">Assignments</a>}
            {session.user && <button onClick={() => { void signOut(); navigate('') }} className="inline-flex items-center gap-1.5 hover:text-ink">
              <LogOut className="h-4 w-4" /> Sign out
            </button>}
          </div>
        </div>
      </footer>

      <MobileNav route={route} role={session.user?.role} />
      <LoginSheet open={loginOpen} onClose={closeLogin} />
      <DemoSheet open={demoOpen} onClose={() => setDemoOpen(false)} />
    </div>
  )
}

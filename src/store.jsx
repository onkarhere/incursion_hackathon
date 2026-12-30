import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { buildSeed, CATEGORIES, BASE_TREND, BASE_DEPTS, BASE_NOTIFICATIONS, OFFICERS } from './data.js'
import { apiRequest, bootstrapSession, clearClientSession, demoLogin as apiDemoLogin, login as apiLogin, logout as apiLogout,
  rebootstrapSession, setAuthChangeHandler, setSessionExpiredHandler,
  setSessionUnavailableHandler } from './api/client.js'

const THEME_KEY = 'the-loop-theme'

function initialState(theme = 'light') {
  return {
    grievances: buildSeed(),
    notifications: BASE_NOTIFICATIONS,
    depts: BASE_DEPTS,
    trend: BASE_TREND,
    theme,
  }
}

function loadTheme() {
  try {
    // Remove the legacy snapshot, which included local grievance and demo-user data.
    localStorage.removeItem('the-loop-v1')
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function bumpTrend(trend, delta) {
  if (trend.some((t) => t.m === 'Dec')) {
    return trend.map((t) => (t.m === 'Dec' ? { ...t, v: Math.max(0, Math.min(100, t.v + delta)) } : t))
  }
  return [...trend, { m: 'Dec', v: Math.max(0, Math.min(100, 92 + delta)) }]
}

let nextId = 78901
function newTrackingId(existing) {
  let id
  do {
    nextId += Math.floor(Math.random() * 7) + 1
    id = 'GR-2026-' + (nextId % 100000)
  } while (existing.some((g) => g.id === id))
  return id
}

function reducer(state, action) {
  switch (action.type) {
    case 'FILE': {
      const { categoryId, description, evidence, title } = action.payload
      const cat = CATEGORIES.find((c) => c.id === categoryId) || CATEGORIES[5]
      const dept = cat.dept
      const officer = OFFICERS[dept]
      const now = new Date().toISOString()
      const id = action.payload.id && !state.grievances.some((g) => g.id === action.payload.id) ? action.payload.id : newTrackingId(state.grievances)
      const doc = {
        id,
        title: title || cat.label + ' Issue',
        categoryId: cat.id,
        description,
        location: action.payload.location || null,
        dept,
        officer,
        priority: categoryId === 'roads' || categoryId === 'traffic' || categoryId === 'electricity' ? 'High' : 'Medium',
        status: 'filed',
        filedAt: now,
        lastUpdateAt: now,
        slaDays: cat.slaDays,
        image: cat.image || null,
        events: [{ at: now, title: 'Complaint Filed', note: 'Grievance recorded and tracking ID issued. Awaiting department assignment.', actor: 'Citizen' }],
        resolution: null,
        verification: null,
        evidence: evidence || [],
      }
      return {
        ...state,
        grievances: [doc, ...state.grievances],
        notifications: [
          { id: 'n-' + Date.now(), text: id + ': Grievance filed. Department assignment starts the SLA clock.', at: 'filed', read: false },
          ...state.notifications,
        ],
      }
    }
    case 'SIMULATE_PROGRESS': {
      // Demo helper: move a filed / assigned / in_progress case one step forward.
      const g = state.grievances.find((x) => x.id === action.id)
      if (!g) return state
      const now = new Date().toISOString()
      let next
      if (g.status === 'filed') {
        next = {
          ...g,
          status: 'assigned',
          events: [...g.events, { at: now, title: 'Assigned to ' + g.dept, note: 'Officer ' + g.officer + ' assigned. SLA clock started.', actor: 'System' }],
        }
      } else if (g.status === 'assigned') {
        next = {
          ...g,
          status: 'in_progress',
          events: [...g.events, { at: now, title: 'Officer Responded', note: 'Site inspection scheduled and action plan recorded.', actor: g.officer }],
        }
      } else if (g.status === 'in_progress' || g.status === 'disputed') {
        next = {
          ...g,
          status: 'resolved',
          lastUpdateAt: now,
          events: [
            ...g.events,
            { at: now, title: 'Action + Evidence Recorded', note: 'Officer attached proof of action to the resolution claim.', actor: g.officer },
            { at: now, title: 'Awaiting Citizen Verification', note: 'Officer marked this case resolved. Your confirmation is required to close it.', actor: g.officer },
          ],
          resolution: {
            claimedAt: now,
            remark: g.status === 'disputed'
              ? 'Re-inspection done after dispute. Defective patch removed and the road re-laid.'
              : 'Work completed and verified on site by the assigned officer.',
            evidence: [{ name: 'site-photo.jpg', size: '980 KB' }],
          },
        }
      } else return state
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === g.id ? { ...next, lastUpdateAt: now } : x)),
      }
    }
    case 'OFFICER_ASSIGN': {
      const { id, officer } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || g.status !== 'filed') return state
      const now = new Date().toISOString()
      const updated = {
        ...g,
        status: 'assigned',
        officer: officer || g.officer,
        lastUpdateAt: now,
        events: [...g.events, { at: now, title: 'Assigned to ' + g.dept, note: 'Officer ' + (officer || g.officer) + ' assigned. SLA clock started.', actor: 'System' }],
      }
      return { ...state, grievances: state.grievances.map((x) => (x.id === id ? updated : x)) }
    }
    case 'OFFICER_ACT': {
      const { id, note, evidenceName } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || !['assigned', 'in_progress', 'disputed'].includes(g.status)) return state
      const now = new Date().toISOString()
      const added = []
      if (note && note.trim()) added.push({ at: now, title: 'Action Recorded', note: note.trim(), actor: g.officer })
      if (evidenceName) added.push({ at: now, title: 'Evidence Uploaded', note: 'File: ' + evidenceName + ' attached to the action log.', actor: g.officer })
      if (!added.length) return state
      const updated = {
        ...g,
        status: 'in_progress',
        lastUpdateAt: now,
        evidence: evidenceName ? [...(g.evidence || []), { name: evidenceName, size: '1.0 MB' }] : g.evidence || [],
        events: [...g.events, ...added],
      }
      return { ...state, grievances: state.grievances.map((x) => (x.id === id ? updated : x)) }
    }
    case 'OFFICER_RESOLVE': {
      const { id, remark, evidenceName } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || !['assigned', 'in_progress', 'disputed'].includes(g.status)) return state
      const now = new Date().toISOString()
      const files = [{ name: evidenceName || 'site-photo.jpg', size: '1.0 MB' }]
      const updated = {
        ...g,
        status: 'resolved',
        lastUpdateAt: now,
        resolution: { claimedAt: now, remark: remark.trim(), evidence: files },
        events: [
          ...g.events,
          { at: now, title: 'Action + Evidence Recorded', note: 'Officer attached proof of action to the resolution claim.', actor: g.officer },
          { at: now, title: 'Awaiting Citizen Verification', note: 'Officer marked this case resolved. Citizen confirmation is required to close it.', actor: g.officer },
        ],
      }
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === id ? updated : x)),
        notifications: [
          { id: 'n-' + Date.now(), text: 'Officer marked ' + g.id + ' as resolved. Citizen verification is pending.', at: 'resolved', read: false },
          ...state.notifications,
        ],
      }
    }
    case 'VERIFY': {
      const { id, note, rating } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || g.status !== 'resolved') return state
      const now = new Date().toISOString()
      const updated = {
        ...g,
        status: 'verified',
        lastUpdateAt: now,
        events: [...g.events, { at: now, title: 'Citizen Verified', note: 'Citizen confirmed the fix. Case closed as Verified Resolved.', actor: 'Citizen' }],
        verification: { outcome: 'verified', at: now, note: note || 'Issue is fixed.', rating: rating || 5 },
      }
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === id ? updated : x)),
        trend: bumpTrend(state.trend, 1),
        depts: state.depts.map((d) => (d.full === g.dept || d.name === g.dept ? { ...d, score: Math.min(100, d.score + 1) } : d)),
      }
    }
    case 'DISPUTE': {
      const { id, reason } = action.payload
      const g = state.grievances.find((x) => x.id === id)
      if (!g || g.status !== 'resolved') return state
      const now = new Date().toISOString()
      const updated = {
        ...g,
        status: 'disputed',
        lastUpdateAt: now,
        events: [
          ...g.events,
          { at: now, title: 'Citizen Disputed Closure', note: 'Citizen reported: "' + (reason || 'The issue is not fixed.') + '" Case reopened for review.', actor: 'Citizen' },
        ],
        verification: { outcome: 'disputed', at: now, note: reason || 'The issue is not fixed.', rating: 1 },
      }
      return {
        ...state,
        grievances: state.grievances.map((x) => (x.id === id ? updated : x)),
        trend: bumpTrend(state.trend, -3),
        depts: state.depts.map((d) => (d.full === g.dept || d.name === g.dept ? { ...d, score: Math.max(50, d.score - 3) } : d)),
      }
    }
    case 'READ_NOTIFICATIONS':
      return { ...state, notifications: state.notifications.map((n) => ({ ...n, read: true })) }
    case 'THEME':
      return { ...state, theme: action.theme }
    case 'RESET':
      return initialState(state.theme)
    default:
      return state
  }
}

const Ctx = createContext(null)

export function AppProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, () => initialState(loadTheme()))
  const [session, setSession] = useState({ status: 'loading', user: null })
  const [citizenGrievances, setCitizenGrievances] = useState({ userId: null, items: [], total: 0, status: 'idle', error: null })
  const currentUserId = useRef(null)
  const citizenListRevision = useRef(0)
  currentUserId.current = session.user?.id || null

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, state.theme)
    } catch {
      /* Theme preference is optional when storage is blocked. */
    }
  }, [state.theme])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', state.theme === 'dark')
  }, [state.theme])

  const retrySession = useCallback(async () => {
    setSession((current) => ({ ...current, status: 'loading' }))

    try {
      const user = await rebootstrapSession()
      setSession(user
        ? { status: 'authenticated', user }
        : { status: 'unauthenticated', user: null })
      return user
    } catch {
      setSession((current) => ({ ...current, status: 'unavailable' }))
      return null
    }
  }, [])

  useEffect(() => {
    let mounted = true

    const expire = () => {
      if (!mounted) return
      clearClientSession()
      dispatch({ type: 'RESET' })
      citizenListRevision.current += 1
      setCitizenGrievances({ userId: null, items: [], total: 0, status: 'idle', error: null })
      setSession({ status: 'unauthenticated', user: null })
    }

    const unavailable = () => {
      if (!mounted) return
      setSession((current) => ({ ...current, status: 'unavailable' }))
    }

    setSessionExpiredHandler(expire)
    setSessionUnavailableHandler(unavailable)

    const removeAuthChangeHandler = setAuthChangeHandler(async (type) => {
      if (!mounted) return

      if (type !== 'session-changed') {
        expire()
        return
      }

      clearClientSession()
      dispatch({ type: 'RESET' })
      citizenListRevision.current += 1
      setCitizenGrievances({ userId: null, items: [], total: 0, status: 'idle', error: null })
      setSession({ status: 'loading', user: null })

      try {
        const user = await rebootstrapSession()
        if (mounted) {
          setSession(user
            ? { status: 'authenticated', user }
            : { status: 'unauthenticated', user: null })
        }
      } catch {
        if (mounted) setSession({ status: 'unavailable', user: null })
      }
    })

    bootstrapSession()
      .then((user) => {
        if (mounted) {
          setSession(user
            ? { status: 'authenticated', user }
            : { status: 'unauthenticated', user: null })
        }
      })
      .catch(() => {
        if (mounted) setSession({ status: 'unavailable', user: null })
      })

    return () => {
      mounted = false
      setSessionExpiredHandler(null)
      setSessionUnavailableHandler(null)
      removeAuthChangeHandler()
    }
  }, [])

  const refreshCitizenGrievances = useCallback(async () => {
    const userId = session.user?.id
    if (!userId || session.user?.role !== 'CITIZEN') return null
    const revision = ++citizenListRevision.current
    setCitizenGrievances((current) => ({ ...current, userId, status: 'loading', error: null }))
    try {
      const items = []
      let offset = 0
      let total = 0
      do {
        const response = await apiRequest(`/api/grievances/mine?limit=100&offset=${offset}`)
        if (currentUserId.current !== userId || citizenListRevision.current !== revision) return null
        const page = response?.data
        if (!Array.isArray(page?.items)) throw new Error('The grievance list response was invalid.')
        items.push(...page.items)
        total = Number(page.total) || 0
        if (!page.items.length) break
        offset += page.items.length
      } while (offset < total && offset <= 10000)
      if (currentUserId.current !== userId || citizenListRevision.current !== revision) return null
      const result = { userId, items, total, status: 'ready', error: null }
      setCitizenGrievances(result)
      return result
    } catch (error) {
      if (currentUserId.current === userId && citizenListRevision.current === revision) setCitizenGrievances((current) => ({
        ...current, userId, status: 'error', error: error.message || 'Could not load your grievances.',
      }))
      return null
    }
  }, [session.user?.id, session.user?.role])

  const rememberCitizenGrievance = useCallback((grievance) => {
    const userId = session.user?.id
    if (!userId || session.user?.role !== 'CITIZEN' || !grievance?.id) return
    citizenListRevision.current += 1
    const item = {
      id: grievance.id,
      trackingId: grievance.trackingId,
      status: grievance.status,
      category: grievance.category,
      title: grievance.title,
      department: grievance.department,
      createdAt: grievance.createdAt,
      updatedAt: grievance.createdAt,
      version: grievance.version,
    }
    setCitizenGrievances((current) => {
      const exists = current.userId === userId && current.items.some((row) => row.id === item.id)
      return {
        userId,
        items: [item, ...(current.userId === userId ? current.items.filter((row) => row.id !== item.id) : [])],
        total: current.userId === userId ? current.total + (exists ? 0 : 1) : 1,
        status: 'ready',
        error: null,
      }
    })
  }, [session.user?.id, session.user?.role])

  useEffect(() => {
    if (session.status !== 'authenticated' || session.user?.role !== 'CITIZEN') {
      setCitizenGrievances({ userId: null, items: [], total: 0, status: 'idle', error: null })
      return
    }
    setCitizenGrievances({ userId: session.user.id, items: [], total: 0, status: 'loading', error: null })
    void refreshCitizenGrievances()
  }, [session.status, session.user?.id, session.user?.role, refreshCitizenGrievances])

  const enterDemo = async (demoKey) => {
    const data = await apiDemoLogin(demoKey)
    setSession({ status: 'authenticated', user: data.user })
    return data.user
  }

  const signIn = async (email, password) => {
    const data = await apiLogin(email, password)
    setSession({ status: 'authenticated', user: data.user })
    return data.user
  }
  const signOut = async () => {
    dispatch({ type: 'RESET' })
    setSession({ status: 'unauthenticated', user: null })
    setCitizenGrievances({ userId: null, items: [], total: 0, status: 'idle', error: null })
    citizenListRevision.current += 1
    try { await apiLogout() } catch { /* Local sign-out still completes when the API is unavailable. */ }
  }
  const api = useMemo(() => ({
    state,
    dispatch,
    session,
    signIn,
    enterDemo,
    signOut,
    retrySession,
    apiRequest,
    citizenGrievances,
    refreshCitizenGrievances,
    rememberCitizenGrievance,
  }),
  [state, session, citizenGrievances, refreshCitizenGrievances, rememberCitizenGrievance, retrySession])
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useApp() {
  return useContext(Ctx)
}

// ---------- shared helpers ----------

export function fmtDate(iso) {
  const d = new Date(iso)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  let h = d.getHours()
  const m = String(d.getMinutes()).padStart(2, '0')
  const ap = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  return `${d.getDate()} ${months[d.getMonth()]}, ${h}:${m} ${ap}`
}

export function fmtTime(iso) {
  const d = new Date(iso)
  let h = d.getHours()
  const m = String(d.getMinutes()).padStart(2, '0')
  const ap = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  return `${h}:${m} ${ap}`
}

export function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60000) return 'just now'
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return mins + 'm ago'
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return hrs + 'h ago'
  const days = Math.floor(hrs / 24)
  return days + 'd ago'
}

export function slaInfo(g) {
  const due = new Date(g.filedAt).getTime() + g.slaDays * 86400000
  const left = due - Date.now()
  if (g.status === 'verified') return { due, text: 'Closed on time', overdue: false, done: true }
  if (g.status === 'disputed') return { due, text: 'Review pending', overdue: true }
  if (left < 0) {
    const h = Math.floor(-left / 3600000)
    return { due, text: 'Overdue by ' + (h >= 24 ? Math.floor(h / 24) + ' days' : Math.max(1, h) + ' hours'), overdue: true }
  }
  const days = Math.ceil(left / 86400000)
  if (days <= 1) return { due, text: 'Due today', overdue: false, urgent: true }
  return { due, text: 'in ' + days + ' days', overdue: false }
}

export function derive(state) {
  const gs = state.grievances
  const verified = gs.filter((g) => g.status === 'verified').length
  const active = gs.filter((g) => !['verified'].includes(g.status)).length
  const awaiting = gs.filter((g) => g.status === 'resolved')
  const recent = [...gs].sort((a, b) => new Date(b.lastUpdateAt) - new Date(a.lastUpdateAt)).slice(0, 3)
  const unread = state.notifications.filter((n) => !n.read).length

  // Public verification rate: baseline 92, shifts with new citizen decisions.
  const trend = state.trend.some((t) => t.m === 'Dec') ? state.trend : [...state.trend, { m: 'Dec', v: 92 }]
  const verifiedRate = trend[trend.length - 1].v
  return { verified, active, awaiting, recent, unread, verifiedRate, trend, total: gs.length }
}

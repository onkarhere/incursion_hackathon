const API_BASE_URL = (
  import.meta.env?.VITE_API_BASE_URL ??
  (import.meta.env?.PROD ? '' : 'http://127.0.0.1:3001')
).replace(/\/$/, '')

let accessToken = null
let sessionIdentity = null
let refreshInFlight = null
let sessionExpiredHandler = null
let sessionUnavailableHandler = null
let authChangeHandler = null
let authChannel = null

const AUTH_COOKIE_LOCK = 'the-loop-auth-cookie'
const AUTH_CHANNEL = 'the-loop-auth-session'

export class ApiError extends Error {
  constructor({ status, code, message, details = [], requestId = null, headers = null }) {
    super(message || 'The request could not be completed.')
    this.name = 'ApiError'
    this.status = status
    this.code = code || 'REQUEST_FAILED'
    this.details = details
    this.requestId = requestId
    this.headers = headers
    this.retryAfter = headers?.get?.('retry-after') || null
    this.kind = status === 401 ? 'authentication'
      : status === 403 ? 'permission'
        : status === 400 || status === 422 ? 'validation'
          : status === 409 ? 'conflict'
            : status === 429 ? 'rate-limit'
              : status >= 500 ? 'server'
                : status === 0 ? 'network' : 'request'
  }
}

export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== 'string' || !value.trim()) return null
  const retryAfter = value.trim()
  if (/^\d+$/.test(retryAfter)) {
    const milliseconds = Number(retryAfter) * 1000
    return Number.isSafeInteger(Number(retryAfter)) && Number.isFinite(milliseconds) ? milliseconds : null
  }
  const retryAt = Date.parse(retryAfter)
  return Number.isNaN(retryAt) ? null : Math.max(0, retryAt - now)
}

export function setAccessToken(token) {
  accessToken = typeof token === 'string' && token ? token : null
}

export function clearAccessToken() {
  accessToken = null
}

export function clearClientSession() {
  clearAccessToken()
  sessionIdentity = null
}

function identityOf(user) {
  return user?.id && user?.role ? { id: user.id, role: user.role } : null
}

function withAuthCookieLock(operation) {
  const locks = globalThis.navigator?.locks
  if (!locks || typeof locks.request !== 'function') {
    return Promise.reject(new ApiError({
      status: 0,
      code: 'CROSS_TAB_COORDINATION_UNAVAILABLE',
      message: 'Safe sign-in requires a browser with Web Locks support. Please use an up-to-date browser.',
    }))
  }
  return locks.request(AUTH_COOKIE_LOCK, { mode: 'exclusive' }, operation)
}

function getAuthChannel() {
  if (typeof window === 'undefined' || typeof globalThis.BroadcastChannel !== 'function') return null
  if (!authChannel) {
    try {
      authChannel = new BroadcastChannel(AUTH_CHANNEL)
      authChannel.addEventListener('message', (event) => {
        const type = event.data?.type
        if (type === 'session-changed' || type === 'signed-out' || type === 'session-expired') authChangeHandler?.(type)
      })
    } catch {
      authChannel = null
    }
  }
  return authChannel
}

function notifyAuthChange(type) {
  try { getAuthChannel()?.postMessage({ type }) } catch {}
}

export function setAuthChangeHandler(handler) {
  authChangeHandler = handler
  getAuthChannel()
  return () => {
    if (authChangeHandler === handler) authChangeHandler = null
  }
}

export function setSessionExpiredHandler(handler) {
  sessionExpiredHandler = handler
}

export function setSessionUnavailableHandler(handler) {
  sessionUnavailableHandler = handler
}

async function parseResponse(response, responseType) {
  if (!response.ok) {
    let envelope
    try { envelope = await response.json() } catch { envelope = null }
    const error = envelope?.error || {}
    throw new ApiError({
      status: response.status,
      code: error.code,
      message: error.message,
      details: error.details,
      requestId: error.requestId || response.headers.get('x-request-id'),
      headers: response.headers,
    })
  }
  if (responseType === 'blob') return response.blob()
  if (responseType === 'arrayBuffer') return response.arrayBuffer()
  if (response.status === 204) return null
  return response.json()
}

async function send(path, options = {}) {
  const { body, headers: suppliedHeaders, credentials, responseType, ...fetchOptions } = options
  const headers = new Headers(suppliedHeaders || {})
  let requestBody = body
  if (body !== undefined && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) {
    headers.set('Content-Type', 'application/json')
    requestBody = JSON.stringify(body)
  }
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
      body: requestBody,
      ...(credentials ? { credentials } : {}),
    })
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'The server could not be reached. Check the connection and try again.' })
  }
  return parseResponse(response, responseType)
}

export function refreshSession() {
  if (!refreshInFlight) {
    const expectedIdentity = sessionIdentity
    refreshInFlight = withAuthCookieLock(async () => {
      const envelope = await send('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      const data = envelope?.data
      if (!data?.accessToken || !data?.user) throw new ApiError({ status: 500, code: 'INVALID_AUTH_RESPONSE', message: 'The server returned an invalid session response.' })
      const nextIdentity = identityOf(data.user)
      if (!nextIdentity || (expectedIdentity && (expectedIdentity.id !== nextIdentity.id || expectedIdentity.role !== nextIdentity.role))) {
        clearClientSession()
        throw new ApiError({ status: 401, code: 'SESSION_CHANGED', message: 'The signed-in account changed in another tab. Restoring the current session.' })
      }
      setAccessToken(data.accessToken)
      sessionIdentity = nextIdentity
      return data
    }).finally(() => { refreshInFlight = null })
  }
  return refreshInFlight
}

export async function rebootstrapSession() {
  const pendingRefresh = refreshInFlight
  if (pendingRefresh) await pendingRefresh.catch(() => {})
  const pendingBootstrap = bootstrapInFlight
  if (pendingBootstrap) await pendingBootstrap.catch(() => {})
  return bootstrapSession()
}

export async function apiRequest(path, options = {}) {
  const { authenticated = true, retryOnUnauthorized = true, ...requestOptions } = options
  let tokenUsed = null
  const sendAuthenticated = () => {
    const headers = new Headers(requestOptions.headers || {})
    tokenUsed = authenticated ? accessToken : null
    if (tokenUsed) headers.set('Authorization', `Bearer ${tokenUsed}`)
    return send(path, { ...requestOptions, headers })
  }
  try {
    return await sendAuthenticated()
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || !authenticated || !retryOnUnauthorized || !accessToken) throw error
    if (accessToken !== tokenUsed) return sendAuthenticated()
    try {
      await refreshSession()
    } catch (refreshError) {
      clearAccessToken()

      const sessionIsInvalid =
      refreshError instanceof ApiError &&
      refreshError.status === 401

      if (sessionIsInvalid) {
        clearClientSession()
        sessionExpiredHandler?.()
        notifyAuthChange('session-expired')
      } else if (refreshError?.code !== 'SESSION_CHANGED') {
        sessionUnavailableHandler?.()
      }

      throw refreshError
    }
    try {
      return await sendAuthenticated()
    } catch (retryError) {
      if (retryError instanceof ApiError && retryError.status === 401) {
        clearClientSession()
        sessionExpiredHandler?.()
        notifyAuthChange('session-expired')
      }
      throw retryError
    }
  }
}

export async function login(email, password) {
  return withAuthCookieLock(async () => {
    const envelope = await send('/api/auth/login', { method: 'POST', credentials: 'include', body: { email, password } })
    const data = envelope?.data
    if (!data?.accessToken || !data?.user) throw new ApiError({ status: 500, code: 'INVALID_AUTH_RESPONSE', message: 'The server returned an invalid login response.' })
    setAccessToken(data.accessToken)
    sessionIdentity = identityOf(data.user)
    notifyAuthChange('session-changed')
    return data
  })
}

export async function demoLogin(demoKey) {
  return withAuthCookieLock(async () => {
    const envelope = await send('/api/auth/demo', {
      method: 'POST',
      credentials: 'include',
      body: { demoKey },
    })

    const data = envelope?.data

    if (!data?.accessToken || !data?.user) {
      throw new ApiError({
        status: 500,
        code: 'INVALID_AUTH_RESPONSE',
        message: 'The server returned an invalid demo session response.',
      })
    }

    setAccessToken(data.accessToken)
    sessionIdentity = identityOf(data.user)
    notifyAuthChange('session-changed')

    return data
  })
}

export async function logout() {
  clearClientSession()
  try {
    const operation = () => send('/api/auth/logout', { method: 'POST', credentials: 'include' })
    const locks = globalThis.navigator?.locks
    // Logout remains available without Web Locks; the backend resolves current and consumed refresh hashes to one session.
    return locks && typeof locks.request === 'function'
      ? await withAuthCookieLock(operation)
      : await operation()
  } finally {
    clearClientSession()
    notifyAuthChange('signed-out')
  }
}

let bootstrapInFlight = null

export function bootstrapSession() {
  if (!bootstrapInFlight) {
    bootstrapInFlight = (async () => {
      try {
        await refreshSession()

        const envelope = await apiRequest('/api/auth/me', {
          retryOnUnauthorized: false,
        })

        const user = envelope?.data?.user || null

        if (!identityOf(user)) {
          throw new ApiError({
            status: 500,
            code: 'INVALID_AUTH_RESPONSE',
            message: 'The server returned an invalid user response.',
          })
        }

        sessionIdentity = identityOf(user)
        return user
      } catch (error) {
        const sessionIsInvalid =
        error instanceof ApiError &&
        error.status === 401

        if (sessionIsInvalid) {
          clearClientSession()
          return null
        }

        clearAccessToken()
        throw error
      }
    })().finally(() => {
      bootstrapInFlight = null
    })
  }

  return bootstrapInFlight
}

export function apiBaseUrl() {
  return API_BASE_URL
}

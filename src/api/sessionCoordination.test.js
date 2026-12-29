import test from 'node:test'
import assert from 'node:assert/strict'

let moduleId = 0
const importClient = () => import(`./client.js?session-coordination-test=${++moduleId}`)

function setNavigator(value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value })
  return () => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous)
    else delete globalThis.navigator
  }
}

function serialLocks() {
  let tail = Promise.resolve()
  const requests = []
  return {
    requests,
    request(name, options, operation) {
      requests.push({ name, options })
      const current = tail.then(() => operation({ name }))
      tail = current.catch(() => {})
      return current
    },
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(status < 400 ? { data } : { error: data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('two tabs serialize simultaneous refreshes and the waiting tab uses the rotated cookie', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  let resolveFirst
  let firstStartedResolve
  const firstStarted = new Promise((resolve) => { firstStartedResolve = resolve })
  const firstGate = new Promise((resolve) => { resolveFirst = resolve })
  let sharedCookie = 'refresh-initial'
  const cookiesUsed = []
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/api\/auth\/refresh$/)
    cookiesUsed.push(sharedCookie)
    const index = cookiesUsed.length
    if (index === 1) {
      firstStartedResolve()
      await firstGate
    }
    sharedCookie = `refresh-rotated-${index}`
    return jsonResponse({ accessToken: `access-${index}`, user: { id: 'citizen-1', role: 'CITIZEN' } })
  }

  try {
    const tabA = await importClient()
    const tabB = await importClient()
    const first = tabA.refreshSession()
    await firstStarted
    const second = tabB.refreshSession()
    await Promise.resolve()
    assert.equal(cookiesUsed.length, 1, 'waiting tab has not sent a refresh request')
    resolveFirst()
    const [a, b] = await Promise.all([first, second])
    assert.deepEqual(cookiesUsed, ['refresh-initial', 'refresh-rotated-1'])
    assert.equal(a.user.id, 'citizen-1')
    assert.equal(b.user.id, 'citizen-1')
    assert.equal(globalThis.navigator.locks.requests.length, 2)
    assert.ok(globalThis.navigator.locks.requests.every((item) => item.options.mode === 'exclusive'))
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('same-tab refresh callers still share one in-flight promise', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  let resolveFetch
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Promise((resolve) => { resolveFetch = () => resolve(jsonResponse({ accessToken: 'access-one', user: { id: 'citizen-1', role: 'CITIZEN' } })) })
  }
  try {
    const client = await importClient()
    const first = client.refreshSession()
    const second = client.refreshSession()
    assert.equal(first, second)
    await Promise.resolve()
    resolveFetch()
    await Promise.all([first, second])
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('refresh refuses to run without Web Locks instead of risking a stale-cookie race', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({})
  let calls = 0
  globalThis.fetch = async () => { calls += 1; return jsonResponse({ accessToken: 'unused', user: { id: 'citizen-1', role: 'CITIZEN' } }) }
  try {
    const client = await importClient()
    await assert.rejects(client.refreshSession(), (error) => error.code === 'CROSS_TAB_COORDINATION_UNAVAILABLE')
    await assert.rejects(client.login('citizen@example.invalid', 'synthetic-password'), (error) => error.code === 'CROSS_TAB_COORDINATION_UNAVAILABLE')
    assert.equal(calls, 0, 'refresh and login do not send cookie operations without cross-tab locking')
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('logout uses the shared cookie lock and clears the in-memory access token', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  const requests = []
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), authorization: new Headers(options.headers).get('authorization'), credentials: options.credentials })
    if (String(url).endsWith('/api/auth/logout')) return jsonResponse({ loggedOut: true })
    return jsonResponse({ code: 'UNAUTHENTICATED', message: 'Authentication is required.' }, 401)
  }
  try {
    const client = await importClient()
    client.setAccessToken('access-before-logout')
    await client.logout()
    await assert.rejects(client.apiRequest('/api/private'), (error) => error.status === 401)
    assert.equal(requests.length, 2)
    assert.equal(requests[0].credentials, 'include')
    assert.equal(requests[1].authorization, null)
    assert.equal(globalThis.navigator.locks.requests.length, 1)
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('expired sessions clear access credentials and notify the expiry handler', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  const paths = []
  let expired = 0
  globalThis.fetch = async (url) => {
    paths.push(String(url))
    return jsonResponse({ code: 'INVALID_SESSION', message: 'The session is no longer active.' }, 401)
  }
  try {
    const client = await importClient()
    client.setAccessToken('expired-access-token')
    client.setSessionExpiredHandler(() => { expired += 1 })
    await assert.rejects(client.apiRequest('/api/private'), (error) => error.status === 401)
    assert.equal(paths.length, 2)
    assert.match(paths[1], /\/api\/auth\/refresh$/)
    assert.equal(expired, 1)
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('refresh rejects a different account rather than changing a tab role silently', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  let responseUser = { id: 'citizen-1', role: 'CITIZEN' }
  globalThis.fetch = async (url) => String(url).endsWith('/api/auth/login')
    ? jsonResponse({ accessToken: 'citizen-access', user: { id: 'citizen-1', role: 'CITIZEN' } })
    : jsonResponse({ accessToken: 'officer-access', user: responseUser })
  try {
    const client = await importClient()
    await client.login('citizen@example.invalid', 'synthetic-password')
    responseUser = { id: 'officer-1', role: 'OFFICER' }
    await assert.rejects(client.refreshSession(), (error) => error.code === 'SESSION_CHANGED')
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('login and logout broadcast session changes without broadcasting credentials', async () => {
  const originalFetch = globalThis.fetch
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const previousChannel = Object.getOwnPropertyDescriptor(globalThis, 'BroadcastChannel')
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  const peers = new Map()
  const posted = []
  class TestBroadcastChannel {
    constructor(name) { this.name = name; this.listeners = new Set(); peers.set(name, [...(peers.get(name) || []), this]) }
    addEventListener(type, listener) { if (type === 'message') this.listeners.add(listener) }
    postMessage(data) {
      posted.push(data)
      for (const peer of peers.get(this.name) || []) {
        if (peer !== this) queueMicrotask(() => peer.listeners.forEach((listener) => listener({ data })))
      }
    }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: TestBroadcastChannel })
  globalThis.fetch = async (url) => String(url).endsWith('/api/auth/login')
    ? jsonResponse({ accessToken: 'access-in-response-only', user: { id: 'citizen-1', role: 'CITIZEN' } })
    : jsonResponse({ loggedOut: true })
  try {
    const tabA = await importClient()
    const tabB = await importClient()
    const received = []
    const unsubscribe = tabB.setAuthChangeHandler((type) => received.push(type))
    await tabA.login('citizen@example.invalid', 'synthetic-password')
    await new Promise((resolve) => setImmediate(resolve))
    await tabA.logout()
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(received, ['session-changed', 'signed-out'])
    assert.deepEqual(posted, [{ type: 'session-changed' }, { type: 'signed-out' }])
    unsubscribe()
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else delete globalThis.window
    if (previousChannel) Object.defineProperty(globalThis, 'BroadcastChannel', previousChannel)
    else delete globalThis.BroadcastChannel
  }
})

 test('temporary refresh server failure preserves the session and signals unavailable', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  let expired = 0
  let unavailable = 0

  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/api/private')) {
      return jsonResponse({ code: 'TOKEN_EXPIRED', message: 'Access token expired.' }, 401)
    }
    if (String(url).endsWith('/api/auth/refresh')) {
      return jsonResponse({ code: 'SERVER_ERROR', message: 'Temporarily unavailable.' }, 500)
    }
    throw new Error('Unexpected request')
  }

  try {
    const client = await importClient()
    client.setAccessToken('access-before-outage')
    client.setSessionExpiredHandler(() => { expired += 1 })
    client.setSessionUnavailableHandler(() => { unavailable += 1 })

    await assert.rejects(
      client.apiRequest('/api/private'),
      (error) => error.status === 500,
    )

    assert.equal(expired, 0, 'a temporary server failure must not expire the session')
    assert.equal(unavailable, 1, 'the store must be notified that session validation is unavailable')
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('network failure during refresh signals unavailable instead of session expiry', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  let expired = 0
  let unavailable = 0

  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/api/private')) {
      return jsonResponse({ code: 'TOKEN_EXPIRED', message: 'Access token expired.' }, 401)
    }
    if (String(url).endsWith('/api/auth/refresh')) {
      throw new TypeError('Network unavailable')
    }
    throw new Error('Unexpected request')
  }

  try {
    const client = await importClient()
    client.setAccessToken('access-before-outage')
    client.setSessionExpiredHandler(() => { expired += 1 })
    client.setSessionUnavailableHandler(() => { unavailable += 1 })

    await assert.rejects(
      client.apiRequest('/api/private'),
      (error) => error.status === 0 && error.kind === 'network',
    )

    assert.equal(expired, 0)
    assert.equal(unavailable, 1)
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('bootstrap distinguishes a temporary server failure from an expired session and can recover', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  let refreshCalls = 0

  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/api/auth/refresh')) {
      refreshCalls += 1

      if (refreshCalls === 1) {
        return jsonResponse({ code: 'SERVER_ERROR', message: 'Temporarily unavailable.' }, 500)
      }

      return jsonResponse({
        accessToken: 'recovered-access',
        user: { id: 'citizen-1', role: 'CITIZEN' },
      })
    }

    if (String(url).endsWith('/api/auth/me')) {
      return jsonResponse({ user: { id: 'citizen-1', role: 'CITIZEN' } })
    }

    throw new Error('Unexpected request')
  }

  try {
    const client = await importClient()

    await assert.rejects(
      client.bootstrapSession(),
      (error) => error.status === 500,
    )

    const user = await client.bootstrapSession()

    assert.deepEqual(user, { id: 'citizen-1', role: 'CITIZEN' })
    assert.equal(refreshCalls, 2)
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})

test('account change during API refresh expires the old local session', async () => {
  const originalFetch = globalThis.fetch
  const restoreNavigator = setNavigator({ locks: serialLocks() })
  let expired = 0
  let unavailable = 0

  globalThis.fetch = async (url) => {
    const path = String(url)

    if (path.endsWith('/api/auth/login')) {
      return jsonResponse({
        accessToken: 'citizen-access',
        user: { id: 'citizen-1', role: 'CITIZEN' },
      })
    }

    if (path.endsWith('/api/private')) {
      return jsonResponse({
        code: 'TOKEN_EXPIRED',
        message: 'Access token expired.',
      }, 401)
    }

    if (path.endsWith('/api/auth/refresh')) {
      return jsonResponse({
        accessToken: 'officer-access',
        user: { id: 'officer-1', role: 'OFFICER' },
      })
    }

    throw new Error(`Unexpected request: ${path}`)
  }

  try {
    const client = await importClient()

    client.setSessionExpiredHandler(() => { expired += 1 })
    client.setSessionUnavailableHandler(() => { unavailable += 1 })

    await client.login('citizen@example.invalid', 'synthetic-password')

    await assert.rejects(
      client.apiRequest('/api/private'),
      (error) => error.code === 'SESSION_CHANGED',
    )

    assert.equal(expired, 1, 'the old local session must be expired')
    assert.equal(unavailable, 0, 'an account change is not a temporary outage')
  } finally {
    globalThis.fetch = originalFetch
    restoreNavigator()
  }
})
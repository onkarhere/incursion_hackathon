import { randomBytes, randomUUID } from 'node:crypto'

process.env.JWT_SECRET ||= randomBytes(48).toString('base64url')
process.env.REFRESH_TOKEN_PEPPER ||= randomBytes(48).toString('base64url')

const { env } = await import('../config/env.js')
const { default: pg } = await import('pg')
const { default: express } = await import('express')
const { default: cors } = await import('cors')
const { runMigrations } = await import('./migrate.js')
const { hashPassword, verifyPassword } = await import('../auth/passwords.js')
const { createRefreshToken, hashRefreshToken, signAccessToken } = await import('../auth/tokens.js')
const { createAuthRouter } = await import('../routes/auth.routes.js')
const { authenticate } = await import('../middleware/authenticate.js')
const { requireGrievanceAccess, requireRoles } = await import('../middleware/authorize.js')

const { Pool } = pg
const schemaName = `loop_auth_test_${randomUUID().replaceAll('-', '')}`
const adminPool = new Pool(env.database)
const adminClient = await adminPool.connect()
let testPool
let server
let schemaCreated = false
let checks = 0

function assert(condition, message) {
  checks += 1
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

async function makeRequest(base, path, { method = 'GET', body, token, cookie, origin = env.frontendOrigin } = {}) {
  const headers = {}
  if (origin) headers.origin = origin
  if (token) headers.authorization = `Bearer ${token}`
  if (cookie) headers.cookie = cookie
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
  }
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = response.status === 204 ? null : await response.json()
  return { response, payload }
}

function cookiePair(response) {
  const value = response.headers.get('set-cookie')?.split(';', 1)[0]
  if (!value) throw new Error('Expected refresh cookie was not set.')
  return value
}

async function addUser(role, suffix, passwordHash) {
  const id = randomUUID()
  await testPool.query(
    'INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)',
    [id, `${suffix}-${id}@example.test`, passwordHash, role],
  )
  return id
}

async function addDemoUser(email, role, passwordHash, departmentCode = null) {
  const id = randomUUID()

  await testPool.query(
    'INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)',
    [id, email, passwordHash, role],
  )

  if (role === 'CITIZEN') {
    await testPool.query(
      'INSERT INTO citizens (user_id, full_name) VALUES ($1, $2)',
      [id, 'Demo Test Citizen'],
    )
  }

  if (role === 'OFFICER') {
    const department = await testPool.query(
      'SELECT id FROM departments WHERE code = $1',
      [departmentCode],
    )

    if (!department.rowCount) throw new Error(`Missing test department ${departmentCode}`)

    await testPool.query(
      'INSERT INTO officers (user_id, department_id, display_name) VALUES ($1, $2, $3)',
      [id, department.rows[0].id, `Demo ${departmentCode} Officer`],
    )
  }

  return id
}

async function createSession(userId, role) {
  const sessionId = randomUUID()
  const refreshToken = createRefreshToken()
  await testPool.query(
    'INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at) VALUES ($1, $2, $3, now() + interval \'7 days\')',
    [sessionId, userId, hashRefreshToken(refreshToken)],
  )
  return {
    sessionId,
    refreshToken,
    accessToken: signAccessToken({ userId, role, sessionId }),
  }
}

try {
  console.warn(`[auth:test] Using isolated temporary schema ${schemaName}; only this generated schema will be dropped.`)
  await adminClient.query(`CREATE SCHEMA "${schemaName}"`)
  schemaCreated = true
  await adminClient.query(`SET search_path TO "${schemaName}", public`)
  await runMigrations(adminClient)

  testPool = new Pool({ ...env.database, options: `-c search_path=${schemaName},public` })
  const password = randomBytes(24).toString('base64url')
  const passwordHash = await hashPassword(password)
  assert(passwordHash.startsWith('$2') && await verifyPassword(password, passwordHash), 'bcrypt password hash verifies the correct password')
  assert(!(await verifyPassword(randomBytes(24).toString('base64url'), passwordHash)), 'bcrypt password hash rejects an incorrect password')
  const citizenId = await addUser('CITIZEN', 'citizen', passwordHash)
  const otherCitizenId = await addUser('CITIZEN', 'other-citizen', await hashPassword(randomBytes(24).toString('base64url')))
  const officerId = await addUser('OFFICER', 'officer', await hashPassword(randomBytes(24).toString('base64url')))
  const otherOfficerId = await addUser('OFFICER', 'other-officer', await hashPassword(randomBytes(24).toString('base64url')))
  const assignerId = await addUser('ASSIGNER', 'assigner', await hashPassword(randomBytes(24).toString('base64url')))
  const oversightId = await addUser('OVERSIGHT', 'oversight', await hashPassword(randomBytes(24).toString('base64url')))

  await testPool.query('INSERT INTO citizens (user_id, full_name) VALUES ($1, $2), ($3, $4)', [citizenId, 'Test Citizen', otherCitizenId, 'Other Test Citizen'])
  const dept1 = randomUUID()
  const dept2 = randomUUID()
  await testPool.query('INSERT INTO departments (id, code, name) VALUES ($1, $2, $3), ($4, $5, $6)', [dept1, 'AUT1', 'Auth Department One', dept2, 'AUT2', 'Auth Department Two'])
    const demoDepartments = [
    ['PMC', 'Pune Municipal Corporation'],
    ['MSEDCL', 'Electricity'],
    ['WSB', 'Water Supply Board'],
    ['SWD', 'Solid Waste Department'],
    ['TP', 'Traffic Police'],
    ['GA', 'General Administration'],
  ]

  for (const [code, name] of demoDepartments) {
    await testPool.query(
      'INSERT INTO departments (id, code, name) VALUES ($1, $2, $3)',
      [randomUUID(), code, name],
    )
  }

  const demoPasswordHash = await hashPassword(randomBytes(24).toString('base64url'))

  const demoAccounts = [
    ['citizen.demo@the-loop.invalid', 'CITIZEN'],
    ['officer.demo@the-loop.invalid', 'OFFICER', 'PMC'],
    ['officer.msedcl.demo@the-loop.invalid', 'OFFICER', 'MSEDCL'],
    ['officer.water.demo@the-loop.invalid', 'OFFICER', 'WSB'],
    ['officer.garbage.demo@the-loop.invalid', 'OFFICER', 'SWD'],
    ['officer.traffic.demo@the-loop.invalid', 'OFFICER', 'TP'],
    ['officer.admin.demo@the-loop.invalid', 'OFFICER', 'GA'],
    ['assigner.demo@the-loop.invalid', 'ASSIGNER'],
    ['oversight.demo@the-loop.invalid', 'OVERSIGHT'],
  ]

  for (const [email, role, departmentCode] of demoAccounts) {
    await addDemoUser(email, role, demoPasswordHash, departmentCode)
  }
  await testPool.query('INSERT INTO officers (user_id, department_id, display_name) VALUES ($1, $2, $3), ($4, $5, $6)', [officerId, dept1, 'Test Officer', otherOfficerId, dept2, 'Other Test Officer'])
  const slaRuleId = randomUUID()
  const otherSlaRuleId = randomUUID()
  await testPool.query("INSERT INTO sla_rules (id, name, category, department_id, resolution_hours, followup_hours) VALUES ($1, 'Auth test roads rule', 'roads', $2, 168, 48), ($3, 'Auth test electricity rule', 'electricity', $4, 48, 48)", [slaRuleId, dept1, otherSlaRuleId, dept2])

  const assigned = async (ownerId, currentOfficerId, departmentId, ruleId, category, duration, trackingId) => {
    const grievanceId = randomUUID()
    const assignmentId = randomUUID()
    await testPool.query(
      `INSERT INTO grievances (id, tracking_id, citizen_id, category, title, description, sla_rule_id, target_department_id)
       VALUES ($1, $2, $3, $4, 'Auth test grievance', 'Synthetic grievance for authorization tests.', $5, $6)`,
      [grievanceId, trackingId, ownerId, category, ruleId, departmentId],
    )
    const assignedAt = new Date()
    await testPool.query(
      'INSERT INTO assignments (id, grievance_id, department_id, officer_id, assigned_by, assigned_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [assignmentId, grievanceId, departmentId, currentOfficerId, assignerId, assignedAt],
    )
    await testPool.query(
      `UPDATE grievances SET status = 'ASSIGNED', department_id = $2, current_officer_id = $3,
       current_assignment_id = $4, sla_rule_id = $5, sla_started_at = $6::timestamptz,
       sla_deadline_at = $6::timestamptz + make_interval(hours => $7),
       sla_duration_hours = $7, version = version + 1 WHERE id = $1`,
      [grievanceId, departmentId, currentOfficerId, assignmentId, ruleId, assignedAt, duration],
    )
    return grievanceId
  }
  const ownedGrievanceId = await assigned(citizenId, officerId, dept1, slaRuleId, 'roads', 168, 'GR-2099-20001')
  const otherGrievanceId = await assigned(otherCitizenId, otherOfficerId, dept2, otherSlaRuleId, 'electricity', 48, 'GR-2099-20002')

  const app = express()
  app.use(express.json({ limit: '1mb' }))
  app.use((req, res, next) => { req.requestId = randomUUID(); next() })
  app.use(cors((req, callback) => callback(null, { origin: env.frontendOrigin, credentials: req.path.startsWith('/api/auth/') })))
  app.use('/api/auth', createAuthRouter(testPool))
  app.use('/test-demo-auth', createAuthRouter(testPool, { publicDemoEnabled: true }))
  app.get('/test/role/:role', authenticate(testPool), (req, res, next) => requireRoles(req.params.role)(req, res, next), (req, res) => res.json({ data: { role: req.auth.user.role } }))
  app.get('/test/grievance/:id', authenticate(testPool), requireGrievanceAccess(testPool, { param: 'id' }), (req, res) => res.json({ data: { allowed: true } }))
  app.get('/test/assigner/:id', authenticate(testPool), requireGrievanceAccess(testPool, { param: 'id', allowAssigner: true }), (req, res) => res.json({ data: { allowed: true } }))
  app.get('/test/oversight/:id', authenticate(testPool), requireGrievanceAccess(testPool, { param: 'id', allowOversight: true }), (req, res) => res.json({ data: { allowed: true } }))
  app.post('/test/oversight/:id', authenticate(testPool), requireGrievanceAccess(testPool, { param: 'id', allowOversight: true, mutation: true }), (req, res) => res.json({ data: { allowed: true } }))
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const disabledDemo = await makeRequest(base, '/api/auth/demo', {
    method: 'POST',
    body: { demoKey: 'CITIZEN' },
  })
  assert(disabledDemo.response.status === 404, 'public demo endpoint is disabled by default')

  const blockedDemoOrigin = await makeRequest(base, '/test-demo-auth/demo', {
    method: 'POST',
    body: { demoKey: 'CITIZEN' },
    origin: 'https://not-the-frontend.invalid',
  })
  assert(blockedDemoOrigin.response.status === 403, 'public demo endpoint rejects cross-site origins')

  const malformedDemo = await makeRequest(base, '/test-demo-auth/demo', {
    method: 'POST',
    body: { demoKey: 'CITIZEN', role: 'OVERSIGHT' },
  })
  assert(malformedDemo.response.status === 400, 'public demo endpoint rejects extra account-selection fields')

  const unknownDemo = await makeRequest(base, '/test-demo-auth/demo', {
    method: 'POST',
    body: { demoKey: 'ROOT' },
  })
  assert(unknownDemo.response.status === 401, 'public demo endpoint rejects unknown account keys')

  const expectedDemoAccounts = [
    ['CITIZEN', 'CITIZEN', null],
    ['OFFICER_PMC', 'OFFICER', 'PMC'],
    ['OFFICER_MSEDCL', 'OFFICER', 'MSEDCL'],
    ['OFFICER_WATER', 'OFFICER', 'WSB'],
    ['OFFICER_GARBAGE', 'OFFICER', 'SWD'],
    ['OFFICER_TRAFFIC', 'OFFICER', 'TP'],
    ['OFFICER_ADMIN', 'OFFICER', 'GA'],
    ['ASSIGNER', 'ASSIGNER', null],
    ['OVERSIGHT', 'OVERSIGHT', null],
  ]

  for (const [demoKey, expectedRole, expectedDepartment] of expectedDemoAccounts) {
    const demoLogin = await makeRequest(base, '/test-demo-auth/demo', {
      method: 'POST',
      body: { demoKey },
    })

    assert(
      demoLogin.response.status === 200
        && demoLogin.payload.data.user.role === expectedRole
        && Boolean(demoLogin.payload.data.accessToken),
      `${demoKey} creates the expected authenticated role`,
    )

    assert(
      Boolean(demoLogin.response.headers.get('set-cookie')?.includes('HttpOnly')),
      `${demoKey} receives an HttpOnly refresh cookie`,
    )

    if (expectedDepartment) {
      const department = await testPool.query(
        `SELECT d.code
         FROM officers o
         JOIN departments d ON d.id = o.department_id
         WHERE o.user_id = $1`,
        [demoLogin.payload.data.user.id],
      )

      assert(
        department.rows[0]?.code === expectedDepartment,
        `${demoKey} resolves to its correct department`,
      )
    }

    const demoMe = await makeRequest(base, '/test-demo-auth/me', {
      token: demoLogin.payload.data.accessToken,
    })

    assert(
      demoMe.response.status === 200
        && demoMe.payload.data.user.role === expectedRole,
      `${demoKey} receives a working authenticated session`,
    )
  }

  const firstDemo = await makeRequest(base, '/test-demo-auth/demo', {
    method: 'POST',
    body: { demoKey: 'CITIZEN' },
  })

  const firstDemoCookie = cookiePair(firstDemo.response)
  const firstDemoAccessToken = firstDemo.payload.data.accessToken

  const switchedDemo = await makeRequest(base, '/test-demo-auth/demo', {
    method: 'POST',
    body: { demoKey: 'OVERSIGHT' },
    cookie: firstDemoCookie,
  })

  assert(
    switchedDemo.response.status === 200
      && switchedDemo.payload.data.user.role === 'OVERSIGHT',
    'demo user can switch to another role',
  )

  const oldDemoSession = await makeRequest(base, '/test-demo-auth/me', {
    token: firstDemoAccessToken,
  })

  assert(
    oldDemoSession.response.status === 401,
    'switching demo roles revokes the previous session',
  )
  const invalidBody = await makeRequest(base, '/api/auth/login', { method: 'POST', body: { email: 'bad', password: 'x' } })
  assert(invalidBody.response.status === 400, 'login validates malformed request bodies')

  const wrongPassword = await makeRequest(base, '/api/auth/login', { method: 'POST', body: { email: `citizen-${citizenId}@example.test`, password: randomBytes(24).toString('base64url') } })
  assert(wrongPassword.response.status === 401, 'wrong password is rejected')
  const unknownUser = await makeRequest(base, '/api/auth/login', { method: 'POST', body: { email: 'unknown@example.test', password: randomBytes(24).toString('base64url') } })
  assert(unknownUser.response.status === 401 && unknownUser.payload.error.message === wrongPassword.payload.error.message, 'unknown and invalid accounts receive the same safe error')

  const loggedIn = await makeRequest(base, '/api/auth/login', { method: 'POST', body: { email: `citizen-${citizenId}@example.test`, password } })
  assert(loggedIn.response.status === 200, 'valid seeded account can log in')
  assert(loggedIn.response.headers.get('access-control-allow-credentials') === 'true', 'auth CORS response enables credentials for the configured frontend')
  assert(!JSON.stringify(loggedIn.payload).includes('password_hash'), 'login never returns password hash')
  const oldCookie = cookiePair(loggedIn.response)
  const oldRefreshToken = oldCookie.slice('loop_refresh='.length)
  const cookieHeader = loggedIn.response.headers.get('set-cookie')
  assert(cookieHeader.includes('HttpOnly') && cookieHeader.includes('SameSite=Strict') && cookieHeader.includes('Path=/api/auth'), 'refresh cookie is HttpOnly, strict same-site and path-scoped')
  assert(!cookieHeader.includes('Secure') || env.nodeEnv === 'production', 'refresh cookie Secure flag follows production environment')
  const accessToken = loggedIn.payload.data.accessToken

  const me = await makeRequest(base, '/api/auth/me', { token: accessToken })
  assert(me.response.status === 200 && me.payload.data.user.role === 'CITIZEN', 'authenticated current-user endpoint returns safe user and live role')
  assert(!JSON.stringify(me.payload).includes('password_hash'), 'current-user response omits password hash')
  const noAuth = await makeRequest(base, '/api/auth/me')
  assert(noAuth.response.status === 401, 'unauthenticated current-user request is rejected')
  const expiredToken = signAccessToken({ userId: citizenId, role: 'CITIZEN', sessionId: loggedIn.payload.data.user.id }, { expiresIn: -1 })
  const expired = await makeRequest(base, '/api/auth/me', { token: expiredToken })
  assert(expired.response.status === 401, 'expired JWT is rejected')
  const malformedToken = await makeRequest(base, '/api/auth/me', { token: 'not.a.valid.jwt' })
  assert(malformedToken.response.status === 401, 'malformed or invalid JWT is rejected')

  const blockedOrigin = await makeRequest(base, '/api/auth/refresh', { method: 'POST', cookie: oldCookie, origin: 'https://not-the-frontend.invalid' })
  assert(blockedOrigin.response.status === 403, 'refresh rejects cross-site origin')
  const refreshed = await makeRequest(base, '/api/auth/refresh', { method: 'POST', cookie: oldCookie })
  assert(refreshed.response.status === 200 && refreshed.payload.data.accessToken, 'refresh returns a new short-lived access token')
  const newCookie = cookiePair(refreshed.response)
  assert(newCookie !== oldCookie, 'refresh rotates the opaque refresh cookie')
  const tokenHistory = await testPool.query('SELECT count(*)::int AS count FROM auth_refresh_token_history')
  assert(tokenHistory.rows[0].count === 1, 'rotated refresh-token hash is retained for reuse detection')
  const replayed = await makeRequest(base, '/api/auth/refresh', { method: 'POST', cookie: oldCookie })
  assert(replayed.response.status === 401, 'reuse of rotated refresh token is rejected')
  const revokedAccess = await makeRequest(base, '/api/auth/me', { token: refreshed.payload.data.accessToken })
  assert(revokedAccess.response.status === 401, 'refresh-token reuse revokes the related session and its access tokens')

  const concurrentSession = await createSession(oversightId, 'OVERSIGHT')
  const concurrentCookie = `loop_refresh=${concurrentSession.refreshToken}`
  const concurrentRefreshes = await Promise.all([
    makeRequest(base, '/api/auth/refresh', { method: 'POST', cookie: concurrentCookie }),
    makeRequest(base, '/api/auth/refresh', { method: 'POST', cookie: concurrentCookie }),
  ])
  const concurrentStatuses = concurrentRefreshes.map(({ response }) => response.status).sort()
  assert(concurrentStatuses[0] === 200 && concurrentStatuses[1] === 401, 'simultaneous refresh requests cannot both rotate the same token')
  const winner = concurrentRefreshes.find(({ response }) => response.status === 200)
  assert((await makeRequest(base, '/api/auth/me', { token: winner.payload.data.accessToken })).response.status === 401, 'detected concurrent refresh reuse revokes the session')

  const logoutSession = await createSession(citizenId, 'CITIZEN')
  const logoutCookie = `loop_refresh=${logoutSession.refreshToken}`
  const logout = await makeRequest(base, '/api/auth/logout', { method: 'POST', cookie: logoutCookie })
  assert(logout.response.status === 200 && logout.payload.data.loggedOut, 'logout revokes the cookie session')
  assert(logout.response.headers.get('set-cookie').toLowerCase().includes('expires=thu, 01 jan 1970'), 'logout clears the refresh cookie')
  const logoutAccess = await makeRequest(base, '/api/auth/me', { token: logoutSession.accessToken })
  assert(logoutAccess.response.status === 401, 'logout immediately rejects access token for revoked session')

  const fifthAttempt = await makeRequest(base, '/api/auth/login', { method: 'POST', body: { email: 'another@example.test', password: randomBytes(24).toString('base64url') } })
  assert(fifthAttempt.response.status === 401, 'login limiter allows attempts up to its configured threshold')
  const overLimit = await makeRequest(base, '/api/auth/login', { method: 'POST', body: { email: 'another@example.test', password: randomBytes(24).toString('base64url') } })
  assert(overLimit.response.status === 429, 'login rate limit rejects repeated attempts')

  const citizenSession = await createSession(citizenId, 'CITIZEN')
  const officerSession = await createSession(officerId, 'OFFICER')
  const otherOfficerSession = await createSession(otherOfficerId, 'OFFICER')
  const assignerSession = await createSession(assignerId, 'ASSIGNER')
  const oversightSession = await createSession(oversightId, 'OVERSIGHT')
  assert((await makeRequest(base, '/test/role/CITIZEN', { token: citizenSession.accessToken })).response.status === 200, 'role middleware allows citizen role')
  assert((await makeRequest(base, '/test/role/OFFICER', { token: citizenSession.accessToken })).response.status === 403, 'role middleware denies citizen access to officer-only action')
  assert((await makeRequest(base, '/test/role/ASSIGNER', { token: officerSession.accessToken })).response.status === 403, 'officer cannot use assigner permission')
  assert((await makeRequest(base, '/test/role/OVERSIGHT', { token: oversightSession.accessToken })).response.status === 200, 'oversight role is explicitly recognized')
  assert((await makeRequest(base, `/test/grievance/${ownedGrievanceId}`, { token: citizenSession.accessToken })).response.status === 200, 'citizen can access own grievance')
  assert((await makeRequest(base, `/test/grievance/${otherGrievanceId}`, { token: citizenSession.accessToken })).response.status === 404, 'citizen cannot access another citizen grievance')
  assert((await makeRequest(base, `/test/grievance/${ownedGrievanceId}`, { token: officerSession.accessToken })).response.status === 200, 'officer can access currently assigned grievance')
  assert((await makeRequest(base, `/test/grievance/${ownedGrievanceId}`, { token: otherOfficerSession.accessToken })).response.status === 404, 'officer cannot access grievance outside current assignment')
  assert((await makeRequest(base, `/test/assigner/${ownedGrievanceId}`, { token: assignerSession.accessToken })).response.status === 200, 'assigner receives only explicitly enabled assignment scope')
  assert((await makeRequest(base, `/test/grievance/${ownedGrievanceId}`, { token: oversightSession.accessToken })).response.status === 404, 'oversight does not receive default case access')
  assert((await makeRequest(base, `/test/oversight/${ownedGrievanceId}`, { token: oversightSession.accessToken })).response.status === 200, 'oversight can access a route that explicitly grants read scope')
  assert((await makeRequest(base, `/test/oversight/${ownedGrievanceId}`, { method: 'POST', token: oversightSession.accessToken })).response.status === 404, 'oversight cannot access case mutation scope')

  console.info(`[auth:test] Passed ${checks} authentication and RBAC assertions in an isolated schema.`)
} catch (error) {
  console.error(`[auth:test] Failed: ${error.message}`)
  process.exitCode = 1
} finally {
  if (server) await new Promise((resolve) => server.close(resolve))
  if (testPool) await testPool.end()
  if (schemaCreated) {
    await adminClient.query(`DROP SCHEMA "${schemaName}" CASCADE`)
    console.info('[auth:test] Isolated temporary schema removed.')
  }
  adminClient.release()
  await adminPool.end()
}

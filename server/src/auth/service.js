import { randomUUID, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { pool } from '../config/database.js'
import { createRefreshToken, hashRefreshToken, signAccessToken, ACCESS_TOKEN_SECONDS, REFRESH_TOKEN_MILLISECONDS } from './tokens.js'

const dummyHash = bcrypt.hash(randomBytes(32).toString('hex'), 12)

const PUBLIC_DEMO_ACCOUNTS = Object.freeze({
  CITIZEN: {
    email: 'citizen.demo@the-loop.invalid',
    role: 'CITIZEN',
  },
  OFFICER_PMC: {
    email: 'officer.demo@the-loop.invalid',
    role: 'OFFICER',
    departmentCode: 'PMC',
  },
  OFFICER_MSEDCL: {
    email: 'officer.msedcl.demo@the-loop.invalid',
    role: 'OFFICER',
    departmentCode: 'MSEDCL',
  },
  OFFICER_WATER: {
    email: 'officer.water.demo@the-loop.invalid',
    role: 'OFFICER',
    departmentCode: 'WSB',
  },
  OFFICER_GARBAGE: {
    email: 'officer.garbage.demo@the-loop.invalid',
    role: 'OFFICER',
    departmentCode: 'SWD',
  },
  OFFICER_TRAFFIC: {
    email: 'officer.traffic.demo@the-loop.invalid',
    role: 'OFFICER',
    departmentCode: 'TP',
  },
  OFFICER_ADMIN: {
    email: 'officer.admin.demo@the-loop.invalid',
    role: 'OFFICER',
    departmentCode: 'GA',
  },
  ASSIGNER: {
    email: 'assigner.demo@the-loop.invalid',
    role: 'ASSIGNER',
  },
  OVERSIGHT: {
    email: 'oversight.demo@the-loop.invalid',
    role: 'OVERSIGHT',
  },
})

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    displayName: row.full_name || row.officer_name || row.email,
    departmentId: row.department_id || null,
  }
}

async function findLoginUser(db, email) {
  const result = await db.query(
    `SELECT u.id, u.email, u.password_hash, u.role, u.is_active,
       c.full_name, o.display_name AS officer_name, o.department_id
     FROM users u
     LEFT JOIN citizens c ON c.user_id = u.id
     LEFT JOIN officers o ON o.user_id = u.id
     WHERE u.email = $1`,
    [email],
  )
  return result.rows[0] || null
}

function sessionBundle(row, refreshToken) {
  return {
    user: publicUser(row),
    accessToken: signAccessToken({ userId: row.id, role: row.role, sessionId: row.session_id }),
    expiresIn: ACCESS_TOKEN_SECONDS,
    refreshToken,
  }
}

export async function login({ email, password }, db = pool) {
  const row = await findLoginUser(db, email)
  const fallbackHash = await dummyHash
  const passwordOk = await bcrypt.compare(password, row?.password_hash || fallbackHash)
  if (!row || !row.is_active || !passwordOk) return null

  const sessionId = randomUUID()
  const refreshToken = createRefreshToken()
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_MILLISECONDS)
  await db.query(
    `INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, row.id, hashRefreshToken(refreshToken), expiresAt],
  )

  return sessionBundle({ ...row, session_id: sessionId }, refreshToken)
}

export async function createDemoSession(demoKey, db = pool) {
  const account = Object.hasOwn(PUBLIC_DEMO_ACCOUNTS, demoKey)
  ? PUBLIC_DEMO_ACCOUNTS[demoKey]
  : null

  if (!account) return null

  const result = await db.query(
    `SELECT u.id, u.email, u.password_hash, u.role, u.is_active,
       c.full_name, o.display_name AS officer_name,
       o.department_id, d.code AS department_code
     FROM users u
     LEFT JOIN citizens c ON c.user_id = u.id
     LEFT JOIN officers o ON o.user_id = u.id
     LEFT JOIN departments d ON d.id = o.department_id
     WHERE u.email = $1`,
    [account.email],
  )

  const row = result.rows[0]

  if (!row || !row.is_active || row.role !== account.role) return null

  if (account.departmentCode && row.department_code !== account.departmentCode) {
    return null
  }

  if (!account.departmentCode && row.role === 'OFFICER') return null

  const sessionId = randomUUID()
  const refreshToken = createRefreshToken()
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_MILLISECONDS)

  await db.query(
    `INSERT INTO auth_sessions (id, user_id, refresh_token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, row.id, hashRefreshToken(refreshToken), expiresAt],
  )

  return sessionBundle({ ...row, session_id: sessionId }, refreshToken)
}

export async function rotateRefreshToken(refreshToken, db = pool) {
  const tokenHash = hashRefreshToken(refreshToken)
  const client = await db.connect()
  let result = null

  try {
    await client.query('BEGIN')
    const current = await client.query(
      `SELECT s.id AS session_id, s.user_id AS id, s.refresh_token_hash, s.expires_at, s.revoked_at,
         u.email, u.role, u.is_active, c.full_name, o.display_name AS officer_name, o.department_id
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN citizens c ON c.user_id = u.id
       LEFT JOIN officers o ON o.user_id = u.id
       WHERE s.refresh_token_hash = $1
       FOR UPDATE OF s`,
      [tokenHash],
    )
    const session = current.rows[0]

    if (session) {
      if (session.revoked_at || new Date(session.expires_at).getTime() <= Date.now() || !session.is_active) {
        await client.query('UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1', [session.session_id])
        await client.query('COMMIT')
        return null
      }

      const nextToken = createRefreshToken()
      const nextHash = hashRefreshToken(nextToken)
      await client.query(
        'INSERT INTO auth_refresh_token_history (token_hash, session_id, consumed_at) VALUES ($1, $2, now())',
        [tokenHash, session.session_id],
      )
      await client.query(
        `UPDATE auth_sessions SET refresh_token_hash = $2, expires_at = $3
         WHERE id = $1`,
        [session.session_id, nextHash, new Date(Date.now() + REFRESH_TOKEN_MILLISECONDS)],
      )
      await client.query('COMMIT')
      result = sessionBundle(session, nextToken)
      return result
    }

    const reused = await client.query(
      'SELECT session_id FROM auth_refresh_token_history WHERE token_hash = $1',
      [tokenHash],
    )
    if (reused.rowCount) {
      await client.query(
        'UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1',
        [reused.rows[0].session_id],
      )
    }
    await client.query('COMMIT')
    return null
  } catch (error) {
    try { await client.query('ROLLBACK') } catch {}
    throw error
  } finally {
    client.release()
  }
}

export async function revokeRefreshSession(refreshToken, db = pool) {
  const tokenHash = hashRefreshToken(refreshToken)
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const current = await client.query(
      'SELECT id FROM auth_sessions WHERE refresh_token_hash = $1 FOR UPDATE',
      [tokenHash],
    )
    let sessionId = current.rows[0]?.id
    if (!sessionId) {
      const consumed = await client.query(
        'SELECT session_id FROM auth_refresh_token_history WHERE token_hash = $1',
        [tokenHash],
      )
      sessionId = consumed.rows[0]?.session_id
    }
    if (sessionId) {
      await client.query('UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1', [sessionId])
    }
    await client.query('COMMIT')
  } catch (error) {
    try { await client.query('ROLLBACK') } catch {}
    throw error
  } finally {
    client.release()
  }
}

export async function findAuthenticatedSession(sessionId, userId, db = pool) {
  const result = await db.query(
    `SELECT u.id, u.email, u.role, u.is_active, s.id AS session_id, s.expires_at, s.revoked_at,
       c.full_name, o.display_name AS officer_name, o.department_id
     FROM auth_sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN citizens c ON c.user_id = u.id
     LEFT JOIN officers o ON o.user_id = u.id
     WHERE s.id = $1 AND s.user_id = $2`,
    [sessionId, userId],
  )
  const row = result.rows[0]
  if (!row || !row.is_active || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) return null
  return publicUser(row)
}

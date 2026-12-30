import { Router } from 'express'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import { env } from '../config/env.js'
import { pool } from '../config/database.js'
import { authenticate } from '../middleware/authenticate.js'
import { createDemoSession, login, revokeRefreshSession, rotateRefreshToken } from '../auth/service.js'
import { sendAuthError, sendAuthSuccess } from '../auth/responses.js'

const REFRESH_COOKIE = 'loop_refresh'
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  }
}

function clearCookie(res) {
  const { maxAge, ...options } = cookieOptions()
  res.clearCookie(REFRESH_COOKIE, options)
}

function validObjectBody(body, expectedKeys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  return Object.keys(body).every((key) => expectedKeys.includes(key))
}

function validRefreshCookie(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(value)
}

function requireFrontendOrigin(req, res, next) {
  if (req.get('origin') !== env.frontendOrigin) {
    return sendAuthError(res, 403, 'ORIGIN_NOT_ALLOWED', 'This request origin is not allowed.', req.requestId)
  }
  return next()
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

export function createAuthRouter(db = pool, options = {}) {
  const publicDemoEnabled = options.publicDemoEnabled ?? env.publicDemoEnabled
  const router = Router()
  router.use(cookieParser())
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => sendAuthError(res, 429, 'RATE_LIMITED', 'Too many login attempts. Try again later.', req.requestId),
  })

  const demoLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => sendAuthError(
      res,
      429,
      'RATE_LIMITED',
      'Too many demo access requests. Try again later.',
      req.requestId,
    ),
  })

  router.post('/demo', requireFrontendOrigin, demoLimiter, asyncRoute(async (req, res) => {
    if (!publicDemoEnabled) {
      return sendAuthError(res, 404, 'NOT_FOUND', 'This endpoint is not available.', req.requestId)
    }

    if (
      !validObjectBody(req.body, ['demoKey'])
      || Object.keys(req.body).length !== 1
      || typeof req.body.demoKey !== 'string'
      || req.body.demoKey.length > 40
    ) {
      return sendAuthError(res, 400, 'VALIDATION_ERROR', 'Provide a valid demo account key.', req.requestId)
    }

    const result = await createDemoSession(req.body.demoKey, db)

    if (!result) {
      return sendAuthError(res, 401, 'INVALID_DEMO_ACCOUNT', 'This demo account is unavailable.', req.requestId)
    }

    const previousToken = req.cookies?.[REFRESH_COOKIE]
    if (validRefreshCookie(previousToken)) {
      await revokeRefreshSession(previousToken, db)
    }

    res.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions())
    const { refreshToken, ...data } = result
    return sendAuthSuccess(res, data)
  }))

  router.post('/login', loginLimiter, asyncRoute(async (req, res) => {
    if (!validObjectBody(req.body, ['email', 'password'])
      || typeof req.body.email !== 'string'
      || req.body.email.trim().length > 254
      || !EMAIL_PATTERN.test(req.body.email.trim())
      || typeof req.body.password !== 'string'
      || Buffer.byteLength(req.body.password, 'utf8') < 1
      || Buffer.byteLength(req.body.password, 'utf8') > 72) {
      return sendAuthError(res, 400, 'VALIDATION_ERROR', 'Provide a valid email and password.', req.requestId)
    }

    const result = await login({ email: req.body.email.trim().toLowerCase(), password: req.body.password }, db)
    if (!result) return sendAuthError(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.', req.requestId)
    res.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions())
    const { refreshToken, ...data } = result
    return sendAuthSuccess(res, data)
  }))

  router.post('/refresh', requireFrontendOrigin, asyncRoute(async (req, res) => {
    if (!validObjectBody(req.body ?? {}, [])) {
      return sendAuthError(res, 400, 'VALIDATION_ERROR', 'The refresh request must not include a body.', req.requestId)
    }
    const oldToken = req.cookies?.[REFRESH_COOKIE]
    if (!validRefreshCookie(oldToken)) {
      clearCookie(res)
      return sendAuthError(res, 401, 'INVALID_SESSION', 'The refresh session is invalid or expired.', req.requestId)
    }

    const result = await rotateRefreshToken(oldToken, db)
    if (!result) {
      clearCookie(res)
      return sendAuthError(res, 401, 'INVALID_SESSION', 'The refresh session is invalid or expired.', req.requestId)
    }
    res.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions())
    const { refreshToken, ...data } = result
    return sendAuthSuccess(res, data)
  }))

  router.post('/logout', requireFrontendOrigin, asyncRoute(async (req, res) => {
    if (!validObjectBody(req.body ?? {}, [])) {
      return sendAuthError(res, 400, 'VALIDATION_ERROR', 'The logout request must not include a body.', req.requestId)
    }
    const token = req.cookies?.[REFRESH_COOKIE]
    if (validRefreshCookie(token)) await revokeRefreshSession(token, db)
    clearCookie(res)
    return sendAuthSuccess(res, { loggedOut: true })
  }))

  router.get('/me', authenticate(db), (req, res) => sendAuthSuccess(res, { user: req.auth.user }))
  return router
}

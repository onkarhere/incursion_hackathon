import { Router } from 'express'
import { pool } from '../config/database.js'
import { sendAuthError, sendAuthSuccess } from '../auth/responses.js'
import { authenticate } from '../middleware/authenticate.js'
import { requireGrievanceAccess, requireRoles } from '../middleware/authorize.js'
import { ServiceError, fileGrievance, grievanceDetails, listMine } from '../services/grievance.service.js'
import { assignGrievance } from '../services/assignment.service.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const STATUSES = new Set(['FILED','ASSIGNED','IN_PROGRESS','AWAITING_CITIZEN_VERIFICATION','DISPUTED','VERIFIED_RESOLVED'])
const CATEGORIES = new Set(['roads','water','electricity','garbage','traffic','posters','other'])
const asyncRoute = (fn) => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next)
const error = (res, req, status, code, message) => sendAuthError(res,status,code,message,req.requestId)

function validFiling(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((k) => !['category','title','description','location'].includes(k))) return false
  if (!CATEGORIES.has(body.category) || typeof body.title !== 'string' || body.title.trim().length < 1 || body.title.trim().length > 200
    || typeof body.description !== 'string' || body.description.trim().length < 10 || body.description.trim().length > 5000) return false
  const loc = body.location
  if (!loc || typeof loc !== 'object' || Array.isArray(loc) || Object.keys(loc).some((k) => !['address','landmark','city','latitude','longitude'].includes(k))) return false
  for (const k of ['address','landmark','city']) if (loc[k] !== undefined && (typeof loc[k] !== 'string' || loc[k].trim().length > (k === 'address' ? 500 : 200))) return false
  const lat = loc.latitude, lon = loc.longitude
  if ((lat === undefined) !== (lon === undefined)) return false
  if (lat !== undefined && (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180)) return false
  return Boolean((loc.address?.trim().length >= 5) || (lat !== undefined))
}

export function createGrievanceRouter(db = pool) {
  const router = Router()
  router.use(authenticate(db))
  router.post('/', requireRoles('CITIZEN'), asyncRoute(async (req,res) => {
    if (!validFiling(req.body)) return error(res,req,400,'VALIDATION_ERROR','Provide a valid category, title, description and location.')
    try {
      const data = await fileGrievance(req.auth.user.id, { ...req.body, title: req.body.title.trim(), description: req.body.description.trim() }, db, req.requestId)
      return sendAuthSuccess(res,data,201)
    } catch (e) {
      if (e instanceof ServiceError) return error(res,req,e.status,e.code,e.message)
      throw e
    }
  }))
  router.get('/mine', requireRoles('CITIZEN'), asyncRoute(async (req,res) => {
    const limit = req.query.limit === undefined ? 25 : Number(req.query.limit)
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset)
    const status = req.query.status
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10000 || (status && !STATUSES.has(status))) {
      return error(res,req,400,'VALIDATION_ERROR','Pagination or status filter is invalid.')
    }
    return sendAuthSuccess(res,await listMine(req.auth.user.id,{limit,offset,status},db))
  }))
  router.get('/:grievanceId', requireGrievanceAccess(db,{param:'grievanceId',allowAssigner:true}), asyncRoute(async (req,res) => {
    const data = await grievanceDetails(req.params.grievanceId,db)
    if (!data) return error(res,req,404,'NOT_FOUND','The requested grievance was not found.')
    if (req.auth.user.role === 'CITIZEN') {
      data.assignments = data.assignments.map(({ department, assigned_at, ended_at }) => ({ department, assignedAt: assigned_at, endedAt: ended_at }))
    }
    return sendAuthSuccess(res,data)
  }))
  return router
}

export function createAssignmentRouter(db = pool) {
  const router = Router()
  router.use(authenticate(db), requireRoles('ASSIGNER'))
  router.get('/unassigned', asyncRoute(async (_req,res) => {
    const result = await db.query(`SELECT g.id,g.tracking_id,g.category,g.title,g.created_at,g.version,d.id AS department_id,d.name AS department
      FROM grievances g JOIN departments d ON d.id=g.target_department_id WHERE g.status='FILED' ORDER BY g.created_at LIMIT 100`)
    return sendAuthSuccess(res,{items:result.rows})
  }))
  router.get('/officers', asyncRoute(async (req,res) => {
    const departmentId = req.query.departmentId
    if (typeof departmentId !== 'string' || !UUID.test(departmentId)) return error(res,req,400,'VALIDATION_ERROR','A valid departmentId is required.')
    const result = await db.query(`SELECT o.user_id AS id,o.display_name,o.department_id,d.name AS department
      FROM officers o JOIN users u ON u.id=o.user_id JOIN departments d ON d.id=o.department_id
      WHERE o.department_id=$1 AND o.is_active AND u.is_active AND u.role='OFFICER' ORDER BY o.display_name`,[departmentId])
    return sendAuthSuccess(res,{items:result.rows})
  }))
  router.post('/:grievanceId/assign', asyncRoute(async (req,res) => {
    if (!UUID.test(req.params.grievanceId) || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)
      || Object.keys(req.body).some((k)=>!['officerId','departmentId','expectedVersion','handoffReason'].includes(k))
      || !UUID.test(req.body.officerId ?? '') || !UUID.test(req.body.departmentId ?? '')
      || !Number.isInteger(req.body.expectedVersion) || req.body.expectedVersion < 1
      || (req.body.handoffReason !== undefined && (typeof req.body.handoffReason !== 'string' || req.body.handoffReason.trim().length > 1000))) {
      return error(res,req,400,'VALIDATION_ERROR','Provide a valid officer, department and expectedVersion.')
    }
    try {
      const data = await assignGrievance(req.params.grievanceId,req.auth.user.id,req.body,db,req.requestId)
      return sendAuthSuccess(res,data)
    } catch (e) {
      if (e instanceof ServiceError) return error(res,req,e.status,e.code,e.message)
      throw e
    }
  }))
  return router
}

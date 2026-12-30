import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'
import { getAuthSecrets } from '../config/env.js'
import { pool } from '../config/database.js'
import { ServiceError } from './grievance.service.js'
import {
  createEvidenceDownloadUrl,
  createEvidenceUploadUrl,
  readEvidenceFile,
  removeEvidenceFiles,
  validateEvidenceFiles,
  verifyEvidenceUpload,
  writeEvidenceFile,
} from './evidence.storage.js'

const CITIZEN_STATES = new Set([
  'FILED',
  'ASSIGNED',
  'IN_PROGRESS',
  'AWAITING_CITIZEN_VERIFICATION',
  'DISPUTED',
])

const OFFICER_STATES = new Set([
  'ASSIGNED',
  'IN_PROGRESS',
  'DISPUTED',
])

const UPLOAD_TICKET_TTL_SECONDS = 15 * 60
const UPLOAD_TICKET_ISSUER = 'close-the-loop'
const UPLOAD_TICKET_AUDIENCE = 'evidence-upload'

function uploadTicketSecret() {
  return createHash('sha256')
    .update(getAuthSecrets().jwtSecret, 'utf8')
    .update(':evidence-upload-ticket')
    .digest()
}

function signUploadTicket(payload) {
  const now = Math.floor(Date.now() / 1000)

  const claims = {
    iss: UPLOAD_TICKET_ISSUER,
    aud: UPLOAD_TICKET_AUDIENCE,
    iat: now,
    exp: now + UPLOAD_TICKET_TTL_SECONDS,
    jti: randomUUID(),
    ...payload,
  }

  const encoded = Buffer.from(
    JSON.stringify(claims)
  ).toString('base64url')

  const signature = createHmac('sha256', uploadTicketSecret())
    .update(encoded)
    .digest('base64url')

  return `${encoded}.${signature}`
}

function verifyUploadTicket(ticket) {
  if (typeof ticket !== 'string' || ticket.length > 4096) {
    throw new ServiceError(
      400,
      'INVALID_UPLOAD_TICKET',
      'The upload authorization is invalid or expired.'
    )
  }

  const parts = ticket.split('.')

  if (parts.length !== 2) {
    throw new ServiceError(
      400,
      'INVALID_UPLOAD_TICKET',
      'The upload authorization is invalid or expired.'
    )
  }

  const [encoded, suppliedSignature] = parts

  const expectedSignature = createHmac(
    'sha256',
    uploadTicketSecret()
  ).update(encoded).digest()

  let actualSignature

  try {
    actualSignature = Buffer.from(
      suppliedSignature,
      'base64url'
    )
  } catch {
    actualSignature = Buffer.alloc(0)
  }

  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new ServiceError(
      400,
      'INVALID_UPLOAD_TICKET',
      'The upload authorization is invalid or expired.'
    )
  }

  let claims

  try {
    claims = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    )
  } catch {
    throw new ServiceError(
      400,
      'INVALID_UPLOAD_TICKET',
      'The upload authorization is invalid or expired.'
    )
  }

  const now = Math.floor(Date.now() / 1000)

  if (
    claims.iss !== UPLOAD_TICKET_ISSUER ||
    claims.aud !== UPLOAD_TICKET_AUDIENCE ||
    !Number.isInteger(claims.iat) ||
    !Number.isInteger(claims.exp) ||
    claims.iat > now + 30 ||
    claims.exp <= now ||
    claims.exp - claims.iat !== UPLOAD_TICKET_TTL_SECONDS
  ) {
    throw new ServiceError(
      400,
      'INVALID_UPLOAD_TICKET',
      'The upload authorization is invalid or expired.'
    )
  }

  return claims
}

function validateRoleAssociation(role, officerActionId, resolutionAttemptId) {
  if (
    role === 'OFFICER' &&
    officerActionId &&
    resolutionAttemptId
  ) {
    throw new ServiceError(
      400,
      'INVALID_ASSOCIATION',
      'Evidence can be linked to an action or resolution attempt, not both.'
    )
  }
}

async function lockAndAuthorizeGrievance(
  client,
  grievanceId,
  actorId,
  role,
  officerActionId = null,
  resolutionAttemptId = null
) {
  const locked = await client.query(
    `SELECT id,citizen_id,current_officer_id,current_assignment_id,status
     FROM grievances
     WHERE id=$1
     FOR UPDATE`,
    [grievanceId]
  )

  const grievance = locked.rows[0]

  if (!grievance) {
    throw new ServiceError(
      404,
      'NOT_FOUND',
      'The grievance was not found.'
    )
  }

  if (role === 'CITIZEN') {
    if (grievance.citizen_id !== actorId) {
      throw new ServiceError(
        404,
        'NOT_FOUND',
        'The grievance was not found.'
      )
    }

    if (!CITIZEN_STATES.has(grievance.status)) {
      throw new ServiceError(
        409,
        'EVIDENCE_CLOSED',
        'Evidence cannot be added in the current grievance status.'
      )
    }
  } else if (role === 'OFFICER') {
    if (
      grievance.current_officer_id !== actorId ||
      !grievance.current_assignment_id
    ) {
      throw new ServiceError(
        404,
        'NOT_FOUND',
        'The grievance was not found.'
      )
    }

    if (!OFFICER_STATES.has(grievance.status)) {
      throw new ServiceError(
        409,
        'EVIDENCE_CLOSED',
        'Evidence cannot be added in the current grievance status.'
      )
    }

    const active = await client.query(
      `SELECT 1
       FROM assignments
       WHERE id=$1
         AND grievance_id=$2
         AND officer_id=$3
         AND ended_at IS NULL`,
      [
        grievance.current_assignment_id,
        grievanceId,
        actorId,
      ]
    )

    if (!active.rowCount) {
      throw new ServiceError(
        404,
        'NOT_FOUND',
        'The grievance was not found.'
      )
    }

    if (officerActionId) {
      const match = await client.query(
        `SELECT 1
         FROM officer_actions
         WHERE id=$1
           AND grievance_id=$2
           AND officer_id=$3
           AND assignment_id=$4`,
        [
          officerActionId,
          grievanceId,
          actorId,
          grievance.current_assignment_id,
        ]
      )

      if (!match.rowCount) {
        throw new ServiceError(
          400,
          'INVALID_ASSOCIATION',
          'The officer action does not belong to this current assignment.'
        )
      }
    }

    if (resolutionAttemptId) {
      const match = await client.query(
        `SELECT 1
         FROM resolution_attempts
         WHERE id=$1
           AND grievance_id=$2
           AND officer_id=$3
           AND assignment_id=$4`,
        [
          resolutionAttemptId,
          grievanceId,
          actorId,
          grievance.current_assignment_id,
        ]
      )

      if (!match.rowCount) {
        throw new ServiceError(
          400,
          'INVALID_ASSOCIATION',
          'The resolution attempt does not belong to this current assignment.'
        )
      }
    }
  } else {
    throw new ServiceError(
      403,
      'FORBIDDEN',
      'You are not allowed to upload evidence.'
    )
  }

  return grievance
}

async function checkEvidenceLimit(client, grievanceId, additionalCount) {
  const existing = await client.query(
    'SELECT count(*)::int AS count FROM evidence WHERE grievance_id=$1',
    [grievanceId]
  )

  if (existing.rows[0].count + additionalCount > 10) {
    throw new ServiceError(
      409,
      'EVIDENCE_LIMIT_REACHED',
      'A grievance may have at most ten evidence files.'
    )
  }
}

function mapEvidenceRow(row) {
  return {
    id: row.id,
    filename: row.original_filename,
    mediaType: row.media_type,
    sizeBytes: Number(row.size_bytes),
    createdAt: row.created_at,
    officerActionId: row.officer_action_id,
    resolutionAttemptId: row.resolution_attempt_id,
  }
}

/**
 * Existing multipart upload.
 * Retained for local development and backward compatibility.
 */
export async function uploadEvidence(
  {
    grievanceId,
    actorId,
    role,
    files,
    officerActionId = null,
    resolutionAttemptId = null,
  },
  db = pool,
  storageDirectory,
  requestId = null
) {
  const validated = validateEvidenceFiles(files)

  validateRoleAssociation(
    role,
    officerActionId,
    resolutionAttemptId
  )

const written = []
const client = await db.connect()
let committed = false
  try {
    await client.query('BEGIN')

    await lockAndAuthorizeGrievance(
      client,
      grievanceId,
      actorId,
      role,
      officerActionId,
      resolutionAttemptId
    )

    await checkEvidenceLimit(
      client,
      grievanceId,
      validated.length
    )

    for (const file of validated) {
      written.push(
        await writeEvidenceFile(storageDirectory, file)
      )
    }

    const evidence = []

    for (let i = 0; i < validated.length; i++) {
      const file = validated[i]
      const id = randomUUID()

      const result = await client.query(
        `INSERT INTO evidence(
          id,grievance_id,uploaded_by,officer_action_id,
          resolution_attempt_id,storage_key,original_filename,
          media_type,size_bytes,sha256
        )
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        RETURNING id,original_filename,media_type,size_bytes,
          created_at,officer_action_id,resolution_attempt_id`,
        [
          id,
          grievanceId,
          actorId,
          role === 'OFFICER' ? officerActionId : null,
          role === 'OFFICER' ? resolutionAttemptId : null,
          written[i].storageKey,
          file.originalFilename,
          file.mediaType,
          file.sizeBytes,
          createHash('sha256')
            .update(file.buffer)
            .digest('hex'),
        ]
      )

      evidence.push(result.rows[0])

      await client.query(
        `INSERT INTO audit_events(
          grievance_id,actor_user_id,event_type,
          entity_type,entity_id,metadata,request_id
        )
        VALUES($1,$2,'EVIDENCE_UPLOADED','EVIDENCE',$3,$4::jsonb,$5)`,
        [
          grievanceId,
          actorId,
          id,
          JSON.stringify({
            originalFilename: file.originalFilename,
            mediaType: file.mediaType,
            sizeBytes: file.sizeBytes,
          }),
          requestId,
        ]
      )
    }

    await client.query('COMMIT')
    committed = true

    return evidence.map(mapEvidenceRow)
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {}

    throw error
  } finally {
    client.release()

    if (!committed) {
      await removeEvidenceFiles(
        written.map((file) => file.filePath)
      )
    }
  }
}

/**
 * Phase 1: authorize the user and create a signed upload URL.
 */
export async function prepareEvidenceUpload(
  {
    grievanceId,
    actorId,
    role,
    file,
    officerActionId = null,
    resolutionAttemptId = null,
  },
  db = pool
) {
  validateRoleAssociation(
    role,
    officerActionId,
    resolutionAttemptId
  )

  const client = await db.connect()

  try {
    await client.query('BEGIN')

    await lockAndAuthorizeGrievance(
      client,
      grievanceId,
      actorId,
      role,
      officerActionId,
      resolutionAttemptId
    )

    await checkEvidenceLimit(client, grievanceId, 1)

    await client.query('COMMIT')
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {}

    throw error
  } finally {
    client.release()
  }

  const upload = await createEvidenceUploadUrl({
    originalFilename: file?.originalFilename,
    mediaType: file?.mediaType,
    sizeBytes: file?.sizeBytes,
  })

  const uploadTicket = signUploadTicket({
    grievanceId,
    actorId,
    role,
    storageKey: upload.storageKey,
    originalFilename: upload.originalFilename,
    mediaType: upload.mediaType,
    sizeBytes: upload.sizeBytes,
    officerActionId,
    resolutionAttemptId,
  })

  return {
    storageKey: upload.storageKey,
    signedUrl: upload.signedUrl,
    token: upload.token,
    uploadTicket,
    filename: upload.originalFilename,
    mediaType: upload.mediaType,
    sizeBytes: upload.sizeBytes,
  }
}

/**
 * Phase 2: independently verify the uploaded object and
 * commit its metadata and audit event to PostgreSQL.
 */

export async function finalizeEvidenceUpload(
  {
    grievanceId,
    actorId,
    role,
    storageKey,
    uploadTicket,
    file,
    officerActionId = null,
    resolutionAttemptId = null,
  },
  db = pool,
  requestId = null
) {
  const claims = verifyUploadTicket(uploadTicket)

  const expectedClaims = {
    grievanceId,
    actorId,
    role,
    storageKey,
    originalFilename: file?.originalFilename,
    mediaType: file?.mediaType,
    sizeBytes: file?.sizeBytes,
    officerActionId,
    resolutionAttemptId,
  }

  for (const [key, expected] of Object.entries(expectedClaims)) {
    if (claims[key] !== expected) {
      throw new ServiceError(
        400,
        'INVALID_UPLOAD_TICKET',
        'The upload authorization does not match this request.'
      )
    }
  }

  const verified = await verifyEvidenceUpload(storageKey, {
    originalFilename: file?.originalFilename,
    mediaType: file?.mediaType,
    sizeBytes: file?.sizeBytes,
  })

  const client = await db.connect()
  let committed = false

  try {
    await client.query('BEGIN')

    await lockAndAuthorizeGrievance(
      client,
      grievanceId,
      actorId,
      role,
      officerActionId,
      resolutionAttemptId
    )

    await checkEvidenceLimit(client, grievanceId, 1)

    const id = randomUUID()

    const inserted = await client.query(
      `INSERT INTO evidence(
        id,grievance_id,uploaded_by,officer_action_id,
        resolution_attempt_id,storage_key,original_filename,
        media_type,size_bytes,sha256
      )
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING id,original_filename,media_type,size_bytes,
        created_at,officer_action_id,resolution_attempt_id`,
      [
        id,
        grievanceId,
        actorId,
        role === 'OFFICER' ? officerActionId : null,
        role === 'OFFICER' ? resolutionAttemptId : null,
        storageKey,
        verified.originalFilename,
        verified.mediaType,
        verified.sizeBytes,
        createHash('sha256')
          .update(verified.buffer)
          .digest('hex'),
      ]
    )

    await client.query(
      `INSERT INTO audit_events(
        grievance_id,actor_user_id,event_type,
        entity_type,entity_id,metadata,request_id
      )
      VALUES($1,$2,'EVIDENCE_UPLOADED','EVIDENCE',$3,$4::jsonb,$5)`,
      [
        grievanceId,
        actorId,
        id,
        JSON.stringify({
          originalFilename: verified.originalFilename,
          mediaType: verified.mediaType,
          sizeBytes: verified.sizeBytes,
        }),
        requestId,
      ]
    )

    await client.query('COMMIT')
    committed = true

    return mapEvidenceRow(inserted.rows[0])
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {}

    throw error
 } finally {
  client.release()
}
}

/**
 * Existing authorized evidence retrieval.
 * Retained for local storage and compatibility.
 */
export async function getEvidence(
  evidenceId,
  user,
  db = pool,
  storageDirectory
) {
  const result = await db.query(
    `SELECT e.id,e.grievance_id,e.storage_key,
      e.original_filename,e.media_type,e.size_bytes,
      g.citizen_id,g.current_officer_id,g.status
     FROM evidence e
     JOIN grievances g ON g.id=e.grievance_id
     WHERE e.id=$1`,
    [evidenceId]
  )

  const row = result.rows[0]

  if (!row) return null

  const role = user.role

  const allowed =
    (role === 'CITIZEN' && row.citizen_id === user.id) ||
    (role === 'OFFICER' && row.current_officer_id === user.id) ||
    (role === 'ASSIGNER' && row.status !== 'VERIFIED_RESOLVED')

  if (!allowed) return null

  return {
    metadata: {
      id: row.id,
      grievanceId: row.grievance_id,
      filename: row.original_filename,
      mediaType: row.media_type,
      sizeBytes: Number(row.size_bytes),
    },
    buffer: await readEvidenceFile(
      storageDirectory,
      row.storage_key
    ),
  }
}

/**
 * Authorized signed download.
 * Used by the new production download route.
 */
export async function getEvidenceDownload(
  evidenceId,
  user,
  db = pool
) {
  const result = await db.query(
    `SELECT e.id,e.grievance_id,e.storage_key,
      e.original_filename,e.media_type,e.size_bytes,
      g.citizen_id,g.current_officer_id,g.status
     FROM evidence e
     JOIN grievances g ON g.id=e.grievance_id
     WHERE e.id=$1`,
    [evidenceId]
  )

  const row = result.rows[0]

  if (!row) return null

  const role = user.role

  const allowed =
    (role === 'CITIZEN' && row.citizen_id === user.id) ||
    (role === 'OFFICER' && row.current_officer_id === user.id) ||
    (role === 'ASSIGNER' && row.status !== 'VERIFIED_RESOLVED')

  if (!allowed) return null

  const download = await createEvidenceDownloadUrl(
    row.storage_key,
    row.original_filename
  )

  return {
    metadata: {
      id: row.id,
      grievanceId: row.grievance_id,
      filename: row.original_filename,
      mediaType: row.media_type,
      sizeBytes: Number(row.size_bytes),
    },
    ...download,
  }
}

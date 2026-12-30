
import { chmod, mkdir, open, readFile, rm } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { env } from '../config/env.js'

const MAX_FILE_SIZE = 10 * 1024 * 1024
const DOWNLOAD_URL_TTL = 60

const EXTENSIONS = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.pdf', 'application/pdf'],
])

const KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|jpeg|png|pdf)$/i

const SIGNATURES = {
  'image/jpeg': (b) =>
    b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,

  'image/png': (b) =>
    b.length >= 8 &&
    b.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ),

  'application/pdf': (b) =>
    b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-',
}

export class EvidenceFileError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

const supabase =
  env.evidenceStorageProvider === 'supabase'
    ? createClient(env.supabase.url, env.supabase.secretKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      })
    : null

function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase storage is not enabled.')
  }

  return supabase.storage.from(env.supabase.bucket)
}

function validateStorageKey(storageKey) {
  if (typeof storageKey !== 'string' || !KEY_PATTERN.test(storageKey)) {
    throw new EvidenceFileError(
      'EVIDENCE_NOT_FOUND',
      'The evidence file was not found.',
      404
    )
  }

  return storageKey
}

function sanitizeFilename(value) {
  const name = String(value ?? '')
    .replaceAll('\\', '/')
    .split('/')
    .at(-1)

  const safeName = Array.from(
    name.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  )
    .slice(0, 255)
    .join('')

  if (!safeName) {
    throw new EvidenceFileError(
      'INVALID_FILENAME',
      'The evidence filename is invalid.'
    )
  }

  return safeName
}

function validateExpectedMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') {
    throw new EvidenceFileError(
      'INVALID_FILE_METADATA',
      'Valid file metadata is required.'
    )
  }

  const originalFilename = sanitizeFilename(metadata.originalFilename)
  const dot = originalFilename.lastIndexOf('.')
  const extension = dot >= 0 ? originalFilename.slice(dot).toLowerCase() : ''
  const mediaType = EXTENSIONS.get(extension)

  if (!mediaType) {
    throw new EvidenceFileError(
      'UNSUPPORTED_FILE_TYPE',
      'Only JPG, JPEG, PNG and PDF files are accepted.'
    )
  }

  if (metadata.mediaType !== mediaType) {
    throw new EvidenceFileError(
      'FILE_TYPE_MISMATCH',
      'File extension and declared MIME type must match.'
    )
  }

  const sizeBytes = Number(metadata.sizeBytes)

  if (
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes < 1 ||
    sizeBytes > MAX_FILE_SIZE
  ) {
    throw new EvidenceFileError(
      'FILE_TOO_LARGE',
      'Each evidence file must be between 1 byte and 10 MB.',
      sizeBytes > MAX_FILE_SIZE ? 413 : 400
    )
  }

  return {
    originalFilename,
    extension: extension.slice(1),
    mediaType,
    sizeBytes,
  }
}

export function validateEvidenceFiles(files) {
  if (!Array.isArray(files) || files.length < 1) {
    throw new EvidenceFileError(
      'FILES_REQUIRED',
      'Attach at least one file.'
    )
  }

  if (files.length > 4) {
    throw new EvidenceFileError(
      'TOO_MANY_FILES',
      'A request may contain at most four files.'
    )
  }

  return files.map((file) => {
    if (!Buffer.isBuffer(file.buffer) || file.buffer.length < 1) {
      throw new EvidenceFileError(
        'EMPTY_FILE',
        'Evidence files cannot be empty.'
      )
    }

    const metadata = validateExpectedMetadata({
      originalFilename: file.originalname,
      mediaType: file.mimetype,
      sizeBytes: file.buffer.length,
    })

    if (!SIGNATURES[metadata.mediaType](file.buffer)) {
      throw new EvidenceFileError(
        'FILE_TYPE_MISMATCH',
        'File extension, declared MIME type and file contents must match.'
      )
    }

    return {
      ...metadata,
      buffer: file.buffer,
    }
  })
}

/**
 * Creates a unique storage key and a signed URL.
 * The client uploads directly to Supabase using this URL.
 */
export async function createEvidenceUploadUrl(metadata) {
  const expected = validateExpectedMetadata(metadata)
  const storageKey = `${randomUUID()}.${expected.extension}`

  const { data, error } = await requireSupabase()
    .createSignedUploadUrl(storageKey, { upsert: false })

  if (error || !data?.signedUrl || !data?.token) {
    throw new Error('Could not create a signed evidence upload URL.')
  }

  return {
    storageKey,
    signedUrl: data.signedUrl,
    token: data.token,
    ...expected,
  }
}

/**
 * Downloads an uploaded object privately and verifies its actual contents.
 * Never trusts the browser's declared file size or MIME type.
 */
export async function verifyEvidenceUpload(storageKey, metadata) {
  validateStorageKey(storageKey)

  const expected = validateExpectedMetadata(metadata)

  const { data, error } = await requireSupabase().download(storageKey)

  if (error || !data) {
    throw new EvidenceFileError(
      'EVIDENCE_UPLOAD_NOT_FOUND',
      'The uploaded evidence could not be found. Please retry.',
      409
    )
  }

  const buffer = Buffer.from(await data.arrayBuffer())

  if (buffer.length !== expected.sizeBytes) {
    throw new EvidenceFileError(
      'EVIDENCE_SIZE_MISMATCH',
      'The uploaded file size does not match the submitted file metadata.'
    )
  }

  if (buffer.length < 1 || buffer.length > MAX_FILE_SIZE) {
    throw new EvidenceFileError(
      'FILE_TOO_LARGE',
      'Each evidence file must be between 1 byte and 10 MB.',
      buffer.length > MAX_FILE_SIZE ? 413 : 400
    )
  }

  if (!SIGNATURES[expected.mediaType](buffer)) {
    throw new EvidenceFileError(
      'FILE_TYPE_MISMATCH',
      'The uploaded file contents do not match the declared file type.'
    )
  }

  return {
    ...expected,
    buffer,
  }
}

/**
 * Creates a short-lived private download URL.
 */
export async function createEvidenceDownloadUrl(storageKey, filename) {
  validateStorageKey(storageKey)

  const safeName = sanitizeFilename(filename)

  const { data, error } = await requireSupabase()
    .createSignedUrl(storageKey, DOWNLOAD_URL_TTL, {
      download: safeName,
    })

  if (error || !data?.signedUrl) {
    throw new EvidenceFileError(
      'EVIDENCE_NOT_FOUND',
      'The evidence file was not found.',
      404
    )
  }

  return {
    url: data.signedUrl,
    expiresIn: DOWNLOAD_URL_TTL,
  }
}

export function evidencePath(storageDirectory, storageKey) {
  validateStorageKey(storageKey)

  const root = resolve(storageDirectory)
  const candidate = resolve(root, storageKey)
  const relativePath = relative(root, candidate)

  if (
    !relativePath ||
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    throw new EvidenceFileError(
      'EVIDENCE_NOT_FOUND',
      'The evidence file was not found.',
      404
    )
  }

  return candidate
}

export async function writeEvidenceFile(storageDirectory, validatedFile) {
  const key = `${randomUUID()}.${validatedFile.extension}`

  if (env.evidenceStorageProvider === 'supabase') {
    const { error } = await requireSupabase().upload(
      key,
      validatedFile.buffer,
      {
        contentType: validatedFile.mediaType,
        upsert: false,
      }
    )

    if (error) {
      throw new Error(
        'Could not store evidence in private object storage.'
      )
    }

    return { storageKey: key, filePath: key }
  }

  await mkdir(storageDirectory, {
    recursive: true,
    mode: 0o700,
  })

  if (process.platform !== 'win32') {
    await chmod(storageDirectory, 0o700)
  }

  const filePath = evidencePath(storageDirectory, key)

  try {
    const handle = await open(filePath, 'wx', 0o600)

    try {
      await handle.writeFile(validatedFile.buffer)
      await handle.sync()
    } finally {
      await handle.close()
    }

    return { storageKey: key, filePath }
  } catch (error) {
    await rm(filePath, { force: true }).catch(() => {})
    throw error
  }
}

export async function readEvidenceFile(storageDirectory, storageKey) {
  if (env.evidenceStorageProvider === 'supabase') {
    validateStorageKey(storageKey)

    const { data, error } = await requireSupabase().download(storageKey)

    if (error || !data) {
      throw new EvidenceFileError(
        'EVIDENCE_NOT_FOUND',
        'The evidence file was not found.',
        404
      )
    }

    return Buffer.from(await data.arrayBuffer())
  }

  return readFile(evidencePath(storageDirectory, storageKey))
}

export async function removeEvidenceFiles(filePaths) {
  if (!filePaths.length) return

  if (env.evidenceStorageProvider === 'supabase') {
    const keys = filePaths.map(validateStorageKey)

    const { error } = await requireSupabase().remove(keys)

    if (error) {
      console.error(
        '[evidence] Failed to remove an uncommitted Supabase object.'
      )
    }

    return
  }

  await Promise.all(
    filePaths.map((filePath) =>
      rm(filePath, { force: true }).catch(() => {})
    )
  )
}

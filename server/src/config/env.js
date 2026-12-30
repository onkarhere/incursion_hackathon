import dotenv from 'dotenv'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })

const required = ['PGHOST', 'PGDATABASE', 'PGUSER', 'PGPASSWORD', 'FRONTEND_ORIGIN']
const missing = required.filter((key) => !process.env[key]?.trim())

if (missing.length) {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}. Copy server/.env.example to server/.env and set local values.`)
}

const port = Number(process.env.PORT ?? 3001)
const pgPort = Number(process.env.PGPORT ?? 5432)
const allowedEnvironments = new Set(['development', 'test', 'production'])
const nodeEnv = process.env.NODE_ENV ?? 'development'
const publicDemoEnabled = process.env.PUBLIC_DEMO_ENABLED === 'true'

const evidenceStorageProvider = process.env.EVIDENCE_STORAGE_PROVIDER ?? 'local'

if (!['local', 'supabase'].includes(evidenceStorageProvider)) {
  throw new Error('EVIDENCE_STORAGE_PROVIDER must be local or supabase.')
}

const supabaseUrl = process.env.SUPABASE_URL?.trim()
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY?.trim()
const supabaseStorageBucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'grievance-evidence'

if (evidenceStorageProvider === 'supabase') {
  if (!supabaseUrl || !supabaseSecretKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required when using Supabase storage.')
  }

  try {
    const parsedUrl = new URL(supabaseUrl)
    if (parsedUrl.protocol !== 'https:') throw new Error()
  } catch {
    throw new Error('SUPABASE_URL must be a valid HTTPS URL.')
  }
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.')
}

if (!Number.isInteger(pgPort) || pgPort < 1 || pgPort > 65535) {
  throw new Error('PGPORT must be an integer between 1 and 65535.')
}

if (!allowedEnvironments.has(nodeEnv)) {
  throw new Error('NODE_ENV must be development, test, or production.')
}

let frontendOrigin
try {
  frontendOrigin = new URL(process.env.FRONTEND_ORIGIN).origin
} catch {
  throw new Error('FRONTEND_ORIGIN must be a valid absolute URL.')
}

const projectRoot=resolve(fileURLToPath(new URL('../../../',import.meta.url)))
const evidenceStorageDirectory=resolve(process.env.EVIDENCE_STORAGE_DIR?.trim()||join(tmpdir(),'close-the-loop-evidence'))
const storageRelative=relative(projectRoot,evidenceStorageDirectory)
if(storageRelative===''||(!isAbsolute(storageRelative)&&storageRelative!=='..'&&!storageRelative.startsWith(`..${sep}`))) {
  throw new Error('EVIDENCE_STORAGE_DIR must be outside the project directory.')
}

export const env = Object.freeze({
  evidenceStorageProvider,
  supabase: Object.freeze({
    url: supabaseUrl,
    secretKey: supabaseSecretKey,
    bucket: supabaseStorageBucket,
  }),
  nodeEnv,
  publicDemoEnabled,
  port,
  frontendOrigin,
  evidenceStorageDirectory,
 database: Object.freeze({
  host: process.env.PGHOST,
  port: pgPort,
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  ssl: {
    rejectUnauthorized: true,
  },
  connectionTimeoutMillis: 3000,
  idleTimeoutMillis: 30000,
  max: 10,
}),
})

export function getAuthSecrets() {
  const jwtSecret = process.env.JWT_SECRET
  const refreshTokenPepper = process.env.REFRESH_TOKEN_PEPPER
  for (const [key, value] of [['JWT_SECRET', jwtSecret], ['REFRESH_TOKEN_PEPPER', refreshTokenPepper]]) {
    if (!value || Buffer.byteLength(value, 'utf8') < 32 || value.startsWith('replace-with-')) {
      throw new Error(`${key} must be configured with a unique random value of at least 32 bytes in server/.env.`)
    }
  }
  if (jwtSecret === refreshTokenPepper) throw new Error('JWT_SECRET and REFRESH_TOKEN_PEPPER must be different values.')
  return { jwtSecret, refreshTokenPepper }
}

import pg from 'pg'
import { env } from './env.js'

const { Pool } = pg

export const pool = new Pool({
  ...env.database,
  ssl: {
    rejectUnauthorized: true,
  },
})

pool.on('error', () => {
  // Keep background pool errors visible without logging credentials or SQL parameters.
  console.error('[db] An idle PostgreSQL connection encountered an error.')
})

export async function checkDatabaseConnection() {
  const result = await pool.query('SELECT 1 AS connected')
  return result.rows[0]?.connected === 1
}

export async function closeDatabasePool() {
  await pool.end()
}

import { pool } from '../config/database.js'

const departments = [
  ['PMC', 'Pune Municipal Corp.'],
  ['WSB', 'Water Supply Board'],
  ['MSEDCL', 'MSEDCL'],
  ['SWD', 'Solid Waste Dept.'],
  ['TP', 'Traffic Police'],
  ['GA', 'General Administration'],
]

const rules = [
  ['Roads default', 'roads', 168, 'PMC'],
  ['Water default', 'water', 72, 'WSB'],
  ['Electricity default', 'electricity', 48, 'MSEDCL'],
  ['Garbage default', 'garbage', 48, 'SWD'],
  ['Traffic default', 'traffic', 120, 'TP'],
  ['Illegal Posters default', 'posters', 72, 'PMC'],
  ['Other default', 'other', 168, 'GA'],
]

const client = await pool.connect()
try {
  await client.query('BEGIN')
  for (const [code, name] of departments) {
    await client.query(
      'INSERT INTO departments (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING',
      [code, name],
    )
  }
  for (const [name, category, resolutionHours, departmentCode] of rules) {
    const inserted = await client.query(
      `INSERT INTO sla_rules (name, category, department_id, resolution_hours, followup_hours)
       SELECT $1, $2, id, $3, 48 FROM departments WHERE code = $4 AND is_active
       ON CONFLICT (category) DO NOTHING`,
      [name, category, resolutionHours, departmentCode],
    )
    const configured = await client.query('SELECT 1 FROM sla_rules sr JOIN departments d ON d.id = sr.department_id WHERE sr.category = $1 AND d.code = $2', [category, departmentCode])
    if (!inserted.rowCount && !configured.rowCount) throw new Error(`No active department route exists for ${category}.`)
  }
  await client.query('COMMIT')
  console.info('[db] Synthetic departments and SLA rules are present.')
} catch (error) {
  await client.query('ROLLBACK')
  console.error(`[db] Seed failed: ${error.message}`)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}

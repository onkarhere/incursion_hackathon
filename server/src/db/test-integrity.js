import { randomUUID } from 'node:crypto'
import { pool } from '../config/database.js'
import { runMigrations } from './migrate.js'

const schemaName = `loop_test_${randomUUID().replaceAll('-', '')}`
const client = await pool.connect()
let schemaCreated = false
let assertions = 0

function assert(condition, message) {
  assertions += 1
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

async function expectFailure(label, query, values = []) {
  await client.query('SAVEPOINT expected_failure')
  let rejected = false
  try {
    await client.query(query, values)
  } catch {
    rejected = true
    await client.query('ROLLBACK TO SAVEPOINT expected_failure')
  } finally {
    await client.query('RELEASE SAVEPOINT expected_failure')
  }
  assert(rejected, label)
  console.info(`[db:test] Rejected as expected: ${label}`)
}

async function insertUser(role, suffix) {
  const id = randomUUID()
  await client.query(
    'INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)',
    [id, `${suffix}-${id}@example.test`, 'synthetic-test-hash', role],
  )
  return id
}

async function createAssignedGrievance({ citizenId, officerId, departmentId, assignerId, slaRuleId, trackingId }) {
  const grievanceId = randomUUID()
  const assignmentId = randomUUID()
  await client.query(
    `INSERT INTO grievances (id, tracking_id, citizen_id, category, title, description, sla_rule_id, target_department_id)
     VALUES ($1, $2, $3, 'roads', 'Synthetic fixture', 'Synthetic description for database integrity tests.', $4, $5)`,
    [grievanceId, trackingId, citizenId, slaRuleId, departmentId],
  )
  const assignedAt = new Date()
  const deadline = new Date(assignedAt.getTime() + 168 * 60 * 60 * 1000)
  await client.query(
    `INSERT INTO assignments (id, grievance_id, department_id, officer_id, assigned_by, assigned_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [assignmentId, grievanceId, departmentId, officerId, assignerId, assignedAt],
  )
  await client.query(
    `UPDATE grievances SET status = 'ASSIGNED', department_id = $2, current_officer_id = $3,
       current_assignment_id = $4, sla_rule_id = $5, sla_started_at = $6, sla_deadline_at = $7,
       sla_duration_hours = 168, version = version + 1
     WHERE id = $1`,
    [grievanceId, departmentId, officerId, assignmentId, slaRuleId, assignedAt, deadline],
  )
  return { grievanceId, assignmentId }
}

try {
  console.warn(`[db:test] Using isolated temporary schema ${schemaName}; only this generated schema will be dropped.`)
  await client.query(`CREATE SCHEMA "${schemaName}"`)
  schemaCreated = true
  await client.query(`SET search_path TO "${schemaName}", public`)

  await runMigrations(client)
  await runMigrations(client)
  const migrationRows = await client.query('SELECT count(*)::int AS count FROM schema_migrations')
  console.log('[db:test] Recorded migration count:', migrationRows.rows[0].count)
  assert(migrationRows.rows[0].count === 6, 'migration runner records and skips already-applied migrations')
  console.info('[db:test] Migration execution and repeated execution passed.')

  await client.query('BEGIN')

  const citizenId = await insertUser('CITIZEN', 'citizen')
  const citizenTwoId = await insertUser('CITIZEN', 'citizen-two')
  const officerId = await insertUser('OFFICER', 'officer')
  const officerTwoId = await insertUser('OFFICER', 'officer-two')
  const assignerId = await insertUser('ASSIGNER', 'assigner')
  await client.query('INSERT INTO citizens (user_id, full_name) VALUES ($1, $2), ($3, $4)', [citizenId, 'Synthetic Citizen One', citizenTwoId, 'Synthetic Citizen Two'])

  const departmentId = randomUUID()
  const departmentTwoId = randomUUID()
  await client.query('INSERT INTO departments (id, code, name) VALUES ($1, $2, $3), ($4, $5, $6)', [departmentId, 'TST1', 'Test Department One', departmentTwoId, 'TST2', 'Test Department Two'])
  await client.query('INSERT INTO officers (user_id, department_id, display_name) VALUES ($1, $2, $3), ($4, $5, $6)', [officerId, departmentId, 'Synthetic Officer One', officerTwoId, departmentId, 'Synthetic Officer Two'])

  const slaRuleId = randomUUID()
  await client.query(
    `INSERT INTO sla_rules (id, name, category, department_id, resolution_hours, followup_hours)
     VALUES ($1, 'Test roads rule', 'roads', $2, 168, 48)`,
    [slaRuleId, departmentId],
  )

  const first = await createAssignedGrievance({ citizenId, officerId, departmentId, assignerId, slaRuleId, trackingId: 'GR-2099-10001' })
  const second = await createAssignedGrievance({ citizenId: citizenTwoId, officerId: officerTwoId, departmentId, assignerId, slaRuleId, trackingId: 'GR-2099-10002' })
  const initialSla = await client.query(
    'SELECT extract(epoch FROM (sla_deadline_at - sla_started_at)) / 3600 AS hours FROM grievances WHERE id = $1',
    [first.grievanceId],
  )
  assert(Number(initialSla.rows[0].hours) === 168, 'department SLA deadline is the configured duration from initial assignment')
  await expectFailure(
    'grievance update requires an incremented optimistic version',
    'UPDATE grievances SET title = title || \' changed\' WHERE id = $1',
    [second.grievanceId],
  )

  await expectFailure(
    'foreign key rejects assignment to a nonexistent officer',
    `INSERT INTO assignments (grievance_id, department_id, officer_id, assigned_by)
     VALUES ($1, $2, $3, $4)`,
    [first.grievanceId, departmentId, randomUUID(), assignerId],
  )
  const filedId = randomUUID()
  await client.query(
    `INSERT INTO grievances (id, tracking_id, citizen_id, category, title, description, sla_rule_id, target_department_id)
     VALUES ($1, 'GR-2099-10003', $2, 'roads', 'Invalid transition fixture', 'Synthetic description for transition checks.', $3, $4)`,
    [filedId, citizenId, slaRuleId, departmentId],
  )
  await expectFailure(
    'lifecycle trigger rejects a real FILED to VERIFIED_RESOLVED transition',
    "UPDATE grievances SET status = 'VERIFIED_RESOLVED', version = version + 1 WHERE id = $1",
    [filedId],
  )

  const firstActionId = randomUUID()
  await client.query(
    `INSERT INTO officer_actions (id, grievance_id, officer_id, assignment_id, action_type, note)
     VALUES ($1, $2, $3, $4, 'INSPECTION', 'Synthetic inspection action.')`,
    [firstActionId, first.grievanceId, officerId, first.assignmentId],
  )
  const firstAttemptId = randomUUID()
  const firstSubmittedAt = new Date()
  await client.query(
    `INSERT INTO resolution_attempts (id, grievance_id, officer_id, assignment_id, attempt_number, claim_text, submitted_at)
     VALUES ($1, $2, $3, $4, 1, 'Synthetic first resolution claim.', $5)`,
    [firstAttemptId, first.grievanceId, officerId, first.assignmentId, firstSubmittedAt],
  )
  await expectFailure(
    'partial unique index rejects a second unresolved SUBMITTED attempt',
    `INSERT INTO resolution_attempts (grievance_id, officer_id, assignment_id, attempt_number, claim_text)
     VALUES ($1, $2, $3, 2, 'Synthetic duplicate pending claim.')`,
    [first.grievanceId, officerId, first.assignmentId],
  )
  await client.query(
    `UPDATE grievances SET status = 'AWAITING_CITIZEN_VERIFICATION', sla_stopped_at = $2, version = version + 1 WHERE id = $1`,
    [first.grievanceId, firstSubmittedAt],
  )

  const verificationAt = new Date()
  await client.query(
    `INSERT INTO citizen_verifications (resolution_attempt_id, grievance_id, citizen_id, outcome, note, responded_at)
     VALUES ($1, $2, $3, 'ACCEPT', 'Synthetic acceptance.', $4)`,
    [firstAttemptId, first.grievanceId, citizenId, verificationAt],
  )
  await client.query("UPDATE resolution_attempts SET status = 'ACCEPTED', responded_at = $2 WHERE id = $1", [firstAttemptId, verificationAt])
  await client.query("UPDATE grievances SET status = 'VERIFIED_RESOLVED', version = version + 1 WHERE id = $1", [first.grievanceId])
  await expectFailure(
    'unique response and outcome foreign key reject a dispute after acceptance',
    `INSERT INTO disputes (resolution_attempt_id, grievance_id, citizen_id, reason_code, explanation)
     VALUES ($1, $2, $3, 'NOT_FIXED', 'Conflicting synthetic dispute.')`,
    [firstAttemptId, first.grievanceId, citizenId],
  )
  await expectFailure(
    'verified grievance rejects mutation of the original SLA deadline',
    'UPDATE grievances SET sla_deadline_at = sla_deadline_at + interval \'1 hour\', version = version + 1 WHERE id = $1',
    [first.grievanceId],
  )

  const secondAttemptId = randomUUID()
  const secondSubmittedAt = new Date()
  await client.query(
    `INSERT INTO resolution_attempts (id, grievance_id, officer_id, assignment_id, attempt_number, claim_text, submitted_at)
     VALUES ($1, $2, $3, $4, 1, 'Synthetic disputed resolution claim.', $5)`,
    [secondAttemptId, second.grievanceId, officerTwoId, second.assignmentId, secondSubmittedAt],
  )
  await client.query(
    `UPDATE grievances SET status = 'AWAITING_CITIZEN_VERIFICATION', sla_stopped_at = $2, version = version + 1 WHERE id = $1`,
    [second.grievanceId, secondSubmittedAt],
  )
  const disputeAt = new Date()
  await client.query(
    `INSERT INTO citizen_verifications (resolution_attempt_id, grievance_id, citizen_id, outcome, note, responded_at)
     VALUES ($1, $2, $3, 'DISPUTE', 'Synthetic dispute explanation.', $4)`,
    [secondAttemptId, second.grievanceId, citizenTwoId, disputeAt],
  )
  await client.query(
    `INSERT INTO disputes (resolution_attempt_id, grievance_id, citizen_id, reason_code, explanation, created_at)
     VALUES ($1, $2, $3, 'NOT_FIXED', 'Synthetic dispute explanation.', $4)`,
    [secondAttemptId, second.grievanceId, citizenTwoId, disputeAt],
  )
  const followupClock = await client.query(
    'SELECT extract(epoch FROM (followup_deadline_at - followup_started_at)) / 3600 AS hours FROM disputes WHERE resolution_attempt_id = $1',
    [secondAttemptId],
  )
  assert(Number(followupClock.rows[0].hours) === 48, 'dispute starts its separate configured 48-hour follow-up clock')
  await client.query("UPDATE resolution_attempts SET status = 'DISPUTED', responded_at = $2 WHERE id = $1", [secondAttemptId, disputeAt])
  await client.query("UPDATE grievances SET status = 'DISPUTED', version = version + 1 WHERE id = $1", [second.grievanceId])
  await client.query("UPDATE grievances SET status = 'IN_PROGRESS', version = version + 1 WHERE id = $1", [second.grievanceId])

  const secondActionId = randomUUID()
  await client.query(
    `INSERT INTO officer_actions (id, grievance_id, officer_id, assignment_id, action_type, note, created_at)
     VALUES ($1, $2, $3, $4, 'REINSPECTION', 'Synthetic follow-up action.', $5)`,
    [secondActionId, second.grievanceId, officerTwoId, second.assignmentId, new Date(disputeAt.getTime() + 1000)],
  )
  const completedFollowup = await client.query('SELECT followup_completed_at FROM disputes WHERE resolution_attempt_id = $1', [secondAttemptId])
  assert(completedFollowup.rows[0].followup_completed_at !== null, 'first post-dispute officer action stops the follow-up clock')
  const followupAttemptId = randomUUID()
  await client.query(
    `INSERT INTO resolution_attempts (id, grievance_id, officer_id, assignment_id, attempt_number, claim_text)
     VALUES ($1, $2, $3, $4, 2, 'Synthetic subsequent resolution claim.')`,
    [followupAttemptId, second.grievanceId, officerTwoId, second.assignmentId],
  )
  await client.query("UPDATE grievances SET status = 'AWAITING_CITIZEN_VERIFICATION', version = version + 1 WHERE id = $1", [second.grievanceId])
  const pendingStatus = await client.query('SELECT status FROM grievances WHERE id = $1', [second.grievanceId])
  assert(pendingStatus.rows[0].status === 'AWAITING_CITIZEN_VERIFICATION', 'no citizen response leaves subsequent attempt unverified')

  await expectFailure(
    'composite FK rejects evidence linked to another grievance action',
    `INSERT INTO evidence (grievance_id, uploaded_by, officer_action_id, storage_key, original_filename, media_type, size_bytes, sha256)
     VALUES ($1, $2, $3, 'test/cross-action', 'synthetic.png', 'image/png', 100, repeat('a', 64))`,
    [second.grievanceId, citizenTwoId, firstActionId],
  )
  await expectFailure(
    'composite FK rejects evidence linked to another grievance resolution attempt',
    `INSERT INTO evidence (grievance_id, uploaded_by, resolution_attempt_id, storage_key, original_filename, media_type, size_bytes, sha256)
     VALUES ($1, $2, $3, 'test/cross-attempt', 'synthetic.png', 'image/png', 100, repeat('b', 64))`,
    [second.grievanceId, citizenTwoId, firstAttemptId],
  )

  for (let index = 0; index < 10; index += 1) {
    await client.query(
      `INSERT INTO evidence (grievance_id, uploaded_by, storage_key, original_filename, media_type, size_bytes, sha256)
       VALUES ($1, $2, $3, 'synthetic.png', 'image/png', 100, $4)`,
      [second.grievanceId, citizenTwoId, `test/evidence-${index}`, 'c'.repeat(64)],
    )
  }
  await expectFailure(
    'database trigger rejects more than ten evidence files per grievance',
    `INSERT INTO evidence (grievance_id, uploaded_by, storage_key, original_filename, media_type, size_bytes, sha256)
     VALUES ($1, $2, 'test/evidence-eleven', 'synthetic.png', 'image/png', 100, repeat('d', 64))`,
    [second.grievanceId, citizenTwoId],
  )

  await client.query('SET CONSTRAINTS ALL IMMEDIATE')
  await client.query('ROLLBACK')
  console.info(`[db:test] Passed ${assertions} integrity assertions in an isolated schema.`)
} catch (error) {
  try { await client.query('ROLLBACK') } catch {}
  console.error(`[db:test] Failed: ${error.message}`)
  process.exitCode = 1
} finally {
  if (schemaCreated) {
    await client.query(`DROP SCHEMA "${schemaName}" CASCADE`)
    console.info('[db:test] Isolated temporary schema removed.')
  }
  client.release()
  await pool.end()
}


import { pool } from '../config/database.js'

const configuredThreshold = Number(process.env.PUBLIC_TRANSPARENCY_MIN_SAMPLE_SIZE ?? 5)

if (!Number.isInteger(configuredThreshold) || configuredThreshold < 1) {
  throw new Error('PUBLIC_TRANSPARENCY_MIN_SAMPLE_SIZE must be a positive integer.')
}

export const MIN_PUBLIC_SAMPLE_SIZE = configuredThreshold

const LIFECYCLE_STATUSES = [
  'FILED',
  'ASSIGNED',
  'IN_PROGRESS',
  'AWAITING_CITIZEN_VERIFICATION',
  'DISPUTED',
  'VERIFIED_RESOLVED',
]

function publicCount(value) {
  const count = Number(value) || 0
  const suppressed = count > 0 && count < MIN_PUBLIC_SAMPLE_SIZE
  return { count: suppressed ? null : count, suppressed }
}

function publicRate(numeratorValue, denominatorValue) {
  const numerator = Number(numeratorValue) || 0
  const denominator = Number(denominatorValue) || 0

  if (denominator < MIN_PUBLIC_SAMPLE_SIZE) {
    return { rate: null, numerator: null, denominator: null, reason: 'INSUFFICIENT_SAMPLE' }
  }

  const complement = denominator - numerator
  if (
    (numerator > 0 && numerator < MIN_PUBLIC_SAMPLE_SIZE) ||
    (complement > 0 && complement < MIN_PUBLIC_SAMPLE_SIZE)
  ) {
    return { rate: null, numerator: null, denominator: null, reason: 'SMALL_CELL_SUPPRESSED' }
  }

  return {
    rate: Math.round((numerator / denominator) * 1000) / 10,
    numerator,
    denominator,
    reason: null,
  }
}

function suppressComplementaryStatusCell(counts) {
  return new Set(
    Object.entries(counts)
      .filter(([, count]) => count > 0 && count < MIN_PUBLIC_SAMPLE_SIZE)
      .map(([status]) => status),
  )
}

function departmentRows(rows) {
  const counts = rows.map((row) => ({
    code: row.code,
    name: row.name,
    count: Number(row.count) || 0,
  }))

  const small = counts.filter(
    (row) => row.count > 0 && row.count < MIN_PUBLIC_SAMPLE_SIZE,
  )

  if (small.length) return { items: [], someWithheld: true }

  return {
    items: counts.filter((row) => row.count >= MIN_PUBLIC_SAMPLE_SIZE),
    someWithheld: false,
  }
}

function monthlySeries(rows, field) {
  const counts = rows.map((row) => Number(row[field]) || 0)
  const hasSmallCell = counts.some(
    (count) => count > 0 && count < MIN_PUBLIC_SAMPLE_SIZE,
  )

  return counts.map((count) => {
    const suppressed =
      hasSmallCell || (count > 0 && count < MIN_PUBLIC_SAMPLE_SIZE)

    return {
      count: suppressed ? null : count,
      suppressed,
    }
  })
}

export async function transparencySummary(db = pool, now = new Date()) {
  const [
    totalsResult,
    departmentsResult,
    ratesResult,
    disputeResult,
    durationResult,
    trendResult,
  ] = await Promise.all([
    db.query(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE status='FILED')::int AS filed,
      count(*) FILTER (WHERE status='ASSIGNED')::int AS assigned,
      count(*) FILTER (WHERE status='IN_PROGRESS')::int AS in_progress,
      count(*) FILTER (WHERE status='AWAITING_CITIZEN_VERIFICATION')::int AS awaiting,
      count(*) FILTER (WHERE status='DISPUTED')::int AS disputed,
      count(*) FILTER (WHERE status='VERIFIED_RESOLVED')::int AS verified
      FROM grievances`),

    db.query(`SELECT d.code,d.name,count(g.id)::int AS count
      FROM departments d LEFT JOIN grievances g ON g.target_department_id=d.id
      GROUP BY d.id,d.code,d.name ORDER BY d.name`),

    db.query(`WITH per_grievance AS (
      SELECT g.id,count(ra.id)::int AS attempt_count,
        coalesce(bool_or(cv.outcome='ACCEPT'),false) AS verified
      FROM grievances g
      LEFT JOIN resolution_attempts ra ON ra.grievance_id=g.id
      LEFT JOIN citizen_verifications cv ON cv.resolution_attempt_id=ra.id AND cv.grievance_id=g.id
      GROUP BY g.id
    )
    SELECT count(*) FILTER (WHERE attempt_count>0)::int AS attempted_grievances,
      count(*) FILTER (WHERE attempt_count>0 AND verified)::int AS verified_grievances
    FROM per_grievance`),

    db.query(`SELECT count(*)::int AS attempts,
      count(*) FILTER (WHERE status='DISPUTED')::int AS disputed_attempts
      FROM resolution_attempts`),

    db.query(`SELECT count(*)::int AS sample_size,
      avg(extract(epoch FROM (ra.submitted_at-g.sla_started_at))/3600.0) AS average_hours
      FROM resolution_attempts ra JOIN grievances g ON g.id=ra.grievance_id
      WHERE ra.attempt_number=1 AND g.sla_started_at IS NOT NULL AND ra.submitted_at>=g.sla_started_at`),

    db.query(`WITH months AS (
      SELECT generate_series(
        (date_trunc('month',$1::timestamptz AT TIME ZONE 'UTC')-(($2::int-1)*interval '1 month')) AT TIME ZONE 'UTC',
        date_trunc('month',$1::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC', interval '1 month'
      ) AS month_start
    )
    SELECT to_char(month_start AT TIME ZONE 'UTC','YYYY-MM') AS month,
      (SELECT count(*)::int FROM grievances g WHERE g.created_at>=months.month_start AND g.created_at<months.month_start+interval '1 month') AS filed,
      (SELECT count(*)::int FROM resolution_attempts ra WHERE ra.submitted_at>=months.month_start AND ra.submitted_at<months.month_start+interval '1 month') AS attempts
    FROM months ORDER BY month_start`, [now, 12]),
  ])

  const totalRow = totalsResult.rows[0]

  const rawStatusCounts = {
    FILED: Number(totalRow.filed) || 0,
    ASSIGNED: Number(totalRow.assigned) || 0,
    IN_PROGRESS: Number(totalRow.in_progress) || 0,
    AWAITING_CITIZEN_VERIFICATION: Number(totalRow.awaiting) || 0,
    DISPUTED: Number(totalRow.disputed) || 0,
    VERIFIED_RESOLVED: Number(totalRow.verified) || 0,
  }

  const complementaryStatuses = suppressComplementaryStatusCell(rawStatusCounts)
  const hasSmallStatusCell = complementaryStatuses.size > 0

  const total = hasSmallStatusCell
    ? { count: null, suppressed: true }
    : publicCount(totalRow.total)

  const departments = departmentRows(departmentsResult.rows)
  const rates = ratesResult.rows[0]
  const dispute = disputeResult.rows[0]
  const duration = durationResult.rows[0]
  const durationSampleSize = Number(duration.sample_size) || 0

  const filedTrend = monthlySeries(trendResult.rows, 'filed')
  const attemptTrend = monthlySeries(trendResult.rows, 'attempts')

  return {
    minimumSampleSize: MIN_PUBLIC_SAMPLE_SIZE,
    trendWindow: { months: 12, timezone: 'UTC' },
    totalGrievances: total,

    lifecycleCounts: LIFECYCLE_STATUSES.map((status) => {
      const cell = publicCount(rawStatusCounts[status])
      const suppressed = complementaryStatuses.has(status)

      return {
        status,
        count: suppressed ? null : cell.count,
        suppressed,
      }
    }),

    departments: departments.items,
    departmentCountsWithheld: departments.someWithheld,

    verifiedClosureRate: publicRate(
      rates.verified_grievances,
      rates.attempted_grievances,
    ),

    disputeRate: {
      ...publicRate(dispute.disputed_attempts, dispute.attempts),
      unit: 'resolution_attempts',
    },

    averageHoursToFirstResolutionAttempt: durationSampleSize < MIN_PUBLIC_SAMPLE_SIZE
      ? {
          hours: null,
          sampleSize: null,
          reason: durationSampleSize ? 'INSUFFICIENT_SAMPLE' : 'NO_DATA',
        }
      : {
          hours: Math.round(Number(duration.average_hours) * 10) / 10,
          sampleSize: durationSampleSize,
          reason: null,
        },

    monthly: trendResult.rows.map((row, index) => ({
      month: row.month,
      grievancesFiled: filedTrend[index],
      resolutionAttemptsSubmitted: attemptTrend[index],
    })),
  }
}

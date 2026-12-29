// Synthetic seed data for The Loop prototype. No real citizen data.

export const CATEGORIES = [
  { id: 'roads', label: 'Roads', dept: 'Pune Municipal Corp.', slaDays: 7, image: '/img/cat-roads.jpg?v=2' },
  { id: 'water', label: 'Water Supply', dept: 'Water Supply Board', slaDays: 3, image: '/img/cat-water.jpg' },
  { id: 'electricity', label: 'Electricity', dept: 'MSEDCL', slaDays: 2, image: '/img/cat-electricity.jpg' },
  { id: 'garbage', label: 'Garbage', dept: 'Solid Waste Dept.', slaDays: 2, image: '/img/cat-garbage.jpg' },
  { id: 'traffic', label: 'Traffic', dept: 'Traffic Police', slaDays: 5, image: '/img/cat-traffic.jpg' },
  { id: 'posters', label: 'Illegal Posters', dept: 'Pune Municipal Corp.', slaDays: 3, image: '/img/cat-posters.jpg' },
  { id: 'other', label: 'Other', dept: 'General Administration', slaDays: 7, image: '/img/cat-other.jpg' },
]


export const STATUS = {
  filed: { label: 'Filed', tone: 'blue', home: 'Complaint Filed' },
  assigned: { label: 'Assigned', tone: 'blue', home: 'Assigned to Officer' },
  in_progress: { label: 'In Progress', tone: 'amber', home: 'In Progress' },
  awaiting_verification: {
    label: 'Awaiting verification',
    tone: 'amber',
    home: 'Awaiting citizen verification',
  },
  resolved: { label: 'Resolved', tone: 'blue', home: 'Resolved' },
  verified: { label: 'Verified', tone: 'sage', home: 'Verified' },
  disputed: { label: 'Disputed', tone: 'danger', home: 'Disputed' },
}


export const OFFICERS = {
  'Pune Municipal Corp.': 'Rahul Sharma',
  'Water Supply Board': 'Sneha Patil',
  MSEDCL: 'Amit Deshmukh',
  'Solid Waste Dept.': 'Kavita Jadhav',
  'Traffic Police': 'Nitin Pawar',
  'General Administration': 'Meera Kulkarni',
}

export const PRIORITY = { High: 'danger', Medium: 'amber', Low: 'blue' }

const IMG = {
  road: '/img/thumb-road.jpg',
  water: '/img/thumb-water.jpg',
  light: '/img/thumb-light.jpg',
  mRoad: '/img/m-thumb-road.jpg',
  mWater: '/img/m-thumb-water.jpg',
  mLight: '/img/m-thumb-light.jpg',
}

const H = 3600 * 1000
const D = 24 * H

// Event helper: offsets are milliseconds from seed time.
function ev(seed, offset, title, note, actor) {
  return { at: new Date(seed + offset).toISOString(), title, note: note || '', actor: actor || 'System' }
}

export function buildSeed() {
  const now = Date.now()

  const roadTimeline = (seed, officer, dept) => [
    ev(seed, 0, 'Complaint Filed', 'Grievance recorded and tracking ID issued.', 'Citizen'),
    ev(seed, 1.3 * H, 'Assigned to ' + dept, 'Officer ' + officer + ' assigned. SLA clock started.', 'System'),
    ev(seed, 1.3 * D, 'Inspection Completed', 'Site inspected and repair estimate approved.', officer),
    ev(seed, 1.9 * D, 'Evidence Uploaded', '2 site photos attached to the action log.', officer),
    ev(seed, 2.95 * D, 'Awaiting Citizen Verification', 'Officer marked this case resolved. Your confirmation is required to close it.', officer),
  ]

  const g = [
    {
      id: 'GR-2026-78432',
      title: 'Road Repair – Ward 12',
      categoryId: 'roads',
      description: 'Large potholes near the market junction on Ward 12 main road. Two-wheelers are skidding daily.',
      dept: 'Pune Municipal Corp.',
      officer: 'Rahul Sharma',
      priority: 'High',
      status: 'resolved',
      filedAt: new Date(now - 3 * D).toISOString(),
      lastUpdateAt: new Date(now - 2 * H).toISOString(),
      slaDays: 7,
      image: IMG.road,
      mobileImage: IMG.mRoad,
      before: '/img/before.jpg',
      after: '/img/after.jpg',
      events: roadTimeline(now - 3 * D, 'Rahul Sharma', 'Pune Municipal Corp.'),
      resolution: {
        claimedAt: new Date(now - 2 * H).toISOString(),
        remark: 'Potholes filled and the road surface re-laid near the market junction. Flagged for citizen verification.',
        evidence: [{ name: 'ward12-after.jpg', size: '1.2 MB' }, { name: 'inspection-note.pdf', size: '240 KB' }],
      },
      verification: null,
      featured: true,
    },
    {
      id: 'GR-2026-77019',
      title: 'Water Supply Issue',
      categoryId: 'water',
      description: 'No tap water in C-block since morning. The main valve near the water tank is leaking.',
      dept: 'Water Supply Board',
      officer: 'Sneha Patil',
      priority: 'Medium',
      status: 'in_progress',
      filedAt: new Date(now - 1 * D).toISOString(),
      lastUpdateAt: new Date(now - 4 * H).toISOString(),
      slaDays: 3,
      image: IMG.water,
      mobileImage: IMG.mWater,
      events: [
        ev(now - 1 * D, 0, 'Complaint Filed', 'Grievance recorded and tracking ID issued.', 'Citizen'),
        ev(now - 1 * D, 0.8 * H, 'Assigned to Water Supply Board', 'Officer Sneha Patil assigned. SLA clock started.', 'System'),
        ev(now - 1 * D, 20 * H, 'Officer Responded', 'Valve repair scheduled for today. Tanker supply arranged for C-block.', 'Sneha Patil'),
      ],
      resolution: null,
      verification: null,
    },
    {
      id: 'GR-2026-76854',
      title: 'Street Light Not Working',
      categoryId: 'electricity',
      description: 'Street light on the corner of Lane 4 is off for a week. The whole lane is dark at night.',
      dept: 'MSEDCL',
      officer: 'Amit Deshmukh',
      priority: 'Medium',
      status: 'resolved',
      filedAt: new Date(now - 1.6 * D).toISOString(),
      lastUpdateAt: new Date(now - 5 * H).toISOString(),
      slaDays: 2,
      image: IMG.light,
      mobileImage: IMG.mLight,
      before: null,
      after: '/img/thumb-light.jpg',
      events: [
        ev(now - 1.6 * D, 0, 'Complaint Filed', 'Grievance recorded and tracking ID issued.', 'Citizen'),
        ev(now - 1.6 * D, 0.5 * H, 'Assigned to MSEDCL', 'Officer Amit Deshmukh assigned. SLA clock started.', 'System'),
        ev(now - 1.6 * D, 1.2 * D, 'Repair Completed', 'Faulty LED driver replaced and the light tested.', 'Amit Deshmukh'),
        ev(now - 1.6 * D, 1.39 * D, 'Awaiting Citizen Verification', 'Officer marked this case resolved. Your confirmation is required to close it.', 'Amit Deshmukh'),
      ],
      resolution: {
        claimedAt: new Date(now - 5 * H).toISOString(),
        remark: 'Replaced the faulty LED driver and tested the light on site.',
        evidence: [{ name: 'lane4-light.jpg', size: '860 KB' }],
      },
      verification: null,
    },
  ]

  const closed = [
    ['GR-2026-76410', 'Garbage Not Collected – Lane 4', 'garbage', 'Solid Waste Dept.', 'Kavita Jadhav', 6, 'Low', 'Truck route re-scheduled and lane cleared the same day.'],
    ['GR-2026-76188', 'Pothole on FC Road', 'roads', 'Pune Municipal Corp.', 'Rahul Sharma', 9, 'High', 'Cold mix patching completed on both lanes.'],
    ['GR-2026-75902', 'Waterlogging near Bus Stop', 'water', 'Water Supply Board', 'Sneha Patil', 12, 'Medium', 'Storm drain cleared and chamber cover repaired.'],
    ['GR-2026-75655', 'Broken Footpath – Ward 8', 'roads', 'Pune Municipal Corp.', 'Rahul Sharma', 16, 'Low', 'Damaged slabs replaced and edge kerb re-fixed.'],
    ['GR-2026-75501', 'Illegal Dumping on Open Plot', 'garbage', 'Solid Waste Dept.', 'Kavita Jadhav', 20, 'Medium', 'Waste cleared and a no-dumping board installed.'],
    ['GR-2026-75276', 'Street Light Flickering – Lane 2', 'electricity', 'MSEDCL', 'Amit Deshmukh', 24, 'Low', 'Loose feeder cable tightened and lamp replaced.'],
    ['GR-2026-75112', 'Traffic Signal Not Working', 'traffic', 'Traffic Police', 'Nitin Pawar', 28, 'High', 'Signal controller card replaced and timing re-set.'],
    ['GR-2026-74920', 'Leaking Water Pipe – Market Road', 'water', 'Water Supply Board', 'Sneha Patil', 36, 'Medium', 'Pipe joint sealed and road surface restored.'],
  ].map(([id, title, categoryId, dept, officer, days, priority, remark], i) => {
    const filed = now - days * D
    const cat = CATEGORIES.find((c) => c.id === categoryId)
    const claimed = filed + (cat.slaDays - 0.5) * D
    return {
      id,
      title,
      categoryId,
      description: title + '. Reported through the citizen portal with location and photos.',
      dept,
      officer,
      priority,
      status: 'verified',
      filedAt: new Date(filed).toISOString(),
      lastUpdateAt: new Date(claimed + 6 * H).toISOString(),
      slaDays: cat.slaDays,
      image: categoryId === 'roads' ? IMG.road : categoryId === 'water' ? IMG.water : categoryId === 'electricity' ? IMG.light : null,
      events: [
        ev(filed, 0, 'Complaint Filed', 'Grievance recorded and tracking ID issued.', 'Citizen'),
        ev(filed, 1 * H, 'Assigned to ' + dept, 'Officer ' + officer + ' assigned. SLA clock started.', 'System'),
        ev(filed, 1.2 * D, 'Action Recorded', remark, officer),
        ev(claimed, 0, 'Resolution Claimed', remark, officer),
        ev(claimed + 5 * H, 0, 'Citizen Verified', 'Citizen confirmed the fix. Case closed as Verified Resolved.', 'Citizen'),
      ],
      resolution: { claimedAt: new Date(claimed).toISOString(), remark, evidence: [{ name: 'site-photo-' + (i + 1) + '.jpg', size: '1.1 MB' }] },
      verification: { outcome: 'verified', at: new Date(claimed + 5 * H).toISOString(), note: 'Issue is fixed. Thank you.', rating: 5 },
      before: '/img/before.jpg',
      after: '/img/after.jpg',
    }
  })

  const disputed = {
    id: 'GR-2026-74006',
    title: 'Potholes on Station Road',
    categoryId: 'roads',
    description: 'Deep potholes near the station entrance. Water collects in them after rain.',
    dept: 'Pune Municipal Corp.',
    officer: 'Rahul Sharma',
    priority: 'High',
    status: 'disputed',
    filedAt: new Date(now - 32 * D).toISOString(),
    lastUpdateAt: new Date(now - 1 * D).toISOString(),
    slaDays: 7,
    image: IMG.road,
    events: [
      ev(now - 32 * D, 0, 'Complaint Filed', 'Grievance recorded and tracking ID issued.', 'Citizen'),
      ev(now - 32 * D, 1 * H, 'Assigned to Pune Municipal Corp.', 'Officer Rahul Sharma assigned. SLA clock started.', 'System'),
      ev(now - 30 * D, 0, 'Resolution Claimed', 'Area patched with cold mix.', 'Rahul Sharma'),
      ev(now - 29.5 * D, 0, 'Citizen Disputed Closure', 'Citizen reported that the potholes are still open. Case reopened for review.', 'Citizen'),
      ev(now - 1 * D, 0, 'Escalated to Review Officer', 'Repeated delay pattern detected. Flagged for departmental review.', 'System'),
    ],
    resolution: { claimedAt: new Date(now - 30 * D).toISOString(), remark: 'Area patched with cold mix.', evidence: [{ name: 'patch-work.jpg', size: '740 KB' }] },
    verification: { outcome: 'disputed', at: new Date(now - 29.5 * D).toISOString(), note: 'Potholes are still there.', rating: 1 },
  }

  return [...g, ...closed, disputed]
}

export const BASE_TREND = [
  { m: 'Jul', v: 81 },
  { m: 'Aug', v: 78 },
  { m: 'Sep', v: 84 },
  { m: 'Oct', v: 83 },
  { m: 'Nov', v: 88 },
]

export const BASE_DEPTS = [
  { name: 'PWD', full: 'Public Works Dept.', score: 98, icon: '/img/dept-pwd.jpg' },
  { name: 'PMC', full: 'Pune Municipal Corp.', score: 94 },
  { name: 'WSB', full: 'Water Supply Board', score: 91 },
  { name: 'SWD', full: 'Solid Waste Dept.', score: 93 },
  { name: 'MSEDCL', full: 'Electricity Board', score: 88 },
  { name: 'TP', full: 'Traffic Police', score: 85 },
]

export const BASE_NOTIFICATIONS = [
  { id: 'n1', text: 'Officer marked GR-2026-78432 as resolved. Verify or dispute the closure.', at: 'resolved', read: false },
  { id: 'n2', text: 'GR-2026-77019: Officer responded. A valve repair is scheduled for today.', at: 'in_progress', read: false },
  { id: 'n3', text: 'GR-2026-76854: Repair completed. Your confirmation is pending.', at: 'resolved', read: true },
]

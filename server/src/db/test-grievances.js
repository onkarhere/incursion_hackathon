import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp,readdir,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.JWT_SECRET ||= randomBytes(48).toString('base64url')
process.env.REFRESH_TOKEN_PEPPER ||= randomBytes(48).toString('base64url')
process.env.PUBLIC_TRANSPARENCY_MIN_SAMPLE_SIZE = '5'
process.env.EVIDENCE_STORAGE_PROVIDER = 'local'
const { env } = await import('../config/env.js')
const { default: pg } = await import('pg')
const { default: express } = await import('express')
const { runMigrations } = await import('./migrate.js')
const { signAccessToken } = await import('../auth/tokens.js')
const { createGrievanceRouter, createAssignmentRouter } = await import('../routes/grievance.routes.js')
const { createPublicGrievanceRouter } = await import('../routes/public-grievance.routes.js')
const { createTransparencyRouter } = await import('../routes/transparency.routes.js')
const { createOfficerRouter } = await import('../routes/officer.routes.js')
const { createCitizenResponseRouter } = await import('../routes/citizen-response.routes.js')
const { createEvidenceRouter,createEvidenceRetrievalRouter } = await import('../routes/evidence.routes.js')
const { evidencePath } = await import('../services/evidence.storage.js')
const { errorHandler } = await import('../middleware/errorHandler.js')
const { notFound } = await import('../middleware/notFound.js')
const { Pool } = pg
const schema = `loop_api_test_${randomUUID().replaceAll('-','')}`
const admin = new Pool(env.database)
const adminClient = await admin.connect()
let db, server, created = false, checks = 0
let storageDirectory
const assert = (ok, label) => { checks += 1; if (!ok) throw new Error(`Assertion failed: ${label}`) }
async function request(base,path,{method='GET',token,body}={}) {
  const headers = {}; if(token) headers.authorization=`Bearer ${token}`
  if(body!==undefined) headers['content-type']='application/json'
  const response=await fetch(`${base}${path}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body)})
  return {response,payload:await response.json()}
}
async function multipartRequest(base,path,{token,files=[],fields={}}={}) {
  const form=new FormData()
  for(const file of files) form.append('files',new Blob([file.buffer],{type:file.type}),file.name)
  for(const [key,value] of Object.entries(fields)) form.append(key,value)
  const headers={}; if(token) headers.authorization=`Bearer ${token}`
  const response=await fetch(`${base}${path}`,{method:'POST',headers,body:form})
  return {response,payload:await response.json()}
}
async function rawRequest(base,path,{token}={}) {
  const headers={}; if(token) headers.authorization=`Bearer ${token}`
  const response=await fetch(`${base}${path}`,{headers})
  return {response,buffer:Buffer.from(await response.arrayBuffer())}
}
try {
  console.warn(`[grievance:test] Isolated schema ${schema}; only this generated schema will be dropped.`)
  await adminClient.query(`CREATE SCHEMA "${schema}"`); created=true
  await adminClient.query(`SET search_path TO "${schema}", public`)
  await runMigrations(adminClient)
  db = new Pool({...env.database,options:`-c search_path=${schema},public`})
  storageDirectory=await mkdtemp(join(tmpdir(),'loop-evidence-test-'))
  const citizen=randomUUID(), otherCitizen=randomUUID(), assigner=randomUUID(), officer=randomUUID(), otherOfficer=randomUUID(), oversight=randomUUID()
  const dept=randomUUID(), otherDept=randomUUID(), roads=randomUUID(), water=randomUUID()
  for (const [id,role,email] of [[citizen,'CITIZEN','citizen'],[otherCitizen,'CITIZEN','other'],[assigner,'ASSIGNER','assigner'],[officer,'OFFICER','officer'],[otherOfficer,'OFFICER','other-officer'],[oversight,'OVERSIGHT','oversight']])
    await db.query('INSERT INTO users(id,email,password_hash,role) VALUES($1,$2,$3,$4)',[id,`${email}-${id}@test.local`,'fixture-hash',role])
  await db.query('INSERT INTO citizens(user_id,full_name) VALUES($1,$2),($3,$4)',[citizen,'Synthetic Citizen',otherCitizen,'Other Citizen'])
  await db.query('INSERT INTO departments(id,code,name) VALUES($1,$2,$3),($4,$5,$6)',[dept,'API1','Roads Dept',otherDept,'API2','Water Dept'])
  await db.query('INSERT INTO officers(user_id,department_id,display_name) VALUES($1,$2,$3),($4,$5,$6)',[officer,dept,'Officer One',otherOfficer,otherDept,'Officer Two'])
  const posters = randomUUID()
  await db.query("INSERT INTO sla_rules(id,name,category,department_id,resolution_hours,followup_hours) VALUES($1,'API roads','roads',$2,48,48),($3,'API water','water',$4,72,48),($5,'API posters','posters',$2,72,48)",[roads,dept,water,otherDept,posters])
  const sessions={}; for(const [id,role] of [[citizen,'CITIZEN'],[otherCitizen,'CITIZEN'],[assigner,'ASSIGNER'],[officer,'OFFICER'],[otherOfficer,'OFFICER'],[oversight,'OVERSIGHT']]) {
    const sid=randomUUID(); await db.query("INSERT INTO auth_sessions(id,user_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",[sid,id,randomBytes(32).toString('hex')]); sessions[role+(id===otherCitizen||id===otherOfficer?'2':'')]=signAccessToken({userId:id,role,sessionId:sid})
  }
  const app=express(); app.use(express.json()); app.use((req,_res,next)=>{req.requestId=randomUUID();next()})
  app.use('/api/grievances',createGrievanceRouter(db)); app.use('/api/grievances',createCitizenResponseRouter(db)); app.use('/api',createEvidenceRouter(db,storageDirectory)); app.use('/api/evidence',createEvidenceRetrievalRouter(db,storageDirectory)); app.use('/api/assignments',createAssignmentRouter(db)); app.use('/api/public/grievances',createPublicGrievanceRouter(db)); app.use('/api/public/transparency',createTransparencyRouter(db)); app.use('/api/officer',createOfficerRouter(db)); app.use(notFound); app.use(errorHandler)
  server=app.listen(0,'127.0.0.1'); await new Promise((resolve)=>server.once('listening',resolve)); const base=`http://127.0.0.1:${server.address().port}`
  const payload={category:'roads',title:'Pothole outside my home',description:'Large pothole creates a hazard for road users.',location:{address:'Example Road, near park',city:'Pune'}}
  const filed=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:payload})
  assert(filed.response.status===201 && filed.payload.data.status==='FILED','citizen filing persists a FILED grievance')
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(filed.payload.data.id),'successful filing returns a UUID')
  const record=(await db.query('SELECT * FROM grievances WHERE tracking_id=$1',[filed.payload.data.trackingId])).rows[0]
  assert(filed.payload.data.id===record.id,'filing response id matches the newly created database record')
  assert(filed.payload.data.trackingId===record.tracking_id,'filing response preserves the generated tracking ID')
  assert(filed.payload.data.status===record.status && filed.payload.data.category===record.category && filed.payload.data.title===record.title
    && filed.payload.data.description===record.description && filed.payload.data.department==='Roads Dept'
    && filed.payload.data.createdAt && filed.payload.data.version===1,'filing response preserves existing fields and formats')
  assert(record.sla_rule_id===roads && record.target_department_id===dept && record.sla_started_at===null,'filing records category route and leaves SLA clock stopped')
  const posterPayload = {
    ...payload,
    category: 'posters',
    title: 'Illegal posters on public property',
    description: 'Unauthorised posters have been placed on public property.',
  }
  const posterFiled = await request(base, '/api/grievances', {
    method: 'POST',
    token: sessions.CITIZEN,
    body: posterPayload,
  })
  assert(posterFiled.response.status === 201, 'citizen can file an Illegal Posters grievance')
  assert(posterFiled.payload.data.category === 'posters'
    && posterFiled.payload.data.department === 'Roads Dept',
    'Illegal Posters grievance routes to its configured PMC department')
  const posterRecord = (await db.query(
    'SELECT g.*, sr.resolution_hours FROM grievances g JOIN sla_rules sr ON sr.id = g.sla_rule_id WHERE g.id = $1',
    [posterFiled.payload.data.id],
  )).rows[0]
  assert(posterRecord.resolution_hours === 72
    && posterRecord.target_department_id === dept
    && posterRecord.sla_started_at === null,
    'Illegal Posters uses the 72-hour rule and starts its SLA only after assignment')
  const jpg={name:'citizen-photo.jpg',type:'image/jpeg',buffer:Buffer.from([0xff,0xd8,0xff,0xe0,0x00])}
  const png={name:'citizen-photo.png',type:'image/png',buffer:Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00])}
  const pdf={name:'citizen-report.pdf',type:'application/pdf',buffer:Buffer.from('%PDF-1.7\nsynthetic evidence')}
  const uploaded=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,files:[jpg,png,pdf]})
  assert(uploaded.response.status===201 && uploaded.payload.data.items.length===3
    && uploaded.payload.data.items.map((item)=>item.mediaType).sort().join(',')==='application/pdf,image/jpeg,image/png'
    && !JSON.stringify(uploaded.payload).includes('storageKey'),'citizen JPG, PNG and PDF uploads return safe metadata')
  const citizenEvidenceId=uploaded.payload.data.items[0].id
  const downloaded=await rawRequest(base,`/api/evidence/${citizenEvidenceId}`,{token:sessions.CITIZEN})
  assert(downloaded.response.status===200 && downloaded.response.headers.get('content-type')==='image/jpeg' && downloaded.response.headers.get('content-disposition').includes('attachment')
    && downloaded.buffer.equals(jpg.buffer),'owner retrieves the original evidence bytes with safe download headers')
  assert((await request(base,`/api/evidence/${citizenEvidenceId}`,{token:sessions.CITIZEN2})).response.status===404,'another citizen cannot retrieve private evidence')
  assert((await request(base,`/api/evidence/${citizenEvidenceId}`)).response.status===401,'unauthenticated evidence retrieval is rejected')
  const mismatch=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,files:[{name:'mismatch.jpg',type:'image/jpeg',buffer:Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])}]})
  assert(mismatch.response.status===400,'mismatched extension, MIME and signature are rejected')
  const unsupported=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,files:[{name:'clip.mp4',type:'video/mp4',buffer:Buffer.from('not allowed')}]})
  assert(unsupported.response.status===400,'video and unsupported MIME types are rejected')
  const tooMany=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,files:Array.from({length:5},(_,i)=>({...jpg,name:`extra-${i}.jpg`}))})
  assert(tooMany.response.status===400,'more than four files in a request are rejected')
  const oversized=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,files:[{...jpg,name:'large.jpg',buffer:Buffer.concat([jpg.buffer,Buffer.alloc(10*1024*1024)])}]})
  assert(oversized.response.status===413,'files above 10 MB are rejected')
  assert((await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN2,files:[jpg]})).response.status===404,'non-owner cannot upload evidence')
  const invalidPathRejected=(()=>{try{evidencePath(storageDirectory,'../../outside.jpg');return false}catch{return true}})()
  assert(invalidPathRejected,'storage key path traversal is rejected')
  const fourFiles=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,
    files:Array.from({length:4},(_,i)=>({...jpg,name:`citizen-${i}.jpg`}))})
  assert(fourFiles.response.status===201 && fourFiles.payload.data.items.length===4,'four-file upload request succeeds')
  const bad=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:{...payload,location:{}}})
  assert(bad.response.status===400,'invalid filing location is rejected')
  assert((await request(base,'/api/grievances',{method:'POST',token:sessions.OFFICER,body:payload})).response.status===403,'officer cannot file as citizen')
  assert((await request(base,'/api/grievances',{method:'POST',token:sessions.ASSIGNER,body:payload})).response.status===403,'assigner cannot file as citizen')
  assert((await request(base,'/api/grievances',{method:'POST',token:sessions.OVERSIGHT,body:payload})).response.status===403,'oversight cannot file as citizen')
  const list=await request(base,'/api/grievances/mine',{token:sessions.CITIZEN})
  assert(list.payload.data.total===2
    && list.payload.data.items.some((item)=>item.trackingId===filed.payload.data.trackingId),
    'citizen list contains own grievances')
  assert((await request(base,`/api/grievances/${record.id}`,{token:sessions.CITIZEN2})).response.status===404,'other citizen cannot read private grievance')
  const pub=await request(base,`/api/public/grievances/${record.tracking_id}`)
  assert(pub.response.status===200 && !JSON.stringify(pub.payload).includes('Example Road') && !JSON.stringify(pub.payload).includes(citizen),'public tracking excludes exact location and citizen identity')
  assert((await request(base,`/api/public/grievances/${record.tracking_id}`)).payload.data.department==='Roads Dept','public tracking shows the routed department')
  assert((await request(base,'/api/public/grievances/GR-2099-999999')).response.status===404,'unknown tracking ID returns not found')
  const assignPath=`/api/assignments/${record.id}/assign`
  const initial=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:1}})
  assert(initial.response.status===200 && initial.payload.data.status==='ASSIGNED','assigner performs initial assignment')
  const after=(await db.query('SELECT * FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(after.sla_started_at && new Date(after.sla_deadline_at)-new Date(after.sla_started_at)===48*3600000,'first assignment starts configured original SLA exactly once')
  assert((await request(base,`/api/grievances/${record.id}`,{token:sessions.OFFICER2})).response.status===404,'unassigned officer cannot read grievance')
  assert((await request(base,`/api/grievances/${record.id}`,{token:sessions.OFFICER})).response.status===200,'assigned officer can read grievance')
  const ineligible=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:otherOfficer,departmentId:dept,expectedVersion:2,handoffReason:'Wrong department'}})
  assert(ineligible.response.status===400,'officer from another department is rejected')
  const wrong=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:otherOfficer,departmentId:otherDept,expectedVersion:2,handoffReason:'Reroute'}})
  assert(wrong.response.status===200,'assigner may transfer to another valid department officer')
  assert((await multipartRequest(base,`/api/officer/grievances/${record.id}/evidence`,{token:sessions.OFFICER,files:[jpg]})).response.status===404,'transferred-away officer cannot upload evidence')
  const transferred=(await db.query('SELECT * FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(transferred.sla_started_at.getTime()===after.sla_started_at.getTime() && transferred.sla_deadline_at.getTime()===after.sla_deadline_at.getTime(),'transfer leaves original SLA timestamps unchanged')
  const conflict=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:2,handoffReason:'stale'}})
  assert(conflict.response.status===409,'stale concurrent assignment version is rejected')
  const secondFiled=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:payload})
  const secondRecord=(await db.query('SELECT id FROM grievances WHERE tracking_id=$1',[secondFiled.payload.data.trackingId])).rows[0]
  const concurrent=await Promise.all([officer,officer].map((selected)=>request(base,`/api/assignments/${secondRecord.id}/assign`,{method:'POST',token:sessions.ASSIGNER,
    body:{officerId:selected,departmentId:dept,expectedVersion:1}})))
  assert(concurrent.filter((r)=>r.response.status===200).length===1 && concurrent.filter((r)=>r.response.status===409).length===1,'simultaneous assignments serialize and only one wins')
  const storageBeforeFailure=await readdir(storageDirectory)
  await db.query(`CREATE FUNCTION reject_test_evidence_row() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.original_filename='db-fail.png' THEN RAISE EXCEPTION 'test evidence insert failure'; END IF; RETURN NEW; END $$`)
  await db.query('CREATE TRIGGER reject_test_evidence_row BEFORE INSERT ON evidence FOR EACH ROW EXECUTE FUNCTION reject_test_evidence_row()')
  const partialFailure=await multipartRequest(base,`/api/officer/grievances/${secondRecord.id}/evidence`,{token:sessions.OFFICER,
    files:[jpg,{name:'db-fail.png',type:'image/png',buffer:Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])}]})
  const storageAfterFailure=await readdir(storageDirectory)
  const partialRows=await db.query('SELECT count(*)::int n FROM evidence WHERE grievance_id=$1',[secondRecord.id])
  assert(partialFailure.response.status===500 && partialRows.rows[0].n===0 && storageBeforeFailure.length===storageAfterFailure.length,
    'database failure in a multi-file upload rolls back rows and removes all written files')
  await db.query('DROP TRIGGER reject_test_evidence_row ON evidence'); await db.query('DROP FUNCTION reject_test_evidence_row()')
  await db.query(`CREATE FUNCTION reject_test_assignment_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='ASSIGNED' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$`)
  await db.query('CREATE TRIGGER reject_test_assignment_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_test_assignment_audit()')
  const thirdFiled=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:payload})
  const thirdRecord=(await db.query('SELECT id FROM grievances WHERE tracking_id=$1',[thirdFiled.payload.data.trackingId])).rows[0]
  const rollback=await request(base,`/api/assignments/${thirdRecord.id}/assign`,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:1}})
  const rolledBack=(await db.query('SELECT status,current_assignment_id FROM grievances WHERE id=$1',[thirdRecord.id])).rows[0]
  assert(rollback.response.status===500 && rolledBack.status==='FILED' && rolledBack.current_assignment_id===null,'assignment transaction rolls back when audit persistence fails')
  await db.query('DROP TRIGGER reject_test_assignment_audit ON audit_events'); await db.query('DROP FUNCTION reject_test_assignment_audit()')
  const audit=await db.query('SELECT count(*)::int n FROM audit_events WHERE grievance_id=$1',[record.id])
  assert(audit.rows[0].n===10,'filing, assignment, transfer and evidence changes are audited')
  const oldQueue=await request(base,'/api/officer/grievances',{token:sessions.OFFICER})
  const currentQueue=await request(base,'/api/officer/grievances',{token:sessions.OFFICER2})
  assert(!oldQueue.payload.data.items.some((item)=>item.id===record.id) && currentQueue.payload.data.items.some((item)=>item.id===record.id),'officer queue includes current assignments only')
  assert((await request(base,`/api/officer/grievances/${record.id}`,{token:sessions.OFFICER})).response.status===404,'transferred-away officer loses grievance access')
  const detail=await request(base,`/api/officer/grievances/${record.id}`,{token:sessions.OFFICER2})
  assert(detail.response.status===200 && Array.isArray(detail.payload.data.actions) && Array.isArray(detail.payload.data.resolutionAttempts),'current officer receives authorised grievance history')
  assert((await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.ASSIGNER,body:{actionType:'INSPECTION',note:'Checked the site.',expectedVersion:3}})).response.status===403,'assigner cannot use officer workspace mutations')
  const action=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,body:{actionType:'INSPECTION',note:'Inspected the reported pothole.',expectedVersion:3}})
  assert(action.response.status===201 && action.payload.data.version===4,'officer action is recorded and advances the grievance version')
  const officerUpload=await multipartRequest(base,`/api/officer/grievances/${record.id}/evidence`,{token:sessions.OFFICER2,
    files:[{...pdf,name:'officer-report.pdf'}],fields:{officerActionId:action.payload.data.id}})
  assert(officerUpload.response.status===201 && officerUpload.payload.data.items[0].officerActionId===action.payload.data.id,'current officer uploads PDF associated with the current action')
  const officerEvidenceId=officerUpload.payload.data.items[0].id
  const citizenDetail=await request(base,`/api/grievances/${record.id}`,{token:sessions.CITIZEN})
  assert(citizenDetail.response.status===200 && citizenDetail.payload.data.actions.some((item)=>item.id===action.payload.data.id)
    && citizenDetail.payload.data.evidence.some((item)=>item.id===officerEvidenceId && item.officerActionId===action.payload.data.id),
    'citizen grievance details include actual officer actions and safe evidence metadata')
  assert((await rawRequest(base,`/api/evidence/${officerEvidenceId}`,{token:sessions.OFFICER2})).response.status===200,'current officer can retrieve associated evidence')
  assert((await rawRequest(base,`/api/evidence/${officerEvidenceId}`,{token:sessions.OFFICER})).response.status===404,'former officer cannot retrieve evidence after transfer')
  assert((await rawRequest(base,`/api/evidence/${officerEvidenceId}`,{token:sessions.ASSIGNER})).response.status===200,'assigner can retrieve evidence for an open case')
  assert((await rawRequest(base,`/api/evidence/${officerEvidenceId}`,{token:sessions.OVERSIGHT})).response.status===404,'oversight cannot retrieve private grievance evidence')
  assert((await request(base,`/api/grievances/${record.id}`,{token:sessions.OVERSIGHT})).response.status===404,'oversight cannot access private grievance details through the generic case route')
  const invalidAction=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,body:{actionType:'',note:'x',expectedVersion:4}})
  assert(invalidAction.response.status===400,'invalid action payload is rejected')
  const invalidEvidence=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,
    body:{actionType:'INSPECTION',note:'Should roll back.',evidenceIds:[randomUUID()],expectedVersion:4}})
  const actionCount=await db.query('SELECT count(*)::int n FROM officer_actions WHERE grievance_id=$1',[record.id])
  const stableVersion=await db.query('SELECT version FROM grievances WHERE id=$1',[record.id])
  assert(invalidEvidence.response.status===400 && actionCount.rows[0].n===1 && stableVersion.rows[0].version===4,'invalid evidence reference rolls back action and version changes')
  const lastTwo=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,
    files:Array.from({length:2},(_,i)=>({...jpg,name:`last-${i}.jpg`}))})
  assert(lastTwo.response.status===201,'grievance accepts evidence up to its ten-file limit')
  const overTotal=await multipartRequest(base,`/api/grievances/${record.id}/evidence`,{token:sessions.CITIZEN,files:[jpg]})
  assert(overTotal.response.status===409 && overTotal.payload.error.code==='EVIDENCE_LIMIT_REACHED','eleventh grievance evidence file is rejected')
  const attempt=await request(base,`/api/officer/grievances/${record.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER2,body:{claimText:'Pothole was filled and the surface inspected.',expectedVersion:4}})
  assert(attempt.response.status===201 && attempt.payload.data.attemptNumber===1 && attempt.payload.data.grievanceStatus==='AWAITING_CITIZEN_VERIFICATION','officer submits a resolution attempt for citizen verification')
  const citizenAttemptView=await request(base,`/api/grievances/${record.id}`,{token:sessions.CITIZEN})
  assert(citizenAttemptView.payload.data.resolutionAttempts[0].id===attempt.payload.data.id && citizenAttemptView.payload.data.resolutionAttempts[0].status==='SUBMITTED','citizen can inspect the exact pending resolution attempt')
  const afterAttempt=(await db.query('SELECT * FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(afterAttempt.sla_stopped_at && afterAttempt.sla_stopped_at.getTime()===new Date(attempt.payload.data.submittedAt).getTime(),'first attempt stops department SLA at authoritative submission time')
  assert((await request(base,`/api/officer/grievances/${record.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER2,body:{claimText:'Duplicate pending attempt.',expectedVersion:5}})).response.status===409,'pending citizen verification blocks duplicate attempts')
  const responseAt=new Date()
  const disputeClient=await db.connect()
  try {
    await disputeClient.query('BEGIN')
    await disputeClient.query(`INSERT INTO citizen_verifications(resolution_attempt_id,grievance_id,citizen_id,outcome,note,responded_at)
      VALUES($1,$2,$3,'DISPUTE','The repair did not last.', $4)`,[attempt.payload.data.id,record.id,citizen,responseAt])
    await disputeClient.query(`INSERT INTO disputes(resolution_attempt_id,grievance_id,citizen_id,reason_code,explanation,created_at)
      VALUES($1,$2,$3,'NOT_FIXED','The repair did not last.',$4)`,[attempt.payload.data.id,record.id,citizen,responseAt])
    await disputeClient.query("UPDATE resolution_attempts SET status='DISPUTED',responded_at=$2 WHERE id=$1",[attempt.payload.data.id,responseAt])
    await disputeClient.query("UPDATE grievances SET status='DISPUTED',version=version+1 WHERE id=$1",[record.id])
    await disputeClient.query('COMMIT')
  } catch(error) { await disputeClient.query('ROLLBACK'); throw error } finally { disputeClient.release() }
  const disputed=(await db.query('SELECT version FROM grievances WHERE id=$1',[record.id])).rows[0]
  const followupAction=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,
    body:{actionType:'REINSPECTION',note:'Rechecked the repair and scheduled a durable fix.',expectedVersion:disputed.version}})
  const followup=await db.query('SELECT followup_completed_at FROM disputes WHERE resolution_attempt_id=$1',[attempt.payload.data.id])
  assert(followupAction.response.status===201 && followupAction.payload.data.status==='IN_PROGRESS' && followup.rows[0].followup_completed_at,'disputed action returns grievance to IN_PROGRESS and completes follow-up clock')
  const subsequent=await request(base,`/api/officer/grievances/${record.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER2,
    body:{claimText:'Durable repairs completed and inspected.',expectedVersion:followupAction.payload.data.version}})
  const histories=await db.query('SELECT attempt_number,status FROM resolution_attempts WHERE grievance_id=$1 ORDER BY attempt_number',[record.id])
  const afterSubsequent=(await db.query('SELECT sla_stopped_at FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(subsequent.response.status===201 && subsequent.payload.data.attemptNumber===2 && histories.rows[0].status==='DISPUTED' && histories.rows[1].status==='SUBMITTED','subsequent attempt preserves disputed attempt history')
  assert(afterSubsequent.sla_stopped_at.getTime()===afterAttempt.sla_stopped_at.getTime(),'subsequent attempt does not restart original SLA')
  const invalidRating=await request(base,`/api/grievances/${record.id}/verification`,{method:'POST',token:sessions.CITIZEN,body:{rating:6,expectedVersion:subsequent.payload.data.version}})
  assert(invalidRating.response.status===400,'invalid verification rating is rejected')
  const invalidComment=await request(base,`/api/grievances/${record.id}/verification`,{method:'POST',token:sessions.CITIZEN,body:{comment:'x'.repeat(1001),expectedVersion:subsequent.payload.data.version}})
  assert(invalidComment.response.status===400,'overlong verification comment is rejected')
  const accepted=await request(base,`/api/grievances/${record.id}/verification`,{method:'POST',token:sessions.CITIZEN,
    body:{rating:5,comment:'The durable repair is complete.',expectedVersion:subsequent.payload.data.version}})
  assert(accepted.response.status===200 && accepted.payload.data.status==='VERIFIED_RESOLVED' && accepted.payload.data.resolutionAttempt.attemptNumber===2,'citizen accepts the current submitted resolution')
  const preserved=await request(base,`/api/grievances/${record.id}`,{token:sessions.CITIZEN})
  assert(preserved.payload.data.resolutionAttempts.length===2 && preserved.payload.data.resolutionAttempts[0].dispute.reasonCode==='NOT_FIXED'
    && preserved.payload.data.resolutionAttempts[1].verification.outcome==='ACCEPT','citizen history preserves previous dispute and later acceptance')
  assert((await request(base,`/api/grievances/${record.id}/verification`,{method:'POST',token:sessions.CITIZEN,body:{expectedVersion:accepted.payload.data.version}})).response.status===409,'duplicate verification is rejected')
  assert((await request(base,`/api/grievances/${record.id}/disputes`,{method:'POST',token:sessions.CITIZEN,body:{reasonCode:'WORK_NOT_DONE',expectedVersion:accepted.payload.data.version}})).response.status===409,'verified attempt cannot later be disputed')
  assert((await request(base,`/api/grievances/${record.id}/verification`,{method:'POST',token:sessions.CITIZEN2,body:{expectedVersion:accepted.payload.data.version}})).response.status===404,'another citizen cannot verify the grievance')
  assert((await request(base,`/api/grievances/${record.id}/disputes`,{method:'POST',token:sessions.OFFICER2,body:{reasonCode:'WORK_NOT_DONE',expectedVersion:accepted.payload.data.version}})).response.status===403,'officer cannot respond as the citizen')
  assert((await request(base,`/api/grievances/${record.id}/verification`,{method:'POST',body:{expectedVersion:accepted.payload.data.version}})).response.status===401,'unauthenticated verification is rejected')
  const responseAudit=await db.query("SELECT count(*)::int n FROM audit_events WHERE grievance_id=$1 AND event_type='CITIZEN_ACCEPTED'",[record.id])
  assert(responseAudit.rows[0].n===1,'acceptance creates its audit event')
  assert((await request(base,`/api/grievances/${thirdRecord.id}/verification`,{method:'POST',token:sessions.CITIZEN,body:{expectedVersion:1}})).response.status===409,'grievance without a pending attempt cannot be verified')
  const resolutionRace=await Promise.all([1,2].map(()=>request(base,`/api/officer/grievances/${secondRecord.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER,
    body:{claimText:'The water supply is restored and checked.',expectedVersion:2}})))
  assert(resolutionRace.filter((r)=>r.response.status===201).length===1 && resolutionRace.filter((r)=>r.response.status===409).length===1,'concurrent resolution submissions produce one attempt and one conflict')
  const noResponse=await db.query(`SELECT g.status,ra.status AS attempt_status,count(cv.id)::int AS responses FROM grievances g
    JOIN resolution_attempts ra ON ra.grievance_id=g.id LEFT JOIN citizen_verifications cv ON cv.grievance_id=g.id
    WHERE g.id=$1 GROUP BY g.status,ra.status`,[secondRecord.id])
  assert(noResponse.rows[0].status==='AWAITING_CITIZEN_VERIFICATION' && noResponse.rows[0].attempt_status==='SUBMITTED' && noResponse.rows[0].responses===0,'silence leaves the attempt pending without a verification')
  const badReason=await request(base,`/api/grievances/${secondRecord.id}/disputes`,{method:'POST',token:sessions.CITIZEN,body:{reasonCode:'OTHER',expectedVersion:3}})
  assert(badReason.response.status===400,'unsupported dispute reason is rejected')
  const badExplanation=await request(base,`/api/grievances/${secondRecord.id}/disputes`,{method:'POST',token:sessions.CITIZEN,
    body:{reasonCode:'WORK_NOT_DONE',explanation:'x'.repeat(1001),expectedVersion:3}})
  assert(badExplanation.response.status===400,'overlong dispute explanation is rejected')
  assert((await request(base,`/api/grievances/${secondRecord.id}/disputes`,{method:'POST',token:sessions.CITIZEN2,body:{reasonCode:'WORK_NOT_DONE',expectedVersion:3}})).response.status===404,'another citizen cannot dispute the grievance')
  const disputedResponse=await request(base,`/api/grievances/${secondRecord.id}/disputes`,{method:'POST',token:sessions.CITIZEN,
    body:{reasonCode:'PARTIALLY_FIXED',expectedVersion:3}})
  assert(disputedResponse.response.status===200 && disputedResponse.payload.data.status==='DISPUTED' && disputedResponse.payload.data.dispute.explanation===null,'citizen disputes with an optional explanation')
  assert((await request(base,`/api/grievances/${secondRecord.id}/disputes`,{method:'POST',token:sessions.CITIZEN,body:{reasonCode:'PROBLEM_RETURNED',expectedVersion:4}})).response.status===409,'duplicate dispute is rejected')
  assert((await request(base,`/api/grievances/${secondRecord.id}/verification`,{method:'POST',token:sessions.CITIZEN,body:{expectedVersion:4}})).response.status===409,'disputed attempt cannot later be accepted')
  const disputeAudit=await db.query("SELECT count(*)::int n FROM audit_events WHERE grievance_id=$1 AND event_type='CITIZEN_DISPUTED'",[secondRecord.id])
  assert(disputeAudit.rows[0].n===1,'dispute creates its audit event')
  const thirdAssignment=await request(base,`/api/assignments/${thirdRecord.id}/assign`,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:1}})
  const thirdAttempt=await request(base,`/api/officer/grievances/${thirdRecord.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER,
    body:{claimText:'The reported issue has been inspected and repaired.',expectedVersion:thirdAssignment.payload.data.version}})
  const competing=await Promise.all([
    request(base,`/api/grievances/${thirdRecord.id}/verification`,{method:'POST',token:sessions.CITIZEN,body:{expectedVersion:thirdAttempt.payload.data.version,rating:4}}),
    request(base,`/api/grievances/${thirdRecord.id}/disputes`,{method:'POST',token:sessions.CITIZEN,body:{expectedVersion:thirdAttempt.payload.data.version,reasonCode:'WORK_NOT_DONE'}}),
  ])
  assert(competing.filter((r)=>r.response.status===200).length===1 && competing.filter((r)=>r.response.status===409).length===1,'concurrent accept and dispute requests allow exactly one response')
  const responseCount=await db.query('SELECT count(*)::int n FROM citizen_verifications WHERE grievance_id=$1',[thirdRecord.id])
  assert(responseCount.rows[0].n===1,'concurrent response race persists exactly one verification')

  const smallPublic=await request(base,'/api/public/transparency')
  assert(smallPublic.response.status===200 && smallPublic.payload.data.minimumSampleSize===5,'transparency aggregate is publicly readable and declares its privacy threshold')
  assert(smallPublic.payload.data.totalGrievances.count===null && smallPublic.payload.data.totalGrievances.suppressed
    && smallPublic.payload.data.departments.length===0 && smallPublic.payload.data.departmentCountsWithheld,'transparency suppresses small total and department groups')
  assert(smallPublic.payload.data.lifecycleCounts.filter((cell)=>cell.count!==0).every((cell)=>cell.count===null&&cell.suppressed)
    && smallPublic.payload.data.monthly.every((month)=>month.grievancesFiled.suppressed&&month.resolutionAttemptsSubmitted.suppressed),'transparency suppresses cross-inferable small status and monthly series cells')
  assert(smallPublic.payload.data.verifiedClosureRate.reason==='INSUFFICIENT_SAMPLE'
    && smallPublic.payload.data.disputeRate.reason==='INSUFFICIENT_SAMPLE'
    && smallPublic.payload.data.averageHoursToFirstResolutionAttempt.reason==='INSUFFICIENT_SAMPLE','transparency marks low-sample rates and duration unavailable')
  const privateKeys=/citizenId|citizen_id|trackingId|tracking_id|email|phone|address|latitude|longitude|description|claimText|claim_text|officerId|officer_id|grievanceId|grievance_id|storageKey|storage_key/i
  assert(!privateKeys.test(JSON.stringify(smallPublic.payload.data)),'transparency response contains aggregates only and no private grievance fields')
  assert((await request(base,'/api/public/transparency',{method:'POST'})).response.status===404,'transparency endpoint exposes no mutation route')

  for (let index=0;index<10;index+=1) {
    const filedAggregate=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:{...payload,
      title:`Aggregate fixture ${index+1}`,description:'Synthetic test fixture for public aggregate calculations.',location:{address:`Aggregate test location ${index+1}`}}})
    assert(filedAggregate.response.status===201,'aggregate fixture grievance is filed')
    const grievanceId=filedAggregate.payload.data.id
    const assignment=await request(base,`/api/assignments/${grievanceId}/assign`,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:filedAggregate.payload.data.version}})
    assert(assignment.response.status===200,'aggregate fixture grievance is assigned')
    const attempt=await request(base,`/api/officer/grievances/${grievanceId}/resolution-attempts`,{method:'POST',token:sessions.OFFICER,
      body:{claimText:'Synthetic aggregate test work was completed.',expectedVersion:assignment.payload.data.version}})
    assert(attempt.response.status===201,'aggregate fixture resolution attempt is submitted')
    const response=index<5
      ? await request(base,`/api/grievances/${grievanceId}/verification`,{method:'POST',token:sessions.CITIZEN,body:{expectedVersion:attempt.payload.data.version,rating:5}})
      : await request(base,`/api/grievances/${grievanceId}/disputes`,{method:'POST',token:sessions.CITIZEN,body:{expectedVersion:attempt.payload.data.version,reasonCode:'WORK_NOT_DONE'}})
    assert(response.response.status===200,'aggregate fixture citizen response is recorded')
  }
    // Keep every non-zero lifecycle cell above the public privacy threshold.
  for (let index = 0; index < 4; index += 1) {
    const filedOnly = await request(base, '/api/grievances', {
      method: 'POST',
      token: sessions.CITIZEN,
      body: {
        ...payload,
        title: `Filed-only aggregate fixture ${index + 1}`,
        description: 'Synthetic test fixture for public aggregate calculations.',
        location: { address: `Filed-only test location ${index + 1}` },
      },
    })
    assert(filedOnly.response.status === 201,
      'filed-only aggregate fixture is created')
  }
  const fullPublic=await request(base,'/api/public/transparency')
  const aggregateSource=await db.query(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE status='FILED')::int AS filed,
      count(*) FILTER (WHERE status='VERIFIED_RESOLVED')::int AS verified,
      count(*) FILTER (WHERE status='DISPUTED')::int AS disputed
    FROM grievances`)
  const expectedRates=await db.query(`WITH per_grievance AS (
      SELECT g.id,count(ra.id)::int attempts,coalesce(bool_or(cv.outcome='ACCEPT'),false) verified
      FROM grievances g LEFT JOIN resolution_attempts ra ON ra.grievance_id=g.id
      LEFT JOIN citizen_verifications cv ON cv.resolution_attempt_id=ra.id AND cv.grievance_id=g.id GROUP BY g.id
    ) SELECT count(*) FILTER (WHERE attempts>0)::int AS denominator,
      count(*) FILTER (WHERE attempts>0 AND verified)::int AS numerator FROM per_grievance`)
  const expectedDisputes=await db.query("SELECT count(*)::int AS denominator,count(*) FILTER (WHERE status='DISPUTED')::int AS numerator FROM resolution_attempts")
  const expectedDuration=await db.query(`SELECT count(*)::int AS sample_size,
      avg(extract(epoch FROM (ra.submitted_at-g.sla_started_at))/3600.0) AS average_hours
    FROM resolution_attempts ra JOIN grievances g ON g.id=ra.grievance_id
    WHERE ra.attempt_number=1 AND g.sla_started_at IS NOT NULL AND ra.submitted_at>=g.sla_started_at`)
  const expectedDepartments=await db.query('SELECT count(g.id)::int AS count FROM departments d LEFT JOIN grievances g ON g.target_department_id=d.id WHERE d.id=$1 GROUP BY d.id',[dept])
  const expectedCurrentMonth=await db.query(`SELECT count(*) FILTER (WHERE created_at>=date_trunc('month',now()) AND created_at<date_trunc('month',now())+interval '1 month')::int AS filed,
      (SELECT count(*)::int FROM resolution_attempts WHERE submitted_at>=date_trunc('month',now()) AND submitted_at<date_trunc('month',now())+interval '1 month') AS attempts
    FROM grievances`)
  const fullData=fullPublic.payload.data
  const filedCell=fullData.lifecycleCounts.find((cell)=>cell.status==='FILED')
  const verifiedCell=fullData.lifecycleCounts.find((cell)=>cell.status==='VERIFIED_RESOLVED')
  const disputedCell=fullData.lifecycleCounts.find((cell)=>cell.status==='DISPUTED')
  assert(fullPublic.response.status===200 && fullData.totalGrievances.count===aggregateSource.rows[0].total,'transparency total matches actual grievance records after reaching the minimum sample size')
  assert(filedCell.count===aggregateSource.rows[0].filed && verifiedCell.count===aggregateSource.rows[0].verified
    && disputedCell.count===aggregateSource.rows[0].disputed,'lifecycle status aggregates match actual database statuses')
  assert(fullData.verifiedClosureRate.numerator===expectedRates.rows[0].numerator
    && fullData.verifiedClosureRate.denominator===expectedRates.rows[0].denominator
    && fullData.verifiedClosureRate.rate===Math.round(expectedRates.rows[0].numerator/expectedRates.rows[0].denominator*1000)/10,'verified closure rate uses accepted grievances over grievances with submitted attempts')
  assert(fullData.disputeRate.numerator===expectedDisputes.rows[0].numerator
    && fullData.disputeRate.denominator===expectedDisputes.rows[0].denominator
    && fullData.disputeRate.rate===Math.round(expectedDisputes.rows[0].numerator/expectedDisputes.rows[0].denominator*1000)/10,'dispute rate uses disputed attempts over all submitted attempts')
  assert(fullData.averageHoursToFirstResolutionAttempt.sampleSize===expectedDuration.rows[0].sample_size
    && fullData.averageHoursToFirstResolutionAttempt.hours===Math.round(Number(expectedDuration.rows[0].average_hours)*10)/10,'average first-attempt duration uses first attempt minus initial assignment time')
  assert(fullData.departments.find((department)=>department.code==='API1')?.count===expectedDepartments.rows[0].count,'department aggregate uses routed department records')
  const currentMonth=fullData.monthly.at(-1)
  assert(currentMonth.grievancesFiled.count===expectedCurrentMonth.rows[0].filed
    && currentMonth.resolutionAttemptsSubmitted.count===expectedCurrentMonth.rows[0].attempts,'monthly trend counts use actual filing and attempt timestamps')
  assert(!privateKeys.test(JSON.stringify(fullData)),'populated transparency response still contains no private grievance fields')
  console.info(`[grievance:test] Passed ${checks} API assertions in an isolated schema.`)
} catch(error) { console.error(`[grievance:test] Failed: ${error.message}`); process.exitCode=1 }
finally { if(server) await new Promise(resolve=>server.close(resolve)); if(db) await db.end(); if(storageDirectory) await rm(storageDirectory,{recursive:true,force:true}); if(created){await adminClient.query(`DROP SCHEMA "${schema}" CASCADE`);console.info('[grievance:test] Isolated schema removed.')} adminClient.release(); await admin.end() }

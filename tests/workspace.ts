import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {workspace} from '../server/src/workspace.ts'
import {MAX_EXTERNAL_PAPERS,MAX_PRIMARY_PAPERS} from '../server/src/limits.ts'

test('local workspace isolates jobs, cancels, replays durable SSE and deletes one study',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-jobs-')
 try{
  let api=workspace(root)
  assert.equal(existsSync(root+'/operator.key'),false)
  const request=(path:string,method='GET',body?:unknown,headers:Record<string,string>={})=>api.request(path,{method,headers:{'X-SecondOrder':'workspace',...headers},body:body?JSON.stringify(body):undefined})
  assert.equal((await api.request('/workspace')).status,200)
  assert.equal((await api.request('/workspace',{headers:{origin:'https://example.org'}})).status,403)
  assert.equal((await api.request('/workspace',{method:'POST'})).status,403)
  const draft={title:'Fixture',question:'Fixture question',papers:['2401.10001v1','2401.10002v2']}
  assert.equal((await request('/workspace','POST',{...draft,papers:['../path','bad']})).status,422)
  const create=async()=>((await (await request('/workspace','POST',draft)).json()) as any).id
  const a=await create(),b=await create(),key=randomUUID()
  const run=(studyId:string)=>request('/jobs','POST',{studyId,stage:'prepare'},{'Idempotency-Key':key})
  assert.equal((await run(a)).status,202)
  assert.equal((await run(a)).status,202)
  assert.equal((await run(b)).status,409)
  const job='/jobs/'+key
  assert.equal((await api.request(job+'/events',{headers:{host:'example.org'}})).status,403)
  assert.equal((await request('/workspace/'+a,'DELETE')).status,409)
  const response=await request(job+'/events')
  assert.match(response.headers.get('content-type')!,/event-stream/)
  const reader=response.body!.getReader()
  const first=new TextDecoder().decode((await reader.read()).value)
  assert.match(first,/id: 1/)
  await reader.cancel()
  assert.equal((await request(job+'/cancel','POST')).status,202)
  const rest=await (await request(job+'/events','GET',undefined,{'Last-Event-ID':'1'})).text()
  assert.doesNotMatch(rest,/id: 1\n/)
  assert.match(rest,/CANCELLED/)
  api=workspace(root)
  assert.equal(await (await request(job+'/events','GET',undefined,{'Last-Event-ID':'1'})).text(),rest)
  assert.doesNotMatch(await (await request('/workspace/'+b)).text(),new RegExp(key))
  assert.equal((await request('/workspace/'+a,'DELETE')).status,200)
  assert.equal(existsSync(root+'/'+a),false)
  assert.equal((await request(job)).status,404)
  assert.equal((await request('/workspace/'+b)).status,200)
 }finally{rmSync(root,{recursive:true,force:true})}
})

import {fork} from 'node:child_process'
import {once} from 'node:events'
import {document} from '../server/src/corpus.ts'
import {hash,save} from '../shared/src/core.ts'

test('offline provider stream forwards provisional text and usage, excludes reasoning and exits',{timeout:10000},async t=>{
const dir=mkdtempSync(tmpdir()+'/so-stream-')
try{
 const docs=[1,2].map(n=>document('arxiv:2401.1000'+n+'v1',['Synthetic '+n],hash('raw'+n)))
 const manifest={orderedDocuments:docs.map(d=>({id:d.id,rawSha256:d.rawSha256,canonicalSha256:d.canonicalSha256,source:hash(d),blockCount:1}))}
 for(const d of docs)save(dir+'/data/sources/'+hash(d)+'.json',d)
 save(dir+'/data/corpora/'+hash(manifest)+'.json',{...manifest,hash:hash(manifest)})
 save(dir+'/draft.json',{question:'Synthetic check',papers:[]})
 save(dir+'/primary.json',{id:hash(manifest)})
 save(dir+'/jobs/offline/job.json',{stage:'discover'})
 const child=fork(new URL('../server/src/worker.ts',import.meta.url),['offline'],{cwd:dir,execArgv:['--import='+new URL('./fixtures/provider-stream.mjs',import.meta.url).href],env:{SUBQ_API_KEY:'offline-only',FREE_UNTIL:'2099-01-01',MAX_DAILY_INPUT_TOKENS:'100000'},silent:true})
 const messages:any[]=[]
 child.on('message',m=>messages.push(m))
 t.after(()=>{if(child.exitCode===null)child.kill()})
 const [status]=await once(child,'close')

 assert.equal(status,0)
 assert.match(messages.find(m=>m.kind==='DELTA').delta,/Synthetic visible/)
 assert.equal(messages.find(m=>m.kind==='USAGE').usage.inputTokens,101)
 assert.ok(!JSON.stringify(messages).includes('NEVER_FORWARD'))
}finally{rmSync(dir,{recursive:true,force:true})}
})

import {parsePapers} from '../server/src/papers.ts'

test('paper search accepts only pinned arXiv records and excludes earlier versions by work',()=>{
 const xml='<feed>'+['https://arxiv.org/abs/2401.00001v2','http://arxiv.org/abs/2401.00002v3','http://arxiv.org/abs/2401.00002v1','https://example.com/abs/2401.00003v1','https://arxiv.org/abs/2401.00004'].map(url=>'<entry><id>'+url+'</id><title>Sample</title><summary>Abstract</summary><author><name>Researcher</name></author></entry>').join('')+'</feed>'
 const rows=parsePapers(xml,new Set(['2401.00001']))
 assert.deepEqual(rows.map(c=>c.reason),['duplicate','pending review','duplicate'])
 assert.equal(rows[1].abstract,'Abstract')
 assert.throws(()=>parsePapers('<!DOCTYPE feed><feed/>',new Set()))
})

test('question-only drafts allow preparation only from the correct search pool',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-picker-')
 try{
  const api=workspace(root)
  const post=(path:string,body:unknown)=>api.request(path,{method:'POST',headers:{'X-SecondOrder':'workspace','Idempotency-Key':randomUUID()},body:JSON.stringify(body)})
  const {id}=await (await post('/workspace',{title:'Fixture',question:'A question?'})).json() as any
  assert.ok(id)
  const initial=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(initial.limit,MAX_PRIMARY_PAPERS)
  const job=(stage:string,selection:string[])=>post('/jobs',{studyId:id,stage,selection})
  assert.equal((await job('suggest',[])).status,503)
  const atLimit=Array.from({length:MAX_PRIMARY_PAPERS},(_,i)=>'2401.'+String(i).padStart(5,'0')+'v1')
  const overLimit=Array.from({length:MAX_PRIMARY_PAPERS+1},(_,i)=>'2401.'+String(i).padStart(5,'0')+'v1')
  assert.equal((await job('suggest',atLimit)).status,503)
  assert.equal((await job('suggest',overLimit)).status,422)
  assert.equal((await job('prepare',['2401.00001v1','2401.00002v1'])).status,422)
  assert.equal((await job('prepare',overLimit)).status,422)
  const record=(stage:string,n:number,result:unknown)=>{
   const key=randomUUID(),path=root+'/'+id+'/jobs/'+key
   save(path+'/job.json',{id:key,studyId:id,stage,created:String(n)})
   save(path+'/00000001.event',{kind:'COMPLETED',result})
  }
  record('prepare',1,{order:1,documents:[{id:'2401.00001v1'},{id:'2401.00002v1'}],ready:true})
  record('discover',2,{findings:[{selected:true}],candidates:[{id:'2401.00001v2'},{id:'2401.00003v1'}]})
  const state=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(state.order,2)
  assert.equal(state.limit,MAX_EXTERNAL_PAPERS)
  assert.deepEqual(state.options,[{id:'2401.00003v1'}])
  assert.equal(state.prepared,undefined)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('known schema failures with actual usage allow an explicit retry while ambiguous failures remain blocked',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-retry-')
 try{
  const post=(path:string,body:unknown)=>workspace(root).request(path,{method:'POST',headers:{'X-SecondOrder':'workspace','Idempotency-Key':randomUUID()},body:JSON.stringify(body)})
  const create=async(title:string)=>{
   const response=await post('/workspace',{title,question:'Fixture question'})
   return (await response.json() as any).id
  }
  const seedFailure=(id:string,stage:string,n:number,errorCode:string,usage?:{inputTokens:number;outputTokens:number})=>{
   const key=randomUUID(),path=root+'/'+id+'/jobs/'+key
   save(path+'/job.json',{id:key,studyId:id,stage,created:String(n),fingerprint:'fixture',selection:[]})
   const rows:any[]=[{kind:'STAGE'},{kind:'PROVIDER_REQUEST_STARTED'},{kind:'USAGE',errorCode,...(usage?{usage}:{})},{kind:'FAILED'}]
   rows.forEach((event,i)=>save(path+'/'+String(i+1).padStart(8,'0')+'.event',{...event,seq:i+1,jobId:key,stage}))
  }
  const known=await create('Known failure')
  seedFailure(known,'discover',1,'SCHEMA_VALIDATION',{inputTokens:440805,outputTokens:12929})
  const knownState=await (await workspace(root).request('/workspace/'+known)).json() as any
  assert.equal(knownState.retryable,true)
  assert.equal(knownState.blocked,false)
  assert.equal(knownState.closed,false)
  const ambiguous=await create('Ambiguous failure')
  seedFailure(ambiguous,'discover',2,'TRANSPORT')
  const ambiguousState=await (await workspace(root).request('/workspace/'+ambiguous)).json() as any
  assert.equal(ambiguousState.retryable,false)
  assert.equal(ambiguousState.blocked,true)
  assert.equal(ambiguousState.closed,true)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('an unknown transport failure on Order 2 can be deliberately retried with the frozen prepared set',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-order2-transport-retry-')
 try{
  const id=randomUUID(),discoveryId=randomUUID(),primary='2401.10001v1',external='2501.10001v1'
  save(root+'/'+id+'/draft.json',{id,title:'Retry Order 2',question:'Does the finding hold?',created:'2026-12-15T10:00:00.000Z',papers:[primary]})
  const snapshot={question:'Does the finding hold?',hypotheses:[{id:'H-1'}],selectedHypothesisIds:['H-1'],receiptIds:[discoveryId],candidates:[{id:'H-1',reasons:[]}]}
  save(root+'/'+id+'/data/runs/'+discoveryId+'/order1.json',{...snapshot,hash:hash(snapshot)})
  const record=(stage:string,order:number,created:string,selection:string[],result?:unknown,failedTransport=false)=>{
   const jobId=randomUUID(),dir=root+'/'+id+'/jobs/'+jobId
   save(dir+'/job.json',{id:jobId,studyId:id,stage,order,created,selection,fingerprint:hash(jobId)})
   if(result)save(dir+'/00000001.event',{kind:'COMPLETED',at:created,result})
   if(failedTransport){
    const events=[{kind:'STAGE',message:'Starting challenge'},{kind:'PROVIDER_REQUEST_STARTED',message:'ORDER2 started'},{kind:'USAGE',message:'ORDER2 · UNKNOWN',errorCode:'TRANSPORT',usage:null},{kind:'FAILED',message:'Stage failed'}]
    events.forEach((event,index)=>save(dir+'/'+String(index+1).padStart(8,'0')+'.event',{...event,at:created,seq:index+1,jobId,stage}))
   }
   return jobId
  }
  record('prepare',1,'2026-12-15T10:01:00.000Z',[primary],{order:1,manifest:'a'.repeat(64),documents:[{id:primary}],ready:true,estimatedInputTokens:1000})
  record('discover',1,'2026-12-15T10:02:00.000Z',[primary],{runId:discoveryId,findings:[{id:'H-1',selected:true,claim:'Frozen claim'}],candidates:[]})
  record('prepare',2,'2026-12-15T10:03:00.000Z',[external],{order:2,manifest:'b'.repeat(64),documents:[{id:external}],ready:true,estimatedInputTokens:2000})
  record('challenge',2,'2026-12-15T10:04:00.000Z',[external],undefined,true)
  const api=workspace(root),state=await (await api.request('/workspace/'+id)).json() as any
  assert.equal(state.order,2)
  assert.equal(state.retryKind,'TRANSPORT_UNKNOWN')
  assert.equal(state.retryable,true)
  assert.equal(state.blocked,false)
  assert.equal(state.closed,false)
  const response=await api.request('/jobs',{method:'POST',headers:{'X-SecondOrder':'workspace','Idempotency-Key':randomUUID()},body:JSON.stringify({studyId:id,stage:'challenge',selection:[external]})})
  assert.equal(response.status,503)
  assert.match((await response.json() as any).error,/Live inference disabled/)
  const setupId=randomUUID(),setupDir=root+'/'+id+'/jobs/'+setupId,created='2026-12-15T10:05:00.000Z'
  save(setupDir+'/job.json',{id:setupId,studyId:id,stage:'challenge',order:2,created,selection:[external],fingerprint:hash(setupId)})
  for(const [index,event] of [{kind:'STAGE',message:'Starting challenge'},{kind:'ERROR',message:'Stage failed. Inspect the local run records.'},{kind:'FAILED',message:'Stage failed. No automatic retry.'}].entries())save(setupDir+'/'+String(index+1).padStart(8,'0')+'.event',{...event,at:created,seq:index+1,jobId:setupId,stage:'challenge'})
  const setupState=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(setupState.retryKind,'CHALLENGE_SETUP')
  assert.equal(setupState.retryable,true)
  assert.equal(setupState.blocked,false)
  assert.equal(setupState.closed,false)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('study list counts only reviewed papers and applies the report assessment',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-summary-')
 try{
  const id=randomUUID()
  save(root+'/'+id+'/draft.json',{id,title:'Fixture',question:'Test question',created:'2026-01-01',papers:['2401.00001v1','2401.00002v1']})
  const list=async()=>((await (await workspace(root).request('/workspace')).json()) as any).studies[0]
  const draft=await list()
  assert.equal(draft.phase,'Draft')
  assert.equal(draft.updatedAt,'2026-01-01')
  const record=(stage:string,day:string,selection:string[],kind:string,result?:unknown)=>{
   const key=randomUUID(),path=root+'/'+id+'/jobs/'+key
   save(path+'/job.json',{id:key,studyId:id,stage,selection,created:day})
   let output=result
   if(stage==='discover'&&result){
    const runId=randomUUID()
    output={...result as any,runId}
    save(root+'/'+id+'/data/runs/'+runId+'/order1.json',{candidates:[{id:'H-1',reasons:[]}]})
   }
   save(path+'/00000001.event',{kind,...(output?{result:output}:{}),at:day})
  }
  record('discover','2026-01-02',draft.papers,'COMPLETED',{findings:[{id:'H-1',selected:true}]})
  assert.equal((await list()).phase,'In progress')
  record('challenge','2026-01-03',['2401.00004v1'],'FAILED')
  assert.equal((await list()).phase,'Needs attention')
  record('challenge','2026-01-04',['2401.00003v1'],'COMPLETED',{revision:{status:'REFUTED',validationReasons:[],changedBecause:'',residualUncertainty:''}})
  const report=await list()
  assert.equal(report.phase,'Report ready')
  assert.equal(report.assessment,'INCONCLUSIVE')
  assert.equal(report.paperCount,3)
  assert.equal(report.updatedAt,'2026-01-04')
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('Savant question proposals are reviewable, preserve the original question and freeze at preparation',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-question-')
 try{
  const id=randomUUID(),proposalId=randomUUID()
  save(root+'/'+id+'/draft.json',{id,title:'Fixture',question:'Original broad question',papers:[],created:'2026-12-15T10:00:00.000Z'})
  save(root+'/'+id+'/jobs/'+proposalId+'/job.json',{id:proposalId,studyId:id,stage:'refine',created:'2026-12-15T10:01:00.000Z',selection:[]})
  save(root+'/'+id+'/jobs/'+proposalId+'/00000001.event',{seq:1,jobId:proposalId,stage:'refine',kind:'COMPLETED',at:'2026-12-15T10:02:00.000Z',result:{proposal:true,question:'Focused measurable question?'}})
  const api=workspace(root)
  const post=(path:string,body:unknown)=>api.request(path,{method:'POST',headers:{'X-SecondOrder':'workspace','Content-Type':'application/json'},body:JSON.stringify(body)})
  const accepted=await post('/workspace/'+id+'/question',{question:'Focused measurable question?',proposalJobId:proposalId})
  assert.equal(accepted.status,200)
  const state=await (await api.request('/workspace/'+id)).json() as any
  assert.equal(state.question,'Focused measurable question?')
  assert.equal(state.originalQuestion,'Original broad question')
  assert.equal(state.questionHistory.at(-1).source,'SAVANT')
  assert.equal((await post('/workspace/'+id+'/question',{question:'Edited question',proposalJobId:proposalId})).status,200)
  const edited=await (await api.request('/workspace/'+id)).json() as any
  assert.equal(edited.question,'Edited question')
  assert.equal(edited.questionHistory.at(-1).source,'RESEARCHER')

  const frozenRoot=mkdtempSync(tmpdir()+'/so-question-frozen-')
  try{
   const frozenId=randomUUID(),prepId=randomUUID()
   save(frozenRoot+'/'+frozenId+'/draft.json',{id:frozenId,title:'Frozen',question:'Original',papers:[],created:'2026-12-15T10:00:00.000Z'})
   save(frozenRoot+'/'+frozenId+'/jobs/'+prepId+'/job.json',{id:prepId,studyId:frozenId,stage:'prepare',created:'2026-12-15T10:01:00.000Z',selection:[]})
   save(frozenRoot+'/'+frozenId+'/jobs/'+prepId+'/00000001.event',{seq:1,jobId:prepId,stage:'prepare',kind:'COMPLETED',at:'2026-12-15T10:02:00.000Z',result:{ready:false}})
   const frozenApi=workspace(frozenRoot)
   const response=await frozenApi.request('/workspace/'+frozenId+'/question',{method:'POST',headers:{'X-SecondOrder':'workspace','Content-Type':'application/json'},body:JSON.stringify({question:'Too late'})})
   assert.equal(response.status,409)
  }finally{rmSync(frozenRoot,{recursive:true,force:true})}
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('draft question is editable and the operator can override the challenged finding',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-choice-')
 try{
  const api=workspace(root)
  const req=(path:string,method:string,body?:unknown)=>api.request(path,{method,headers:{'X-SecondOrder':'workspace'},body:body?JSON.stringify(body):undefined})
  const {id}=await (await req('/workspace','POST',{title:'Fixture',question:'Old question?'})).json() as any
  const edited=await req('/workspace/'+id,'PATCH',{question:'New question?'})
  assert.equal(edited.status,200)
  assert.equal((await edited.json() as any).question,'New question?')
  const key=randomUUID(),dir=root+'/'+id+'/jobs/'+key
  save(dir+'/job.json',{id:key,studyId:id,stage:'discover',created:'2026-01-02',fingerprint:'x',selection:[]})
  const frozenRunId=randomUUID()
  save(root+'/'+id+'/data/runs/'+frozenRunId+'/order1.json',{candidates:[{id:'H-1',reasons:[]},{id:'H-2',reasons:[]}]})
  save(dir+'/00000001.event',{kind:'COMPLETED',at:'2026-01-02',result:{runId:frozenRunId,findings:[{id:'H-1',selected:true},{id:'H-2',selected:false}],evidence:[]}})
  const later=workspace(root)
  const laterReq=(path:string,method:string,body?:unknown)=>later.request(path,{method,headers:{'X-SecondOrder':'workspace'},body:body?JSON.stringify(body):undefined})
  assert.equal((await laterReq('/workspace/'+id,'PATCH',{question:'Too late?'})).status,409)
  const chosen=await laterReq('/workspace/'+id+'/choice','POST',{hypothesisId:'H-2'})
  assert.equal(chosen.status,200)
  const state=await (await later.request('/workspace/'+id,{headers:{'X-SecondOrder':'workspace'}})).json() as any
  assert.equal(state.chosenHypothesisId,'H-2')
  assert.equal(state.discovery.findings.find((f:any)=>f.id==='H-2').selected,true)
  assert.equal(state.discovery.findings.find((f:any)=>f.id==='H-1').selected,false)
  const prepareKey=randomUUID(),prepareDir=root+'/'+id+'/jobs/'+prepareKey
  save(prepareDir+'/job.json',{id:prepareKey,studyId:id,stage:'prepare',created:'2026-01-03',fingerprint:'y',selection:[]})
  save(prepareDir+'/00000001.event',{kind:'COMPLETED',at:'2026-01-03',result:{order:2,documents:[],ready:false}})
  const locked=workspace(root)
  assert.equal((await locked.request('/workspace/'+id+'/choice',{method:'POST',headers:{'X-SecondOrder':'workspace'},body:JSON.stringify({hypothesisId:'H-1'})})).status,409)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('workspace updates the daily limit without replacing the key',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-cap-')
 try{
  const api=workspace(root)
  const req=(path:string,method:string,body?:unknown)=>api.request(path,{method,headers:{'X-SecondOrder':'workspace'},body:body?JSON.stringify(body):undefined})
  assert.equal((await req('/savant','PATCH',{cap:200})).status,409)
  assert.equal((await req('/savant','POST',{key:'offline-only',cap:100})).status,200)
  const patched=await req('/savant','PATCH',{cap:200})
  assert.equal(patched.status,200)
  assert.deepEqual(await patched.json(),{live:true,sessionCap:200})
  assert.equal((await req('/savant','PATCH',{cap:0})).status,422)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('append preparation requires a ready baseline and keeps every ready paper selected',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-append-')
 try{
  const id=randomUUID(),base=['2401.10001v1','2401.10002v1'],extra='2401.10003v1'
  save(root+'/'+id+'/draft.json',{id,title:'Append fixture',question:'Test append?',created:'2026-01-01',papers:base})
  const prep=randomUUID(),search=randomUUID()
  save(root+'/'+id+'/jobs/'+prep+'/job.json',{id:prep,studyId:id,stage:'prepare',order:1,selection:base,created:'2026-01-02'})
  save(root+'/'+id+'/jobs/'+prep+'/00000001.event',{kind:'COMPLETED',at:'2026-01-02',result:{order:1,manifest:'a'.repeat(64),documents:base.map(id=>({id,pages:1,tokens:10})),rejected:[],ready:true}})
  save(root+'/'+id+'/jobs/'+search+'/job.json',{id:search,studyId:id,stage:'search',order:1,selection:[],created:'2026-01-03'})
  save(root+'/'+id+'/jobs/'+search+'/00000001.event',{kind:'COMPLETED',at:'2026-01-03',result:{order:1,candidates:[{id:extra,title:'New candidate'}]}})
  const api=workspace(root),headers={'X-SecondOrder':'workspace','Idempotency-Key':randomUUID()}
  const response=await api.request('/jobs',{method:'POST',headers,body:JSON.stringify({studyId:id,stage:'prepare',prepareMode:'append',selection:[base[0],extra]})})
  assert.equal(response.status,422)
  assert.match((await response.json() as any).error,/Keep the prepared papers selected/)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('a cancelled dispatched run does not close the study, so the operator can prepare more papers and rerun',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-cancel-reopen-')
 try{
  const post=(path:string,body:unknown)=>workspace(root).request(path,{method:'POST',headers:{'X-SecondOrder':'workspace','Idempotency-Key':randomUUID()},body:JSON.stringify(body)})
  const id=((await (await post('/workspace',{title:'Cancelled run',question:'Fixture question'})).json()) as any).id
  const key=randomUUID(),dir=root+'/'+id+'/jobs/'+key
  save(dir+'/job.json',{id:key,studyId:id,stage:'discover',order:1,created:'2026-12-16T18:06:51.180Z',selection:['2401.10001v1'],fingerprint:'fixture'})
  const events=[{kind:'STAGE',message:'Starting discover'},{kind:'PROVIDER_REQUEST_STARTED',message:'ORDER1 · Savant request started'},{kind:'STAGE',message:'Cancellation requested'},{kind:'USAGE',message:'ORDER1 · UNKNOWN',errorCode:'SIGTERM_UNKNOWN',usage:null},{kind:'ERROR',message:'Stage failed. Inspect the local run records.'},{kind:'CANCELLED',message:'Cancelled locally. Dispatched requests may still count toward usage.'}]
  events.forEach((event,index)=>save(dir+'/'+String(index+1).padStart(8,'0')+'.event',{...event,at:'2026-12-16T18:07:00.000Z',seq:index+1,jobId:key,stage:'discover'}))
  const api=workspace(root),state=await (await api.request('/workspace/'+id)).json() as any
  assert.equal(state.blocked,false)
  assert.equal(state.closed,false)
  const response=await post('/jobs',{studyId:id,stage:'discover',selection:['2401.10001v1']})
  assert.equal(response.status,503)
  assert.match(((await response.json()) as any).error,/Live inference disabled/)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('researcher notes, open questions and reviews append to the dossier with a validated target',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-notes-')
 try{
  const api=workspace(root)
  const post=(path:string,body:unknown)=>api.request(path,{method:'POST',headers:{'X-SecondOrder':'workspace'},body:JSON.stringify(body)})
  const id=((await (await post('/workspace',{title:'Notes',question:'Fixture question'})).json()) as any).id
  assert.equal((await post('/workspace/'+id+'/notes',{kind:'OPEN_QUESTION',targetId:'dossier',text:'Find a matched peak sweep.'})).status,201)
  assert.equal((await post('/workspace/'+id+'/notes',{kind:'REVIEW',targetId:'dossier',outcome:'REJECTED',text:'The external set does not test the frozen outcome.'})).status,201)
  assert.equal((await post('/workspace/'+id+'/notes',{kind:'REVIEW',targetId:'dossier',text:'No outcome.'})).status,422)
  assert.equal((await post('/workspace/'+id+'/notes',{kind:'NOTE',targetId:'H-9',text:'Unknown target.'})).status,422)
  assert.equal((await post('/workspace/'+id+'/notes',{kind:'NOTE',targetId:'dossier',text:'   '})).status,422)
  const state=await (await api.request('/workspace/'+id)).json() as any
  assert.equal(state.notes.length,2)
  assert.equal(state.notes[0].text,'Find a matched peak sweep.')
  assert.equal(state.notes[1].outcome,'REJECTED')
  assert.deepEqual(state.noteTargets,['dossier'])
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('triage assessments attach to the candidate papers and keep every candidate visible',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-triage-')
 try{
  const id=randomUUID(),discoveryId=randomUUID(),primary='2401.10001v1',external='2501.10001v1'
  save(root+'/'+id+'/draft.json',{id,title:'Triage',question:'Does the finding hold?',created:'2026-12-17T09:00:00.000Z',papers:[primary]})
  const snapshot={question:'Does the finding hold?',hypotheses:[{id:'H-1',title:'Frozen finding',claim:'Claim',scope:'Scope',falsificationCriteria:['criterion'],evidence:[]}],selectedHypothesisIds:['H-1'],receiptIds:[discoveryId],candidates:[{id:'H-1',reasons:[]}]}
  save(root+'/'+id+'/data/runs/'+discoveryId+'/order1.json',{...snapshot,hash:hash(snapshot)})
  save(root+'/'+id+'/choice.json',{runId:discoveryId,hypothesisId:'H-1',at:'2026-12-17T09:01:00.000Z'})
  const record=(stage:string,order:number,created:string,result:unknown)=>{
   const jobId=randomUUID(),dir=root+'/'+id+'/jobs/'+jobId
   save(dir+'/job.json',{id:jobId,studyId:id,stage,order,created,selection:[external],fingerprint:hash(jobId)})
   save(dir+'/00000001.event',{kind:'COMPLETED',at:created,result})
   return jobId
  }
  record('discover',1,'2026-12-17T09:02:00.000Z',{runId:discoveryId,findings:[{id:'H-1',title:'Frozen finding',claim:'Claim',selected:true}],evidence:[],candidates:[{id:external,title:'External candidate',abstract:'Tests the claim.'}]})
  record('triage',2,'2026-12-17T09:03:00.000Z',{order:2,summary:'One direct test and one unrelated paper.',assessments:[{id:external,verdict:'DIRECT_TEST',comparability:'LIKELY_MATCHED',lineage:'UNKNOWN',role:'DISCONFIRM',reason:'Measures the frozen outcome.'}],querySuggestions:[]})
  const state=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(state.order,2)
  assert.equal(state.chosenHypothesisId,'H-1')
  assert.equal(state.triageSummary,'One direct test and one unrelated paper.')
  const option=state.options.find((item:any)=>item.id===external)
  assert.equal(option.triage.verdict,'DIRECT_TEST')
  assert.equal(option.triage.role,'DISCONFIRM')
  assert.equal(state.options.length,1)
 }finally{rmSync(root,{recursive:true,force:true})}
})

test('a completed challenge can be reopened for a follow-up and closes again after it completes',async()=>{
 const root=mkdtempSync(tmpdir()+'/so-follow-up-')
 try{
  const id=randomUUID(),discoveryId=randomUUID(),primary='2401.10001v1',external='2501.10001v1'
  save(root+'/'+id+'/draft.json',{id,title:'Follow up',question:'Does the finding hold?',created:'2026-12-17T09:00:00.000Z',papers:[primary]})
  const snapshot={question:'Does the finding hold?',hypotheses:[{id:'H-1'}],selectedHypothesisIds:['H-1'],receiptIds:[discoveryId],candidates:[{id:'H-1',reasons:[]}]}
  save(root+'/'+id+'/data/runs/'+discoveryId+'/order1.json',{...snapshot,hash:hash(snapshot)})
  save(root+'/'+id+'/choice.json',{runId:discoveryId,hypothesisId:'H-1',at:'2026-12-17T09:01:00.000Z'})
  const record=(stage:string,order:number,created:string,result:unknown)=>{
   const jobId=randomUUID(),dir=root+'/'+id+'/jobs/'+jobId
   save(dir+'/job.json',{id:jobId,studyId:id,stage,order,created,selection:[],fingerprint:hash(jobId)})
   save(dir+'/00000001.event',{kind:'COMPLETED',at:created,result})
  }
  record('prepare',1,'2026-12-17T09:01:30.000Z',{order:1,documents:[{id:primary}],ready:true})
  record('discover',1,'2026-12-17T09:02:00.000Z',{runId:discoveryId,findings:[{id:'H-1',selected:true,claim:'Frozen'}],evidence:[],candidates:[]})
  record('prepare',2,'2026-12-17T09:03:00.000Z',{order:2,documents:[{id:external}],ready:true})
  record('challenge',2,'2026-12-17T09:04:00.000Z',{revision:{hypothesisId:'H-1',status:'INCONCLUSIVE',proposedStatus:'REFUTED'}})
  let state=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(state.closed,true)
  assert.equal(state.followUpOpen,false)
  assert.equal((await workspace(root).request('/workspace/'+id+'/follow-up',{method:'POST',headers:{'X-SecondOrder':'workspace'}})).status,201)
  state=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(state.closed,false)
  assert.equal(state.followUpOpen,true)
  record('challenge',2,new Date(Date.now()+60000).toISOString(),{revision:{hypothesisId:'H-1',status:'QUALIFIED',proposedStatus:'WEAKENED'}})
  state=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(state.followUpOpen,false)
  assert.equal(state.closed,true)
 }finally{rmSync(root,{recursive:true,force:true})}
})

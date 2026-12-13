import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {workspace} from '../server/src/workspace.ts'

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
  assert.equal(initial.limit,50)
  const job=(stage:string,selection:string[])=>post('/jobs',{studyId:id,stage,selection})
  assert.equal((await job('suggest',[])).status,503)
  const fifty=Array.from({length:50},(_,i)=>'2401.'+String(i).padStart(5,'0')+'v1')
  const fiftyOne=Array.from({length:51},(_,i)=>'2401.'+String(i).padStart(5,'0')+'v1')
  assert.equal((await job('suggest',fifty)).status,503)
  assert.equal((await job('suggest',fiftyOne)).status,422)
  assert.equal((await job('prepare',['2401.00001v1','2401.00002v1'])).status,422)
  assert.equal((await job('prepare',fiftyOne)).status,422)
  const record=(stage:string,n:number,result:unknown)=>{
   const key=randomUUID(),path=root+'/'+id+'/jobs/'+key
   save(path+'/job.json',{id:key,studyId:id,stage,created:String(n)})
   save(path+'/00000001.event',{kind:'COMPLETED',result})
  }
  record('prepare',1,{order:1,documents:[{id:'2401.00001v1'},{id:'2401.00002v1'}],ready:true})
  record('discover',2,{findings:[{selected:true}],candidates:[{id:'2401.00001v2'},{id:'2401.00003v1'}]})
  const state=await (await workspace(root).request('/workspace/'+id)).json() as any
  assert.equal(state.order,2)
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

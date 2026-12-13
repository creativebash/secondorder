import {work} from './papers.ts'
import {fork,type ChildProcess} from 'node:child_process'
import {existsSync,readdirSync,readFileSync,rmSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {streamSSE} from 'hono/streaming'
import {z} from 'zod'
import {save,now,hash,stable} from '../../shared/src/core.ts'

const uuid=z.uuid()
const paper=z.string().regex(/^\d{4}\.\d{4,5}v[1-9]\d{0,3}$/)
const draft=z.strictObject({title:z.string().trim().min(1).max(180),question:z.string().trim().min(1).max(2000),papers:z.array(paper).max(50).default([])})
const command=z.strictObject({studyId:uuid,stage:z.enum(['search','suggest','prepare','discover','challenge']),terms:z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9 -]{1,119}$/).optional(),selection:z.array(paper).max(50).default([])})
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
const dirs=(path:string)=>existsSync(path)?readdirSync(path,{withFileTypes:true}).filter(d=>d.isDirectory()&&uuid.safeParse(d.name).success).map(d=>d.name):[]
const terminal=new Set(['COMPLETED','FAILED','CANCELLED','INTERRUPTED'])
type Event={seq:number;jobId:string;at:string;kind:string;message:string;stage:string;[key:string]:unknown}
type Job={id:string;studyId:string;stage:string;created:string;fingerprint:string;selection:string[]}
export function workspace(root=resolve('data/workspace')){
 const api=new Hono()
 let session:{key:string;cap:number}|undefined
 const enabled=()=>!!session

 mkdirSync(root,{recursive:true,mode:0o700})
 const jobs=new Map<string,Job>()
 let active:{child:ChildProcess;id:string;cancel:boolean}|undefined
 const path=(j:Job)=>root+'/'+j.studyId+'/jobs/'+j.id
 const cache=new Map<string,Event[]>()
 const events=(j:Job):Event[]=>{
  let rows=cache.get(j.id)
  if(!rows){
   rows=readdirSync(path(j)).filter(f=>f.endsWith('.event')).sort().map(f=>read(path(j)+'/'+f))
   cache.set(j.id,rows)
  }
  return rows
 }
 const append=(j:Job,kind:string,message:string,extra:Record<string,unknown>={})=>{
  const rows=events(j),seq=rows.length+1
  const event={...extra,jobId:j.id,stage:j.stage,seq,kind,message,at:now()}
  save(path(j)+'/'+String(seq).padStart(8,'0')+'.event',event)
  rows.push(event)
 }
 const history=(id:string)=>Array.from(jobs.values()).filter(j=>j.studyId===id).sort((a,b)=>a.created.localeCompare(b.created))
 for(const studyId of dirs(root))for(const id of dirs(root+'/'+studyId+'/jobs')){
  const job=read(root+'/'+studyId+'/jobs/'+id+'/job.json')
  if(job.id!==id||job.studyId!==studyId)throw Error('Job path mismatch')
  jobs.set(id,job)
  if(!terminal.has(events(job).at(-1)?.kind??''))append(job,'INTERRUPTED','Worker interrupted. Provider usage may be unknown. No automatic retry.')
 }
 const state=(id:string)=>{
  const runs=history(id).map(j=>({...j,events:events(j)}))
  const draft=read(root+'/'+id+'/draft.json')
  const results=runs.flatMap(r=>r.events.filter(e=>e.kind==='COMPLETED').map(e=>({stage:r.stage,job:r.id,...e.result as any})))
  const discovery=results.find(r=>r.stage==='discover')
  const order=discovery?2:1
  const current=results.slice(discovery?results.indexOf(discovery):0)
  const prepared=current.filter(r=>r.stage==='prepare').at(-1)
  const primary=results.filter(r=>r.stage==='prepare'&&r.order!==2).at(-1)
  const papers:string[]=primary?.documents.map((d:any)=>d.id)??draft.papers
  const pool=new Map<string,any>()
  if(order===1)for(const k of draft.papers)pool.set(work(k),{id:k,title:k})
  for(const row of current)for(const c of row.candidates??[]){
   if(order===2&&papers.some(k=>work(k)===work(c.id)))continue
   if(!pool.has(work(c.id)))pool.set(work(c.id),c)
  }
  const currentStage=order===1?'discover':'challenge'
  const latestAttempt=runs.filter(r=>r.stage===currentStage).at(-1)
  const lastKind=latestAttempt?.events.at(-1)?.kind
  const schemaFailure=lastKind==='FAILED'&&latestAttempt?.events.some(e=>{
   const usage=e.usage as {inputTokens?:unknown;outputTokens?:unknown}|undefined
   return e.kind==='USAGE'&&e.errorCode==='SCHEMA_VALIDATION'&&typeof usage?.inputTokens==='number'&&typeof usage?.outputTokens==='number'
  })
  const dispatched=!!latestAttempt?.events.some(e=>e.kind==='PROVIDER_REQUEST_STARTED')
  const blocked=!!latestAttempt&&dispatched&&lastKind!=='COMPLETED'&&!schemaFailure
  const closed=blocked||results.some(r=>r.stage==='challenge')||!!(discovery&&!discovery.findings.some((f:any)=>f.selected))
  const limit=order===1?50:20
  return {...draft,papers,runs,order,limit,closed,blocked,retryable:!!schemaFailure,prepared,discovery,options:Array.from(pool.values())}
 }
 api.use('*',async(c,next)=>{
  const host=c.req.header('host')??new URL(c.req.url).host
  const origin=c.req.header('origin')
  if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)||(origin&&origin!=='http://'+host)||c.req.header('sec-fetch-site')==='cross-site')return c.json({error:'Local requests only'},403)
  if(c.req.method!=='GET'&&c.req.header('x-secondorder')!=='workspace')return c.json({error:'Use the local workspace'},403)
  await next()
 })
 api.use('*',bodyLimit({maxSize:16384}))
 api.post('/savant',async c=>{
  const settings=z.strictObject({key:z.string().trim().regex(/^[!-~]{1,2048}$/),cap:z.number().int().positive()}).safeParse(await c.req.json().catch(()=>null))
  if(!settings.success)return c.json({error:'Check the key and daily token limit.'},422)
  session=settings.data
  return c.json({live:true,sessionCap:session.cap})
 })
 api.delete('/savant',c=>{
  session=undefined
  return c.json({live:false,sessionCap:null})
 })
 api.get('/workspace',c=>c.json({live:enabled(),sessionCap:session?.cap,studies:dirs(root).map(id=>{
  const {title,question,papers}=state(id),j=history(id).at(-1)
  return {id,title,question,papers,finished:history(id).some(job=>job.stage==='challenge'&&events(job).at(-1)?.kind==='COMPLETED'),status:j?events(j).at(-1)?.kind:'DRAFT'}
 })}))
 api.post('/workspace',async c=>{
  const parsed=draft.safeParse(await c.req.json().catch(()=>null))
  if(!parsed.success)return c.json({error:'Enter a title and question.'},422)
  const {papers}=parsed.data
  if(new Set(papers.map(p=>p.split('v')[0])).size!==papers.length)return c.json({error:'Duplicate paper'},422)
  const id=randomUUID()
  save(root+'/'+id+'/draft.json',{...parsed.data,id,created:now()})
  return c.json({id},201)
 })
 api.get('/workspace/:id',c=>{
  const id=c.req.param('id')
  return dirs(root).includes(id)?c.json(state(id)):c.json({error:'Study unavailable'},404)
 })
 api.delete('/workspace/:id',c=>{
  const id=c.req.param('id')
  if(!dirs(root).includes(id))return c.json({error:'Study unavailable'},404)
  if(active&&jobs.get(active.id)?.studyId===id)return c.json({error:'Cancel the running job first.'},409)
  rmSync(root+'/'+id,{recursive:true})
  for(const j of history(id)){jobs.delete(j.id);cache.delete(j.id)}
  return c.json({deleted:id})
 })
 api.post('/jobs',async c=>{
  const parsed=command.safeParse(await c.req.json().catch(()=>null)),key=c.req.header('Idempotency-Key')
  if(!parsed.success||!uuid.safeParse(key).success)return c.json({error:'Invalid job request'},422)
  const {studyId,stage,selection}=parsed.data,id=key!,fingerprint=hash(parsed.data)
  const prior=jobs.get(id)
  if(prior)return prior.fingerprint===fingerprint?c.json({jobId:id},202):c.json({error:'Key already used'},409)
  if(!dirs(root).includes(studyId))return c.json({error:'Study unavailable'},404)
  if(active)return c.json({error:'Another job is running. Wait for it to finish.'},409)
  const study=state(studyId)
  const {order,options,prepared,discovery}=study
  if(study.closed)return c.json({error:'This investigation is closed.'},409)
  const inference=['discover','challenge','suggest'].includes(stage)
  if(inference&&!enabled())return c.json({error:'Live inference disabled'},503)
  if(stage==='search'&&!parsed.data.terms)return c.json({error:'Enter search keywords.'},422)
  if(stage==='prepare'){
   if(!selection.length)selection.push(...(order===1?study.papers:[]))
   if(selection.length<(order===1?2:1)||selection.length>study.limit||new Set(selection.map(work)).size!==selection.length||selection.some(k=>!options.some((c:{id:string})=>c.id===k)))return c.json({error:'Check the number and origin of your selected papers.'},422)
  }
  if(stage==='discover'||stage==='challenge'){
   if(stage!==(order===1?'discover':'challenge')||!prepared||!prepared.ready||prepared.estimatedInputTokens>3400000||stable(selection)!==stable(prepared.documents.map((d:any)=>d.id)))return c.json({error:'Prepare this exact selection first.'},409)
  }
  const j={id,studyId,stage,selection,fingerprint,created:now(),order,terms:parsed.data.terms??'',manifest:prepared?.manifest??null,discoveryId:discovery?.runId??null}
  save(path(j)+'/job.json',j)
  jobs.set(id,j)
  append(j,'STAGE','Starting '+stage)
  const child=fork(new URL(import.meta.url.endsWith('.ts')?'./worker.ts':'./worker.js',import.meta.url),[id],{
   cwd:root+'/'+studyId,execArgv:[],stdio:['ignore','ignore','ignore','ipc'],
   env:{...process.env,SUBQ_API_KEY:undefined,SECONDORDER_LOCAL_SESSION:undefined,...(inference&&session?{
    SUBQ_API_KEY:session.key,MAX_DAILY_INPUT_TOKENS:String(session.cap),SECONDORDER_LOCAL_SESSION:'1'
   }:{}),SECONDORDER_BUDGET_ROOT:resolve('data')}
  })
  active={child,id,cancel:false}
  let result:unknown
  child.on('message',(e:any)=>{
   if(e.kind==='RESULT'){result=e.result;return}
   const {kind,message,...rest}=e
   append(j,kind,message,rest)
  })
  child.on('error',()=>append(j,'ERROR','Worker unavailable'))
  child.once('close',code=>{
   if(code===0&&result)append(j,'COMPLETED','Stage complete',{result})
   else if(active?.cancel)append(j,'CANCELLED','Cancelled locally. Dispatched requests may still count toward usage.')
   else append(j,'FAILED','Stage failed. No automatic retry.')
   active=undefined
  })
  return c.json({jobId:id},202)
 })
 api.get('/jobs/:id',c=>{
  const j=jobs.get(c.req.param('id'))
  return j?c.json({...j,events:events(j)}):c.json({error:'Job unavailable'},404)
 })
 api.post('/jobs/:id/cancel',c=>{
  if(!active||active.id!==c.req.param('id'))return c.json({error:'Job is not running'},409)
  if(!active.cancel){
   active.cancel=true
   append(jobs.get(active.id)!,'STAGE','Cancellation requested')
   active.child.kill('SIGTERM')
  }
  return c.json({requested:true},202)
 })
 api.get('/jobs/:id/events',c=>{
  const j=jobs.get(c.req.param('id'))
  if(!j)return c.json({error:'Job unavailable'},404)
  let cursor=Number(c.req.header('Last-Event-ID')??0)
  if(!Number.isSafeInteger(cursor)||cursor<0||cursor>events(j).length)return c.json({error:'Invalid event cursor'},400)
  c.header('X-Accel-Buffering','no')
  return streamSSE(c,async stream=>{
   let beat=Date.now()
   while(!stream.aborted&&jobs.has(j.id)){
    const rows=events(j)
    for(const e of rows.slice(cursor)){
     await stream.writeSSE({event:'job',id:String(e.seq),data:stable(e)})
     cursor=e.seq
    }
    if(terminal.has(rows.at(-1)?.kind??''))return
    if(Date.now()-beat>=10000){await stream.write(': heartbeat\n\n');beat=Date.now()}
    await stream.sleep(400)
   }
  })
 })
 return Object.assign(api,{enabled})
}

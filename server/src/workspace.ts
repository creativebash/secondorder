import {studySummary} from '../../shared/src/review.ts'
import {work} from './papers.ts'
import {fork,type ChildProcess} from 'node:child_process'
import {existsSync,readdirSync,readFileSync,rmSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {Hono} from 'hono'
import {bodyLimit} from 'hono/body-limit'
import {streamSSE} from 'hono/streaming'
import {z} from 'zod'
import {replace,save,now,hash,stable} from '../../shared/src/core.ts'
import {MAX_EXTERNAL_PAPERS,MAX_OUTPUT_TOKENS,MAX_PRIMARY_PAPERS,MAX_REQUEST_INPUT_TOKENS} from './limits.ts'

const uuid=z.uuid()
const paper=z.string().regex(/^\d{4}\.\d{4,5}v[1-9]\d{0,3}$/)
const draft=z.strictObject({title:z.string().trim().min(1).max(180),question:z.string().trim().min(1).max(2000),papers:z.array(paper).max(MAX_PRIMARY_PAPERS).default([])})
const command=z.strictObject({studyId:uuid,stage:z.enum(['search','suggest','refine','prepare','discover','challenge','triage']),terms:z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9 -]{1,119}$/).optional(),selection:z.array(paper).max(MAX_PRIMARY_PAPERS).default([]),prepareMode:z.enum(['append','recheck']).optional()})
const noteInput=z.strictObject({targetId:z.string().trim().min(1).max(120).default('dossier'),kind:z.enum(['NOTE','OPEN_QUESTION','REVIEW']),outcome:z.enum(['ACCEPTED','QUALIFIED','REJECTED']).optional(),text:z.string().trim().min(1).max(4000)})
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
  const runs=history(id).map(j=>({...j,events:events(j).map((event):Event=>{
   if(event.kind!=='USAGE'||typeof event.resultId!=='string'||!uuid.safeParse(event.resultId).success)return event
   const receiptPath=root+'/'+id+'/data/receipts/'+event.resultId+'.json'
   if(!existsSync(receiptPath))return event
   const receipt=read(receiptPath)
   const usage=receipt.usage??event.usage
   const maxOutputTokens=receipt.maxOutputTokens
   // Older receipts did not persist the provider's incomplete reason. Exact
   // use of the configured output allowance recovers this known cap failure.
   const inferredOutputLimit=!receipt.incompleteReason&&
    receipt.status==='INCOMPLETE'&&typeof usage?.outputTokens==='number'&&
    typeof maxOutputTokens==='number'&&usage.outputTokens===maxOutputTokens
   const incompleteReason=receipt.incompleteReason??(inferredOutputLimit?'max_output_tokens':undefined)
   const responseStatus=receipt.providerStatus??(receipt.status==='INCOMPLETE'?'incomplete':undefined)
   const errorCode=receipt.errorCode==='INVALID_RESPONSE'&&incompleteReason==='max_output_tokens'?'OUTPUT_LIMIT':event.errorCode
   return {...event,usage,responseStatus,incompleteReason,incompleteReasonInferred:!!inferredOutputLimit,maxOutputTokens,errorCode,
    model:receipt.model,startedAt:receipt.startedAt,endedAt:receipt.endedAt,attempt:receipt.attempt,latencyMs:receipt.latencyMs,
    requestSha256:receipt.requestSha256,promptSha256:receipt.promptSha256,schemaSha256:receipt.schemaSha256}
  })}))
  const draft=read(root+'/'+id+'/draft.json')
  const questionRecord=existsSync(root+'/'+id+'/question-history.json')?read(root+'/'+id+'/question-history.json'):null
  const question=questionRecord?.current??draft.question
  const results=runs.flatMap(r=>r.events.filter(e=>e.kind==='COMPLETED').map(e=>({stage:r.stage,job:r.id,...e.result as any})))
  const discovery=results.filter(r=>r.stage==='discover').at(-1)
  const completedDiscovery=runs.filter(r=>r.stage==='discover'&&r.events.at(-1)?.kind==='COMPLETED').at(-1)
  const discoveryResult=completedDiscovery?.events.at(-1)?.result as {runId?:string}|undefined
  const discoveryReceiptId=completedDiscovery?.events.filter(e=>e.kind==='USAGE'&&typeof e.resultId==='string').at(-1)?.resultId as string|undefined
  const frozenRunId=discoveryResult?.runId??discoveryReceiptId
  const frozenPath=frozenRunId&&uuid.safeParse(frozenRunId).success?root+'/'+id+'/data/runs/'+frozenRunId+'/order1.json':''
  const frozen=frozenPath&&existsSync(frozenPath)?read(frozenPath):undefined
  const validationCandidates=frozen?.candidates??[]
  // Reuse the original evidence roles even when a later model relabelled them.
  for(const run of runs.filter(r=>r.stage==='challenge')){
   const event=run.events.at(-1)
   if(event?.kind!=='COMPLETED')continue
   const result=event.result as {revision?:{hypothesisId?:string};originalEvidence?:unknown}|undefined
   if(result?.originalEvidence)continue
   const hypothesis=frozen?.hypotheses?.find((h:{id:string})=>h.id===result?.revision?.hypothesisId)
   if(hypothesis?.evidence)run.events[run.events.length-1]={...event,result:{
    ...result,originalEvidence:hypothesis.evidence,falsificationCriteria:hypothesis.falsificationCriteria
   }}
  }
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
  const schemaFailureCount=runs.filter(r=>r.stage===currentStage&&r.events.at(-1)?.kind==='FAILED'&&r.events.some(e=>e.kind==='USAGE'&&e.errorCode==='SCHEMA_VALIDATION')).length
  const schemaRetryable=!!schemaFailure&&schemaFailureCount<2
  const latestUsage=latestAttempt?.events.filter(e=>e.kind==='USAGE').at(-1)
  const usage=latestUsage?.usage as {inputTokens?:unknown;outputTokens?:unknown}|undefined
  const challengeFailedBeforeDispatch=lastKind==='FAILED'&&latestAttempt?.stage==='challenge'&&
   !latestAttempt.events.some(e=>e.kind==='PROVIDER_REQUEST_STARTED')
  const ambiguousChallengeFailure=lastKind==='FAILED'&&latestAttempt?.stage==='challenge'&&
   !!latestAttempt.events.some(e=>e.kind==='PROVIDER_REQUEST_STARTED')&&latestUsage?.errorCode==='TRANSPORT'&&latestUsage.usage==null
  const previousOutputLimit=latestUsage?.maxOutputTokens
  const outputLimitFailure=lastKind==='FAILED'&&latestAttempt?.events.some(e=>e.kind==='PROVIDER_REQUEST_STARTED')&&
   latestUsage?.responseStatus==='incomplete'&&latestUsage.incompleteReason==='max_output_tokens'&&
   typeof usage?.inputTokens==='number'&&typeof usage?.outputTokens==='number'&&
   typeof previousOutputLimit==='number'&&usage.outputTokens===previousOutputLimit&&previousOutputLimit<MAX_OUTPUT_TOKENS
  const dispatched=!!latestAttempt?.events.some(e=>e.kind==='PROVIDER_REQUEST_STARTED')
  const canRetry=schemaRetryable||!!outputLimitFailure||!!ambiguousChallengeFailure||!!challengeFailedBeforeDispatch
  const blocked=!!latestAttempt&&dispatched&&lastKind!=='COMPLETED'&&lastKind!=='CANCELLED'&&!canRetry
  const choice=existsSync(root+'/'+id+'/choice.json')?read(root+'/'+id+'/choice.json'):undefined
  const notesPath=root+'/'+id+'/notes.json'
  const notes=existsSync(notesPath)?read(notesPath):[]
  const noteTargets=['dossier',...new Set<string>(results.flatMap(result=>[
   ...(result.findings??[]).map((f:any)=>f.id),
   ...(result.evidence??[]).map((e:any)=>e.id),
   ...(result.observations??[]).map((o:any)=>o.id)
  ]))]
  const challengeable=(findingId:string)=>validationCandidates.some((candidate:any)=>candidate.id===findingId&&Array.isArray(candidate.reasons)&&candidate.reasons.length===0)
  const chosen=discovery?(choice&&choice.runId===frozenRunId&&discovery.findings?.some((f:any)=>f.id===choice.hypothesisId)&&challengeable(choice.hypothesisId)?choice.hypothesisId:discovery.findings?.find((f:any)=>f.selected&&challengeable(f.id))?.id):undefined
  const findings=discovery?.findings?.map((f:any)=>{
   const candidate=validationCandidates.find((item:any)=>item.id===f.id)
   const challengeReasons:string[]=candidate?.reasons??['validation record unavailable']
   return {...f,selected:f.id===chosen,challengeable:!!candidate&&!challengeReasons.length,challengeReasons}
  })
  const noFindings=!!discovery&&!discovery.findings?.length
  const choiceLocked=results.some(r=>r.stage==='challenge'||(r.stage==='prepare'&&r.order===2))
  const followUpPath=root+'/'+id+'/follow-up.json'
  const followUp=existsSync(followUpPath)?read(followUpPath):null
  const challengeRuns=runs.filter(r=>r.stage==='challenge')
  const followUpRun=followUp?challengeRuns.find(r=>r.created>=followUp.at):undefined
  const followUpOpen=!!followUp&&!(followUpRun&&followUpRun.events.at(-1)?.kind==='COMPLETED')
  const challengeCommitted=challengeRuns.some(r=>r.events.at(-1)?.kind==='COMPLETED')
  const closed=blocked||(challengeCommitted&&!followUpOpen)||noFindings||(!!discovery&&!chosen)
  const limit=order===1?MAX_PRIMARY_PAPERS:MAX_EXTERNAL_PAPERS
  const options=Array.from(pool.values())
  const triageRuns=results.filter(r=>r.stage==='triage')
  if(triageRuns.length){
   const latest=new Map<string,any>()
   for(const result of triageRuns)for(const assessment of result.assessments??[])latest.set(assessment.id,assessment)
   for(const option of options){const assessment=latest.get(option.id);if(assessment)option.triage=assessment}
  }
  const triageSummary=triageRuns.at(-1)?.summary
  return {...draft,question,originalQuestion:draft.question,questionHistory:questionRecord?.versions??[],papers,runs,order,limit,closed,blocked,retryable:canRetry,
   retryKind:schemaFailure?'SCHEMA_VALIDATION':outputLimitFailure?'OUTPUT_LIMIT':ambiguousChallengeFailure?'TRANSPORT_UNKNOWN':challengeFailedBeforeDispatch?'CHALLENGE_SETUP':undefined,
   retryInfo:outputLimitFailure?{inputTokens:usage!.inputTokens,outputTokens:usage!.outputTokens,previousOutputLimit,nextOutputLimit:MAX_OUTPUT_TOKENS,incompleteReasonInferred:!!latestUsage?.incompleteReasonInferred}:undefined,
   notes,noteTargets,triageSummary,followUpOpen,prepared,discovery:discovery?{...discovery,runId:frozenRunId,findings}:undefined,chosenHypothesisId:chosen,choiceLocked,options}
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
 api.patch('/savant',async c=>{
  if(!session)return c.json({error:'No key is active.'},409)
  const parsed=z.strictObject({cap:z.number().int().positive()}).safeParse(await c.req.json().catch(()=>null))
  if(!parsed.success)return c.json({error:'Enter a positive daily token limit.'},422)
  session={...session,cap:parsed.data.cap}
  return c.json({live:true,sessionCap:session.cap})
 })
 api.delete('/savant',c=>{
  session=undefined
  return c.json({live:false,sessionCap:null})
 })
 api.get('/workspace',c=>c.json({live:enabled(),sessionCap:session?.cap,studies:dirs(root).map(id=>{
  const study=state(id)
  const {title,question,papers}=study
  return {id,title,question,papers,...studySummary(study)}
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
 api.patch('/workspace/:id',async c=>{
  const id=c.req.param('id')
  if(!dirs(root).includes(id))return c.json({error:'Study unavailable'},404)
  if(history(id).length)return c.json({error:'The question is frozen after the first run.'},409)
  const parsed=z.strictObject({title:z.string().trim().min(1).max(180).optional(),question:z.string().trim().min(1).max(2000).optional()}).safeParse(await c.req.json().catch(()=>null))
  if(!parsed.success||(!parsed.data.title&&!parsed.data.question))return c.json({error:'Enter a title or question.'},422)
  const current=read(root+'/'+id+'/draft.json'),next={...current,...parsed.data}
  replace(root+'/'+id+'/draft.json',next)
  return c.json(next)
 })
 api.post('/workspace/:id/question',async c=>{
  const id=c.req.param('id')
  if(!dirs(root).includes(id))return c.json({error:'Study unavailable'},404)
  if(active&&jobs.get(active.id)?.studyId===id)return c.json({error:'Wait for the current study step to finish before changing the question.'},409)
  if(history(id).some(j=>['prepare','discover','challenge'].includes(j.stage)))return c.json({error:'The question is frozen after full-text preparation begins.'},409)
  const parsed=z.strictObject({question:z.string().trim().min(1).max(2000),proposalJobId:uuid.optional(),selection:z.array(paper).max(MAX_PRIMARY_PAPERS).optional()}).safeParse(await c.req.json().catch(()=>null))
  if(!parsed.success)return c.json({error:'Enter a question up to 2,000 characters.'},422)
  let proposal:any
  if(parsed.data.proposalJobId){
   const run=history(id).find(j=>j.id===parsed.data.proposalJobId&&j.stage==='refine')
   if(!run)return c.json({error:'That Savant proposal is unavailable.'},422)
   proposal=events(run).filter(e=>e.kind==='COMPLETED').at(-1)?.result
   if(!proposal?.proposal||!proposal.question)return c.json({error:'That Savant proposal is unavailable.'},422)
   if(stable([...run.selection].sort())!==stable([...(parsed.data.selection??[])].sort()))return c.json({error:'The selected papers changed after this proposal. Refine the question again for the current selection.'},409)
  }
  const file=root+'/'+id+'/question-history.json'
  const prior=existsSync(file)?read(file):null
  const draft=read(root+'/'+id+'/draft.json')
  const original=prior?.original??draft.question
  const versions=prior?.versions??[{question:original,source:'ORIGINAL',at:draft.created}]
  const source=proposal?(parsed.data.question===proposal.question?'SAVANT':'RESEARCHER'):'RESEARCHER'
  const record={original,current:parsed.data.question,versions:[...versions,{question:parsed.data.question,source,at:now(),...(parsed.data.proposalJobId?{proposalJobId:parsed.data.proposalJobId}:{})}]}
  replace(file,record)
  return c.json({question:record.current,originalQuestion:record.original,questionHistory:record.versions})
 })
 api.post('/workspace/:id/choice',async c=>{
  const id=c.req.param('id')
  if(!dirs(root).includes(id))return c.json({error:'Study unavailable'},404)
  const study=state(id)
  if(!study.discovery?.findings?.some((finding:any)=>finding.challengeable))return c.json({error:'No finding passed the source and comparison checks required for a challenge.'},409)
  const parsed=z.strictObject({hypothesisId:z.string().min(1).max(80)}).safeParse(await c.req.json().catch(()=>null))
  if(!parsed.success||!study.discovery.findings.some((f:any)=>f.id===parsed.data.hypothesisId&&f.challengeable))return c.json({error:'Choose a finding that passed source and comparison checks.'},422)
  if(study.choiceLocked)return c.json({error:'The challenge is already under way.'},409)
  replace(root+'/'+id+'/choice.json',{runId:study.discovery.runId,hypothesisId:parsed.data.hypothesisId,at:now()})
  return c.json({chosenHypothesisId:parsed.data.hypothesisId})
 })
 api.post('/workspace/:id/notes',async c=>{
  const id=c.req.param('id')
  if(!dirs(root).includes(id))return c.json({error:'Study unavailable'},404)
  const parsed=noteInput.safeParse(await c.req.json().catch(()=>null))
  if(!parsed.success)return c.json({error:'Write a note up to 4,000 characters.'},422)
  const {targetId,kind,outcome,text}=parsed.data
  if(kind==='REVIEW'&&!outcome)return c.json({error:'Choose a review outcome.'},422)
  if(outcome&&kind!=='REVIEW')return c.json({error:'Outcomes apply only to reviews.'},422)
  const study=state(id)
  if(!study.noteTargets.includes(targetId))return c.json({error:'Attach the note to the dossier, a finding or an observation.'},422)
  const notesPath=root+'/'+id+'/notes.json'
  const notes=existsSync(notesPath)?read(notesPath):[]
  const note={id:randomUUID(),targetId,kind,...(outcome?{outcome}:{}),text,at:now()}
  replace(notesPath,[...notes,note])
  return c.json(note,201)
 })
 api.post('/workspace/:id/follow-up',c=>{
  const id=c.req.param('id')
  if(!dirs(root).includes(id))return c.json({error:'Study unavailable'},404)
  if(active&&jobs.get(active.id)?.studyId===id)return c.json({error:'Wait for the current study step to finish.'},409)
  const study=state(id)
  if(!study.discovery||!study.chosenHypothesisId)return c.json({error:'Choose a finding before a follow-up challenge.'},409)
  if(!study.runs.some((run:any)=>run.stage==='challenge'&&run.events.at(-1)?.kind==='COMPLETED'))return c.json({error:'Complete an Order 2 review before a follow-up.'},409)
  replace(root+'/'+id+'/follow-up.json',{at:now()})
  return c.json({followUpOpen:true},201)
 })
 api.delete('/workspace/:id/follow-up',c=>{
  const id=c.req.param('id')
  if(!dirs(root).includes(id))return c.json({error:'Study unavailable'},404)
  rmSync(root+'/'+id+'/follow-up.json',{force:true})
  return c.json({followUpOpen:false})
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
  const inference=['discover','challenge','suggest','refine','triage'].includes(stage)
  if(inference&&!enabled())return c.json({error:'Live inference disabled'},503)
  if(stage==='search'&&!parsed.data.terms)return c.json({error:'Enter search keywords.'},422)
  if(stage==='triage'){
   if(order!==2||!discovery||!study.chosenHypothesisId)return c.json({error:'Triage is available after Order 1 and a selected finding.'},409)
   if(!selection.length||selection.length>MAX_PRIMARY_PAPERS||new Set(selection.map(work)).size!==selection.length||selection.some(k=>!options.some((c:any)=>c.id===k)))return c.json({error:'Choose candidate papers to triage.'},422)
  }
  if(stage==='prepare'){
   if(!selection.length)selection.push(...(order===1?study.papers:[]))
   if(selection.length<(order===1?2:1)||selection.length>study.limit||new Set(selection.map(work)).size!==selection.length||selection.some(k=>!options.some((c:{id:string})=>c.id===k)))return c.json({error:'Check the number and origin of your selected papers.'},422)
   if(parsed.data.prepareMode==='append'){
    if(!prepared?.manifest||!prepared.ready)return c.json({error:'Prepare a complete set before appending papers.'},409)
    const readyIds=prepared.documents.map((d:any)=>d.id)
    if(readyIds.some((key:string)=>!selection.includes(key))||selection.length<=readyIds.length)return c.json({error:'Keep the prepared papers selected and choose at least one new paper.'},422)
   }
  }
  if(stage==='refine'){
   if(order!==1||selection.length<2||selection.length>study.limit||new Set(selection.map(work)).size!==selection.length||selection.some(k=>!options.some((c:any)=>c.id===k)))return c.json({error:'Select 2 or more distinct papers before refining the question.'},422)
   if(history(studyId).some(j=>['prepare','discover','challenge'].includes(j.stage)))return c.json({error:'Question refinement must happen before full-text preparation.'},409)
  }
  if(stage==='discover'||stage==='challenge'){
   if(stage!==(order===1?'discover':'challenge')||!prepared||!prepared.ready||prepared.estimatedInputTokens>MAX_REQUEST_INPUT_TOKENS||stable(selection)!==stable(prepared.documents.map((d:any)=>d.id)))return c.json({error:'Prepare this exact selection first.'},409)
  }
  const j={id,studyId,stage,selection,fingerprint,created:now(),order,terms:parsed.data.terms??'',manifest:prepared?.manifest??null,baseManifest:stage==='prepare'&&parsed.data.prepareMode==='append'?prepared?.manifest??null:null,baseRejected:stage==='prepare'&&parsed.data.prepareMode==='append'?prepared?.rejected??[]:[],prepareMode:parsed.data.prepareMode??'recheck',discoveryId:discovery?.runId??null}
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

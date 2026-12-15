import {progress} from './progress.ts'
import OpenAI from 'openai'
import {z} from 'zod'
import {existsSync,readFileSync,readdirSync,mkdirSync,rmSync,statSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {hash,now,save,stable} from '../../shared/src/core.ts'
import {pack} from './corpus.ts'
import {watchForCancellation} from './cancellation.ts'
import {accessMode,MAX_OUTPUT_TOKENS,MAX_REQUEST_INPUT_TOKENS,REQUEST_TIMEOUT_MS} from './limits.ts'
export const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
// The frozen snapshot keeps the model's recommendation. An operator choice is
// stored separately so the frozen file and its digest are never rewritten.
export function selectedHypothesis(snapshot:{receiptIds?:string[];selectedHypothesisIds:string[];hypotheses:Array<{id:string}>},dir='.'){
 const fallback=snapshot.selectedHypothesisIds[0]
 const path=dir+'/choice.json'
 if(!existsSync(path))return fallback
 const choice=read(path)
 if(!snapshot.receiptIds?.includes(choice.runId)||!snapshot.hypotheses.some(h=>h.id===choice.hypothesisId))return fallback
 return choice.hypothesisId
}
export function corpus(key:string){
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('manifest id')
 const {hash:digest,...manifest}=read('data/corpora/'+key+'.json')
 if(hash(manifest)!==key||digest!==key||!manifest.orderedDocuments.length)throw Error('manifest')
 const docs=manifest.orderedDocuments.map((m:any)=>{
 if(!/^[a-f0-9]{64}$/.test(m.source))throw Error('source id')
 const d=read('data/sources/'+m.source+'.json')
 if(hash(d)!==m.source||m.id!==d.id||m.rawSha256!==d.rawSha256||m.canonicalSha256!==d.canonicalSha256||m.blockCount!==d.blocks.length)throw Error('source mismatch')
 return d})
 pack(docs)
 return docs
}
export function format(contract:z.ZodType){
 return JSON.parse(JSON.stringify(z.toJSONSchema(contract,{target:'draft-7'}),(k,v)=>['$schema','pattern','minLength','maxLength','maxItems','minItems'].includes(k)?undefined:v))
}
export function preview(stage:string,instructions:string,input:any,contract:z.ZodType,retryOf?:string){
 const model='subq-savant-1.4',schema=format(contract),max_output_tokens=stage==='SMOKE'?2048:['PAPER_SEARCH','QUESTION_REFINEMENT'].includes(stage)?4096:MAX_OUTPUT_TOKENS
 const effort=stage==='ORDER2'?'max' as const:'high' as const
 const request={model,instructions,input:stable(input),reasoning:{effort},max_output_tokens,text:{format:{type:'json_schema' as const,name:stage,strict:true as const,schema}},stream:!retryOf}
 const requestBytes=Buffer.byteLength(JSON.stringify(request))
 // Calibrated from the recorded 64-paper Order 2 receipt (1,545,197 tokens)
 // and the 45-paper Order 1 receipt (1,098,232): 0.301–0.305 tokens per byte.
 // Use 0.32 as a conservative preflight estimate, then record provider usage
 // as the authoritative count. The factor is a budget guard, not a tokenizer.
 const estimatedInputTokens=Math.ceil(requestBytes*0.32)+2048
 return {model,schema,max_output_tokens,request,requestBytes,estimatedInputTokens}
}
export async function call<T extends z.ZodType>(stage:string,instructions:string,input:any,contract:T,corpusIds:string[],retryOf?:string,repairOf?:string){
 const {model,schema,max_output_tokens,request,requestBytes,estimatedInputTokens}=preview(stage,instructions,input,contract,retryOf)
 const id=randomUUID(),start=Date.now(),startedAt=now(),day=startedAt.slice(0,10)
 if(retryOf){
 if(!/^[0-9a-f-]{36}$/.test(retryOf))throw Error('retry ID')
 const prior=read('data/receipts/'+retryOf+'.json')
 const priorRequest=read('data/runs/'+retryOf+'/request.json')
 if(prior.status!=='UNKNOWN'||prior.attempt!==1||prior.requestSha256!==hash(priorRequest)||hash({...priorRequest,stream:false})!==hash({...request,stream:false}))throw Error('retry input mismatch')
 }
 const env=process.env,access=accessMode(env),cap=Number(env.MAX_DAILY_INPUT_TOKENS)
 const meta={repairOf:repairOf??null,id,model,stage,startedAt,estimatedInputTokens,requestBytes,requestSha256:hash(request),promptSha256:hash(instructions),schemaSha256:hash(schema),corpusIds,includedDocumentIds:[...input.A,...(input.B??[])].map(d=>d.id),reasoningEffort:request.reasoning.effort,maxOutputTokens:max_output_tokens,accessMode:access,attempt:retryOf?2:1,retryOf:retryOf??null}
 if(!env.SUBQ_API_KEY||(access==='FREE_WINDOW'&&!(Date.parse(env.FREE_UNTIL||'')>start+720000))||!Number.isSafeInteger(cap)||estimatedInputTokens>MAX_REQUEST_INPUT_TOKENS)throw Error('preflight')
 const budget=process.env.SECONDORDER_BUDGET_ROOT||'data'
 mkdirSync(budget+'/reservations',{recursive:true})
 const lock=budget+'/live.lock'
 const owner={pid:process.pid,token:randomUUID(),startedAt:now()}
 const staleAfter=REQUEST_TIMEOUT_MS+300000
 const acquireLock=()=>{
  try{
   mkdirSync(lock)
  }catch(error){
   if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error
   let stale=false
   try{
    const prior=read(lock+'/owner.json'),age=Date.now()-Date.parse(prior.startedAt)
    stale=!Number.isSafeInteger(prior.pid)||!Number.isFinite(age)||age>staleAfter
   }catch{
    try{
     stale=Date.now()-statSync(lock).mtimeMs>staleAfter
    }catch{stale=true}
   }
   if(!stale)throw Error('busy')
   rmSync(lock,{recursive:true,force:true})
   mkdirSync(lock)
  }
  save(lock+'/owner.json',owner)
 }
 const releaseLock=()=>{
  try{
   const current=read(lock+'/owner.json')
   if(current.token===owner.token)rmSync(lock,{recursive:true,force:true})
  }catch{}
 }
 try{
 acquireLock()
 const entries=readdirSync(budget+'/reservations').map(f=>read(budget+'/reservations/'+f))
 if(stage==='REPAIR'&&(!repairOf||entries.some(e=>e.repairOf===repairOf)))throw Error('repair unavailable')
 if(retryOf&&entries.some(e=>e.retryOf===retryOf))throw Error('retry already reserved')
 const sum=(xs:any[])=>xs.reduce((n,e)=>n+e.estimatedInputTokens,estimatedInputTokens)
 const recent=entries.filter(e=>start-Date.parse(e.startedAt)<60000)
 if(sum(entries.filter(e=>e.startedAt.startsWith(day)))>cap||sum(recent)>5000000||recent.length>=14)throw Error('budget')
 save(budget+'/reservations/'+day+'-'+id+'.json',process.env.SECONDORDER_BUDGET_ROOT?{startedAt,estimatedInputTokens}:meta)
 save('data/runs/'+id+'/request.json',request)
 let receipt:any={...meta,status:'UNKNOWN',usage:null,providerResponseId:null,outputSha256:null,errorCode:'TRANSPORT'}
 const cancellation=watchForCancellation()
 let terminal:any=null
 try{
 const client=new OpenAI({apiKey:env.SUBQ_API_KEY,baseURL:'https://api.subq.ai/v1',maxRetries:0,timeout:REQUEST_TIMEOUT_MS,fetchOptions:{redirect:'error'}})
 const signal=AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS),cancellation.signal])
 progress('PROVIDER_REQUEST_STARTED',stage+' · Savant request started',{estimatedInputTokens})
 let preview='',sent=0
 const response=await client.responses.create(request,{signal})
 if(request.stream){
  for await(const event of response as any){
   if(event.type==='response.output_text.delta'&&typeof event.delta==='string'&&sent<4096){
    preview+=event.delta.slice(0,4096-sent-preview.length)
    if(preview.length>=120){progress('DELTA','Provisional output',{delta:preview});sent+=preview.length;preview=''}
   }
   if(event.type==='response.created'){
    receipt.providerResponseId=event.response.id
    save('data/runs/'+id+'/created.json',{providerResponseId:event.response.id,at:now()})
   }
   if(event.type==='response.completed'||event.type==='response.failed'||event.type==='response.incomplete'){
    terminal=event.response
    break
   }
   if(event.type==='error')throw Error('stream error')
  }
 }else terminal=response
 if(preview)progress('DELTA','Provisional output',{delta:preview})
 if(!terminal)throw Error('missing terminal response')
 receipt.providerResponseId=terminal.id
 const u=terminal.usage
 if(u)receipt.usage={inputTokens:u.input_tokens,outputTokens:u.output_tokens,cachedInputTokens:u.input_tokens_details?.cached_tokens??null,reasoningTokens:u.output_tokens_details?.reasoning_tokens??null}
 receipt.status=terminal.status==='incomplete'?'INCOMPLETE':'FAILED'
 receipt.providerStatus=terminal.status
 receipt.incompleteReason=terminal.incomplete_details?.reason??null
 receipt.errorCode=terminal.status==='incomplete'&&receipt.incompleteReason==='max_output_tokens'?'OUTPUT_LIMIT':
  terminal.status==='incomplete'&&receipt.incompleteReason==='content_filter'?'CONTENT_FILTER':'INVALID_RESPONSE'
 const parts=terminal.output.filter((i:any)=>i.type==='message').flatMap((i:any)=>i.content)
 save('data/runs/'+id+'/answer.json',parts)
 receipt.outputSha256=hash(parts)
 if(terminal.status!=='completed'||parts.length!==1||parts[0].type!=='output_text'||!u)throw Error()
 const output=contract.parse(JSON.parse(parts[0].text))
 receipt.status='COMPLETED';receipt.errorCode=null
 return {id,output}
 }catch(e){
 if(cancellation.signal.aborted&&!terminal){
 const reason=cancellation.signal.reason instanceof Error?cancellation.signal.reason.message:'OPERATOR_CANCEL'
 receipt.status='UNKNOWN';receipt.errorCode=reason+'_UNKNOWN';process.exitCode=reason==='SIGINT'?130:143
 }else if(e instanceof z.ZodError){
 receipt.status='FAILED';receipt.errorCode='SCHEMA_VALIDATION'
 receipt.validationIssues=e.issues.map(issue=>({path:issue.path.join('.'),code:issue.code}))
 }else if(e instanceof OpenAI.APIError&&e.status){receipt.status='FAILED';receipt.errorCode='HTTP_'+e.status;console.error(e.code,e.param)}
 throw Error('provider or contract failure '+id)
 }finally{
 cancellation.dispose()
 Object.assign(receipt,{endedAt:now(),latencyMs:Date.now()-start})
 save('data/receipts/'+id+'.json',receipt)
 progress('USAGE',stage+' · '+receipt.status,{usage:receipt.usage,reasoningEffort:request.reasoning.effort,errorCode:receipt.errorCode,resultId:id,validationIssues:receipt.validationIssues,responseStatus:receipt.providerStatus,incompleteReason:receipt.incompleteReason,maxOutputTokens:receipt.maxOutputTokens})
 console.log(id,receipt.status,receipt.errorCode,receipt.usage)
 }
 }finally{releaseLock()}
}

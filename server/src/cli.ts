import {hash,now,save,stable} from '../../shared/src/core.ts'
import {instructions,schema,parse} from './prompts/smoke.ts'
import {mkdirSync,statfsSync,accessSync,constants,readFileSync,readdirSync,existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {accessMode} from './limits.ts'
const env=process.env, key=env.SUBQ_API_KEY?.trim(),cap=Number(env.MAX_DAILY_INPUT_TOKENS??0)
const access=accessMode(env)
mkdirSync('data',{recursive:true})
accessSync('data',constants.W_OK)
const disk=statfsSync('data')
const command=process.argv[2]
if(command==='doctor')console.log({node:process.version,keyPresent:!!key,freeBytes:disk.bavail*disk.bsize,writable:true,publicLive:false,cap,access})
if(command==='corpus'){
 const {build}=await import('./corpus.ts')
 const i=process.argv.indexOf('--config')
 if(i<0)throw Error('expected --config')
 await build(JSON.parse(readFileSync(process.argv[i+1],'utf8')))
}
if(command==='smoke'){
 const model='subq-savant-1.4'
 const body=stable({model,instructions,input:'2 + 3',reasoning:{effort:'high'},max_output_tokens:2048,stream:false,text:{format:{type:'json_schema',name:'addition',strict:true,schema}}})
 const estimatedInputTokens=Buffer.byteLength(body)+1024
 const retryAt=process.argv.indexOf('--retry'),retryOf=retryAt>0?process.argv[retryAt+1]:undefined
 if(retryOf){
  const prior=JSON.parse(readFileSync('data/receipts/'+retryOf+'.json','utf8'))
  if(prior.status!=='UNKNOWN'||prior.attempt!==1||prior.requestSha256!==hash(body))throw Error('retry input mismatch')
  if(existsSync('data/reservations')&&readdirSync('data/reservations').some(f=>{
   try{return JSON.parse(readFileSync('data/reservations/'+f,'utf8')).retryOf===retryOf}catch{return false}
  }))throw Error('retry already reserved')
 }
 if(!key||!Number.isSafeInteger(cap)||cap<estimatedInputTokens||(access==='FREE_WINDOW'&&!(Date.parse(env.FREE_UNTIL||'')>Date.now()+120000))){
 console.error('BLOCKED: require SUBQ_API_KEY, a confirmed free window or SECONDORDER_PAID_ACCESS=1, and a positive sufficient daily cap');process.exit(1)}
 const id=randomUUID(),startedAt=now(),start=Date.now()
 const meta={id,startedAt,model,stage:'SMOKE',requestSha256:hash(body),promptSha256:hash(instructions),schemaSha256:hash(schema),estimatedInputTokens,requestBytes:Buffer.byteLength(body),maxOutputTokens:2048,reasoningEffort:'high',accessMode:access,attempt:retryOf?2:1,retryOf:retryOf??null}
 save('data/reservations/'+startedAt.slice(0,10)+'-smoke-'+id+'.json',meta)
 let status='UNKNOWN',errorCode:string|null='TRANSPORT',usage=null,outputSha256=null,providerResponseId=null
 try{
 const res=await fetch('https://api.subq.ai/v1/responses',{method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body})
 if(!res.ok){status='FAILED';errorCode='HTTP_'+res.status}
 else{
 const r:any=await res.json()
 providerResponseId=r.id??null
 const u=r.usage
 if(u)usage={inputTokens:u.input_tokens??null,outputTokens:u.output_tokens??null,cachedInputTokens:u.input_tokens_details?.cached_tokens??null,reasoningTokens:u.output_tokens_details?.reasoning_tokens??null}
 status=r.status==='incomplete'?'INCOMPLETE':'FAILED';errorCode='INVALID_RESPONSE'
 outputSha256=hash(parse(r))
 if(!Number.isSafeInteger(u?.input_tokens)||!Number.isSafeInteger(u?.output_tokens))throw Error()
 status='COMPLETED';errorCode=null
 }
 }catch{}
 save('data/receipts/'+id+'.json',{...meta,status,errorCode,endedAt:now(),latencyMs:Date.now()-start,usage,outputSha256,providerResponseId})
 console.log({id,status,errorCode,usage})
 if(errorCode)process.exitCode=1
}

import {readFileSync,existsSync} from 'node:fs'
import {corpus,format,read} from './live.ts'
import {pack} from './corpus.ts'
import {hash,now,save,stable} from '../../shared/src/core.ts'
import {instructions,linkedWire} from './prompts/linked.ts'
import {MAX_OUTPUT_TOKENS} from './limits.ts'
import {researchQuestion} from './prompts/orders.ts'
const question=researchQuestion()

const corpusId=process.argv[2]
const parentPlanId=process.argv[3]
const retryOf=process.argv[4]
if(!/^[a-f0-9]{64}$/.test(corpusId??''))throw Error('expected corpus hash')
if(Boolean(parentPlanId)!==Boolean(retryOf))throw Error('retry requires both parent plan and unknown receipt IDs')
if(retryOf){
 if(!/^[a-f0-9]{64}$/.test(parentPlanId)||!/^[a-f0-9-]{36}$/.test(retryOf))throw Error('invalid retry linkage')
 const parent=read('data/experiments/'+parentPlanId+'/plan.json'),completion=read('data/experiments/'+parentPlanId+'/completion.json')
 if(parent.corpus!==corpusId||completion.status!=='UNKNOWN'||completion.receiptId!==retryOf)throw Error('retry must link to the unknown call for this frozen corpus')
 if(existsSync('data/experiments/'+parentPlanId+'/retry-'+retryOf+'.json'))throw Error('retry already attempted')
}
const docs:any[]=corpus(corpusId)
if(docs.length<20||docs.length>40)throw Error('supplemental scale cohort must contain 20–40 eligible works')
const input={question,A:pack(docs)}
const request={model:'subq-savant-1.4',instructions,input:stable(input),reasoning:{effort:'high'},max_output_tokens:MAX_OUTPUT_TOKENS,text:{format:{type:'json_schema',name:'ORDER1',strict:true,schema:format(linkedWire)}},stream:!retryOf}
const files=['server/src/scale.ts','server/src/scale-plan.ts','server/src/live.ts','server/src/corpus.ts','server/src/validate.ts','server/src/evidence.ts','server/src/prompts/linked.ts','server/src/prompts/orders.ts','shared/src/core.ts','package.json','package-lock.json']
const requestBytes=Buffer.byteLength(JSON.stringify(request))
const plan={
 version:'scale-cohort-3-paired-evidence',kind:'REAL_CORPUS_INVESTIGATION',corpus:corpusId,documentCount:docs.length,
 documents:docs.map(d=>({id:d.id,rawSha256:d.rawSha256,canonicalSha256:d.canonicalSha256})),
 question,inputHash:hash(input),promptHash:hash(instructions),schemaHash:hash(format(linkedWire)),
 codeHash:hash(files.map(f=>[f,hash(readFileSync(f))])),codeFiles:files,
 model:'subq-savant-1.4',reasoning:'high',maxOutputTokens:MAX_OUTPUT_TOKENS,contextWindowTokens:4000000,
 estimatedRequestBytes:requestBytes,estimatedInputTokens:Math.ceil(requestBytes*0.4)+2048,
 preflightCeilingTokens:3400000,ratioBasis:'Conservative 0.4 input tokens per serialized request byte plus 2,048 tokens; provider usage remains authoritative.',
 selection:'All full extracted pages from the frozen licensed corpus in stable manifest order; no retrieval or model-based document selection.',
 ...(retryOf?{parentPlan:parentPlanId,retryOf}:{}),
 limitations:['Curated literature search, not a systematic review.','Figures are omitted and extraction is partial text; tables and equations require manual PDF review.','This is an evidence synthesis, not an experiment comparing model architectures.']
}
if(plan.estimatedInputTokens+plan.maxOutputTokens>=plan.contextWindowTokens)throw Error('conservative input estimate leaves no 4M context headroom')
if(plan.estimatedInputTokens>plan.preflightCeilingTokens)throw Error('conservative input estimate exceeds local scale-call ceiling')
const id=hash(plan),root='data/experiments/'+id
if(existsSync(root+'/plan.json'))throw Error('plan already exists')
save(root+'/plan.json',{...plan,id,registeredAt:now(),frozenBeforeInference:true})
console.log({id,corpus:corpusId,documents:docs.length,estimatedRequestBytes:requestBytes,estimatedInputTokens:plan.estimatedInputTokens,contextWindowTokens:plan.contextWindowTokens,maxOutputTokens:plan.maxOutputTokens})

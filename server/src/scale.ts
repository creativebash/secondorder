import {readFileSync,existsSync} from 'node:fs'
import {call,corpus,format,read} from './live.ts'
import {pack} from './corpus.ts'
import {hash,now,save} from '../../shared/src/core.ts'
import {instructions,linkedWire,decodeLinked,decodeLinkedWire} from './prompts/linked.ts'
import {freeze} from './validate.ts'

const id=process.argv[2]
const retryOf=process.argv[3]
if(!/^[a-f0-9]{64}$/.test(id??''))throw Error('expected frozen scale plan hash')
const root='data/experiments/'+id
const record=read(root+'/plan.json')
const {id:stored,registeredAt,frozenBeforeInference,...plan}=record
if(stored!==id||hash(plan)!==id||frozenBeforeInference!==true)throw Error('scale plan hash mismatch')
if(retryOf&&plan.retryOf!==retryOf)throw Error('retry ID does not match the frozen retry plan')
if(retryOf){
 if(!/^[a-f0-9]{64}$/.test(plan.parentPlan??''))throw Error('retry plan is missing its parent plan')
 const prior=read('data/experiments/'+plan.parentPlan+'/completion.json')
 if(prior.status!=='UNKNOWN'||prior.receiptId!==retryOf)throw Error('retry must link to this plan’s unknown first attempt')
}else if(existsSync(root+'/completion.json'))throw Error('scale plan already attempted')
const question=plan.question
const docs=corpus(plan.corpus),input={question,A:pack(docs)}
const files=['server/src/scale.ts','server/src/scale-plan.ts','server/src/live.ts','server/src/corpus.ts','server/src/validate.ts','server/src/evidence.ts','server/src/prompts/linked.ts','server/src/prompts/orders.ts','shared/src/core.ts','package.json','package-lock.json']
const codeHash=hash(files.map(f=>[f,hash(readFileSync(f))]))
if(hash(input)!==plan.inputHash||hash(instructions)!==plan.promptHash||hash(format(linkedWire))!==plan.schemaHash||codeHash!==plan.codeHash)throw Error('frozen input, prompt, schema or code changed')
if(docs.length!==plan.documentCount||docs.length<20||docs.length>40)throw Error('frozen scale corpus must contain its declared 20–40 documents')
const startedAt=now()
const completionPath=retryOf?root+'/retry-'+retryOf+'.json':root+'/completion.json'
try{
 const result=await call('ORDER1',instructions,input,linkedWire,[plan.corpus],retryOf)
 const output=decodeLinked(decodeLinkedWire(result.output))
 freeze(plan.corpus,docs,result.id,output,question)
 const order1=read('data/runs/'+result.id+'/order1.json')
 const receipt=read('data/receipts/'+result.id+'.json')
 save(completionPath,{planId:id,retryOf:retryOf??null,startedAt,completedAt:now(),status:'COMPLETED',receiptId:result.id,usage:receipt.usage,latencyMs:receipt.latencyMs,order1Hash:order1.hash})
 console.log('COMPLETED',result.id,receipt.usage,order1.selectedHypothesisIds)
}catch(e){
 const match=String(e).match(/failure ([a-f0-9-]{36})$/)
 if(match){
  const receipt=read('data/receipts/'+match[1]+'.json')
  save(completionPath,{planId:id,retryOf:retryOf??null,startedAt,completedAt:now(),status:receipt.status,receiptId:match[1],usage:receipt.usage,errorCode:receipt.errorCode,latencyMs:receipt.latencyMs})
 }
 throw e
}

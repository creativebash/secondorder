import {read} from '../live.ts'
import {hash,save} from '../../../shared/src/core.ts'
import {writeFileSync,existsSync,readFileSync} from 'node:fs'
import {pack} from '../corpus.ts'
import {evaluate} from './scorer.ts'
import {answers} from '../prompts/eval.ts'
import type {suite} from './tasks.ts'
import type {retrieve} from './ledger.ts'
const id=process.argv[2]
if(!/^[a-f0-9]{64}$/.test(id))throw Error('plan ID')
const root='data/eval/'+id
const {frozenAt,id:stored,...p}=read(root+'/plan.json')
const gold:ReturnType<typeof suite>['gold']=read(root+'/gold.json')
const docs:ReturnType<typeof suite>['docs']=read(root+'/documents.json')
const retrieval:ReturnType<typeof retrieve>[]=read(root+'/retrieval.json')
if(hash(p)!==id||stored!==id||hash(gold)!==p.goldHash||hash(pack(docs))!==p.corpusHash||hash(retrieval)!==p.retrievalHash)throw Error('invalid inputs')
const results=read(root+'/results.json')
const lines=['# Context Lab · LedgerBench','', 'Synthetic development benchmark · '+p.model+' · '+p.reasoning+' reasoning','', 'Frozen '+frozenAt+' · `'+id+'`','',p.strategy,'',p.rubric,'','## Measured calls','','Arm | Batch | Records | Status | Input | Cached | Output | Reasoning | Seconds','---|---:|---:|---|---:|---:|---:|---:|---:']
for(const [i,[arm,b]] of p.order.entries()){
 const row=results[i]
 if(row.arm!==arm||row.b!==b||!/^[a-f0-9-]{36}$/.test(row.receiptId))throw Error('order')
 const receipt=read('data/receipts/'+row.receiptId+'.json'),run='data/runs/'+row.receiptId
 const req=read(run+'/request.json')
 const selected=arm==='F'?docs:retrieval[b].selected.map(s=>docs.find(d=>d.id===s.id)!)
 if(hash(req)!==receipt.requestSha256||hash(JSON.parse(req.input))!==hash({tasks:p.batches[b],A:pack(selected)})||req.model!==p.model||req.reasoning.effort!==p.reasoning||req.max_output_tokens!==p.maxOutputTokens||hash(req.instructions)!==p.promptHash||hash(req.text.format.schema)!==p.schemaHash||hash(row.usage)!==hash(receipt.usage)||row.latencyMs!==receipt.latencyMs)throw Error('request or receipt mismatch')
 let output=null
 if(receipt.status==='COMPLETED'){
 const parts=read(run+'/answer.json')
 if(hash(parts)!==receipt.outputSha256)throw Error('answer mismatch')
 output=answers.parse(JSON.parse(parts[0].text))
 }
 const status=arm==='R'&&receipt.usage?.inputTokens>128000?'PROTOCOL_VIOLATION':output?.answers.some(a=>!p.batches[b].some((t:any)=>t.taskId===a.taskId))?'UNEXPECTED_ID':receipt.status
 if(row.status!==status)throw Error('status mismatch')
 const scores=p.batches[b].map((task:any)=>evaluate(selected,gold.find(g=>g.task.taskId===task.taskId)!,output,status))
 if(hash(scores)!==hash(row.scores))throw Error('scoring mismatch')
 const u=row.usage
 lines.push([arm,b+1,selected.length,row.status,u?.inputTokens??'unknown',u?.cachedInputTokens??'unknown',u?.outputTokens??'unknown',u?.reasoningTokens??'unknown',(row.latencyMs/1000).toFixed(1)].join(' | '))
}
const ratio=(n:number,d:number)=>d?n/d:null
const summaries=['F','R'].map(arm=>{
 const calls=results.filter((r:any)=>r.arm===arm)
 const scores:ReturnType<typeof evaluate>[]=calls.flatMap((r:any)=>r.scores)
 const total=(k:string)=>calls.every((r:any)=>Number.isFinite(r.usage?.[k]))?calls.reduce((n:number,r:any)=>n+r.usage[k],0):null
 const relevant=scores.reduce((n,s)=>n+s.relevant,0),submitted=scores.reduce((n,s)=>n+s.submitted,0)
 const conflicts=scores.filter(s=>s.answer?.outcome==='CONTRADICTED'&&s.status==='COMPLETED')
 const tp=conflicts.filter(s=>s.taskId===gold[2].task.taskId).length
 return {arm,planned:gold.length,completed:scores.filter(s=>s.status==='COMPLETED').length,correct:scores.filter(s=>s.correct).length,grounded:scores.filter(s=>s.grounded).length,macroRecall:scores.reduce((n,s)=>n+s.recall,0)/gold.length,relevant,submitted,microPrecision:ratio(relevant,submitted),conflict:{tp,fp:conflicts.length-tp,fn:1-tp,precision:ratio(tp,conflicts.length),recall:tp},abstentionCorrect:scores.find(s=>s.taskId===gold[6].task.taskId)?.correct??false,failedCalls:calls.filter((c:any)=>c.status!=='COMPLETED').length,input:total('inputTokens'),output:total('outputTokens'),cached:total('cachedInputTokens'),latencyMs:calls.reduce((n:number,c:any)=>n+c.latencyMs,0)}
})
lines.push('','## Results','','F uses the complete corpus. R uses bounded retrieval. Each batch shares token usage across its tasks.','', 'Arm | Completed | Correct | Grounded | Macro evidence recall | Relevant citations | Input | Output | Inference seconds','---|---:|---:|---:|---:|---:|---:|---:|---:')
for(const s of summaries)lines.push([s.arm,s.completed+'/'+s.planned,s.correct+'/'+s.planned,s.grounded+'/'+s.planned,s.macroRecall.toFixed(4),s.relevant+'/'+s.submitted,s.input??'unknown',s.output??'unknown',(s.latencyMs/1000).toFixed(1)].join(' | '))
for(const g of gold){
 lines.push('','## '+g.task.taskId,'',g.task.question,'','Expected '+g.expected+' · '+g.value,'')
 for(const arm of ['F','R']){
 const s=results.filter((r:any)=>r.arm===arm).flatMap((r:any)=>r.scores).find((v:any)=>v.taskId===g.task.taskId)
 lines.push('### '+arm+' · '+s.status+' · '+(s.grounded?'grounded':'grounding criteria unmet'),'',(s.answer?.outcome??'missing')+' · '+(s.answer?.answer??'missing'),'','Evidence groups '+s.recovered+'/'+s.required+' · relevant citations '+s.relevant+'/'+s.submitted,'',s.answer?.explanation??'No explanation.','')
 if(s.missed.length)lines.push('Missing records '+s.missed.map((m:any)=>m.documentId).join(', '),'')
 }
 lines.push('Required evidence','',...g.required.map(r=>'- '+r.documentId+' · '+r.quote))
}
lines.push('','## Limitations','',p.limits,'','Both retrieval batches included every required record. Structured identifiers favor lexical retrieval. Multiple tasks share records. These are seven dependent diagnostics in two batches, with one run per strategy. They do not measure accuracy on the research papers. Model latency excludes offline indexing and plan preparation. Billing was not verified.','', 'Use npm run eval:report -- '+id+' with the original private run artifacts to verify both request hashes and scores.')
const report=lines.join('\n')
if(existsSync(root+'/scores.json')){
 if(hash(read(root+'/scores.json'))!==hash(summaries)||readFileSync(root+'/report.md','utf8')!==report)throw Error('report mismatch')
}else{
 save(root+'/scores.json',summaries)
 writeFileSync(root+'/report.md',report,{flag:'wx',mode:0o600})
}
console.log(summaries)

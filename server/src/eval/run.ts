import {existsSync,appendFileSync} from 'node:fs'
import {hash,now,save,stable} from '../../../shared/src/core.ts'
import {call,read,format} from '../live.ts'
import {answers,instructions} from '../prompts/eval.ts'
import {prepare,version} from './plan.ts'
import {evaluate} from './scorer.ts'
import {pack} from '../corpus.ts'
import type {suite} from './tasks.ts'
import type {retrieve} from './ledger.ts'
if(process.argv[2]==='--freeze'){prepare();process.exit(0)}
const id=process.argv[3]
if(process.argv[2]!=='--plan'||!/^[a-f0-9]{64}$/.test(id))throw Error('expected --plan ID')
const root='data/eval/'+id
const {frozenAt,id:stored,...plan}=read(root+'/plan.json')
const docs:ReturnType<typeof suite>['docs']=read(root+'/documents.json')
const gold:ReturnType<typeof suite>['gold']=read(root+'/gold.json')
const retrieval:ReturnType<typeof retrieve>[]=read(root+'/retrieval.json')
const full=pack(docs)
if(hash(plan)!==id||id!==stored||version()!==plan.codeHash||hash(gold)!==plan.goldHash||hash(full)!==plan.corpusHash||hash(retrieval)!==plan.retrievalHash||hash(instructions)!==plan.promptHash||hash(format(answers))!==plan.schemaHash)throw Error('frozen experiment mismatch')
const rows=[]
for(const [arm,b] of plan.order){
 const file=root+'/'+arm+b
 if(existsSync(file+'.json')){rows.push(read(file+'.json'));continue}
 const tasks=plan.batches[b]
 const subset=arm==='F'?docs:retrieval[b].selected.map(s=>docs.find(d=>d.id===s.id)!)
 const input={tasks,A:pack(subset)},start=Date.now()
 save(file+'.started.json',{at:now(),inputHash:hash(input)})
 if(arm==='R')appendFileSync(root+'/retrieval-log.jsonl',stable({batch:b,terms:retrieval[b].terms,selected:subset.map(d=>d.id)})+'\n')
 let receiptId='',output=null,status='COMPLETED'
 try{
 const result=await call(arm==='F'?'EVAL_FULL':'EVAL_RETRIEVAL',instructions,input,answers,[plan.corpusHash])
 receiptId=result.id;output=result.output
 if(output.answers.some(a=>!tasks.some((t:any)=>t.taskId===a.taskId)))status='UNEXPECTED_ID'
 }catch(e){
 const match=String(e).match(/failure ([a-f0-9-]{36})$/)
 if(!match)throw e
 receiptId=match[1]
 }
 const receipt=read('data/receipts/'+receiptId+'.json')
 if(receipt.status!=='COMPLETED')status=receipt.status
 if(arm==='R'&&receipt.usage?.inputTokens>128000)status='PROTOCOL_VIOLATION'
 const scores=tasks.map((t:any)=>evaluate(subset,gold.find(g=>g.task.taskId===t.taskId)!,output,status))
 const row={arm,b,receiptId,status,scores,usage:receipt.usage,latencyMs:receipt.latencyMs,elapsedMs:Date.now()-start}
 save(file+'.json',row)
 appendFileSync(root+'/receipts.jsonl',stable(receipt)+'\n')
 rows.push(row)
 console.log(arm,b,status,scores.map((s:any)=>s.grounded))
}
save(root+'/results.json',rows)

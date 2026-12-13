import {suite} from './tasks.ts'
import {retrieve} from './ledger.ts'
import {pack} from '../corpus.ts'
import {hash,now,save} from '../../../shared/src/core.ts'
import {answers,instructions} from '../prompts/eval.ts'
import {format} from '../live.ts'
import {evaluate} from './scorer.ts'
import {readFileSync,writeFileSync} from 'node:fs'
export const files=['server/src/eval/ledger.ts','server/src/eval/tasks.ts','server/src/eval/scorer.ts','server/src/prompts/eval.ts','server/src/eval/run.ts','server/src/eval/plan.ts','server/src/live.ts','server/src/evidence.ts','server/src/corpus.ts','package-lock.json']
export const version=()=>hash(files.map(f=>hash(readFileSync(f))))
export function prepare(){
 const {seed,docs,gold}=suite(false)
 const full=pack(docs),tasks=gold.map(g=>g.task)
 const batches=[tasks.slice(0,4),tasks.slice(4)]
 const retrieval=batches.map(batch=>retrieve(docs,batch.map(t=>t.question).join(' '),240000))
 for(const g of gold){
 const check=evaluate(docs,g,{answers:[{taskId:g.task.taskId,outcome:g.expected as any,answer:g.value,facts:[{key:'result',value:g.value,unit:null,evidence:[]}],evidence:g.required,explanation:'gold check',missingInformation:[]}]},'COMPLETED')
 if(!check.grounded)throw Error('unreachable gold')
 }
 const plan={version:'LedgerBench-0.1-synthetic',seed,kind:'SYNTHETIC',model:'subq-savant-1.4',reasoning:'high',maxOutputTokens:32000,corpusHash:hash(full),orderedHashes:docs.map(d=>d.canonicalSha256),goldHash:hash(gold),codeHash:version(),promptHash:hash(instructions),schemaHash:hash(format(answers)),batches,order:[['F',0],['R',0],['R',1],['F',1]],retrievalHash:hash(retrieval),strategy:'BM25 1.2/0.75 whole short records with two deterministic ID expansion passes, stable source ties, 240000 serialized chunk bytes, one call per batch, measured 128000 input ceiling. No gold in ranking.',rubric:'All seven seeded tasks. Exact allowed outcome and trimmed short answer. Supplied result facts must agree. Each requested source line is mandatory and must be quoted in full. Deduplicate identical anchors. Grounded requires correct and all evidence with no invalid or irrelevant citations. Inspect explanations for material errors before release. Failed tasks count against planned denominator. No reruns.',limits:'Small custom synthetic diagnostic. No generalization. Below 128000 measured full input cannot demonstrate scale. No pricing inference.'}
 const id=hash(plan),root='data/eval/'+id
 save(root+'/plan.json',{...plan,id,frozenAt:now()})
 save(root+'/documents.json',docs)
 save(root+'/gold.json',gold)
 save(root+'/retrieval.json',retrieval)
 writeFileSync(root+'/gold.hash',plan.goldHash+'\n',{flag:'wx'})
 console.log(id,docs.length,retrieval.map(r=>r.selected.length))
}

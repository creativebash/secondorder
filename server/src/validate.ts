import {literal} from './prompts/linked.ts'
import {hash,save,now} from '../../shared/src/core.ts'
import {verify,query,compare} from './evidence.ts'
import {first} from './prompts/orders.ts'
import type {z} from 'zod'
import type {document} from './corpus.ts'
export function freeze(key:string,docs:ReturnType<typeof document>[],id:string,output:z.infer<typeof first>,question?:string){
 const ids=new Set<string>()
 for(const item of [...output.observations,...output.comparisons,...output.hypotheses]){
 if(ids.has(item.id))throw Error('duplicate ID')
 ids.add(item.id)
 }
 const observations=output.observations.map(o=>{
 const anchors=o.anchors.map(a=>verify(docs,a))
 const conditions=o.conditions.map(c=>({...c,anchor:c.anchor?verify(docs,c.anchor):null}))
 const grounded=o.id.startsWith('O1-')&&anchors.every(a=>a.startOffsetUtf16!==null)&&conditions.every(c=>c.value===null?!!c.missingReason:c.anchor?.startOffsetUtf16!=null&&literal(c.anchor.quote,c.value)&&anchors.some(a=>a.documentId===c.anchor?.documentId))&&o.lineage.relatedDocumentIds.every(k=>docs.some(d=>d.id===k))
 return {...o,anchors,conditions,integrity:grounded?'GROUNDED':'UNVERIFIED',evidenceGroupId:null}
 })
 const find=(k:string)=>observations.find(o=>o.id===k)
 const comparisons=output.comparisons.map(c=>{
 const rows=c.observationIds.map(k=>Object.fromEntries(find(k)?.conditions.map(v=>[v.name,v.value===null?null:v.value+' '+(v.unit??'')])??[]))
 const check=compare(rows,c.materialConditionNames)
 return {...c,check,valid:new Set(c.observationIds).size>1&&c.observationIds.every(k=>find(k)?.integrity==='GROUNDED')}
 })
 const candidates=output.hypotheses.map(h=>{
 const refs=h.evidence.map(e=>e.observationId)
 const reasons=[]
 if(!h.id.startsWith('H-')||!h.inferenceChain.every(step=>step.observationIds.every(k=>refs.includes(k))))reasons.push('chain')
 if(!refs.every(k=>find(k)?.integrity==='GROUNDED'))reasons.push('anchors or lineage')
 if(!h.comparisonIds.every(k=>comparisons.some(c=>c.id===k&&c.valid)))reasons.push('comparison')
 const breadth=new Set(refs.flatMap(k=>find(k)?.anchors.map(a=>a.documentId)??[])).size
 if(breadth<2)reasons.push('insufficient breadth')
 try{h.searchQueries.forEach(q=>query(q.query))}catch{reasons.push('unsafe query')}
 if(new Set(h.searchQueries.map(q=>q.intent)).size!==2)reasons.push('missing intent')
 return {id:h.id,breadth,reasons}
 }).sort((a,b)=>b.breadth-a.breadth||a.id.localeCompare(b.id))
 const selectedHypothesisIds=candidates.filter(c=>!c.reasons.length).slice(0,1).map(c=>c.id)
 const snapshot={...output,...(question?{question}:{}),observations,comparisons,candidates,selectedHypothesisIds,corpusId:key,receiptIds:[id],frozenAt:now(),review:'MODEL_ONLY'}
 save('data/runs/'+id+'/order1.json',{...snapshot,hash:hash(snapshot)})
 console.log(candidates,selectedHypothesisIds)
}

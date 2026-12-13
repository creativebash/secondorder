import {read,corpus} from './live.ts'
import {repairWire,anchor} from './prompts/orders.ts'
import {hash,now,save} from '../../shared/src/core.ts'
import {verify} from './evidence.ts'
const id=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id')
const dir='data/runs/'+id
const r=read('data/receipts/'+id+'.json'),parts=read(dir+'/answer.json')
if(r.stage!=='REPAIR'||r.status!=='FAILED'||r.outputSha256!==hash(parts))throw Error('receipt')
const raw=JSON.parse(parts[0].text)
const check=repairWire.safeParse(raw)
if(check.success)throw Error('not a rejected response')
const docs=corpus(r.corpusIds[0])
const inspect=(a:unknown)=>verify(docs,anchor.parse(a))
const observations=raw.observations.map((o:any)=>{
 const anchors=[o.primaryAnchor,...o.additionalAnchors].map(inspect)
 const conditions=o.conditions.map((c:any)=>({...c,anchor:c.anchor?inspect(c.anchor):null}))
 const failures=anchors.filter(a=>a.startOffsetUtf16===null).map(a=>'quote '+a.textIntegrity)
 for(const c of conditions)if(c.value!==null&&c.anchor?.startOffsetUtf16==null)failures.push(c.name+' '+(c.anchor?.textIntegrity??'MISSING'))
 return {id:o.id,anchors,conditions,failures}
})
const hypotheses=raw.hypotheses.map((h:any)=>{
 const reasons:string[]=[]
 for(const ref of h.evidence){
 const obs=observations.find((o:any)=>o.id===ref.observationId)
 for(const reason of obs?.failures??['missing observation'])reasons.push(ref.observationId+' '+reason)
 }
 for(const key of h.comparisonIds){
 const c=raw.comparisons.find((x:any)=>x.id===key)
 if(!c?.explanation?.trim())reasons.push(key+' missing explanation')
 if(c?.status==='COMPARABLE'&&!c.materialConditionNames.length)reasons.push(key+' no material conditions')
 }
 return {id:h.id,proposedClaim:h.claim,status:'INCONCLUSIVE',reasons}
})
const prior=read('data/receipts/'+r.repairOf+'.json')
const record={kind:'REAL',status:'PARTIAL',stage:'ORDER1_REJECTED',receiptIds:[prior.retryOf,prior.id,id],outputSha256:r.outputSha256,corpusId:r.corpusIds[0],validationErrors:check.error.issues,observations,hypotheses,selectedHypothesisIds:[],createdAt:now()}
save(dir+'/inconclusive.json',{...record,hash:hash(record)})
console.log(hypotheses.map((h:any)=>[h.id,h.reasons]))

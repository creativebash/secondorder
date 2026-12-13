import {read,corpus} from './live.ts'
import {hash,save} from '../../shared/src/core.ts'
import {repairWire,anchor} from './prompts/orders.ts'
import {verify} from './evidence.ts'
const id=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(id))throw Error('invalid id')
const dir='data/runs/'+id
const r=read('data/receipts/'+id+'.json')
const parts=read(dir+'/answer.json')
if(r.stage!=='REPAIR'||r.outputSha256!==hash(parts))throw Error('receipt mismatch')
const docs=corpus(r.corpusIds[0])
const raw=JSON.parse(parts[0].text)
const result=repairWire.safeParse(raw)
const issues=result.error?.issues??[]
const observations=raw.observations.map((o:any)=>{
 const check=(a:any)=>verify(docs,anchor.parse(a))
 const citations=[o.primaryAnchor,...o.additionalAnchors].map(check)
 const conditions=o.conditions.filter((c:any)=>c.anchor).map((c:any)=>check(c.anchor))
 return {id:o.id,citations,conditions,missing:o.conditions.filter((c:any)=>c.value!==null&&!c.anchor).length}
})
const report={id,kind:'DIAGNOSTIC_ONLY',issues,observations}
save(dir+'/diagnostic.json',report)
console.log(issues.map(i=>i.path))
for(const o of observations) console.log(o.id,o.citations.map((a:any)=>a.textIntegrity),o.conditions.map((a:any)=>a.textIntegrity),o.missing)

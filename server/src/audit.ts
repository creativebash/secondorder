import {read,corpus} from './live.ts'
import {verify} from './evidence.ts'
import {first} from './prompts/orders.ts'
import {hash,save} from '../../shared/src/core.ts'
const run=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(run))throw Error('run ID')
const root='data/runs/'+run
const receipt=read('data/receipts/'+run+'.json')
const parts=read(root+'/answer.json')
if(hash(parts)!==receipt.outputSha256||receipt.stage!=='ORDER1')throw Error('receipt mismatch')
const docs=corpus(receipt.corpusIds[0])
const raw=JSON.parse(parts[0].text)
const parsed=first.safeParse(raw)
const observations=raw.observations.map((o:any)=>{
 const anchors=o.anchors.map((a:any)=>verify(docs,a))
 const excerpts=Array.from(String(o.statement).matchAll(/["“]([^"”]{20,500})["”]/g),m=>m[1])
 const embedded=excerpts.map(quote=>{
 const matches=[]
 const normalized=quote.normalize('NFC').replace(/\s+/g,' ')
 for(const d of docs)for(const b of d.blocks){
 if(b.text.normalize('NFC').replace(/\s+/g,' ').includes(normalized))
 matches.push(verify(docs,{documentId:d.id,blockId:b.id,quote}))
 }
 return {quote,matches}
 })
 return {id:o.id,anchors,embedded}
})
const report={run,kind:'DIAGNOSTIC_ONLY',issues:parsed.error?.issues??[],observations}
save(root+'/diagnostic.json',report)
const embedded=observations.flatMap((o:any)=>o.embedded)
console.log({issues:report.issues.length,provided:observations.flatMap((o:any)=>o.anchors.map((a:any)=>a.textIntegrity)),embedded:embedded.length,unique:embedded.filter((e:any)=>e.matches.length===1&&e.matches[0].startOffsetUtf16!==null).length})

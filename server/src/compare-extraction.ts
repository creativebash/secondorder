import {corpus,read} from './live.ts'
import {verify} from './evidence.ts'
import {hash,save} from '../../shared/src/core.ts'
const [before,after,...runs]=process.argv.slice(2)
const original=corpus(before),alternate=corpus(after)
if(hash(original.map((d:any)=>[d.id,d.rawSha256,d.blocks.length]))!==hash(alternate.map((d:any)=>[d.id,d.rawSha256,d.blocks.length])))throw Error('different documents or page counts')
const rows=runs.flatMap(id=>{
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id')
 const receipt=read('data/receipts/'+id+'.json')
 const parts=read('data/runs/'+id+'/answer.json')
 if(receipt.corpusIds[0]!==before||hash(parts)!==receipt.outputSha256)throw Error('input mismatch')
 return JSON.parse(parts[0].text).findings.flatMap((f:any)=>f.evidence.map((e:any)=>({id,source:e.source,original:verify(original,e.source).textIntegrity,alternate:verify(alternate,e.source).textIntegrity})))
})
const report={before,after,rows,kind:'POST_HOC_EXTRACTION_DIAGNOSTIC'}
save('data/diagnostics/'+hash(report)+'.json',report)
console.table(rows.map(({source,original,alternate})=>({paper:source.documentId,page:source.blockId,original,alternate})))

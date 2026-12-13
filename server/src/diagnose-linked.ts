import {read,corpus} from './live.ts'
import {hash,save} from '../../shared/src/core.ts'
import {verify} from './evidence.ts'
import {linked,literal} from './prompts/linked.ts'
import {focused} from './prompts/linked-repair.ts'
const id=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id')
const dir='data/runs/'+id
const r=read('data/receipts/'+id+'.json'),parts=read(dir+'/answer.json')
if(hash(parts)!==r.outputSha256)throw Error('answer mismatch')
const docs=corpus(r.corpusIds[0])
const raw=JSON.parse(parts[0].text)
const issues=(r.stage==='REPAIR'?focused:linked).safeParse(raw).error?.issues??[]
const findings=raw.findings.map((h:any)=>({title:h.title,evidence:h.evidence.map((e:any)=>({source:verify(docs,e.source),conditionLiteral:literal(e.source.quote,e.conditionValue)}))}))
save(dir+'/linked-diagnostic.json',{kind:'DIAGNOSTIC_ONLY',issues,findings})
console.log(issues.map(i=>i.path.join('.')))
for(const f of findings)console.log(f.title,f.evidence.map((e:any)=>[e.source.textIntegrity,e.conditionLiteral]))

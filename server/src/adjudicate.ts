import {reviewReasons} from '../../shared/src/review.ts'
import {existsSync} from 'node:fs'
import {call,read,corpus} from './live.ts'
import {pack} from './corpus.ts'
import {verify,refutationFailure} from './evidence.ts'
import {hash,now,save} from '../../shared/src/core.ts'
import {verdict,decodeVerdict,reviewInstructions} from './prompts/revision.ts'
import {literal} from './prompts/linked.ts'
const [id,b]=process.argv.slice(2)
if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id')
const dir='data/runs/'+id
const {hash:digest,...snapshot}=read(dir+'/order1.json')
const question=snapshot.question
if(!question)throw Error("Missing frozen question")
const search=read(existsSync(dir+'/search-final.json')?dir+'/search-final.json':dir+'/search.json')
if(hash(snapshot)!==digest||search.digest!==digest||snapshot.selectedHypothesisIds.length!==1)throw Error('freeze')
const A=corpus(snapshot.corpusId),B=corpus(b)
pack([...A,...B])
if(B.length>20||B.some((d:any)=>!search.log.some((l:any)=>l.candidates?.some((c:any)=>'arxiv:'+c.id===d.id&&c.reason==='pending review'))))throw Error('search provenance')
save(dir+'/external.json',{b,digest,searchHash:hash(search),at:now()})
const result=await call('ORDER2',reviewInstructions,{A:pack(A),B:pack(B),question,snapshot},verdict,[snapshot.corpusId,b])
const output=decodeVerdict(result.output)
const {observations,revisions,comparisons}=output
const known=new Set([...snapshot.observations,...snapshot.comparisons].map(i=>i.id))
for(const x of [...observations,...comparisons]){
 if(known.has(x.id))throw Error('duplicate')
 known.add(x.id)
}
if(revisions.length!==1||revisions[0].hypothesisId!==snapshot.selectedHypothesisIds[0])throw Error('revision coverage')
const enriched=observations.map(o=>{
 const anchors=o.anchors.map(a=>verify([...A,...B],a))
 const conditions=o.conditions.map(c=>({...c,anchor:c.anchor?verify([...A,...B],c.anchor):null}))
 const valid=o.id.startsWith('O2-')&&anchors.every(a=>a.startOffsetUtf16!==null)&&conditions.every(c=>c.value===null?!!c.missingReason:c.anchor?.startOffsetUtf16!=null&&literal(c.anchor.quote,c.value))&&o.lineage.relatedDocumentIds.every(k=>[...A,...B].some(d=>d.id===k))
 return {...o,anchors,conditions,integrity:valid?'GROUNDED':'UNVERIFIED'}
})
const rev=revisions[0],reasons=reviewReasons(rev,comparisons[0]?.status)
const original=snapshot.hypotheses.find((h:any)=>h.id===rev.hypothesisId)
if(!result.output.reused.every(e=>original.evidence.some((a:any)=>a.observationId===e.observationId)))reasons.push('invalid reuse')
if(!result.output.external.every(e=>B.some((d:any)=>d.id===e.source.documentId)))reasons.push('invalid external source')
const all=[...snapshot.observations,...enriched]
const refs=rev.evidence.map(e=>all.find(o=>o.id===e.observationId))
if(refs.some(o=>o?.integrity!=='GROUNDED'))reasons.push('unverified observation')
if(!refs.some(o=>o?.anchors.some((a:any)=>B.some((d:any)=>d.id===a.documentId)&&a.startOffsetUtf16!==null)))reasons.push('no verified external evidence')
if(!rev.comparisonIds.every(k=>[...snapshot.comparisons,...comparisons].some(c=>c.id===k&&c.observationIds.every((v:string)=>all.some(o=>o.id===v&&o.integrity==='GROUNDED')))))reasons.push('invalid comparison')
const failure=refutationFailure(rev.status,rev.evidence,new Set(enriched.filter(o=>o.integrity==='GROUNDED').map(o=>o.id)))
if(failure)reasons.push(failure)
const revision={...rev,proposedStatus:rev.status,status:reasons.length?'INCONCLUSIVE':rev.status,validationReasons:reasons}
save(dir+'/dossier.json',{kind:'REAL',status:'PARTIAL',review:'MODEL_ONLY',question,digest,b,receiptIds:[id,result.id],createdAt:now(),...output,observations:enriched,revisions:[revision]})
console.log(revision.status,reasons)

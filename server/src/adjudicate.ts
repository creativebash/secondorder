import {reviewedOutcome} from '../../shared/src/review.ts'
import {existsSync} from 'node:fs'
import {call,read,corpus,selectedHypothesis} from './live.ts'
import {pack} from './corpus.ts'
import {verify,refutationFailure} from './evidence.ts'
import {hash,now,save,replace} from '../../shared/src/core.ts'
import {reviewWire,decodeVerdict,checkedInstructions} from './prompts/revision.ts'
import {literal} from './prompts/linked.ts'
import {MAX_EXTERNAL_PAPERS} from './limits.ts'
const [id,b,attemptId]=process.argv.slice(2)
if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id')
if(!/^[a-f0-9-]{36}$/.test(attemptId))throw Error('attempt id')
const dir='data/runs/'+id
const prior=existsSync(dir+'/dossier.json')?read(dir+'/dossier.json'):null
const {hash:digest,...snapshot}=read(dir+'/order1.json')
const question=snapshot.question
if(!question)throw Error("Missing frozen question")
const search=read(existsSync(dir+'/search-final.json')?dir+'/search-final.json':dir+'/search.json')
const chosen=selectedHypothesis(snapshot)
if(hash(snapshot)!==digest||search.digest!==digest||!chosen)throw Error('freeze')
const frozen={...snapshot,selectedHypothesisIds:[chosen]}
const A=corpus(snapshot.corpusId),B=corpus(b)
pack([...A,...B])
if(B.length>MAX_EXTERNAL_PAPERS||B.some((d:any)=>!search.log.some((l:any)=>l.candidates?.some((c:any)=>'arxiv:'+c.id===d.id&&c.reason==='pending review'))))throw Error('search provenance')
const externalRecord={b,digest,searchHash:hash(search),chosenHypothesisId:chosen,attemptId,at:now()}
save(dir+'/external-attempts/'+attemptId+'.json',externalRecord)
replace(dir+'/external.json',externalRecord)
const result=await call('ORDER2',checkedInstructions,{A:pack(A),B:pack(B),question,snapshot:frozen},reviewWire,[snapshot.corpusId,b])
const output=decodeVerdict(result.output,{observations:(prior?.observations??[]).filter((o:any)=>o.id.startsWith('O2-')).length,comparisons:(prior?.comparisons??[]).filter((c:any)=>c.id.startsWith('C2-')).length})
const {observations,revisions,comparisons}=output
const known=new Set([...snapshot.observations,...snapshot.comparisons,...(prior?.observations??[]),...(prior?.comparisons??[])].map((i:any)=>i.id))
for(const x of [...observations,...comparisons]){
 if(known.has(x.id))throw Error('duplicate')
 known.add(x.id)
}
if(revisions.length!==1||revisions[0].hypothesisId!==chosen)throw Error('revision coverage')
const enriched=observations.map(o=>{
 const anchors=o.anchors.map(a=>verify([...A,...B],a))
 const conditions=o.conditions.map(c=>({...c,anchor:c.anchor?verify([...A,...B],c.anchor):null}))
 const valid=o.id.startsWith('O2-')&&anchors.every(a=>a.startOffsetUtf16!==null)&&conditions.every(c=>c.value===null?!!c.missingReason:c.anchor?.startOffsetUtf16!=null&&literal(c.anchor.quote,c.value))&&o.lineage.relatedDocumentIds.every(k=>[...A,...B].some(d=>d.id===k))
 return {...o,anchors,conditions,integrity:valid?'GROUNDED':'UNVERIFIED'}
})
const rev=revisions[0],reasons:string[]=[]
const original=snapshot.hypotheses.find((h:any)=>h.id===rev.hypothesisId)
const checks=result.output.external.map(({check},i)=>({...check,observationId:enriched[i].id}))
for(const check of checks){
 if(!result.output.reused.some(e=>e.observationId===check.primaryId))reasons.push('An external comparison lacks its original observation.')
 const link=rev.evidence.find(e=>e.observationId===check.observationId)
 if((check.outcome==='INCOMPATIBLE')!==(link?.relation==='CONTRADICTS'&&link.semanticSupport==='DIRECT')||
    (check.outcome==='INCOMPATIBLE')!==(check.incompatibleOutcome!==null))
  reasons.push('The reported outcome conflicts with the external evidence label.')
}
if(result.output.reused.some(e=>original.evidence.some((a:any)=>a.observationId===e.observationId&&a.relation!==e.relation)))
 reasons.push('The challenge reassigned a frozen evidence relationship. Review the original observation.')
if(!result.output.reused.every(e=>original.evidence.some((a:any)=>a.observationId===e.observationId)))reasons.push('invalid reuse')
if(!result.output.external.every(e=>B.some((d:any)=>d.id===e.source.documentId)))reasons.push('invalid external source')
const all=[...snapshot.observations,...enriched]
const refs=rev.evidence.map(e=>all.find(o=>o.id===e.observationId))
if(refs.some(o=>o?.integrity!=='GROUNDED'))reasons.push('unverified observation')
if(!refs.some(o=>o?.anchors.some((a:any)=>B.some((d:any)=>d.id===a.documentId)&&a.startOffsetUtf16!==null)))reasons.push('no verified external evidence')
if(!rev.comparisonIds.every(k=>[...snapshot.comparisons,...comparisons].some(c=>c.id===k&&c.observationIds.every((v:string)=>all.some(o=>o.id===v&&o.integrity==='GROUNDED')))))reasons.push('invalid comparison')
const failure=refutationFailure(rev.status,rev.evidence,new Set(enriched.filter(o=>o.integrity==='GROUNDED'&&o.anchors.every(a=>B.some((d:any)=>d.id===a.documentId))).map(o=>o.id)))
if(failure)reasons.push(failure)
const proposal={...rev,proposedStatus:rev.status,expectedOutcomeKind:original.outcomeKind??null,checks,validationReasons:reasons}
const review=reviewedOutcome({revision:proposal,comparison:comparisons[0],falsificationCriteria:original.falsificationCriteria})
const revision={...proposal,status:review.assessment,validationReasons:review.warnings,reviewedComparability:review.comparability}
if(prior)replace(dir+'/dossier-'+((prior.receiptIds??[])[1]??hash(prior).slice(0,12))+'.json',prior)
save(dir+'/dossier.json',{kind:'REAL',status:'PARTIAL',review:'MODEL_ONLY',question,digest,b,receiptIds:[id,result.id],createdAt:now(),...output,observations:enriched,revisions:[revision]})
console.log(revision.status,revision.validationReasons)

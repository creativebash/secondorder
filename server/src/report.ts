import {read,corpus} from './live.ts'
import {verify} from './evidence.ts'
import {hash,save} from '../../shared/src/core.ts'
import {reviewedOutcome} from '../../shared/src/review.ts'
import {existsSync,writeFileSync} from 'node:fs'
const run=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(run))throw Error('run ID')
const dir='data/runs/'+run
const {hash:digest,...snapshot}=read(dir+'/order1.json')
const external=read(dir+'/external.json'),search=read(existsSync(dir+'/search-final.json')?dir+'/search-final.json':dir+'/search.json')
if(digest!==hash(snapshot)||external.digest!==digest||external.searchHash!==hash(search))throw Error('broken freeze')
const A=corpus(snapshot.corpusId),B=corpus(external.b)
const dossier=read(dir+'/dossier.json')
if(dossier.digest!==digest||dossier.b!==external.b)throw Error('dossier mismatch')
const receipts=dossier.receiptIds.map((id:string)=>{
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error('receipt id')
 const r=read('data/receipts/'+id+'.json')
 if(r.requestSha256!==hash(read('data/runs/'+id+'/request.json'))||r.outputSha256!==hash(read('data/runs/'+id+'/answer.json')))throw Error('receipt mismatch')
 const {providerResponseId,...receipt}=r
 return receipt
})
const observations=[...snapshot.observations,...dossier.observations]
const lines=['# SecondOrder — private research record','',snapshot.frozenAt,'',dossier.question,'','Model-assessed only. Human review pending. Quotations establish text matches only. Evidence independence is unknown. Figures omitted and PDF tables unreliable.','', '## Run history','', 'Earlier pilots failed evidence validation. This record covers the reading-order run only.', '', 'Stage | Documents | Input | Cached | Output | Elapsed ms','---|---:|---:|---:|---:|---:']
for(const r of receipts)lines.push([r.stage,r.includedDocumentIds.length,r.usage.inputTokens,r.usage.cachedInputTokens,r.usage.outputTokens,r.latencyMs].join(' | '))
lines.push('','Frozen Order 1 hash `'+digest+'`','','## External search','')
for(const q of search.log)lines.push('- '+q.intent+' · '+q.query+' · '+(q.candidates?.length??'failed')+' results')
lines.push('','Two documents per intent at most. Search intent does not establish evidence direction.','')
const edges=[]
for(const h of snapshot.hypotheses){
 const rev=dossier.revisions.find((v:any)=>v.hypothesisId===h.id)
 lines.push('## '+h.id+' · '+h.title,'','### Frozen proposal','',h.claim,'',h.scope,'',h.uncertainty,'',...h.falsificationCriteria,'')
 if(rev){
 const review=reviewedOutcome({revision:rev,originalEvidence:h.evidence,falsificationCriteria:h.falsificationCriteria,
  comparison:dossier.comparisons.find((c:any)=>rev.comparisonIds.includes(c.id)),
  evidence:observations.flatMap(o=>o.anchors.map((a:any)=>({id:o.id,statement:o.statement,integrity:a.textIntegrity})))})
 lines.push('### '+review.assessment+' · '+review.comparability,'',review.summary,'',...review.warnings.filter(w=>w!==review.summary),'')
 for(const pair of review.pairs)lines.push('- '+pair.primaryId+' vs '+pair.observationId+' · '+pair.status+' · '+pair.outcomeKind)
 if(review.nextTest||rev.nextTest)lines.push('### Next test','',review.nextTest??rev.nextTest.setup,'')
 lines.push('### Original model proposal · '+rev.proposedStatus,'',rev.revisedClaim,'',rev.revisedScope,'',rev.changedBecause,'',rev.residualUncertainty,'')
 if(rev.nextTest)lines.push(rev.nextTest.question,rev.nextTest.setup,rev.nextTest.outcomeThatChangesVerdict,'')
 }else lines.push('Outside the selected challenge. No revision was requested.','')
 for(const target of [h,rev].filter(Boolean)){
 lines.push('### '+(target===h?'Discovery':'Revision')+' evidence','')
 for(const e of target.evidence){
 const o=observations.find(v=>v.id===e.observationId)
 if(!o)throw Error('missing observation')
 const to=target===h?h.id:h.id+'-revision'
 edges.push({id:hash({e,to}),from:o.id,to,type:e.relation,reason:e.rationale,integrity:o.integrity,anchorIds:o.anchors.map((a:any)=>a.id)})
 lines.push('- '+o.id+' · '+e.relation+' · '+e.semanticSupport+' · '+e.rationale)
 }
 lines.push('')
 }
}
lines.push('## Ledger','')
for(const o of observations){
 lines.push('### '+o.id+' · '+o.integrity,'',o.statement,'','Lineage assessment · '+o.lineage.explanation,'')
 for(const a of o.anchors){
 const d=[...A,...B].find(d=>d.id===a.documentId)
 const v=verify([...A,...B],{documentId:a.documentId,blockId:a.blockId,quote:a.quote})
 if(hash(v)!==hash(a))throw Error('anchor mismatch')
 lines.push(a.textIntegrity+' · '+a.documentId+' · '+a.blockId,'','> '+a.quote.replaceAll('\n','\n> '),'')
 if(d)lines.push('[Source page](https://arxiv.org/pdf/'+d.metadata.id+'#page='+a.page+')','')
 }
 for(const c of o.conditions)lines.push('- '+c.label+' · '+(c.value??'unknown')+' · '+(c.anchor?.textIntegrity??'missing'))
 lines.push('')
}
lines.push('## Comparisons','')
for(const c of [...snapshot.comparisons,...dossier.comparisons])lines.push('- '+c.id+' · model '+c.status+' · '+c.explanation)
lines.push('','## Limitations','',...snapshot.limitations,...dossier.limitations,'','## Sources','')
for(const d of [...A,...B])lines.push('- '+d.metadata.title+' · '+d.metadata.authors.join(', ')+' · [arXiv]('+d.metadata.sourceUrl+') · [License]('+d.metadata.licenseUrl+')')
const markdown=lines.join('\n')
save(dir+'/audit.json',{digest,receipts,edges,reportHash:hash(markdown)})
writeFileSync(dir+'/report.md',markdown,{flag:'wx',mode:0o600})
console.log({edges:edges.length,observations:observations.length})

import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {reviewedOutcome} from '../shared/src/review.ts'
import {hash} from '../shared/src/core.ts'

const [workspacePath,order1JobId,challengeJobId]=process.argv.slice(2)
if(!workspacePath||!/^([0-9a-f-]{36})$/.test(order1JobId??'')||!/^([0-9a-f-]{36})$/.test(challengeJobId??''))
 throw Error('usage: node scripts/seed-context-window.ts <workspace-dir> <order1-job-id> <challenge-job-id>')
const root=resolve(workspacePath)
const read=(path:string)=>JSON.parse(readFileSync(root+'/'+path,'utf8'))
const decodeEntities=(value:string)=>value.replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
const normalize=(value:string)=>value.normalize('NFC').replace(/\s+/g,' ').trim()
function contextBefore(text:string,start:number){
 const raw=text.slice(Math.max(0,start-240),start)
 if(start<=240)return raw.trim()
 return '…'+raw.replace(/^\S+\s?/,'').trim()
}
function contextAfter(text:string,end:number){
 const raw=text.slice(end,Math.min(text.length,end+240))
 if(end+240>=text.length)return raw.trim()
 return raw.replace(/\s?\S+$/,'').trim()+'…'
}
const events=(jobId:string)=>{
 const dir='jobs/'+jobId
 const job=read(dir+'/job.json')
 const rows=readdirSync(root+'/'+dir).filter(name=>/^\d+\.event$/.test(name)).sort().map(name=>read(dir+'/'+name))
 return {job,rows}
}
function manifestCorpus(id:string){
 const path='data/corpora/'+id+'.json',stored=read(path),{hash:digest,...manifest}=stored
 if(digest!==id||hash(manifest)!==id)throw Error('manifest integrity mismatch '+id)
 return manifest.orderedDocuments.map((entry:any)=>{
  const d=read('data/sources/'+entry.source+'.json')
  if(hash(d)!==entry.source||d.id!==entry.id||d.rawSha256!==entry.rawSha256||d.canonicalSha256!==entry.canonicalSha256)throw Error('source integrity mismatch '+entry.id)
  const license=d.metadata.licenseUrl
  if(!['https://creativecommons.org/licenses/by/4.0/','https://creativecommons.org/licenses/by-sa/4.0/','https://creativecommons.org/publicdomain/zero/1.0/'].includes(license))throw Error('license outside public seed policy '+entry.id)
  return {id:entry.id.slice(6),title:decodeEntities(d.metadata.title),authors:d.metadata.authors,license,role:manifest.role,pages:d.blocks.length,url:d.metadata.sourceUrl,blocks:d.blocks}
 })
}
function verifiedJob(jobId:string,stage:string,order:number){
 const {job,rows}=events(jobId)
 const result=rows.findLast((e:any)=>e.kind==='COMPLETED')?.result
 const usage=rows.findLast((e:any)=>e.kind==='USAGE')
 if(job.stage!==stage||job.order!==order||!result||usage?.message?.split(' · ').at(-1)!=='COMPLETED'||!usage.usage)throw Error('expected completed '+stage+' job with actual usage')
 const receipt=read('data/receipts/'+usage.resultId+'.json')
 const run='data/runs/'+receipt.id+'/'
 if(receipt.id!==usage.resultId||receipt.status!=='COMPLETED'||receipt.stage!=='ORDER'+order||
    hash(receipt.usage)!==hash(usage.usage)||hash(read(run+'answer.json'))!==receipt.outputSha256||
    hash(read(run+'request.json'))!==receipt.requestSha256)throw Error('receipt mismatch '+stage)
 return {job,result,receipt,receiptId:usage.resultId}
}

const draft=read('draft.json')
const a=verifiedJob(order1JobId,'discover',1),b=verifiedJob(challengeJobId,'challenge',2)
const snapshot=read('data/runs/'+a.receiptId+'/order1.json')
const dossier=read('data/runs/'+a.receiptId+'/dossier.json')
const {hash:digest,...order1}=snapshot
if(hash(order1)!==digest||dossier.digest!==digest||snapshot.question!==draft.question||!dossier.receiptIds.includes(b.receiptId))throw Error('frozen snapshot integrity mismatch')
const primary=manifestCorpus(snapshot.corpusId)
const external=manifestCorpus(dossier.b)
if(digest!=='a5871a416e89d0b170c3e7d08578f7cf1527b2bdca80325e3595a633c50e543c'||dossier.b!=='73eacaffb725fe5645cf1db6b1b6b4e5a38e118be0d6976a3d91a80017504b01')throw Error('These review notes apply only to the frozen 129-paper study')
const papers=[...primary,...external]
for(const [run,selection,collection] of [[a,primary,primary],[b,external,papers]] as const){
 if(hash(selection.map((p:any)=>p.id))!==hash(run.job.selection)||
    hash(collection.map((p:any)=>'arxiv:'+p.id))!==hash(run.receipt.includedDocumentIds))throw Error('paper order mismatch')
}
const publicPapers=papers.map(({blocks,...paper}:any)=>paper)
const revision=dossier.revisions[0]
const chosen=snapshot.hypotheses.find((h:any)=>h.id===revision.hypothesisId)
if(!chosen||hash(revision)!==hash(b.result.revision)||hash(dossier.comparisons[0])!==hash(b.result.comparison))throw Error('challenge mismatch')
const review=reviewedOutcome({...b.result,originalEvidence:chosen.evidence,falsificationCriteria:chosen.falsificationCriteria})
if(review.assessment!=='INCONCLUSIVE'||review.comparability!=='CONDITIONAL'||!review.nextTest)throw Error('Review the demo interpretation before exporting')
const findings=snapshot.hypotheses.map((h:any)=>({id:h.id,title:h.title,claim:h.claim,selected:h.id===chosen.id,evidenceIds:h.evidence.map((e:any)=>e.observationId)}))
const evidence=[...snapshot.observations,...dossier.observations].map(o=>{
 const isExternal=o.id.startsWith('O2-')
 const finding=isExternal?chosen:snapshot.hypotheses.find((h:any)=>h.evidence.some((e:any)=>e.observationId===o.id))
 const edge=(isExternal?revision:finding).evidence.find((e:any)=>e.observationId===o.id)
 const anchor=o.anchors[0]
 const paper=(isExternal?external:primary).find((p:any)=>'arxiv:'+p.id===anchor.documentId)
 if(!edge||!paper||o.anchors.length!==1||o.integrity!=='GROUNDED'||!Number.isInteger(anchor.page)||anchor.page<1||anchor.page>paper.pages)throw Error('Unverified observation '+o.id)
 const block=paper.blocks.find((entry:any)=>entry.id===anchor.blockId)
 if(!block)throw Error('Anchor block missing '+o.id)
 const {startOffsetUtf16:start,endOffsetUtf16:end,quote,textIntegrity}=anchor
 if(typeof quote!=='string'||!quote.trim()||quote.length>500)throw Error('Missing or oversized quote '+o.id)
 if(!['EXACT','NORMALIZED'].includes(textIntegrity))throw Error('Unresolved text integrity '+o.id)
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>block.text.length||start>=end)throw Error('Anchor offsets out of range '+o.id)
 const matched=block.text.slice(start,end)
 if(textIntegrity==='EXACT'?matched!==quote:normalize(matched)!==normalize(quote))throw Error('Quote does not match block offsets '+o.id)
 return {id:o.id,stage:isExternal?'ORDER2':'ORDER1',statement:o.statement,paper:paper.id,page:anchor.page,title:paper.title,url:paper.url,integrity:textIntegrity,
  quote,blockId:anchor.blockId,startOffsetUtf16:start,endOffsetUtf16:end,
  contextBefore:contextBefore(block.text,start),contextAfter:contextAfter(block.text,end),
  findingId:finding.id,relation:edge.relation,semanticSupport:edge.semanticSupport??'NOT_ASSESSED',rationale:edge.rationale,
  kind:o.kind,
  lineage:{kind:o.lineage?.kind??'UNKNOWN',dataset:o.lineage?.dataset??null,relatedDocumentIds:o.lineage?.relatedDocumentIds??[],explanation:o.lineage?.explanation??null},
  conditions:(o.conditions??[]).map((c:any)=>({name:c.name,value:c.value,unit:c.unit??null,page:c.anchor?.page??null,missingReason:c.missingReason??null}))}
})
const calls=[a,b].map(({receipt:r})=>({
 stage:r.stage,model:r.model,papers:r.includedDocumentIds.length,inputTokens:r.usage.inputTokens,outputTokens:r.usage.outputTokens,
 startedAt:r.startedAt,endedAt:r.endedAt,reasoningEffort:r.reasoningEffort,promptSha256:r.promptSha256,schemaSha256:r.schemaSha256,requestSha256:r.requestSha256
}))
const search=read('data/runs/'+a.receiptId+'/search-final.json')
const searchQueries=new Map<string,any>()
for(const entry of search.log){
 const key=entry.intent+'|'+entry.query
 const row=searchQueries.get(key)??{query:entry.query,intent:entry.intent,rationale:entry.rationale,attempts:0,firstAt:entry.at,lastAt:entry.at,candidates:0,error:null}
 row.attempts+=1
 row.lastAt=entry.at
 row.candidates=Math.max(row.candidates,entry.candidates?.length??0)
 row.error=entry.error??null
 searchQueries.set(key,row)
}
const comparisons=[...snapshot.comparisons,...dossier.comparisons].filter((entry:any,index:number,all:any[])=>all.findIndex(other=>other.id===entry.id)===index)
 .map((entry:any)=>({id:entry.id,observationIds:entry.observationIds,materialConditionNames:entry.materialConditionNames,status:entry.status,explanation:entry.explanation}))
const searchAudit={
 queries:[...searchQueries.values()],
 order1Hash:snapshot.hash,
 externalCorpus:dossier.b,
 externalFrozenAt:dossier.createdAt
}
const sample={
 title:snapshot.question,question:snapshot.question,summary:review.summary,model:a.receipt.model,
 assessment:review.assessment,proposedStatus:revision.proposedStatus,comparison:review.comparability,
 reviewReasons:review.warnings,comparisonExplanation:'The original study measured the middle penalty at different fractions of each model’s context window. The challenge papers used different tasks and reported absolute lengths or evidence positions. They do not establish whether that penalty peaks before or after the halfway point.',
 revision:{hypothesisId:revision.hypothesisId,proposedStatus:revision.proposedStatus,publishedStatus:revision.status,revisedClaim:revision.revisedClaim,revisedScope:revision.revisedScope,changedBecause:revision.changedBecause,residualUncertainty:revision.residualUncertainty,validationReasons:revision.validationReasons??[],nextTest:review.nextTest},
 findings,evidence,papers:publicPapers,calls,comparisons,searchAudit,
 pages:publicPapers.reduce((n:number,p:any)=>n+p.pages,0),
 nextTest:{question:revision.nextTest.question,setup:review.nextTest},
 audit:{
  finding:'The challenge cites two observations about evidence position and one about accuracy at 40K tokens. None measures how the middle penalty changes across fractions of the same model’s window.',
  disposition:'The only observation labeled as a contradiction in the challenge came from Order 1. All three external observations were labeled as supporting evidence.',
  secondaryFinding:'The second finding concerns competition between relevant evidence and distractors. It was outside the selected challenge.'
 },
 limitations:[
  'The selected papers cover different models and tasks. They cannot establish a universal usable context percentage.',
  'The challenge read 29 additional papers and cited three external observations.',
  'External search was bounded to the executed query plan. A null result would be a limitation, not proof that no counterexample exists.',
  'This literature review did not run a controlled context benchmark. Human review is pending.'
 ],
 attemptNote:'An earlier Order 2 request ended with a transport error and unknown usage. A second attempt stopped before dispatch. The completed retry produced this report.',
 recordedAt:b.receipt.endedAt
}
writeFileSync(resolve('client/src/context-window.json'),JSON.stringify(sample,null,2)+'\n')
console.log(JSON.stringify({primary:primary.length,external:external.length,papers:papers.length,pages:sample.pages,calls:calls.map(c=>({stage:c.stage,papers:c.papers,inputTokens:c.inputTokens}))}))

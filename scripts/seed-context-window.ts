import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {hash} from '../shared/src/core.ts'

const [workspacePath,order1JobId,challengeJobId]=process.argv.slice(2)
if(!workspacePath||!/^([0-9a-f-]{36})$/.test(order1JobId??'')||!/^([0-9a-f-]{36})$/.test(challengeJobId??''))
 throw Error('usage: node scripts/seed-context-window.ts <workspace-dir> <order1-job-id> <challenge-job-id>')
const root=resolve(workspacePath)
const read=(path:string)=>JSON.parse(readFileSync(root+'/'+path,'utf8'))
const decodeEntities=(value:string)=>value.replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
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
  return {id:entry.id.slice(6),title:decodeEntities(d.metadata.title),authors:d.metadata.authors,license,role:manifest.role,pages:d.blocks.length,url:d.metadata.sourceUrl}
 })
}
function verifiedJob(jobId:string,stage:string,order:number){
 const {job,rows}=events(jobId)
 const result=rows.findLast((e:any)=>e.kind==='COMPLETED')?.result
 const usage=rows.findLast((e:any)=>e.kind==='USAGE')
 if(job.stage!==stage||job.order!==order||!result||usage?.message?.split(' · ').at(-1)!=='COMPLETED'||!usage.usage)throw Error('expected completed '+stage+' job with actual usage')
 return {job,result,usage:usage.usage,receiptId:usage.resultId}
}

const draft=read('draft.json')
const a=verifiedJob(order1JobId,'discover',1),b=verifiedJob(challengeJobId,'challenge',2)
const snapshot=read('data/runs/'+a.receiptId+'/order1.json')
const dossier=read('data/runs/'+a.receiptId+'/dossier.json')
const {hash:digest,...order1}=snapshot
if(hash(order1)!==digest||dossier.digest!==digest||snapshot.question!==draft.question||!dossier.receiptIds.includes(b.receiptId))throw Error('frozen snapshot integrity mismatch')
const primary=manifestCorpus(snapshot.corpusId)
const external=manifestCorpus(dossier.b)
if(digest!=='6aa7e3f91fee4eceda0cc1112adb9c01fea6433cfd985bc089f250bedb8c3a96' || dossier.b!=='b3ad5ab736a0dedec12f46729d059b52f93601b08d73370fc266a69924e22dc1')throw Error('Editorial notes apply only to the recorded context study')
if(primary.length!==a.job.selection.length||external.length!==b.job.selection.length)throw Error('job selection does not match frozen corpora')
const papers=[...primary,...external]
const byId=new Map(papers.map((paper:any)=>[paper.id,paper]))
const edgeMap=new Map((b.result.revision.evidence??[]).map((edge:any)=>[edge.observationId,edge]))
const findingFor=new Map<string,string>()
for(const finding of snapshot.hypotheses)for(const id of finding.evidence.map((e:any)=>e.observationId))findingFor.set(id,finding.id)
const evidence=(b.result.evidence??[]).map((item:any)=>{
 const paper=byId.get(String(item.paper).replace(/^arxiv:/,''))
 if(!paper||!Number.isInteger(item.page)||item.page<1)throw Error('evidence source missing from frozen corpora '+item.id)
 const edge:any=edgeMap.get(item.id)
 const statement=item.statement
 if(!statement)throw Error('missing reviewed public paraphrase for '+item.id)
 return {id:item.id,stage:item.id.startsWith('O2-')?'ORDER2':'ORDER1',statement,paper:paper.id,page:item.page,title:paper.title,url:paper.url,integrity:item.integrity,findingId:findingFor.get(item.id)??snapshot.selectedHypothesisIds.find((id:string)=>id===b.result.revision.hypothesisId)??'',relation:edge?.relation??'UNTESTED',rationale:edge?.rationale??''}
})
const findings=snapshot.hypotheses.map((h:any)=>({id:h.id,title:h.title,claim:h.claim,selected:snapshot.selectedHypothesisIds.includes(h.id),evidenceIds:h.evidence.map((e:any)=>e.observationId)}))
const calls=[
 {stage:'ORDER1',model:'subq-savant-1.4',papers:primary.length,inputTokens:a.usage.inputTokens,outputTokens:a.usage.outputTokens},
 {stage:'ORDER2',model:'subq-savant-1.4',papers:primary.length+external.length,inputTokens:b.usage.inputTokens,outputTokens:b.usage.outputTokens}
]
const sample={
 title:draft.title,question:draft.question.endsWith('?')?draft.question:draft.question+'?',summary:'Savant proposed that advertised context length can exceed reliable use. The external challenge supported evidence-position effects but did not directly settle the length claim. A missing source anchor and mismatched study conditions leave the review inconclusive.',
 assessment:b.result.revision.status,proposedStatus:b.result.revision.proposedStatus,comparison:b.result.comparison.status,
 reviewReasons:b.result.revision.validationReasons,comparisonExplanation:'Order 1 drew on length-generalization, long-context retrieval and RAG-depth studies. Order 2’s two anchored papers concern position bias and evidence separation in multi-hop QA. The tasks, models, interventions and metrics are not matched, so the challenge offers related context-use evidence but does not settle whether advertised context length overstates reliable use.',
 findings,evidence,papers,calls,
 pages:papers.reduce((n:number,p:any)=>n+p.pages,0),
 nextTest:{question:'How do accuracy and evidence recall change as total input grows and evidence moves across positions, documents and distractor densities?',setup:'Preregister a matched benchmark using fixed model checkpoints, tokenizers, decoding settings and task sets. Sweep input length from short context to each model’s claimed limit; factorially vary evidence position (edge, middle), cross-document separation and distractor density. Include retrieval-recall and answer-accuracy measures, no-retrieval and oracle controls, and report per-task uncertainty.',controlledVariables:['same checkpoint, tokenizer and decoding settings within each model','same questions and evidence across context-length and position conditions','equal token budgets for position permutations','retrieval recall reported separately from answer accuracy'],outcomeThatChangesVerdict:'A reproducible accuracy decline as length increases would support a limit between nominal and reliable context. Stable performance through the claimed window, with no position or separation effect beyond the short-context baseline, would count against the selected claim.'},
 audit:{
  proposedCounterexample:'The challenge rationale invokes a Context Recycling study as a counterexample to the length-overstatement claim.',
  finding:'The saved Order 2 evidence ledger contains no citation anchor for that assertion. The two anchored external observations concern position bias and separation between evidence documents.',
  disposition:'Exclude the unanchored assertion from the evidential basis. The final review remains INCONCLUSIVE.',
  secondaryFinding:'The second finding concerns where evidence appears and how far apart it is. Only the length claim was selected for challenge.'
 },
 limitations:[
  'The cited papers use different models, tasks, tokenizers and input-length ranges. This literature synthesis cannot isolate the effect of context length.',
  'Order 2 selected 19 external papers, but its completed result cites two external observations.',
  'The second finding was not independently challenged.',
  'This study does not run a controlled benchmark of the model’s context window or compare answer accuracy against a retrieval baseline.'
 ],
 recordedAt:b.job.created
}
writeFileSync(resolve('client/src/context-window.json'),JSON.stringify(sample,null,2)+'\n')
console.log(JSON.stringify({primary:primary.length,external:external.length,papers:papers.length,pages:sample.pages,calls:calls.map(c=>({stage:c.stage,papers:c.papers,inputTokens:c.inputTokens}))}))

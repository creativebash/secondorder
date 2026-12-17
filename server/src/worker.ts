import {readdirSync,existsSync} from 'node:fs'
import {acquire} from './acquire.ts'
import {build,pack} from './corpus.ts'
import {read,corpus,preview,call,selectedHypothesis} from './live.ts'
import {instructions,linkedWire} from './prompts/linked.ts'
import {hash,save,now,replace} from '../../shared/src/core.ts'
import {checkedInstructions,reviewWire} from './prompts/revision.ts'
import {findPapers,candidates} from './papers.ts'
import {paperSearchPrompt,paperSearchSchema} from './paper-search.ts'
import {questionRefinementPrompt,questionRefinementSchema} from './question-refinement.ts'
import {triagePrompt,triageSchema} from './triage.ts'
import {progress} from './progress.ts'

const disconnect=()=>process.kill(process.pid,'SIGTERM')
process.once('disconnect',disconnect)
const {question:originalQuestion,papers}=read('draft.json')
const question=existsSync('question-history.json')?read('question-history.json').current:originalQuestion
const jobDir='jobs/'+process.argv[2]
const workerJobId=process.argv[2]
const {stage,selection,order=1,terms,manifest,discoveryId,baseManifest,baseRejected=[],prepareMode='recheck'}=read(jobDir+'/job.json')
const discoveryDir='data/runs/'+discoveryId
const primary=()=>corpus(read(discoveryDir+'/order1.json').corpusId)
const logs=()=>{
 const entries=order===2?read(discoveryDir+'/search.json').log:[]
 for(const dir of readdirSync('jobs')){
  const file='jobs/'+dir+'/search.json'
  if(existsSync(file)){
   const search=read(file)
   if(search.order===order)entries.push(...search.log)
  }
 }
 return entries
}
process.env.STUDY_QUESTION=question
const args=(...values:string[])=>{process.argv.splice(2,process.argv.length-2,...values)}
function display(id:string){
 const dir='data/runs/'+id
 const snapshot=read(dir+'/order1.json')
 const dossier=existsSync(dir+'/dossier.json')?read(dir+'/dossier.json'):null
 const challenged=dossier&&snapshot.hypotheses.find((h:any)=>h.id===dossier.revisions[0].hypothesisId)
 const observations=[...snapshot.observations,...(dossier?.observations??[])]
 for(const o of observations)progress('VALIDATION',o.id+' · '+o.integrity)
 return {runId:id,findings:snapshot.hypotheses.map((h:any)=>({id:h.id,title:h.title,claim:h.claim,selected:snapshot.selectedHypothesisIds.includes(h.id)})),
  ...(challenged?{originalEvidence:challenged.evidence,falsificationCriteria:challenged.falsificationCriteria}:{}),
  evidence:observations.flatMap(o=>o.anchors.map((a:any)=>({id:o.id,statement:o.statement,paper:a.documentId,page:a.page,quote:a.quote,integrity:a.textIntegrity}))),
  comparison:dossier?.comparisons[0]??null,revision:dossier?.revisions[0]??null}
}
async function run(){
 if(stage==='refine'){
  const selected=selection.map((id:string)=>candidates(logs()).find((paper:any)=>paper.id===id)??{id,title:id,abstract:''})
  const A=selected.map((paper:any)=>({id:paper.id,title:String(paper.title??paper.id).slice(0,500),abstract:String(paper.abstract??'').slice(0,1800)}))
  progress('STAGE','Asking Savant to refine the question from selected titles and abstracts.')
  const response=await call('QUESTION_REFINEMENT',questionRefinementPrompt,{A,question},questionRefinementSchema,selection)
  const output=response.output
  if(output.relevantPaperIds.some((id:string)=>!selection.includes(id)))throw Error('Question proposal referenced a paper outside the selection.')
  progress('VALIDATION','Checked proposed paper references against the selected set.')
  return {proposal:true,...output}
 }
 if(stage==='search'||stage==='suggest'){
  const previous=logs()
  let searches=[{query:terms,intent:order===1?'PRIMARY':'ADDITIONAL',rationale:'User keywords'}]
  if(stage==='suggest'){
   const snapshot=order===2?read(discoveryDir+'/order1.json'):null
   const claim=snapshot?snapshot.hypotheses.find((h:any)=>h.id===selectedHypothesis(snapshot))?.claim??null:null
   const previousQueries=Array.from(new Set(previous.map((s:any)=>s.query)))
   const response=await call('PAPER_SEARCH',paperSearchPrompt,{A:[],order,question,claim,previous:previousQueries.slice(-30)},paperSearchSchema,[])
   searches=response.output.queries
  }
  const exclude=order===2?primary().map((d:any)=>d.id):papers
  const log=await findPapers(searches,[...exclude,...candidates(previous).map((c:any)=>c.id)],{previous})
  save(jobDir+'/search.json',{order,log})
  if(log.length&&log.every(row=>row.error)){
   progress('SEARCH_FAILED','All arXiv requests failed. Retry a saved search.',{queries:searches})
   throw Error('arXiv unavailable')
  }
  const found=candidates(log)
  progress('STAGE',found.length+' new papers found')
  return {order,candidates:found,queries:searches}
 }
 if(stage==='triage'){
  const snapshot=read(discoveryDir+'/order1.json')
  const chosen=selectedHypothesis(snapshot)
  if(!chosen)throw Error('finding')
  const known=candidates(logs())
  const selected=selection.map((id:string)=>known.find((paper:any)=>paper.id===id)??{id,title:id,abstract:''})
  const A=selected.map((paper:any)=>({id:paper.id,title:String(paper.title??paper.id).slice(0,500),abstract:String(paper.abstract??'').slice(0,1800)}))
  progress('STAGE','Asking Savant to triage '+A.length+' candidate papers against the frozen finding.')
  const response=await call('PAPER_TRIAGE',triagePrompt,{title:chosen.title,claim:chosen.claim,scope:chosen.scope,criteria:chosen.falsificationCriteria,A},triageSchema,[])
  const output=response.output
  if(new Set(output.assessments.map(assessment=>assessment.id)).size!==output.assessments.length)throw Error('duplicate triage ids')
  if(output.assessments.some(assessment=>!selection.includes(assessment.id)))throw Error('Triage referenced a paper outside the selection.')
  progress('VALIDATION','Checked triage references against the selected candidate set.')
  return {order:2,...output}
 }
 if(stage==='prepare'){
  const base=prepareMode==='append'&&baseManifest?corpus(baseManifest):[]
  const prior=prepareMode==='recheck'&&manifest?corpus(manifest):[]
  const baseIds=new Set(base.map((d:any)=>d.metadata.id))
  const additions=selection.filter((key:string)=>!baseIds.has(key))
  const documents=[],rejected:string[]=[]
  const A=order===2?primary():[]
  const known=candidates(logs())
  const normalize=(t:string)=>t.toLowerCase().replace(/[^a-z0-9]/g,'')
  for(const key of additions){
   try{
    progress('STAGE','Checking reuse license · '+key)
    const {html,...metadata}=await acquire(key)
    const tags=(name:string)=>Array.from(html.matchAll(new RegExp('<meta\\s+name="'+name+'"\\s+content="([^"]+)"','gi')),m=>m[1])
    const title=tags('citation_title')[0],authors=tags('citation_author')
    const versionPublishedAt=tags('citation_online_date')[0]||tags('citation_date')[0]
    if(!title||!authors.length||!versionPublishedAt)throw Error('metadata')
    if([...A.map((d:any)=>d.metadata),...base.map((d:any)=>d.metadata),...documents].some(d=>normalize(d.title)===normalize(title)))throw Error('duplicate title')
    const candidate=known.find((c:any)=>c.id===key)
    if(order===2&&!candidate)throw Error('missing provenance')
    const sharedAuthors=authors.filter(a=>A.some((d:any)=>d.metadata.authors.includes(a)))
    documents.push({...metadata,id:key,title,authors,versionPublishedAt,approved:true,sharedAuthors,lineage:'UNKNOWN',intent:candidate?.intent??'PRIMARY'})
   }catch(error){
    rejected.push(key)
    progress('SOURCE_REJECTED',key+' · '+(error instanceof Error&&error.message.includes('license')?'reuse license unavailable':'could not acquire a distinct, versioned paper'))
   }
  }
  let docs:any[]=base,manifestId=baseManifest
  if(documents.length){
   const {id}=await build({role:order===1?'PRIMARY':'EXTERNAL',policy:'Selected eligible versioned papers',extraction:'reading-order',documents,maxDocuments:selection.length})
   process.exitCode=0
   const built=read('data/corpora/'+id+'.json')
   rejected.push(...built.exclusions.map((e:any)=>e.candidateId))
   const added=built.orderedDocuments.length?corpus(id):[]
   docs=[...base,...added]
   if(docs.length){
    const entries=docs.map((d:any)=>({id:d.id,rawSha256:d.rawSha256,canonicalSha256:d.canonicalSha256,source:hash(d),blockCount:d.blocks.length}))
    const record={schemaVersion:'2.0',role:order===1?'PRIMARY':'EXTERNAL',policy:'Selected eligible versioned papers',frozenAt:now(),exclusions:[],orderedDocuments:entries}
    manifestId=hash(record)
    save('data/corpora/'+manifestId+'.json',{...record,hash:manifestId})
   }
  }
  if(!docs.length&&prior.length){docs=prior;manifestId=manifest}
  if(!docs.length)return {order,documents:[],rejected,ready:false}
  const accepted=docs.map((d:any)=>({id:d.metadata.id,title:d.metadata.title,licenseUrl:d.metadata.licenseUrl,pages:d.blocks.length,
   tokens:Math.ceil(Buffer.byteLength(JSON.stringify(pack([d])))*0.4)}))
  if(!docs.length)return {order,documents:accepted,rejected,ready:false}
  let estimatedInputTokens
  if(order===1){
   estimatedInputTokens=preview('ORDER1',instructions,{question,A:pack(docs)},linkedWire).estimatedInputTokens
  }else{
   pack([...A,...docs])
   const {hash:digest,...snapshot}=read(discoveryDir+'/order1.json')
   const chosen=selectedHypothesis(snapshot)
   if(!chosen)throw Error('finding')
   estimatedInputTokens=preview('ORDER2',checkedInstructions,{A:pack(A),B:pack(docs),question:snapshot.question,snapshot:{...snapshot,selectedHypothesisIds:[chosen]}},reviewWire).estimatedInputTokens
  }
  progress('VALIDATION','Extracted full text checked',{estimatedInputTokens})
  const attempted=new Set([...additions,...rejected])
  const retainedRejected=prepareMode==='append'?baseRejected.filter((key:string)=>!attempted.has(key)):[]
  return {order,manifest:manifestId,documents:accepted,rejected:[...retainedRejected,...rejected],estimatedInputTokens,ready:docs.length>=(order===1?2:1)}
 }
 if(stage==='discover'){
  args(manifest??read('primary.json').id)
  await import('./experiment.ts')
  const id=readdirSync('data/runs').find(k=>existsSync('data/runs/'+k+'/order1.json'))!
  const view=display(id)
  if(!view.findings.some((f:any)=>f.selected))return {...view,candidates:[]}
  progress('STAGE','Searching arXiv for supporting and conflicting evidence')
  args(id)
  await import('./search.ts')
  const log=read('data/runs/'+id+'/search.json').log
  return {...view,candidates:candidates(log),runId:id}
 }
 const id=discoveryId
 const {hash:digest,...snapshot}=read(discoveryDir+'/order1.json')
 if(hash(snapshot)!==digest)throw Error('freeze')
 if(existsSync(discoveryDir+'/search-final.json')){
  const existing=read(discoveryDir+'/search-final.json')
  if(existing.digest!==digest)throw Error('freeze')
  const searchLog=logs()
  if(existing.log.length!==searchLog.length){
   replace(discoveryDir+'/search-final-'+hash(existing).slice(0,12)+'.json',existing)
   replace(discoveryDir+'/search-final.json',{digest,log:searchLog})
  }
 }else save(discoveryDir+'/search-final.json',{digest,log:logs()})
 progress('STAGE','External corpus frozen · reassessing the selected claim')
 args(id,manifest,workerJobId)
 await import('./adjudicate.ts')
 return display(id)
}
try{
 const result=await run()
 if(process.exitCode)throw Error()
 progress('RESULT','Stage result',{result})
}catch(error){
 const message=error instanceof Error?error.message:''
 const safe=['preflight','budget','metadata','incomplete corpus','external eligibility','license outside pilot policy','size','magic','plan already exists']
 progress('ERROR',safe.includes(message)?message:'Stage failed. Inspect the local run records.')
 process.exitCode=1
}finally{
 process.off('disconnect',disconnect)
 if(process.connected)process.disconnect()
}

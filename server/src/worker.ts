import {readdirSync,existsSync} from 'node:fs'
import {acquire} from './acquire.ts'
import {build,pack} from './corpus.ts'
import {read,corpus,preview,call} from './live.ts'
import {instructions,linked} from './prompts/linked.ts'
import {hash,save} from '../../shared/src/core.ts'
import {reviewInstructions,verdict} from './prompts/revision.ts'
import {findPapers,candidates} from './papers.ts'
import {paperSearchPrompt,paperSearchSchema} from './paper-search.ts'
import {progress} from './progress.ts'

const disconnect=()=>process.kill(process.pid,'SIGTERM')
process.once('disconnect',disconnect)
const {question,papers}=read('draft.json')
const jobDir='jobs/'+process.argv[2]
const {stage,selection,order=1,terms,manifest,discoveryId}=read(jobDir+'/job.json')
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
 const observations=[...snapshot.observations,...(dossier?.observations??[])]
 for(const o of observations)progress('VALIDATION',o.id+' · '+o.integrity)
 return {findings:snapshot.hypotheses.map((h:any)=>({id:h.id,title:h.title,claim:h.claim,selected:snapshot.selectedHypothesisIds.includes(h.id)})),
  evidence:observations.flatMap(o=>o.anchors.map((a:any)=>({id:o.id,statement:o.statement,paper:a.documentId,page:a.page,quote:a.quote,integrity:a.textIntegrity}))),
  comparison:dossier?.comparisons[0]??null,revision:dossier?.revisions[0]??null}
}
async function run(){
 if(stage==='search'||stage==='suggest'){
  const previous=logs()
  let searches=[{query:terms,intent:order===1?'PRIMARY':'ADDITIONAL',rationale:'User keywords'}]
  if(stage==='suggest'){
   const snapshot=order===2?read(discoveryDir+'/order1.json'):null
   const claim=snapshot?.hypotheses.find((h:any)=>snapshot.selectedHypothesisIds.includes(h.id))?.claim??null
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
 if(stage==='prepare'){
  const documents=[],rejected:string[]=[]
  const A=order===2?primary():[]
  const known=candidates(logs())
  const normalize=(t:string)=>t.toLowerCase().replace(/[^a-z0-9]/g,'')
  for(const key of selection){
   try{
    progress('STAGE','Checking reuse license · '+key)
    const {html,...metadata}=await acquire(key)
    const tags=(name:string)=>Array.from(html.matchAll(new RegExp('<meta\\s+name="'+name+'"\\s+content="([^"]+)"','gi')),m=>m[1])
    const title=tags('citation_title')[0],authors=tags('citation_author')
    const versionPublishedAt=tags('citation_online_date')[0]||tags('citation_date')[0]
    if(!title||!authors.length||!versionPublishedAt)throw Error('metadata')
    if([...A.map((d:any)=>d.metadata),...documents].some(d=>normalize(d.title)===normalize(title)))throw Error('duplicate title')
    const candidate=known.find((c:any)=>c.id===key)
    if(order===2&&!candidate)throw Error('missing provenance')
    const sharedAuthors=authors.filter(a=>A.some((d:any)=>d.metadata.authors.includes(a)))
    documents.push({...metadata,id:key,title,authors,versionPublishedAt,approved:true,sharedAuthors,lineage:'UNKNOWN',intent:candidate?.intent??'PRIMARY'})
   }catch(error){
    rejected.push(key)
    progress('SOURCE_REJECTED',key+' · '+(error instanceof Error&&error.message.includes('license')?'reuse license unavailable':'could not acquire a distinct, versioned paper'))
   }
  }
  if(!documents.length)return {order,documents:[],rejected,ready:false}
  const {id}=await build({role:order===1?'PRIMARY':'EXTERNAL',policy:'Selected eligible versioned papers',extraction:'reading-order',documents})
  process.exitCode=0
  const built=read('data/corpora/'+id+'.json')
  rejected.push(...built.exclusions.map((e:any)=>e.candidateId))
  const docs=built.orderedDocuments.length?corpus(id):[]
  const accepted=docs.map((d:any)=>({id:d.metadata.id,title:d.metadata.title,licenseUrl:d.metadata.licenseUrl,pages:d.blocks.length,
   tokens:Math.ceil(Buffer.byteLength(JSON.stringify(pack([d])))*0.4)}))
  if(!docs.length)return {order,documents:accepted,rejected,ready:false}
  let estimatedInputTokens
  if(order===1){
   estimatedInputTokens=preview('ORDER1',instructions,{question,A:pack(docs)},linked).estimatedInputTokens
  }else{
   pack([...A,...docs])
   const {hash:digest,...snapshot}=read(discoveryDir+'/order1.json')
   estimatedInputTokens=preview('ORDER2',reviewInstructions,{A:pack(A),B:pack(docs),question:snapshot.question,snapshot},verdict).estimatedInputTokens
  }
  progress('VALIDATION','Extracted full text checked',{estimatedInputTokens})
  return {order,manifest:id,documents:accepted,rejected,estimatedInputTokens,ready:docs.length>=(order===1?2:1)}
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
 save(discoveryDir+'/search-final.json',{digest,log:logs()})
 progress('STAGE','External corpus frozen · reassessing the selected claim')
 args(id,manifest)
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

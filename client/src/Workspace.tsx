import {ReportHeader,Sources} from './Showcase.tsx'
import React,{useEffect,useState} from 'react'
import {streamedSearchAngles,type SearchIntent} from './streaming.ts'
import {wordDiff} from '../../shared/src/diff.ts'
import {studyDossierMarkdown} from './dossier.ts'
import {day,duration as formatDuration,fmt,label,short,stamp} from './format.ts'

type Entry={queries?:{query:string}[];seq:number;kind:string;message:string;at:string;delta?:string;usage?:{inputTokens:number;outputTokens:number;reasoningTokens?:number|null};reasoningEffort?:string;errorCode?:string;responseStatus?:string;incompleteReason?:string;incompleteReasonInferred?:boolean;maxOutputTokens?:number;model?:string;startedAt?:string;endedAt?:string;requestSha256?:string;promptSha256?:string;schemaSha256?:string;attempt?:number;latencyMs?:number;validationIssues?:{path:string;code:string}[];result?:any}
type Run={id:string;order?:number;stage:string;created:string;terms?:string;selection?:string[];events:Entry[]}
type Paper={id:string;title:string;abstract?:string;authors?:string[];intent?:string;searchMode?:'AND'|'OR';triage?:{verdict:string;comparability:string;lineage:string;role:string;reason:string}}
type Prepared={documents:{id:string;tokens:number;pages:number}[];manifest?:string;estimatedInputTokens?:number;ready:boolean;rejected:string[]}
type Study={id:string;title:string;question:string;originalQuestion?:string;questionHistory?:{question:string;source:string;at:string;proposalJobId?:string}[];papers:string[];status:string;finished?:boolean;runs:Run[];options:Paper[];order:number;limit:number;closed:boolean;blocked:boolean;retryable:boolean;retryKind?:'SCHEMA_VALIDATION'|'OUTPUT_LIMIT'|'TRANSPORT_UNKNOWN'|'CHALLENGE_SETUP';retryInfo?:{inputTokens:number;outputTokens:number;previousOutputLimit:number;nextOutputLimit:number;incompleteReasonInferred:boolean};prepared?:Prepared;chosenHypothesisId?:string;choiceLocked?:boolean;discovery?:{findings:Finding[];evidence:Citation[]};notes?:Note[];noteTargets?:string[];triageSummary?:string;followUpOpen?:boolean}
type Note={id:string;targetId:string;kind:'NOTE'|'OPEN_QUESTION'|'REVIEW';outcome?:'ACCEPTED'|'QUALIFIED'|'REJECTED';text:string;at:string}
const terminal=['FAILED','COMPLETED','CANCELLED','INTERRUPTED']
const plain=(value?:string)=>value?value.charAt(0)+value.slice(1).toLowerCase().replaceAll('_',' '):''
const triageLabel=(value:string)=>({DIRECT_TEST:'Direct test',RELATED_CONTEXT:'Related context',REVIEW_OR_THEORY:'Review or theory',DUPLICATE_OR_SAME_WORK:'Duplicate or same work',IRRELEVANT:'Irrelevant'}[value]??plain(value))
const hypothesis=(id?:string)=>id?'Hypothesis '+id.replace(/^H-/,''):'Order 1 finding'
const countBy=(values:string[])=>values.reduce<Record<string,number>>((counts,value)=>(counts[value]=(counts[value]??0)+1,counts),{})

const stageTitle=(stage:string)=>({suggest:'Search planning',search:'arXiv search',refine:'Question refinement',prepare:'Paper preparation',discover:'Order 1 · corpus review',challenge:'Order 2 · evidence review',triage:'Candidate triage'}[stage]??stage)
const stageOpening=(stage:string)=>({
 suggest:'I’ll shape a few distinct search angles from your question, then check them against arXiv.',
 search:'I’m checking arXiv for papers that match the search terms you provided.',
 refine:'I’m asking Savant to clarify the question using the selected papers’ titles and abstracts.',
 prepare:'I’m checking the selected papers, their reuse licenses and full-text extraction.',
 discover:'I’m reading the selected papers together to identify evidence relevant to your question.',
 challenge:'I’m checking the frozen finding against the selected external papers.',
 triage:'I’m comparing candidate titles and abstracts with the frozen finding.'
}[stage]??'I’m working through this research step.')
const intentLabel=(intent:SearchIntent)=>({PRIMARY:'Research question',SUPPORT:'Look for supporting evidence',DISCONFIRM:'Look for conflicting evidence'}[intent])
function eventNarrative(run:Run,event:Entry):string|null{
 if(event.delta)return null
 if(event.kind==='STAGE'&&event.message.startsWith('Starting '))return null
 if(event.kind==='PROVIDER_REQUEST_STARTED'){
  if(run.stage==='suggest')return 'I’m asking Savant to propose distinct search terms and explain what each could uncover.'
  if(run.stage==='refine')return 'I’m asking Savant to propose a focused question from selected paper metadata.'
  if(run.stage==='discover')return 'Savant is reviewing the complete selected corpus.'
  if(run.stage==='challenge')return 'Savant is reassessing the frozen finding against the selected evidence.'
  if(run.stage==='triage')return 'Savant is classifying the selected candidates against the frozen finding.'
  return 'Savant is working on this step.'
 }
 if(event.kind==='WAITING'&&event.message.includes('arXiv request failed'))return 'One arXiv request failed, so I’m retrying it once.'
 if(event.kind==='STAGE'&&event.message.includes('widening it to include related wording'))return 'That search was narrow, so I’m widening it to catch papers that use related wording.'
 if(event.kind==='STAGE'&&event.message.startsWith('Widening arXiv search'))return 'I’m checking a broader version of this search.'
 if(event.kind==='VALIDATION'){
  if(run.stage==='suggest')return 'Checking the proposed search plan before it is used.'
  if(run.stage==='refine')return 'Checking the proposal references against the selected papers.'
  if(run.stage==='prepare')return 'The extracted full text is ready for an input estimate.'
  return 'Checking the result against the source and response requirements.'
 }
 if(event.kind==='STAGE'&&/^\d+ new papers found$/.test(event.message))return `I found ${event.message.match(/^\d+/)?.[0]} new papers. They’re ready for you to review.`
 if(event.kind==='NORMALIZATION')return event.message
 if(event.kind==='USAGE'){
  if(event.errorCode==='HTTP_401')return 'Savant rejected the configured API key (HTTP 401). Update the key in Settings, then retry this step.'
  if(event.errorCode==='HTTP_403')return 'Savant refused this request (HTTP 403). Check that the key has access to this service, then retry.'
  if(event.errorCode==='OUTPUT_LIMIT'||(event.responseStatus==='incomplete'&&event.incompleteReason==='max_output_tokens')){
   const limit=event.maxOutputTokens?.toLocaleString()??'configured'
   const usage=event.usage
   const detail=event.incompleteReasonInferred?`The saved receipt does not include SubQ's incomplete reason; this appears to be the output limit.`:'Savant by SubQ reached its output limit.'
   return `${detail} It used ${limit} output tokens${usage?` and ${usage.inputTokens.toLocaleString()} input tokens`:''}. The response was incomplete, so no result was accepted.`
  }
  if(event.errorCode==='SCHEMA_VALIDATION'){
   const insufficientEvidence=event.validationIssues?.some(issue=>/^findings\.\d+\.evidence$/.test(issue.path)&&issue.code==='too_small')
   return insufficientEvidence?'Savant completed, but a proposed finding did not meet the minimum cross-paper evidence requirement. No findings were accepted.':'Savant completed, but its response did not pass SecondOrder’s evidence checks. No result was accepted.'
  }
  if(event.errorCode)return `The model request ended with ${event.errorCode.toLowerCase().replaceAll('_',' ')}.`
  return event.usage?`Savant returned its response. Actual usage: ${event.usage.inputTokens.toLocaleString()} input and ${event.usage.outputTokens.toLocaleString()} output tokens${event.usage.reasoningTokens!=null?' ('+event.usage.reasoningTokens.toLocaleString()+' reasoning)':''}.`:'Savant returned its response. Usage was not reported.'
 }
 if(event.kind==='COMPLETED'){
  const count=event.result?.candidates?.length
  if(run.stage==='suggest')return `The search is complete. ${typeof count==='number'?`${count} new papers are ready for review.`:'The proposed searches are ready for review.'}`
  if(run.stage==='refine')return 'Savant’s question proposal is ready for your review. No full-text analysis was run.'
  if(run.stage==='search')return `The search is complete. ${typeof count==='number'?`${count} new papers are ready for review.`:'Results are ready for review.'}`
  return 'This research step is complete.'
 }
 if(event.kind==='FAILED')return 'This research step did not finish. No result was accepted.'
 if(event.kind==='CANCELLED')return 'The job was cancelled. A dispatched request may still have incurred usage.'
 if(event.kind==='INTERRUPTED')return 'The server stopped before this job finished. Provider usage may be unknown; it was not retried.'
 if(event.kind==='SOURCE_REJECTED')return `I set aside ${event.message}.`
 if(event.kind==='ERROR')return 'Something interrupted this step. Review the run details below.'
 return event.message
}
function liveStatus(run:Run){
 const event=run.events.at(-1)
 if(!event)return stageOpening(run.stage)
 return eventNarrative(run,event)??(event.kind==='DELTA'?'Savant is drafting its response.':event.message||stageOpening(run.stage))
}

const pending=(run?:Run)=>run&&!terminal.includes(run.events.at(-1)?.kind??'')
function ResearchLog({run,children}:{run:Run;children:React.ReactNode}){
 const viewport=React.useRef<HTMLDivElement>(null)
 const follow=React.useRef(!!pending(run))
 React.useLayoutEffect(()=>{
  const log=viewport.current!
  // Observe both the stream and its viewport so reopening a disclosure catches up.
  const observer=new ResizeObserver(()=>{
   if(follow.current&&log.clientHeight)log.scrollTop=log.scrollHeight
  })
  observer.observe(log)
  observer.observe(log.firstElementChild!)
  return ()=>observer.disconnect()
 },[])
 return <div ref={viewport} className="researchLog" role="log" tabIndex={0}
  aria-label={stageTitle(run.stage)+' updates'} aria-live="polite" aria-relevant="additions text"
  onScroll={({currentTarget:log})=>{
   if(log.clientHeight)follow.current=log.scrollHeight-log.scrollTop-log.clientHeight<=12
  }}>
  <div>{children}</div>
 </div>
}
function duration(run:Run,elapsed:number){
 const seconds=pending(run)?elapsed:Math.max(0,Math.round((Date.parse(run.events.at(-1)!.at)-Date.parse(run.created))/1000))
 return seconds>=60?Math.floor(seconds/60)+'m '+seconds%60+'s':seconds+'s'
}
function statusOf(run:Run){
 const kind=run.events.at(-1)?.kind
 if(kind==='COMPLETED'&&run.stage==='prepare'&&!run.events.at(-1)?.result?.ready)return 'Needs attention'
 return ({COMPLETED:'✓ Completed',FAILED:'Failed',CANCELLED:'Cancelled',INTERRUPTED:'Interrupted'}[kind??'']??'In progress')
}
function stageSummary(stage:string,runs:Run[]){
 const results=runs.flatMap(r=>r.events.filter(e=>e.kind==='COMPLETED').map(e=>e.result))
 if(stage==='suggest'){
  const ids=new Set(results.flatMap(r=>r.candidates??[]).map(p=>p.id.split('v')[0]))
  return results.length?ids.size+' papers discovered':''
 }
 if(stage==='prepare')return [1,2].map(order=>{
  const result=results.filter(r=>r.order===order).at(-1)
  return result?result.documents.length+(order===1?' primary':' external'):''
 }).filter(Boolean).join(' · ')
 const run=runs.at(-1)
 const event=run?.events.filter(e=>e.kind==='USAGE').at(-1)
 const usage=event?.usage
 if(!usage)return ''
 return `${usage.inputTokens.toLocaleString()} input · ${usage.outputTokens.toLocaleString()} output tokens${event?.errorCode==='OUTPUT_LIMIT'?' · response limit reached':''}`
}
async function request(path:string,method='GET',body?:unknown){
  const response=await fetch('/api/'+path,{method,cache:'no-store',headers:{'X-SecondOrder':'workspace','Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:body?JSON.stringify(body):undefined})
  const data=await response.json()
  if(!response.ok)throw Error(data.error||'Request failed')
  return data
 }
import {reviewedOutcome,studySummary} from '../../shared/src/review.ts'
type Finding={id:string;title:string;claim:string;selected:boolean;challengeable?:boolean;challengeReasons?:string[]}
type Citation={id:string;statement:string;paper:string;page:number;quote:string;integrity:string}
function EvidenceList({items,label}:{items:Citation[];label:string}){
 if(!items.length)return null
 return <details className="findingSources">
  <summary>{label} ({items.length})</summary>
  {items.map((item,i)=><details key={i} id={'evidence-'+item.id}>
   <summary>{item.statement}</summary>
   <blockquote>“{item.quote}”</blockquote>
   {/^arxiv:\d{4}\.\d{4,5}v\d+$/.test(item.paper)&&<a href={'https://arxiv.org/pdf/'+item.paper.slice(6)+'#page='+item.page} target="_blank" rel="noreferrer">{item.paper} · p. {item.page} ↗</a>}
   <small>{item.id} · Text match: {item.integrity.toLowerCase()} · support assessed separately</small>
  </details>)}
 </details>
}

function EvidenceSummary({items}:{items:Citation[]}){
 if(!items.length)return null
 const counts=items.reduce<Record<string,number>>((acc,item)=>(acc[item.integrity]=(acc[item.integrity]??0)+1,acc),{})
 return <div className="evidenceSummary" aria-label="Evidence summary"><strong>{items.length} evidence entries</strong>{Object.entries(counts).map(([name,count])=><span key={name}>Text match: {name.toLowerCase()} <b>{count}</b></span>)}<span>Support is assessed separately from text match.</span></div>
}

function Findings({findings,evidence,papers,onChallenge,locked}:{findings:Finding[];evidence:Citation[];papers:string[];onChallenge?:(id:string)=>void;locked?:boolean}){
 // The linked decoder pairs hypothesis H-n with observations O1-n-m.
 const groups=new Map(findings.map(f=>[f.id,[] as Citation[]]))
 const other:Citation[]=[]
 for(const item of evidence){
  const match=/^O1-(\d+)-\d+$/.exec(item.id)
  const group=match&&groups.get('H-'+match[1])
  if(group)group.push(item)
  else other.push(item)
 }
 return <section className="findingsView">
  <div className="findingsHead">
   <h2>Order 1 findings</h2>
   <details><summary>{papers.length} frozen papers</summary>
    {papers.map(id=><a key={id} href={'https://arxiv.org/abs/'+id} target="_blank" rel="noreferrer">{id} ↗</a>)}
   </details>
  </div>
  <div className="findingCards">
   {[...findings].sort((a,b)=>Number(b.selected)-Number(a.selected)).map(f=>
    <article key={f.id} id={'finding-'+f.id} className={f.selected?'chosenFinding':''}>
     <small>{hypothesis(f.id)} · {f.selected?'Selected for challenge':'Model proposal'}</small>
     <h3>{f.title}</h3>
     <p>{f.claim}</p>
     {!f.selected&&onChallenge&&<>
      <button className="challengeFinding" disabled={locked||!f.challengeable} onClick={()=>onChallenge(f.id)}>Challenge this finding</button>
      {!f.challengeable&&<p className="challengeGate">Not ready to challenge. {(f.challengeReasons??[]).map(reason=>({
       'anchors or lineage':'Some cited passages could not be verified against the paper text.',
       comparison:'The comparison did not pass the condition check.',
       chain:'The inference chain does not match its cited observations.',
       'insufficient breadth':'The evidence does not span enough distinct papers.',
       'unsafe query':'A proposed search query did not pass validation.',
       'missing intent':'Supporting and conflicting search intents are incomplete.',
       'validation record unavailable':'Its validation record is unavailable.'
      } as Record<string,string>)[reason]??'A source or comparison check failed.').join(' ')}</p>}
     </>}
     <EvidenceList items={groups.get(f.id)!} label="View evidence"/>
    </article>)}
  </div>
  <EvidenceList items={other} label="Other evidence"/>
 </section>
}

type Access={live:boolean;sessionCap?:number}
export function Header({local,page,busy=false,onChange,review}:{
 local:boolean;page?:string;busy?:boolean;onChange?:(access:Access)=>void;review?:string
}){
 const [library,setLibrary]=useState<Access>()
 const [saving,setBusy]=useState(false)
 const [replacingKey,replaceKey]=useState(false)
 const settings=React.useRef<HTMLDialogElement>(null)
 const [settingsError,setSettingsError]=useState('')
 async function changeKey(method:'POST'|'DELETE',body?:{key:FormDataEntryValue|null,cap:number}){
  setSettingsError('')
  setBusy(true)
  try{
   const updated=await request('savant',method,body)
   setLibrary(updated)
   onChange?.(updated)
   replaceKey(false)
  }catch(e){setSettingsError(e instanceof Error?e.message:'Could not update settings.')}
  finally{setBusy(false)}
 }
 async function changeCap(cap:number){
  setSettingsError('')
  setBusy(true)
  try{
   const updated=await request('savant','PATCH',{cap})
   setLibrary(updated)
   onChange?.(updated)
  }catch(e){setSettingsError(e instanceof Error?e.message:'Could not update the limit.')}
  finally{setBusy(false)}
 }
 async function openSettings(){
  setSettingsError('')
  setLibrary(undefined)
  settings.current?.showModal()
  try{
   const {live,sessionCap}=await request('workspace')
   setLibrary({live,sessionCap})
  }catch{setSettingsError('Could not load settings. Close and reopen to try again.')}
 }
 return <>
 <header className="topbar">
  <a className="brand" href="#/"><img src="/assets/secondorder.svg?v=2" width="36" height="36" alt=""/><span>SecondOrder</span></a>
  <nav>
   <a href="#/context-window" aria-current={page==='context-window'?'page':undefined}>Demo study</a>
   {local&&<>
    <a href="#/workspace" aria-current={page==='workspace'?'page':undefined}>My studies</a>
    <button aria-haspopup="dialog" disabled={saving} onClick={openSettings}>Settings</button>
   </>}
  </nav>
  {review&&<span className="recorded">{review}</span>}
 </header>
 {local&&<div className="operator">
 <dialog className="savantSettings" ref={settings} aria-labelledby="settings-title" onClose={event=>{event.currentTarget.querySelector('form')?.reset();setSettingsError('')}}>
  <div className="workTitle"><h2 id="settings-title">Workspace settings</h2><button onClick={()=>settings.current?.close()}>Close</button></div>
  {settingsError&&<p role="alert">{settingsError}</p>}
  <h3>Savant access</h3>
  {!library?(!settingsError&&<p>Loading settings…</p>):library.live&&!library.sessionCap?<p>Savant is configured on the server.</p>:<>
  {library.sessionCap&&<p role="status">Key active · Daily limit of {library.sessionCap.toLocaleString()} input tokens</p>}
  {library.sessionCap&&!replacingKey&&<><p>The key stays in memory on this local server until removed or the server stops. You can replace it here.</p>
   <form className="capForm" onSubmit={event=>{
    event.preventDefault()
    void changeCap(Number(new FormData(event.currentTarget).get('cap')))
   }}>
    <label>Daily input token limit<input type="number" name="cap" min="1" required defaultValue={library.sessionCap}/></label>
    <button disabled={busy||saving}>Update limit</button>
   </form>
   <div className="keyActions">
    <button className="secondary" disabled={busy||saving} onClick={()=>replaceKey(true)}>Replace key</button>
    <button className="danger" disabled={busy||saving} onClick={()=>changeKey('DELETE')}>Remove key</button>
   </div></>}
  {(!library.sessionCap||replacingKey)&&
   <form onSubmit={event=>{
    event.preventDefault()
    const form=event.currentTarget
    const fields=new FormData(form)
    form.reset()
    void changeKey('POST',{key:fields.get('key'),cap:Number(fields.get('cap'))})
   }}>
    <label>SubQ API key<input type="password" name="key" required maxLength={2048} autoComplete="off" spellCheck={false}/></label>
    <label>Daily input token limit<input type="number" name="cap" min="1" required defaultValue={library.sessionCap??10000000}/></label>
    <p>The key stays in memory on this local server until removed or the server stops. All local tabs share it. Savant requests may incur charges. The limit counts estimated input across studies per UTC day and excludes output.</p>
    <button disabled={busy||saving}>{replacingKey?'Save new key':'Enable Savant'}</button>
    {replacingKey&&<button type="button" disabled={busy||saving} onClick={()=>replaceKey(false)}>Cancel</button>}
   </form>}
 </>}
 </dialog>
 </div>}
 </>
}

function ClaimDiff({finding,revision,assessment}:{finding?:Finding;revision:any;assessment:string}){
 if(!revision?.revisedClaim)return null
 const tokens=wordDiff(finding?.claim??'',revision.revisedClaim)
 return <details className="beliefDiff">
  <summary><span>How the finding changed</span><b>{revision.proposedStatus?plain(revision.proposedStatus)+' → ':''}{plain(revision.status??assessment)}</b></summary>
  <div className="beliefGrid">
   <article><small>ORIGINAL · FROZEN BEFORE SEARCH</small><p>{finding?.claim??'The frozen claim is not available in this record.'}</p></article>
   <article><small>REVISION AFTER ORDER 2</small><p className="diffText">{tokens.map((token,index)=>token.type==='same'?<React.Fragment key={index}>{token.text}</React.Fragment>:token.type==='del'?<del key={index} title="Removed in the revision">{token.text}</del>:<ins key={index} title="Added in the revision">{token.text}</ins>)}</p></article>
  </div>
  <dl className="beliefFacts">
   {revision.revisedScope&&<div><dt>Scope</dt><dd>{revision.revisedScope}</dd></div>}
   {revision.changedBecause&&<div><dt>Savant’s explanation</dt><dd>{revision.changedBecause}</dd></div>}
   {revision.validationReasons?.length>0&&<div><dt>Validation notes</dt><dd>{revision.validationReasons.join(' · ')}</dd></div>}
   {revision.residualUncertainty&&<div><dt>Remaining uncertainty</dt><dd>{revision.residualUncertainty}</dd></div>}
  </dl>
 </details>
}

function Glance({assessment,findings,observations,primary,external,pages,model,completedAt}:{
 assessment:string;findings:number;observations:number;primary:number;external:number
 pages?:number;model?:string;completedAt?:string
}){
 return <div className="glance" aria-label="Study at a glance">
  <span className="glanceVerdict">{label(assessment)}</span>
  <span>{findings} {findings===1?'finding':'findings'}</span>
  <span>{observations} cited observations</span>
  <span>{primary} + {external} papers</span>
  {pages!==undefined&&<span>{fmt(pages)} pages</span>}
  {model&&<span>{model}</span>}
  {completedAt&&<span>Completed {day(completedAt)}</span>}
 </div>
}

function FindingIndex({findings,evidence,publishedStatus,jump}:{
 findings:Finding[];evidence:Citation[];publishedStatus?:string;jump:(tab:number,id:string)=>void
}){
 const counts=new Map(findings.map(finding=>[finding.id,0]))
 for(const item of evidence){
  const match=/^O1-(\d+)-\d+$/.exec(item.id)
  const id=match?'H-'+match[1]:''
  if(counts.has(id))counts.set(id,(counts.get(id)??0)+1)
 }
 return <nav className="findingIndex" aria-label="Findings">
  {findings.map(finding=><button key={finding.id} onClick={()=>jump(1,'finding-'+finding.id)}>
   <small>{hypothesis(finding.id)} · {counts.get(finding.id)??0} observations{finding.selected?' · challenged in Order 2':''}{finding.selected&&publishedStatus?' · '+label(publishedStatus):''}</small>
   <span>{finding.title}</span>
  </button>)}
 </nav>
}

type ManifestRow={order:number;manifest?:string;at?:string;documents?:number}
function SearchAudit({study,manifests}:{study:Study;manifests:ManifestRow[]}){
 const runs=study.runs.filter(run=>run.stage==='suggest'||run.stage==='search')
 if(!runs.length&&!manifests.some(row=>row.manifest))return null
 const entries=runs.map(run=>{
  const done=run.events.filter(event=>event.kind==='COMPLETED').at(-1)?.result
  const failed=run.events.find(event=>['FAILED','SEARCH_FAILED','ERROR'].includes(event.kind)||event.errorCode)
  const queries:any[]=run.stage==='suggest'?(done?.queries??[]):[{intent:'KEYWORD',query:run.terms||'no terms',rationale:'Direct arXiv keyword search.'}]
  return {run,queries,candidates:done?.candidates?.length,error:failed?.message}
 }).filter(entry=>entry.queries.length||entry.error)
 const unique=new Map(entries.flatMap(entry=>entry.queries).map(query=>[String(query.intent)+'|'+query.query,query]))
 const intents=countBy([...unique.values()].map(query=>query.intent))
 return <details className="searchAudit">
  <summary>Search record · {unique.size} unique queries · {intents.SUPPORT??0} support, {intents.DISCONFIRM??0} disconfirm</summary>
  <p>Every Savant-proposed and keyword search in this study, oldest first. Paper counts belong to the whole run, not to one query. The search is bounded; a null result is a limitation, not proof that no counterexample exists.</p>
  {entries.map(({run,queries,candidates,error})=><div className="auditRun" key={run.id}>
   <small>{stamp(run.events.at(-1)?.at??run.created)} · {stageTitle(run.stage)} · {candidates!==undefined?`${candidates} papers added`:'no papers added'}{error?' · '+error:''}</small>
   <ul>{queries.map((query,index)=><li key={index}>
    <b>{String(query.intent??'').toLowerCase()}</b> <span>{query.query}</span>
    {query.rationale&&<p>{query.rationale}</p>}
    <a href={'https://arxiv.org/search/?query='+encodeURIComponent(query.query)+'&searchtype=all'} target="_blank" rel="noreferrer">Search arXiv ↗</a>
   </li>)}</ul>
  </div>)}
  {manifests.some(row=>row.manifest)&&<p>Frozen corpus manifests: {manifests.filter(row=>row.manifest).map(row=><span key={row.order}>Order {row.order} <code title={row.manifest}>{short(row.manifest!)}</code>{row.documents!==undefined?` (${row.documents} papers)`:''}{row.at?` prepared ${stamp(row.at)}`:''}; </span>)}</p>}
 </details>
}

function ReviewRequests({reviews,usageEvents,study,manifests}:{
 reviews:Run[];usageEvents:(Entry|undefined)[];study:Study;manifests:ManifestRow[]
}){
 return <section>
  <h2>Two completed reviews</h2>
  <p>Order 1 read the primary corpus. Order 2 reread it with the external papers and the frozen finding. Subquadratic reported the token counts below for the two completed reviews.</p>
  <div className="requestGrid">{reviews.map((run,index)=>{
   const receipt=usageEvents[index],usage=receipt?.usage
   return <article key={run.id}>
    <small>ORDER {index+1}　/　{run.selection?.length??0} PAPERS IN REQUEST</small>
    <h2>{usage?fmt(usage.inputTokens):'Usage unavailable'}</h2><p>measured input tokens</p>
    <dl>
     <div><dt>Model</dt><dd>{receipt?.model??'Not recorded'}</dd></div>
     <div><dt>Reasoning effort</dt><dd>{receipt?.reasoningEffort??'Not recorded'}</dd></div>
     <div><dt>Output tokens</dt><dd>{usage?fmt(usage.outputTokens):'Not recorded'}</dd></div>
     <div><dt>Duration</dt><dd>{receipt?.startedAt&&receipt?.endedAt?formatDuration(receipt.startedAt,receipt.endedAt):'Not recorded'}</dd></div>
    </dl>
    {(receipt?.startedAt||receipt?.requestSha256)&&<details className="receipt"><summary>Receipt</summary><dl>
     {receipt.startedAt&&<div><dt>Started</dt><dd>{stamp(receipt.startedAt)}</dd></div>}
     {receipt.endedAt&&<div><dt>Ended</dt><dd>{stamp(receipt.endedAt)}</dd></div>}
     {receipt.requestSha256&&<div><dt>Request SHA-256</dt><dd><code title={receipt.requestSha256}>{short(receipt.requestSha256)}</code></dd></div>}
     {receipt.promptSha256&&<div><dt>Prompt SHA-256</dt><dd><code title={receipt.promptSha256}>{short(receipt.promptSha256)}</code></dd></div>}
     {receipt.schemaSha256&&<div><dt>Schema SHA-256</dt><dd><code title={receipt.schemaSha256}>{short(receipt.schemaSha256)}</code></dd></div>}
    </dl></details>}
   </article>
  })}</div>
  <div className="auditNote"><b>What these counts show</b><p>They record the amount of text sent in each successful request. They do not measure answer accuracy, prove that every token was used equally, or establish a safe context limit.</p></div>
  <SearchAudit study={study} manifests={manifests}/>
 </section>
}

const receipt=(event:Entry|undefined,label:string,papers?:number)=>event?.usage
 ?{label,papers,usage:{...event.usage,model:event.model,startedAt:event.startedAt,endedAt:event.endedAt,reasoningEffort:event.reasoningEffort,requestSha256:event.requestSha256,promptSha256:event.promptSha256,schemaSha256:event.schemaSha256}}
 :{label,papers}

function StudyNotes({notes,targets,onSave}:{notes:Note[];targets:string[];onSave:(input:{targetId:string;kind:Note['kind'];outcome?:Note['outcome'];text:string})=>Promise<void>}){
 const [kind,setKind]=useState<Note['kind']>('NOTE')
 const [busy,setBusy]=useState(false)
 const open=notes.filter(note=>note.kind==='OPEN_QUESTION')
 const reviews=notes.filter(note=>note.kind==='REVIEW')
 const plain=notes.filter(note=>note.kind==='NOTE')
 const when=(iso:string)=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short'})
 async function submit(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault()
  const form=event.currentTarget,data=new FormData(form)
  setBusy(true)
  try{
   await onSave({targetId:String(data.get('targetId')),kind,text:String(data.get('text')),...(kind==='REVIEW'?{outcome:String(data.get('outcome')) as Note['outcome']}:{})})
   form.reset();setKind('NOTE')
  }finally{setBusy(false)}
 }
 const row=(note:Note)=><li key={note.id}>
  <b>{note.targetId}</b>{note.outcome&&<span className={'reviewOutcome '+note.outcome.toLowerCase()}>{note.outcome.toLowerCase()}</span>}
  <span>{note.text}</span><time>{when(note.at)}</time>
 </li>
 return <section className="studyNotes">
  <h2>Open questions and notes</h2>
  {open.length?<ul className="openQuestions">{open.map(row)}</ul>:<p>No open questions recorded yet. Add one below to keep what still needs investigation with the dossier.</p>}
  {notes.length>0&&<details className="noteHistory"><summary>All notes and reviews ({notes.length})</summary>
   {reviews.length>0&&<><h3>Reviews</h3><ul>{reviews.map(row)}</ul></>}
   {open.length>0&&<><h3>Open questions</h3><ul>{open.map(row)}</ul></>}
   {plain.length>0&&<><h3>Notes</h3><ul>{plain.map(row)}</ul></>}
  </details>}
  <form className="noteForm" onSubmit={submit}>
   <label>Attach to<select name="targetId" defaultValue="dossier">{targets.map(target=><option key={target}>{target}</option>)}</select></label>
   <label>Kind<select value={kind} onChange={event=>setKind(event.target.value as Note['kind'])}>
    <option value="NOTE">Note</option><option value="OPEN_QUESTION">Open question</option><option value="REVIEW">Review</option>
   </select></label>
   {kind==='REVIEW'&&<label>Outcome<select name="outcome"><option>ACCEPTED</option><option>QUALIFIED</option><option>REJECTED</option></select></label>}
   <label className="noteText">Text<textarea name="text" rows={2} required maxLength={4000} placeholder={kind==='REVIEW'?'Why do you accept, qualify or reject this item?':'What should be checked, kept or investigated next?'}/></label>
   <button disabled={busy}>Save {kind==='REVIEW'?'review':'note'}</button>
  </form>
 </section>
}

function CompletedReport({study,activity,activityLink,onSaveNote,onFollowUp}:{study:Study;activity:React.ReactNode;activityLink:boolean;onSaveNote:(input:{targetId:string;kind:Note['kind'];outcome?:Note['outcome'];text:string})=>Promise<void>;onFollowUp:()=>void}){
 const [tab,show]=useState(activityLink?2:0)
 const [focus,setFocus]=useState<{id:string;n:number}>()
 useEffect(()=>{
  if(!focus)return
  const element=document.getElementById(focus.id)
  if(!element)return
  element.scrollIntoView({block:'center'})
  element.classList.add('flash')
  const timer=setTimeout(()=>element.classList.remove('flash'),1800)
  return ()=>{clearTimeout(timer);element.classList.remove('flash')}
 },[focus,tab])
 const completed=study.runs.filter(run=>run.events.at(-1)?.kind==='COMPLETED')
 const first=completed.find(run=>run.stage==='discover')
 const second=completed.filter(run=>run.stage==='challenge').at(-1)
 if(!first||!second)return <main className="study"><p role="alert">The review records are incomplete.</p>{activity}</main>
 const reviews=[first,second]
 const challengeRuns=completed.filter(run=>run.stage==='challenge')
 const [discovery,final]=reviews.map(run=>run.events.at(-1)!.result)
 const rev=final.revision
 const review=reviewedOutcome(final)
 const {assessment,warnings,summary,comparability,primary,additional,pairs}=review
 const sources=reviews.flatMap((run,index)=>{
  const ids=run.selection??[]
  const preparation=completed.slice(0,completed.indexOf(run)).reverse().find(r=>r.stage==='prepare'&&r.events.at(-1)?.result?.order===index+1)
  const docs:{id:string;title:string;pages:number;licenseUrl?:string}[]=preparation?.events.at(-1)?.result.documents??[]
  return ids.map(id=>{
   const doc=docs.find(d=>d.id===id)
   return {id,title:doc?.title??id,pages:doc?.pages,role:index?'EXTERNAL':'PRIMARY',url:'https://arxiv.org/abs/'+id,license:doc?.licenseUrl?.startsWith('https://creativecommons.org/')?doc.licenseUrl:undefined}
  })
 })
 const usageEvents=reviews.map(run=>run.events.find(event=>event.usage))
 const usage=usageEvents.map(event=>event?.usage)
 const model=usageEvents.find(event=>event?.model)?.model
 const completedAt=usageEvents[1]?.endedAt??reviews[1].events.at(-1)?.at
 const pages=sources.length&&sources.every(paper=>paper.pages!==undefined)?sources.reduce((total,paper)=>total+paper.pages!,0):undefined
 const manifests=reviews.map((run,index)=>{
  const preparation=completed.slice(0,completed.indexOf(run)).reverse().find(candidate=>candidate.stage==='prepare'&&candidate.events.at(-1)?.result?.order===index+1)
  const result=preparation?.events.at(-1)?.result
  return {order:index+1,manifest:result?.manifest,at:preparation?.events.at(-1)?.at,documents:result?.documents?.length}
 })
 const selected=discovery.findings.find((f:Finding)=>f.id===(rev.hypothesisId??study.chosenHypothesisId))??discovery.findings.find((f:Finding)=>f.selected)
 const nextTest=review.nextTest??rev.nextTest?.setup
 const dossierEvidence=[...new Map([...discovery.evidence,...final.evidence].map((item:Citation)=>[item.id,{...item,paper:item.paper.replace(/^arxiv:/,'')}])).values()]
 const findings=study.chosenHypothesisId?discovery.findings.map((finding:Finding)=>({...finding,selected:finding.id===study.chosenHypothesisId})):discovery.findings
 const order2Evidence=final.evidence.filter((item:Citation)=>!discovery.evidence.some((prior:Citation)=>prior.id===item.id))
 const markdown=studyDossierMarkdown({
  study:{id:study.id,title:study.title,question:study.question},
  assessment,summary,warnings,revision:rev,comparison:final.comparison,
  findings,evidence:discovery.evidence,order2Evidence,sources,
  receipts:[
   receipt(usageEvents[0],'Order 1',reviews[0].selection?.length),
   receipt(usageEvents[1],'Order 2',reviews[1].selection?.length)
  ],
  completedAt,nextTest,falsificationCriteria:final.falsificationCriteria,notes:study.notes??[]
 })
 const jump=(target:number,id:string)=>{show(target);setFocus(current=>({id,n:(current?.n??0)+1}))}
 return <main className="study workView caseView">
  <ReportHeader title={study.title} question={study.question} tab={tab} show={show}
   primary={reviews[0].selection?.length??study.papers.length} external={reviews[1].selection?.length??0}
   pages={pages}
   tokens={usage[0]&&usage[1]?usage[0].inputTokens+usage[1].inputTokens:undefined}
   download={{...final,question:study.question,assessment,warnings,review:{...review,nextTest},notes:study.notes??[]}}
   markdown={markdown} recordedAt={completedAt} model={model}/>
  {tab===0?<section>
   <div className="outcome"><small>SECONDORDER REVIEW</small><h2>{assessment}</h2>
    <p>{summary}</p>
    {rev.proposedStatus&&rev.proposedStatus!==assessment&&<p className="statusAdjustment"><b>Savant proposed {String(rev.proposedStatus).toLowerCase()}</b>. Published as {assessment.toLowerCase()} after source and comparability checks.</p>}
   </div>
   <Glance assessment={assessment} findings={findings.length} observations={dossierEvidence.length}
    primary={reviews[0].selection?.length??study.papers.length} external={reviews[1].selection?.length??0}
    pages={pages} model={model} completedAt={completedAt}/>
   <FindingIndex findings={findings} evidence={discovery.evidence} publishedStatus={assessment} jump={jump}/>
   <div className="pair">
    <article><small>{hypothesis(selected?.id)} · ORDER 1</small><h2>Initial finding</h2><p>{selected?.claim}</p>
     {final.falsificationCriteria?.length>0&&<><h3>What would count against it</h3>
      {final.falsificationCriteria.map((criterion:string,i:number)=><p key={i}>{criterion}</p>)}</>}
     <button onClick={()=>selected?jump(1,'finding-'+selected.id):show(1)}>Inspect the evidence →</button></article>
    <article><small>ORDER 2 · {comparability}</small><h2>What the challenge found</h2>
     {additional.length?<ul>{additional.map(o=><li key={o.id}>{o.statement} <small>{o.id}</small></li>)}</ul>:<p>No external observation with a matching source passage is linked to this finding.</p>}
     {final.comparison?.explanation&&<p>{final.comparison.explanation}</p>}
    </article>
   </div>
   <ClaimDiff finding={selected} revision={rev} assessment={assessment}/>
   {challengeRuns.length>1&&<details className="challengeHistory"><summary>{challengeRuns.length} Order 2 revisions</summary><ol>
    {challengeRuns.map((run,index)=>{
     const revision=run.events.at(-1)?.result?.revision
     return <li key={run.id}><b>Revision {index+1}</b> · {new Date(run.created).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})} · {plain(revision?.proposedStatus)} → {plain(revision?.status??'INCONCLUSIVE')}</li>
    })}
   </ol></details>}
   <article>
    <h2>{warnings.length?'Why the evidence is inconclusive':'How the evidence compares'}</h2>
    {warnings.some(w=>w!==summary)&&<ul>{warnings.filter(w=>w!==summary).map(w=><li key={w}>{w}</li>)}</ul>}
    {primary.length>0&&<><h3>Order 1 evidence</h3>
     {primary.map(o=><p key={o.id}><b>{o.id}</b>{o.relation&&<> · {o.relation.replaceAll('_',' ')}</>} · {o.statement}</p>)}</>}
    {pairs.map(pair=><details key={pair.observationId}>
     <summary>{pair.primaryId} and {pair.observationId} · {pair.status}</summary>
     <p>Original measure · {rev.expectedOutcomeKind?.replaceAll('_',' ')??'Unclassified'} · External measure · {pair.outcomeKind.replaceAll('_',' ')}</p>
     <p>{Object.entries(pair.dimensions).map(([name,value])=>name.replaceAll('_',' ')+' — '+value.toLowerCase().replaceAll('_',' ')).join(' · ')}</p>
     <p>Reported outcome · {pair.outcome.replaceAll('_',' ')} {pair.incompatibleOutcome}</p>
    </details>)}
   </article>
   {nextTest&&<><h2>What would resolve the question?</h2><p>{nextTest}</p></>}
   <div className="followUpAction">
    <button onClick={onFollowUp}>Reopen for a follow-up challenge</button>
    <small>Add papers in the workspace, prepare them, then run Order 2 again. The frozen finding and this revision stay on record.</small>
   </div>
   <StudyNotes notes={study.notes??[]} targets={study.noteTargets??['dossier']} onSave={onSaveNote}/>
  </section>:tab===1?<>
   <EvidenceSummary items={[...discovery.evidence,...final.evidence]}/>
   <Findings findings={findings} papers={study.papers} evidence={discovery.evidence}/>
   <EvidenceList items={order2Evidence} label="Order 2 evidence"/>
  </>:tab===2?<>
   <ReviewRequests reviews={reviews} usageEvents={usageEvents} study={study} manifests={manifests}/>
   {activity}
  </>:<Sources papers={sources} evidence={dossierEvidence} jump={jump}/>}
 </main>
}

type Summary=Pick<Study,'id'|'title'|'question'>&ReturnType<typeof studySummary>
function StudyList({studies}:{studies:Summary[]}){
 const [query,search]=useState('')
 const [phase,filter]=useState('')
 const [rows,setRows]=useState(studies)
 useEffect(()=>{
  setRows(studies)
  // An already-running local server may still return the original list format.
  let cancelled=false
  async function loadSummaries(){
   for(const row of studies){
    if(cancelled)return
    if(row.phase)continue
    try{
     const summary=studySummary(await request('workspace/'+row.id))
     if(!cancelled)setRows(list=>list.map(item=>item.id===row.id?{...item,...summary}:item))
    }catch{ /* Keep the original link usable if the detail request fails. */ }
   }
  }
  void loadSummaries()
  return ()=>{cancelled=true}
 },[studies])
 if(!rows.length)return <p>Your private studies will appear here.</p>
 const visible=rows.filter(row=>(!phase||row.phase===phase)&&
  [row.title,row.question,row.assessment].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  .sort((a,b)=>(b.updatedAt??'').localeCompare(a.updatedAt??''))
 return <>
  <div className="studyFilters">
   <input type="search" aria-label="Search studies" placeholder="Search titles, questions or assessments" value={query} onChange={e=>search(e.target.value)}/>
   <select aria-label="Study status" value={phase} onChange={e=>filter(e.target.value)}>
    <option value="">All statuses</option>
    {['Draft','In progress','Needs attention','Report ready','Closed'].map(label=><option key={label}>{label}</option>)}
   </select>
  </div>
  {!visible.length&&<p role="status">No matching studies. <button onClick={()=>{filter('');search('')}}>Clear filters</button></p>}
  <div className="workList">{visible.map(row=>{
   const path='#/workspace/'+row.id
   return <section key={row.id}>
    <div className="studyMeta">
     <strong>{row.phase??row.status}</strong>
     {row.paperCount!==undefined&&<span>{row.paperCount} {row.paperCount===1?'paper':'papers'}</span>}
     {row.assessment&&<span>Assessment · {row.assessment.toLowerCase().replaceAll('_',' ')}</span>}
     {row.updatedAt&&<time dateTime={row.updatedAt} title={new Date(row.updatedAt).toLocaleString()}>Updated {new Date(row.updatedAt).toLocaleDateString(undefined,{dateStyle:'medium'})}</time>}
    </div>
    <h2><a href={path}>{row.title}</a></h2>
    {row.title!==row.question&&<p>{row.question}</p>}
    <div className="studyActions">
     <a href={path}>{row.finished?'Open report':row.phase==='Closed'?'View study':'Continue study'} →</a>
     {row.status!=='DRAFT'&&<a href={path+'/activity'}>View research activity</a>}
    </div>
   </section>
  })}</div>
 </>
}

export function Workspace({initial,newStudy,activityLink}:{initial?:string,newStudy:boolean,activityLink:boolean}){
 const [library,setLibrary]=useState<{live:boolean;sessionCap?:number;studies:Summary[]}>()
 const [study,setStudy]=useState<Study>(),[error,warn]=useState(''),[busy,setBusy]=useState(false)
 const [selection,select]=useState<string[]>([])
 const [terms,setTerms]=useState(''),[onlySelected,filterSelected]=useState(false),[triageFilter,filterTriage]=useState('')
 useEffect(()=>{void perform(()=>refresh(initial))},[])
 function preparedSelection(current:Study){
  return current.prepared?.documents.map(d=>d.id)??(current.order===1?current.papers:[])
 }
 async function perform(action:()=>Promise<void>){
  setBusy(true);warn('')
  try{await action()}catch(e){warn(e instanceof Error?e.message:'Request failed')}finally{setBusy(false)}
 }
 async function refresh(id?:string){
  const data=await request('workspace')
  const current=id?await request('workspace/'+id):undefined
  setLibrary(data);setStudy(current);filterSelected(false);filterTriage('');select(current?preparedSelection(current):[]);setTerms("")
 }
 const activityHeading=React.useRef<HTMLHeadingElement>(null)
 useEffect(()=>{
  if(activityLink&&study?.id){
   activityHeading.current?.focus({preventScroll:true})
   activityHeading.current?.scrollIntoView()
  }
 },[activityLink,study?.id])
 const last=study?.runs.at(-1)
 const latestPaperSearch=study?.runs.filter(run=>run.stage==='suggest'||run.stage==='search').at(-1)
 const latestDiscovery=study?.runs.filter(run=>run.stage==='discover').at(-1)
 const schemaEvent=latestDiscovery?.events.filter(event=>event.kind==='USAGE'&&event.errorCode==='SCHEMA_VALIDATION').at(-1)
 const insufficientEvidence=!!schemaEvent?.validationIssues?.some(issue=>/^findings\.\d+\.evidence$/.test(issue.path)&&issue.code==='too_small')
 const rejectedKey=latestPaperSearch?.events.some(event=>event.errorCode==='HTTP_401')
 const active=pending(last)?last:undefined
 const [connection,connect]=useState(''),[elapsed,tick]=useState(0)
 useEffect(()=>{
  if(!active||!study)return
  const controller=new AbortController()
  const {signal}=controller
  const id=active.id,studyId=study.id,activeStage=active.stage,order=study.order
  let seq=active.events.at(-1)?.seq??0
  const timer=setInterval(()=>tick(Math.max(0,Math.floor((Date.now()-Date.parse(active.created))/1000))),1000)
  tick(0)
  async function listen(){
   while(!signal.aborted){
    try{
     connect('Connecting')
     const res=await fetch('/api/jobs/'+id+'/events',{signal,headers:{'X-SecondOrder':'workspace','Last-Event-ID':String(seq)}})
     if(!res.ok||!res.body){warn('The job stream is unavailable. Reopen the study.');return}
     const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
     let buffer=''
     connect('Connected')
     while(!signal.aborted){
      const {value,done}=await reader.read()
      if(done)break
      buffer+=value
      const frames=buffer.split(/\r?\n\r?\n/)
      buffer=frames.pop()!
      for(const frame of frames){
       const data=frame.split('\n').find(line=>line.startsWith('data:'))
       if(!data)continue
       const event=JSON.parse(data.slice(5))
       if(event.jobId!==id||event.seq<=seq)continue
       if(terminal.includes(event.kind)){
        const current=await request('workspace/'+studyId)
        if(!signal.aborted){
         setStudy(current)
         if(activeStage==='prepare'||current.order!==order){select(preparedSelection(current));filterSelected(false);setTerms('')}
        }
        return
       }
       seq=event.seq
       setStudy(old=>old?.id===studyId?{...old,runs:old.runs.map(r=>r.id===id?{...r,events:[...r.events,event]}:r)}:old)
      }
     }
    }catch{if(signal.aborted)return}
    connect('Reconnecting')
    await new Promise(resolve=>setTimeout(resolve,1500))
   }
  }
  void listen()
  return ()=>{controller.abort();clearInterval(timer)}
 },[active?.id])
 const results=study?.runs.flatMap(r=>r.events.filter(e=>e.result).map(e=>e.result))??[]
 const discovery=study?.discovery??results.find(r=>r.findings)
 const rev=study?.runs.filter(run=>run.stage==='challenge'&&run.events.at(-1)?.kind==='COMPLETED').at(-1)?.events.at(-1)?.result?.revision
 const prepared=study?.prepared
 const same=!!prepared?.ready&&selection.length===prepared.documents.length&&prepared.documents.every(d=>selection.includes(d.id))
 const step=rev?(study?.followUpOpen?4:5):study?.chosenHypothesisId?4:study?.order===2?3:same?2:selection.length>=2?1:0
 const estimate=prepared?.estimatedInputTokens??0
 const lastPreparation=[...(study?.runs??[])].reverse().find(r=>r.stage==='prepare')
 const lastStageRun=[...(study?.runs??[])].reverse().find(r=>['discover','challenge'].includes(r.stage)&&r.events.at(-1)?.kind==='COMPLETED')
 const preparedRejections=prepared?.rejected??[]
 const selectableOptions=study?.options.filter(c=>!prepared?.rejected?.includes(c.id))??[]
 const hasTriage=study?.options.some(c=>c.triage)??false
 const preparedIds=new Set(prepared?.documents.map(d=>d.id)??[])
 const newSelectionCount=selection.filter(id=>!preparedIds.has(id)).length
 const locked=busy||!!active
 const searchRuns=study?.runs.filter(r=>r.order===study.order&&['suggest','search'].includes(r.stage))??[]
 const savedTerms=new Set<string>()
 for(const run of searchRuns.slice().reverse())for(const event of run.events){
  for(const q of event.result?.queries??event.queries??[])savedTerms.add(q.query)
 }
 const recentSearch=searchRuns.at(-1)
 const latestRefinement=study?.runs.filter(r=>r.stage==='refine').at(-1)
 const refinementResult=latestRefinement?.events.find(e=>e.kind==='COMPLETED')?.result
 const proposalMatchesSelection=!!latestRefinement&&JSON.stringify([...(latestRefinement.selection??[])].sort())===JSON.stringify([...selection].sort())
 const questionCanChange=!!study&&!study.runs.some(r=>['prepare','discover','challenge'].includes(r.stage))
 const unavailable=recentSearch?.events.some(e=>e.kind==='SEARCH_FAILED'||e.message?.includes('arXiv unavailable'))&&!recentSearch.events.at(-1)?.result?.candidates?.length
 function launch(stage:string,keywords=terms.trim(),prepareMode:'append'|'recheck'='recheck'){
  if(!study)return
  void perform(async()=>{
   const {jobId}=await request('jobs','POST',{studyId:study.id,stage,selection:['prepare','refine','triage'].includes(stage)?selection:['discover','challenge'].includes(stage)?prepared?.documents.map(d=>d.id):[],...(stage==='search'?{terms:keywords}:{}),...(stage==='prepare'?{prepareMode}:{})})
   const current=await request('workspace/'+study.id)
   setStudy(current)
   if(stage==='search'||stage==='suggest')filterSelected(false)
   if(!pending(current.runs.at(-1))&&current.runs.at(-1)?.id===jobId&&(stage==='prepare'||current.order!==study.order))select(preparedSelection(current))
  })
 }
 function chooseFinding(id:string){
  if(!study)return
  void perform(async()=>{
   await request('workspace/'+study.id+'/choice','POST',{hypothesisId:id})
   setStudy(await request('workspace/'+study.id))
  })
 }
 async function addNote(input:{targetId:string;kind:Note['kind'];outcome?:Note['outcome'];text:string}){
  if(!study)return
  await request('workspace/'+study.id+'/notes','POST',input)
  setStudy(await request('workspace/'+study.id))
 }
 async function startFollowUp(){
  if(!study)return
  await request('workspace/'+study.id+'/follow-up','POST')
  setStudy(await request('workspace/'+study.id))
 }
 async function closeFollowUp(){
  if(!study)return
  await request('workspace/'+study.id+'/follow-up','DELETE')
  setStudy(await request('workspace/'+study.id))
 }
 function applyShortlist(){
  if(!study)return
  const suggested=study.options.filter(c=>c.triage&&c.triage.role!=='NEITHER'&&!preparedIds.has(c.id)).map(c=>c.id)
  select([...new Set([...selection,...suggested])].slice(0,study.limit))
 }
 function saveQuestion(question:string,proposalJobId?:string){
  if(!study)return
  void perform(async()=>{
   const updated=await request('workspace/'+study.id+'/question','POST',{question,...(proposalJobId?{proposalJobId,selection}:{})})
   setStudy(current=>current?{...current,...updated}:current)
  })
 }
 const activity=study&&<>
 {rejectedKey&&<aside className="authNotice" role="alert">
  <strong>Savant rejected the API key. It may be invalid or expired.</strong>
  <p>Your question is saved. Replace the key in <b>Settings</b>, then choose <b>Find papers with Savant</b> to retry the search.</p>
 </aside>}
 {study.runs.length>0&&<h2 ref={activityHeading} tabIndex={-1} className="activityHeading">Research activity</h2>}
 {['suggest','refine','prepare','discover','challenge'].map(stage=>{
  const runs=study.runs.filter(r=>r.stage===stage||(stage==='suggest'&&r.stage==='search'))
  const latest=runs.at(-1)
  if(!latest)return null
  const status=statusOf(latest)
  return <details className="researchRun" key={stage+'-'+last?.id} open={!rev&&latest.id===last?.id}>
   <summary className="researchRunHead">
    <div><strong>{stageTitle(stage)}</strong><small>{stageSummary(stage,runs)}</small></div>
    <span className={status.startsWith('✓')?'stageDone':'stageState'}>{status}</span>
    <time>{runs.length>1?'Latest · ':''}{duration(latest,elapsed)}</time>
   </summary>
   {[...runs].reverse().map(run=>{
  const preview=run.events.map(e=>e.delta??'').join('')
  const angles=run.stage==='suggest'?streamedSearchAngles(preview):[]
  const complete=run.events.some(e=>e.kind==='COMPLETED')
  const completedResult=run.events.find(e=>e.kind==='COMPLETED')?.result
  const finalAngles=run.stage==='suggest'&&complete?(completedResult?.queries??[]):[]
  const shownAngles=finalAngles.length?finalAngles:angles
  const current=pending(run)
  const searchesExecuted=run.events.some(e=>e.kind==='STAGE'&&/^\d+ new papers found$/.test(e.message))
  const effort=run.events.find(e=>e.reasoningEffort)?.reasoningEffort
  return <details className="attempt" key={run.id} open={run.id===latest.id}>
   <summary><span>Order {run.order??1} · {stageTitle(run.stage)} · {statusOf(run)} · {duration(run,elapsed)}{effort?' · reasoning '+effort:''}</span><time>{new Date(run.created).toLocaleString()}</time></summary>
   <ResearchLog run={run}>
    <p className="researchOpening">{stageOpening(run.stage)}</p>
    {run.events.map(e=>{
     if(e.kind==='VALIDATION'&&run.events.find(x=>x.kind==='VALIDATION')!==e)return null
     const narrative=e.kind==='VALIDATION'&&complete&&completedResult?.evidence?'Checked '+completedResult.evidence.length+' evidence entries.':eventNarrative(run,e)
     return narrative?<p className={e.kind==='FAILED'||e.kind==='ERROR'?'researchEvent error':'researchEvent'} key={e.seq}>{narrative}</p>:null
    })}
    {shownAngles.map((angle:any,index:number)=><div className="searchAngle" key={`${angle.query}-${index}`}>
     <small>{intentLabel(angle.intent)} · {complete?'Search complete':searchesExecuted?'Search run':'Draft · not searched yet'}</small>
     <strong>{angle.query}</strong>
     <p>{angle.rationale}</p>
    </div>)}
    {current&&preview&&run.stage==='suggest'&&!shownAngles.length&&<p className="streamHint">Savant is shaping the first search angle. Its short rationale will appear here when complete.</p>}
    {current&&<div className="logProgress">
     <span className="liveDot" aria-hidden="true"/>
     {connection==='Reconnecting'?'Reconnecting…':run.events.at(-1)?.message==='Cancellation requested'?'Cancelling…':'In progress…'}
    </div>}
   </ResearchLog>
   <details className="runDetails"><summary>Run details · {run.events.length} recorded events</summary>
    {run.events.filter(e=>!e.delta).map(e=><p key={e.seq}><time>{new Date(e.at).toLocaleTimeString()}</time> {e.kind} · {e.message} {e.errorCode} {e.validationIssues?.map(i=>i.path+' ('+i.code+')').join(', ')} {e.usage&&(' · '+e.usage.inputTokens.toLocaleString()+' input / '+e.usage.outputTokens.toLocaleString()+' output'+(e.usage.reasoningTokens!=null?' ('+e.usage.reasoningTokens.toLocaleString()+' reasoning)':'')+' tokens')}{e.reasoningEffort&&' · effort '+e.reasoningEffort}</p>)}
   </details>
  </details>
   })}
  </details>
 })}
 <button className="remove" disabled={busy||!!active} onClick={()=>{if(confirm('Permanently delete this study, its PDFs, runs and event history? Usage reservations will remain.'))void perform(async()=>{await request('workspace/'+study.id,'DELETE');location.hash='/workspace';await refresh()})}}>Delete study</button>
 </>
 return <div className="shell operator">
 <Header local page="workspace" busy={busy} onChange={updated=>setLibrary(current=>current&&{...current,...updated})}/>
 {study&&rev&&!study.followUpOpen?<>{error&&<div role="alert">{error}</div>}<CompletedReport activityLink={activityLink} study={study} activity={activity} onSaveNote={addNote} onFollowUp={()=>perform(startFollowUp)}/></>:<div className="study workView">
 {error&&<p role="alert">{error}</p>}
 {!library?<p>{error?<button onClick={()=>perform(()=>refresh())}>Retry</button>:'Opening your workspace…'}</p>:newStudy?<form onSubmit={e=>{
  e.preventDefault()
  const data=new FormData(e.currentTarget)
  const question=String(data.get('question')).trim()
  if(!question){warn('Enter a research question or hypothesis.');return}
  const title=String(data.get('title')).trim()||question.slice(0,180)
  void perform(async()=>{const {id}=await request('workspace','POST',{title,question})
   location.hash="/workspace/"+id})
 }}>
 <h1>New study</h1>
 <p>Start with a question or a hypothesis. Next, you’ll search arXiv and choose which papers to compare.</p>
 <p className="questionGuide">For an answerable synthesis, name one task or population, the comparison, a measurable outcome, and the conditions that should match. Questions like “how often” need a defined paper set and inclusion rules; scope the answer to that set.</p>
 <details className="questionExample"><summary>See a focused example</summary><p>In multi-document QA papers in this corpus that compare RAG and full-context inference with the same model and token budget, what accuracy difference do they report?</p></details>
 <label>Research question or hypothesis<textarea name="question" rows={4} placeholder="For example, how does the position of a passage affect a model’s ability to use it?" required maxLength={2000}/></label>
 <label>Study title (optional)<input name="title" placeholder="For example, Passage position and accuracy" maxLength={180}/></label>
  <button disabled={busy}>Choose papers →</button> <button type="button" onClick={()=>location.hash='/workspace'}>Cancel</button>
 </form>:!study?<><div className="workTitle"><h1>My studies</h1><button onClick={()=>location.hash='/workspace/new'}>+ New study</button></div>
 <StudyList studies={library.studies}/></>:<>
 <h1>{study.title}</h1>{study.title!==study.question&&<p>{study.question}</p>}
 {study.runs.length===0&&<details className="editQuestion"><summary>Edit question</summary>
  <form onSubmit={event=>{
   event.preventDefault()
   const data=new FormData(event.currentTarget)
   void perform(async()=>{
    const updated=await request('workspace/'+study.id,'PATCH',{title:String(data.get('title')).trim(),question:String(data.get('question')).trim()})
    setStudy(current=>current?{...current,...updated}:current)
   })
  }}>
   <label>Research question or hypothesis<textarea name="question" rows={3} defaultValue={study.question} required maxLength={2000}/></label>
   <label>Study title<input name="title" defaultValue={study.title} required maxLength={180}/></label>
   <button disabled={busy}>Save</button>
  </form>
 </details>}
 <div className="steps">{["Choose papers","Refine question","Prepare texts","Review findings","Challenge","Report"].map((label,i)=><span key={label} aria-current={i===step?"step":undefined}>{i+1}　{label}</span>)}</div>
 {active&&<div className="activeJob" role="status" aria-live="polite" aria-atomic="true">
  <span className="liveDot" aria-hidden="true"/>
  <div className="activeJobCopy">
   <small>{stageTitle(active.stage)} · {connection||'In progress'} <span aria-hidden="true">· {duration(active,elapsed)}</span></small>
   <strong title={liveStatus(active)}>{liveStatus(active)}</strong>
  </div>
  <button disabled={busy} onClick={()=>perform(async()=>{await request('jobs/'+active.id+'/cancel','POST')})}>Cancel</button>
 </div>}
 {!active&&last?.events.at(-1)?.kind==='CANCELLED'&&<aside className="retryNotice cancelledNotice" role="status">
  <strong>{stageTitle(last.stage)} was cancelled before a result was accepted.</strong>
  {last.events.some(event=>event.kind==='PROVIDER_REQUEST_STARTED')
   ?<p>The request had already been dispatched, so its usage is unknown and may still count toward your limit. Nothing from it was accepted.</p>
   :<p>Nothing from it was accepted.</p>}
  <p>You can add or prepare papers below and run again when ready.</p>
 </aside>}
 {study.followUpOpen&&<aside className="retryNotice followUpNotice" role="status">
  <strong>Follow-up challenge open.</strong>
  <p>Add papers, prepare them, then run Order 2 again. The frozen finding and earlier revisions stay on record.</p>
  <button className="secondary" disabled={busy} onClick={()=>perform(closeFollowUp)}>Close follow-up</button>
 </aside>}
 {refinementResult?.proposal&&<aside className="questionProposal" aria-labelledby="question-proposal-title">
  <small>SAVANT QUESTION PROPOSAL · TITLES AND ABSTRACTS ONLY</small>
  <h2 id="question-proposal-title">A more focused question</h2>
  <p className="proposalQuestion">{refinementResult.question}</p>
  <dl><dt>Scope</dt><dd>{refinementResult.scope}</dd><dt>Task or population</dt><dd>{refinementResult.task}</dd><dt>Comparison</dt><dd>{refinementResult.comparison}</dd><dt>Outcome</dt><dd>{refinementResult.outcome}</dd>
   {refinementResult.matchingConditions?.length>0&&<><dt>Conditions to check in full text</dt><dd>{refinementResult.matchingConditions.join(' · ')}</dd></>}
   <dt>Metadata coverage</dt><dd>{({PROMISING:'Promising topic coverage',LIMITED:'Limited topic coverage',UNCLEAR:'Coverage unclear'} as Record<string,string>)[refinementResult.coverage]??'Coverage unclear'} — this is not evidence that the papers answer the question.</dd>
  </dl>
  {refinementResult.coverageNotes?.length>0&&<ul>{refinementResult.coverageNotes.map((note:string,i:number)=><li key={i}>{note}</li>)}</ul>}
  {refinementResult.relevantPaperIds?.length>0&&<p>Relevant titles: {refinementResult.relevantPaperIds.map((id:string)=>study.options.find(p=>p.id===id)?.title??id).join('; ')}</p>}
  <p className="questionCurrent"><strong>Current question:</strong> {study.question}</p>
  {!proposalMatchesSelection&&<p role="status">Your selected papers have changed since this proposal. Refine the question again for the current selection before using it.</p>}
  {study.questionHistory&&study.questionHistory.length>0&&<details className="questionVersions"><summary>Question history</summary><ol>{study.questionHistory.map((version,index)=><li key={index}><span>{version.source==='ORIGINAL'?'Original question':version.source==='SAVANT'?'Accepted Savant proposal':'Researcher edit'}</span><p>{version.question}</p></li>)}</ol></details>}
  <button disabled={locked||!questionCanChange||!proposalMatchesSelection} onClick={()=>saveQuestion(refinementResult.question,latestRefinement?.id)}>Use Savant’s question</button>
  <details><summary>Edit before using</summary><form onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);saveQuestion(String(data.get('question')).trim(),latestRefinement?.id)}}>
   <label>Revised research question<textarea name="question" rows={3} defaultValue={refinementResult.question} required maxLength={2000}/></label><button disabled={locked||!questionCanChange||!proposalMatchesSelection}>Save and use edited question</button>
  </form></details>
 </aside>}
 {discovery&&<Findings findings={discovery.findings} papers={study.papers} evidence={discovery.evidence} onChallenge={chooseFinding} locked={locked||study.choiceLocked}/>}
 {discovery?.findings?.length>0&&!discovery.findings.some((f:Finding)=>f.challengeable)&&!study.chosenHypothesisId&&<aside className="challengeUnavailable" role="status">
  <strong>There is no finding ready for an Order 2 challenge.</strong>
  <p>These proposals did not pass source verification and comparison checks. No challenge request was started. Try a narrower question in a new study or revise the paper set.</p>
  <a href="#/workspace/new">Start a new study →</a>
 </aside>}
 {discovery&&!discovery.findings.length&&<p className="preparationNote" role="status">Order 1 proposed no findings for this question. <a href="#/workspace/new">Start a new study</a> with a narrower question or a different corpus.</p>}
 {study.blocked&&study.retryKind!=='SCHEMA_VALIDATION'&&<p role="alert">A model request ended without a usable result. Review the timeline before considering another run.</p>}
 {['TRANSPORT_UNKNOWN','CHALLENGE_SETUP'].includes(study.retryKind??'')&&study.order===2&&<aside className="retryNotice outputLimitNotice" role="status">
  <strong>{study.retryKind==='CHALLENGE_SETUP'?'Order 2 stopped before the Savant request started.':'Order 2 did not finish, and provider usage is unknown.'}</strong>
  <p>Your Order 1 finding and prepared external papers are saved. Retrying sends the same Order 2 evidence request; it does not repeat Order 1.</p>
  {study.retryKind==='TRANSPORT_UNKNOWN'&&<p>The first request may have reached SubQ, so a retry may incur a second charge. No automatic retry was sent.</p>}
  {!library.live&&<p className="retryPrerequisite">Savant access is off. Open <b>Settings</b> and add your SubQ API key to retry.</p>}
  {library.live&&!same&&prepared?.ready&&<div className="retryPrerequisite"><p>Restore the prepared external paper set before retrying.</p><button className="secondary" disabled={locked} onClick={()=>select(prepared.documents.map(document=>document.id))}>Restore prepared papers</button></div>}
  {library.live&&same&&estimate>3800000&&<p className="retryPrerequisite">This request estimate exceeds the 3.8M input-token limit.</p>}
  <button disabled={locked||!library.live||!same||estimate>3800000} onClick={()=>launch('challenge')}>Retry Order 2 with the same evidence</button>
 </aside>}
 {study.retryKind==='OUTPUT_LIMIT'&&study.retryInfo&&<aside className="retryNotice outputLimitNotice" role="status">
  <strong>{study.retryInfo.incompleteReasonInferred?'The saved receipt suggests Savant by SubQ reached':'Savant by SubQ reached'} the {study.retryInfo.previousOutputLimit.toLocaleString()}-token response limit.</strong>
  <p>It used {study.retryInfo.inputTokens.toLocaleString()} input tokens and {study.retryInfo.outputTokens.toLocaleString()} output tokens, but did not return a complete result. No findings were accepted. Your prepared {prepared?.documents.length??0}-paper set is saved.</p>
  <p>Retrying sends the same full paper set in a new Savant request with a {study.retryInfo.nextOutputLimit.toLocaleString()}-token response allowance. This uses additional API quota.</p>
  {!library.live&&<p className="retryPrerequisite">Savant access is off. Open <b>Settings</b> and add your SubQ API key to enable the retry.</p>}
  {library.live&&!same&&prepared?.ready&&<div className="retryPrerequisite"><p>The saved paper set must be selected exactly before retrying.</p><button className="secondary" disabled={locked} onClick={()=>select(prepared.documents.map(document=>document.id))}>Restore the saved paper set</button></div>}
  {library.live&&same&&estimate>3800000&&<p className="retryPrerequisite">This request estimate exceeds the 3.8M input-token limit. Reduce the prepared set before retrying.</p>}
  <button disabled={locked||!library.live||!same||estimate>3800000} onClick={()=>launch('discover')}>Retry Order 1 with {study.retryInfo.nextOutputLimit.toLocaleString()} output tokens</button>
 </aside>}
 {study.retryKind==='SCHEMA_VALIDATION'&&<aside className="retryNotice outputLimitNotice schemaNotice" role="status">
  <strong>{insufficientEvidence?'Savant completed, but the proposed finding lacked enough cross-paper evidence.':'Savant completed, but its response did not pass SecondOrder’s evidence checks.'}</strong>
  <p>{insufficientEvidence?'The response supplied fewer than two evidence items for a finding. Each accepted finding must cite at least two distinct papers, so no findings were accepted.':'No result was accepted. See the failed validation path and actual usage in Research activity.'}</p>
  {schemaEvent?.usage&&<p>That request used {schemaEvent.usage.inputTokens.toLocaleString()} input and {schemaEvent.usage.outputTokens.toLocaleString()} output tokens. The prepared {prepared?.documents.length??0}-paper set is still saved.</p>}
  {study.retryable?<>
   <p>The updated response format requires a primary and secondary evidence item from different papers. Retrying sends the full paper set again and uses additional API quota.</p>
   {!library.live&&<p className="retryPrerequisite">Savant access is off. Open <b>Settings</b> and add your SubQ API key to enable the retry.</p>}
   {library.live&&!same&&prepared?.ready&&<div className="retryPrerequisite"><p>The saved paper set must be selected exactly before retrying.</p><button className="secondary" disabled={locked} onClick={()=>select(prepared.documents.map(document=>document.id))}>Restore the saved paper set</button></div>}
   {library.live&&same&&estimate>3800000&&<p className="retryPrerequisite">This request estimate exceeds the 3.8M input-token limit. Reduce the prepared set before retrying.</p>}
   <button disabled={locked||!library.live||!same||estimate>3800000} onClick={()=>launch('discover')}>{insufficientEvidence?'Retry with required two-paper evidence':'Retry Order '+study.order+' with Savant'}</button>
  </>:<p>This study has already used its manual schema retry. Start a narrower study to continue without repeating the same full-corpus request.</p>}
 </aside>}
 {!study.closed&&<section className="picker">
 <h2>{study.order===1?'Order 1 · Choose primary papers':'Order 2 · Challenge the finding'}</h2>
 {study.order===2&&<p>External evidence will be checked against the original {study.papers.length} papers.</p>}
 <p>{study.order===1?'Choose 2–100 distinct papers. More papers raise context, not automatically evidence quality.':'Choose 1–45 new papers. Seek supporting and conflicting evidence. Order 1 stays frozen.'}</p>
 <div className="searchRow">
 {library.live&&<button disabled={locked} onClick={()=>launch('suggest')}>{study.options.length?'Find more with Savant':'Find papers with Savant'}</button>}
 <form onSubmit={e=>{e.preventDefault();launch('search')}}>
 <input aria-label="arXiv keywords" placeholder="Search arXiv by keywords" required pattern="[a-zA-Z0-9][a-zA-Z0-9 \-]{1,119}" title="Use English words, digits, spaces or hyphens" maxLength={120} value={terms} onChange={e=>setTerms(e.target.value)}/>
 <button disabled={locked||!terms.trim()}>Search</button></form></div>
 <small>{library.live?'Savant generates search queries from your question. Suggestions and analysis use model tokens.':'Add a Savant API key in Settings to enable suggestions and analysis.'} Search results come from arXiv.</small>
 {active&&['search','suggest'].includes(active.stage)?<p role="status">Searching for new papers… {elapsed}s</p>:unavailable?<p role="alert">arXiv was unavailable. Your papers are saved. Retry a search below without using Savant.</p>:recentSearch?.events.some(e=>e.errorCode==='TRANSPORT')?<p role="alert">Savant could not finish the request. Search arXiv directly using keywords.</p>:recentSearch?.events.at(-1)?.result?.candidates&&<p role="status">Last search added {recentSearch.events.at(-1)?.result.candidates.length} papers.</p>}
 {savedTerms.size>0&&<div className="savedSearch"><strong>Continue on arXiv</strong><small>Choose a previous search to fetch the next page or retry a failed request. No model tokens required.</small>
 {Array.from(savedTerms).map(q=><button key={q} disabled={locked} onClick={()=>launch('search',q)}>{q} →</button>)}</div>}
 {study.order===2&&study.options.length>0&&<div className="triageBar">
  <button disabled={locked||!library.live||!selection.length} onClick={()=>launch('triage')}>Ask Savant to triage {selection.length===1?'1 selected paper':selection.length+' selected papers'}</button>
  <select aria-label="Filter by Savant triage" value={triageFilter} onChange={event=>filterTriage(event.target.value)}>
   <option value="">All Savant verdicts</option>
   <option value="DIRECT_TEST">Direct test</option>
   <option value="RELATED_CONTEXT">Related context</option>
   <option value="REVIEW_OR_THEORY">Review or theory</option>
   <option value="DUPLICATE_OR_SAME_WORK">Duplicate or same work</option>
   <option value="IRRELEVANT">Irrelevant</option>
  </select>
  {hasTriage&&<button disabled={locked} onClick={applyShortlist}>Apply suggested shortlist</button>}
  <small>Savant reads titles and abstracts only. It proposes; you still choose which papers enter Order 2.{study.triageSummary?' '+study.triageSummary:''}</small>
 </div>}
 {study.options.length>0&&<>
 <div className="selectionBar"><strong>{selection.length} / {study.limit} selected · {study.options.length} found</strong>
 <button disabled={locked} onClick={()=>select([...new Set([...selection,...selectableOptions.map(c=>c.id)])].slice(0,study.limit))}>{selectableOptions.length>study.limit?'Fill to limit':'Select all eligible'}</button>
 <button disabled={locked} onClick={()=>{select(study.prepared?.documents.map(d=>d.id)??[]);filterSelected(false)}}>{prepared?.ready?'Deselect added':'Deselect all'}</button>
 <button aria-pressed={onlySelected} onClick={()=>filterSelected(!onlySelected)}>{onlySelected?'Show all papers':'Show selected'}</button></div>
 <div className="refineQuestionAction"><button className="secondary" disabled={locked||!library.live||!questionCanChange||selection.length<2} onClick={()=>launch('refine')}>Refine question with Savant</button><small>Savant reviews selected titles and abstracts only. You choose whether to use its suggestion; the request uses API quota.</small></div>
 {preparedRejections.length>0&&<p className="preparationNote" role="status">Latest preparation: {prepared?.documents.length??0} of {lastPreparation?.selection?.length??prepared?.documents.length??0} selected papers were ready; {preparedRejections.length} were excluded. Open Paper preparation in Research activity for the reasons. Fill to limit skips papers already excluded in that preparation.</p>}
 <div className="papers">{study.options.filter(c=>!onlySelected||selection.includes(c.id)).filter(c=>!triageFilter||c.triage?.verdict===triageFilter).map(c=>{
  const item=prepared?.documents.find(d=>d.id===c.id)
  return <div key={c.id} className={selection.includes(c.id)?'chosen':''}>
  <label><input type="checkbox" checked={selection.includes(c.id)} disabled={locked||preparedIds.has(c.id)||(!selection.includes(c.id)&&selection.length>=study.limit)} onChange={e=>select(e.target.checked?[...selection,c.id]:selection.filter(k=>k!==c.id))}/>{c.title}</label>
  <small>{c.intent}{c.searchMode==='OR'?' · broader search match':''} · {c.authors?.slice(0,3).join(', ')} {c.authors&&c.authors.length>3?'et al.':''}</small>
  <a href={'https://arxiv.org/abs/'+c.id} target="_blank" rel="noreferrer">{c.id} ↗</a>
  {c.triage&&<div className={'triageBadge '+c.triage.verdict.toLowerCase()}>
   <b>{triageLabel(c.triage.verdict)}</b>
   <span>{c.triage.reason}</span>
   <small>{plain(c.triage.comparability)} comparability · {plain(c.triage.lineage)} lineage · suggested {c.triage.role.toLowerCase()}</small>
  </div>}
  {item&&<span>{item.pages} pages · ~{item.tokens.toLocaleString()} tokens</span>}
  {preparedRejections.includes(c.id)&&<span>Excluded in latest preparation · select to retry</span>}
  {c.abstract&&<details><summary>Abstract</summary><p>{c.abstract}</p></details>}
  </div>
 })}</div>
 <div className="contextBox">
 {same?<><strong>Order {study.order} · ~{estimate.toLocaleString()} input tokens</strong>
 <progress aria-label="Estimated context usage" value={Math.min(estimate,4000000)} max={4000000}/>
 <small>{(estimate/40000).toFixed(1)}% of 4M · 96,000 tokens reserved for output. {study.order===2?'Includes both sets of papers and the frozen findings.':''} The estimate uses serialized request size. Actual usage appears in the timeline.{lastStageRun&&<> Last {lastStageRun.stage==='discover'?'Order 1':'Order 2'} took {duration(lastStageRun,elapsed)}.</>} Dollar cost depends on your SubQ plan; only tokens are measured here.</small>
 {estimate>3800000&&<p role="alert">Reduce the selection to stay below the 3.8M estimated input limit.</p>}
  {!['OUTPUT_LIMIT','SCHEMA_VALIDATION','TRANSPORT_UNKNOWN','CHALLENGE_SETUP'].includes(study.retryKind??'')&&<button disabled={locked||!library.live||estimate>3800000} onClick={()=>launch(study.order===1?'discover':'challenge')}>{study.retryable?'Retry':'Run'} Order {study.order} with Savant</button>}
 {prepared?.ready&&<button disabled={locked} onClick={()=>launch('prepare',terms.trim(),'recheck')}>Recheck all {prepared.documents.length} papers</button>}</>:<>
 <p>{prepared?.ready?'Your ready papers stay in the set. Select additions to prepare only those papers, or recheck the full set.':'Prepare selected full texts to check licenses, extract pages and estimate input tokens. Figures may be omitted.'}</p>
 {prepared?.ready&&prepared.manifest?<><button disabled={locked||newSelectionCount===0} onClick={()=>launch('prepare',terms.trim(),'append')}>Add {newSelectionCount} selected {newSelectionCount===1?'paper':'papers'}</button><button disabled={locked||selection.length===0} onClick={()=>launch('prepare',terms.trim(),'recheck')}>Recheck all {selection.length} papers</button></>:<button disabled={locked||selection.length<(study.order===1?2:1)} onClick={()=>launch('prepare')}>Prepare {selection.length} {selection.length===1?'paper':'papers'}</button>}</>}
 {prepared?.rejected?.length?<p>{prepared.rejected.length} excluded during preparation. Review the selection before continuing.</p>:null}
 </div></>}
 </section>}
 {activity}
 </>}
 </div>}</div>
}

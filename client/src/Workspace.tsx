import React,{useEffect,useState} from 'react'
import {streamedSearchAngles,type SearchIntent} from './streaming.ts'

type Entry={queries?:{query:string}[];seq:number;kind:string;message:string;at:string;delta?:string;usage?:{inputTokens:number;outputTokens:number};errorCode?:string;validationIssues?:{path:string;code:string}[];result?:any}
type Run={id:string;order?:number;stage:string;created:string;selection?:string[];events:Entry[]}
type Paper={id:string;title:string;abstract?:string;authors?:string[];intent?:string;searchMode?:'AND'|'OR'}
type Prepared={documents:{id:string;tokens:number;pages:number}[];estimatedInputTokens?:number;ready:boolean;rejected:string[]}
type Study={id:string;title:string;question:string;papers:string[];status:string;finished?:boolean;runs:Run[];options:Paper[];order:number;limit:number;closed:boolean;blocked:boolean;retryable:boolean;prepared?:Prepared}
const terminal=['FAILED','COMPLETED','CANCELLED','INTERRUPTED']

const stageTitle=(stage:string)=>({suggest:'Search planning',search:'arXiv search',prepare:'Paper preparation',discover:'Order 1 · corpus review',challenge:'Order 2 · evidence review'}[stage]??stage)
const stageOpening=(stage:string)=>({
 suggest:'I’ll shape a few distinct search angles from your question, then check them against arXiv.',
 search:'I’m checking arXiv for papers that match the search terms you provided.',
 prepare:'I’m checking the selected papers, their reuse licenses and full-text extraction.',
 discover:'I’m reading the selected papers together to identify evidence relevant to your question.',
 challenge:'I’m checking the frozen finding against the selected external papers.'
}[stage]??'I’m working through this research step.')
const intentLabel=(intent:SearchIntent)=>({PRIMARY:'Research question',SUPPORT:'Look for supporting evidence',DISCONFIRM:'Look for conflicting evidence'}[intent])
function eventNarrative(run:Run,event:Entry):string|null{
 if(event.delta)return null
 if(event.kind==='STAGE'&&event.message.startsWith('Starting '))return null
 if(event.kind==='PROVIDER_REQUEST_STARTED'){
  if(run.stage==='suggest')return 'I’m asking Savant to propose distinct search terms and explain what each could uncover.'
  if(run.stage==='discover')return 'Savant is reviewing the complete selected corpus.'
  if(run.stage==='challenge')return 'Savant is reassessing the frozen finding against the selected evidence.'
  return 'Savant is working on this step.'
 }
 if(event.kind==='WAITING'&&event.message.includes('arXiv request failed'))return 'One arXiv request failed, so I’m retrying it once.'
 if(event.kind==='STAGE'&&event.message.includes('widening it to include related wording'))return 'That search was narrow, so I’m widening it to catch papers that use related wording.'
 if(event.kind==='STAGE'&&event.message.startsWith('Widening arXiv search'))return 'I’m checking a broader version of this search.'
 if(event.kind==='VALIDATION'){
  if(run.stage==='suggest')return 'Checking the proposed search plan before it is used.'
  if(run.stage==='prepare')return 'The extracted full text is ready for an input estimate.'
  return 'Checking the result against the source and response requirements.'
 }
 if(event.kind==='STAGE'&&/^\d+ new papers found$/.test(event.message))return `I found ${event.message.match(/^\d+/)?.[0]} new papers. They’re ready for you to review.`
 if(event.kind==='USAGE'){
  if(event.errorCode)return `The model request ended with ${event.errorCode.toLowerCase().replaceAll('_',' ')}.`
  return event.usage?`Savant returned its response. Actual usage: ${event.usage.inputTokens.toLocaleString()} input and ${event.usage.outputTokens.toLocaleString()} output tokens.`:'Savant returned its response. Usage was not reported.'
 }
 if(event.kind==='COMPLETED'){
  const count=event.result?.candidates?.length
  if(run.stage==='suggest')return `The search is complete. ${typeof count==='number'?`${count} new papers are ready for review.`:'The proposed searches are ready for review.'}`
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
 const usage=runs.at(-1)?.events.find(e=>e.kind==='USAGE')?.usage
 return usage?usage.inputTokens.toLocaleString()+' input tokens':''
}
async function request(path:string,method='GET',body?:unknown){
  const response=await fetch('/api/'+path,{method,cache:'no-store',headers:{'X-SecondOrder':'workspace','Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:body?JSON.stringify(body):undefined})
  const data=await response.json()
  if(!response.ok)throw Error(data.error||'Request failed')
  return data
 }
import {reviewReasons} from '../../shared/src/review.ts'
type Finding={id:string;title:string;claim:string;selected:boolean}
type Citation={id:string;statement:string;paper:string;page:number;quote:string;integrity:string}
function EvidenceList({items,label}:{items:Citation[];label:string}){
 if(!items.length)return null
 return <details className="findingSources">
  <summary>{label} ({items.length})</summary>
  {items.map((item,i)=><details key={i}>
   <summary>{item.statement}</summary>
   <blockquote>“{item.quote}”</blockquote>
   {/^arxiv:\d{4}\.\d{4,5}v\d+$/.test(item.paper)&&<a href={'https://arxiv.org/pdf/'+item.paper.slice(6)+'#page='+item.page} target="_blank" rel="noreferrer">{item.paper} · p. {item.page} ↗</a>}
   <small>{item.id} · Quote match · {item.integrity}</small>
  </details>)}
 </details>
}

function Findings({findings,evidence,papers}:{findings:Finding[];evidence:Citation[];papers:string[]}){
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
    <article key={f.id} className={f.selected?'chosenFinding':''}>
     <small>{f.selected?'Selected for challenge':'Model proposal'}</small>
     <h3>{f.title}</h3>
     <p>{f.claim}</p>
     <EvidenceList items={groups.get(f.id)!} label="View evidence"/>
    </article>)}
  </div>
  <EvidenceList items={other} label="Other evidence"/>
 </section>
}

export function Workspace({initial}:{initial?:string}){
 const [library,setLibrary]=useState<{live:boolean;sessionCap?:number;studies:Study[]}>()
 const [study,setStudy]=useState<Study>(),[error,warn]=useState(''),[busy,setBusy]=useState(false)
 const [creating,create]=useState(false),[selection,select]=useState<string[]>([])
 const [terms,setTerms]=useState(''),[onlySelected,filterSelected]=useState(false)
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
  setLibrary(data);setStudy(current);create(false);filterSelected(false);select(current?preparedSelection(current):[]);setTerms("")
 }
 const last=study?.runs.at(-1)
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
 const discovery=results.find(r=>r.findings),final=results.at(-1)
 const rev=final?.revision
 const warnings=rev?[...new Set([...rev.validationReasons,...reviewReasons(rev,final.comparison?.status)])]:[]
 const prepared=study?.prepared
 const same=!!prepared?.ready&&selection.length===prepared.documents.length&&prepared.documents.every(d=>selection.includes(d.id))
 const estimate=prepared?.estimatedInputTokens??0
 const lastPreparation=[...(study?.runs??[])].reverse().find(r=>r.stage==='prepare')
 const preparedRejections=prepared?.rejected??[]
 const selectableOptions=study?.options.filter(c=>!prepared?.rejected?.includes(c.id))??[]
 const locked=busy||!!active
 const searchRuns=study?.runs.filter(r=>r.order===study.order&&['suggest','search'].includes(r.stage))??[]
 const savedTerms=new Set<string>()
 for(const run of searchRuns.slice().reverse())for(const event of run.events){
  for(const q of event.result?.queries??event.queries??[])savedTerms.add(q.query)
 }
 const recentSearch=searchRuns.at(-1)
 const unavailable=recentSearch?.events.some(e=>e.kind==='SEARCH_FAILED'||e.message?.includes('arXiv unavailable'))&&!recentSearch.events.at(-1)?.result?.candidates?.length
 function launch(stage:string,keywords=terms.trim()){
  if(!study)return
  void perform(async()=>{
   const {jobId}=await request('jobs','POST',{studyId:study.id,stage,selection:stage==='prepare'?selection:['discover','challenge'].includes(stage)?prepared?.documents.map(d=>d.id):[],...(stage==='search'?{terms:keywords}:{})})
   const current=await request('workspace/'+study.id)
   setStudy(current)
   if(stage==='search'||stage==='suggest')filterSelected(false)
   if(!pending(current.runs.at(-1))&&current.runs.at(-1)?.id===jobId&&(stage==='prepare'||current.order!==study.order))select(preparedSelection(current))
  })
 }
 const activity=study&&<>
 {study.runs.length>0&&<h2>Research activity</h2>}
 {['suggest','prepare','discover','challenge'].map(stage=>{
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
  return <details className="attempt" key={run.id} open={run.id===latest.id}>
   <summary>Order {run.order??1} · {stageTitle(run.stage)} · {statusOf(run)} · {duration(run,elapsed)} <time>{new Date(run.created).toLocaleString()}</time></summary>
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
    {run.events.filter(e=>!e.delta).map(e=><p key={e.seq}><time>{new Date(e.at).toLocaleTimeString()}</time> {e.kind} · {e.message} {e.errorCode} {e.validationIssues?.map(i=>i.path+' ('+i.code+')').join(', ')} {e.usage&&(' · '+e.usage.inputTokens.toLocaleString()+' input / '+e.usage.outputTokens.toLocaleString()+' output tokens')}</p>)}
   </details>
  </details>
   })}
  </details>
 })}
 <button className="remove" disabled={busy||!!active} onClick={()=>{if(confirm('Permanently delete this study, its PDFs, runs and event history? Usage reservations will remain.'))void perform(async()=>{await request('workspace/'+study.id,'DELETE');location.hash='/workspace';await refresh()})}}>Delete study</button>
 </>
 return <div className="shell operator">
 <header className="topbar"><a className="brand" href="#/"><b>S</b> SecondOrder</a><nav><a href="#/">Study library</a>{library&&<button onClick={()=>initial?location.hash='/workspace':perform(()=>refresh())}>My studies</button>}</nav>
 </header>
 <div className="study workView">
 <div className="eyebrow">PRIVATE WORKSPACE · {library?.live?'SAVANT ENABLED':'KEYWORD SEARCH AVAILABLE'}</div>
 {error&&<p role="alert">{error}</p>}
 {library&&(!study||!study.closed)&&(!library.live||library.sessionCap)&&<details className="savantSettings">
  <summary>{library.sessionCap?'Savant key active · '+library.sessionCap.toLocaleString()+' input tokens/day':'Use your own Savant API key'}</summary>
  {library.sessionCap?<><p>Available to all tabs on this local server until removed or the server stops. Removing the key leaves running jobs active.</p>
   <button disabled={busy} onClick={()=>perform(async()=>setLibrary({...library,...await request('savant','DELETE')}))}>Remove key</button></>:
   <form onSubmit={event=>{
    event.preventDefault()
    const form=event.currentTarget
    const fields=new FormData(form)
    form.reset()
    void perform(async()=>setLibrary({...library,...await request('savant','POST',{key:fields.get('key'),cap:Number(fields.get('cap'))})}))
   }}>
    <label>SubQ API key<input type="password" name="key" required maxLength={2048} autoComplete="off" spellCheck={false}/></label>
    <label>Daily input token limit<input type="number" name="cap" min="1" required defaultValue={5000000}/></label>
    <p>The key stays in memory on this local server until removed or the server stops. All local tabs share it. Savant requests may incur charges. The limit counts estimated input across studies per UTC day and excludes output.</p>
    <button disabled={busy}>Enable Savant</button>
   </form>}
 </details>}
 {!library?<p>{error?<button onClick={()=>perform(()=>refresh())}>Retry</button>:'Opening your workspace…'}</p>:creating?<form onSubmit={e=>{
  e.preventDefault()
  const data=new FormData(e.currentTarget)
  void perform(async()=>{const {id}=await request('workspace','POST',{title:data.get('title'),question:data.get('question')})
   location.hash="/workspace/"+id})
 }}>
 <h1>New study</h1><label>Study title<input name="title" placeholder="How much of an AI model's context window can it actually use?" required maxLength={180}/></label>
 <label>Research question<textarea name="question" rows={6} placeholder="Across published evaluations of long-context language models, how does effective context utilization change with document length, evidence position, information density and reasoning complexity? Do claimed context windows translate into reliable performance on tasks requiring evidence distributed across multiple documents?" required maxLength={2000}/></label>
 <p>Next, find papers from your question and choose which ones to include.</p>
  <button disabled={busy}>Choose papers →</button> <button type="button" onClick={()=>create(false)}>Cancel</button>
 </form>:!study?<><div className="workTitle"><h1>My studies</h1><button onClick={()=>create(true)}>+ New study</button></div>
 {!library.studies.length&&<p>Your private studies will appear here.</p>}
 <div className="workList">{library.studies.map(s=><a key={s.id} href={'#/workspace/'+s.id}>
 <small>{s.finished?'REPORT READY':s.status==='COMPLETED'?'IN PROGRESS':s.status}　 /　 {s.papers.length} primary papers</small>
 <h2>{s.title}</h2><p>{s.question}</p><strong>{s.finished?'Open report':'Continue study'}　→</strong></a>)}</div></>:<>
 <h1>{study.title}</h1><p>{study.question}</p>
 {!rev&&<div className="steps">{["Choose papers","Prepare texts","Review findings","Challenge"].map((label,i)=><span key={label} aria-current={i===(study.order===2?3:same?2:selection.length>=2?1:0)?"step":undefined}>{i+1}　{label}</span>)}</div>}
 {active&&<div className="activeJob" role="status" aria-live="polite" aria-atomic="true">
  <span className="liveDot" aria-hidden="true"/>
  <div className="activeJobCopy">
   <small>{stageTitle(active.stage)} · {connection||'In progress'} <span aria-hidden="true">· {duration(active,elapsed)}</span></small>
   <strong title={liveStatus(active)}>{liveStatus(active)}</strong>
  </div>
  <button disabled={busy} onClick={()=>perform(async()=>{await request('jobs/'+active.id+'/cancel','POST')})}>Cancel</button>
 </div>}
 {discovery&&<Findings findings={discovery.findings} papers={study.papers} evidence={discovery.evidence}/>}
 {rev&&<article><small>ORDER 2 · HUMAN REVIEW PENDING</small><h2>{warnings.length?'INCONCLUSIVE':rev.status}</h2>
 <p>Savant proposed {rev.proposedStatus}. {rev.changedBecause}</p><p>{warnings.join(' ')}</p>
 <p>{rev.residualUncertainty}</p>
 {rev.nextTest&&<p><strong>Next test</strong>　{rev.nextTest.setup}</p>}

 <a download="review.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify({question:study.question,assessment:warnings.length?'INCONCLUSIVE':rev.status,warnings,...final},null,2))}>Download review ↓</a></article>}
 {rev&&<EvidenceList items={final.evidence.filter((item:Citation)=>!discovery.evidence.some((prior:Citation)=>prior.id===item.id))} label="Order 2 evidence"/>}
 {study.blocked&&<p role="alert">A model request ended without a usable result. Review the timeline before considering another run.</p>}
 {study.retryable&&<p className="retryNotice" role="status">Savant returned a response, but schema validation rejected it. The failed call and its actual usage remain in the timeline. Retrying sends a new Savant request and may use more tokens.</p>}
 {!study.closed&&<section className="picker">
 <h2>{study.order===1?'Order 1 · Choose primary papers':'Order 2 · Challenge the finding'}</h2>
 {study.order===2&&<p>External evidence will be checked against the original {study.papers.length} papers.</p>}
 <p>{study.order===1?'Choose 2–50 distinct papers. Aim for 20–40 when relevant.':'Choose 1–20 new papers. Seek supporting and conflicting evidence. Order 1 stays frozen.'}</p>
 <div className="searchRow">
 {library.live&&<button disabled={locked} onClick={()=>launch('suggest')}>{study.options.length?'Find more with Savant':'Find papers with Savant'}</button>}
 <form onSubmit={e=>{e.preventDefault();launch('search')}}>
 <input aria-label="arXiv keywords" placeholder="Search arXiv by keywords" required pattern="[a-zA-Z0-9][a-zA-Z0-9 \-]{1,119}" title="Use English words, digits, spaces or hyphens" maxLength={120} value={terms} onChange={e=>setTerms(e.target.value)}/>
 <button disabled={locked||!terms.trim()}>Search</button></form></div>
 <small>{library.live?'Savant generates search queries from your question. Suggestions and analysis use model tokens.':'Use your own Savant API key above to enable suggestions and analysis.'} Search results come from arXiv.</small>
 {active&&['search','suggest'].includes(active.stage)?<p role="status">Searching for new papers… {elapsed}s</p>:unavailable?<p role="alert">arXiv was unavailable. Your papers are saved. Retry a search below without using Savant.</p>:recentSearch?.events.some(e=>e.errorCode==='TRANSPORT')?<p role="alert">Savant could not finish the request. Search arXiv directly using keywords.</p>:recentSearch?.events.at(-1)?.result?.candidates&&<p role="status">Last search added {recentSearch.events.at(-1)?.result.candidates.length} papers.</p>}
 {savedTerms.size>0&&<div className="savedSearch"><strong>Continue on arXiv</strong><small>Choose a previous search to fetch the next page or retry a failed request. No model tokens required.</small>
 {Array.from(savedTerms).map(q=><button key={q} disabled={locked} onClick={()=>launch('search',q)}>{q} →</button>)}</div>}
 {study.options.length>0&&<>
 <div className="selectionBar"><strong>{selection.length} / {study.limit} selected · {study.options.length} found</strong>
 <button disabled={locked} onClick={()=>select([...new Set([...selection,...selectableOptions.map(c=>c.id)])].slice(0,study.limit))}>{selectableOptions.length>study.limit?'Fill to limit':'Select all eligible'}</button>
 <button disabled={locked} onClick={()=>{select([]);filterSelected(false)}}>Deselect all</button>
 <button aria-pressed={onlySelected} onClick={()=>filterSelected(!onlySelected)}>{onlySelected?'Show all papers':'Show selected'}</button></div>
 {preparedRejections.length>0&&<p className="preparationNote" role="status">Latest preparation: {prepared?.documents.length??0} of {lastPreparation?.selection?.length??prepared?.documents.length??0} selected papers were ready; {preparedRejections.length} were excluded. Open Paper preparation in Research activity for the reasons. Fill to limit skips papers already excluded in that preparation.</p>}
 <div className="papers">{study.options.filter(c=>!onlySelected||selection.includes(c.id)).map(c=>{
  const item=prepared?.documents.find(d=>d.id===c.id)
  return <div key={c.id} className={selection.includes(c.id)?'chosen':''}>
  <label><input type="checkbox" checked={selection.includes(c.id)} disabled={locked||(!selection.includes(c.id)&&selection.length>=study.limit)} onChange={e=>select(e.target.checked?[...selection,c.id]:selection.filter(k=>k!==c.id))}/>{c.title}</label>
  <small>{c.intent}{c.searchMode==='OR'?' · broader search match':''} · {c.authors?.slice(0,3).join(', ')} {c.authors&&c.authors.length>3?'et al.':''}</small>
  <a href={'https://arxiv.org/abs/'+c.id} target="_blank" rel="noreferrer">{c.id} ↗</a>
  {item&&<span>{item.pages} pages · ~{item.tokens.toLocaleString()} tokens</span>}
  {preparedRejections.includes(c.id)&&<span>Excluded in latest preparation · select to retry</span>}
  {c.abstract&&<details><summary>Abstract</summary><p>{c.abstract}</p></details>}
  </div>
 })}</div>
 <div className="contextBox">
 {same?<><strong>Order {study.order} · ~{estimate.toLocaleString()} input tokens</strong>
 <progress aria-label="Estimated context usage" value={Math.min(estimate,4000000)} max={4000000}/>
 <small>{(estimate/40000).toFixed(1)}% of 4M · 32,000 tokens reserved for output. {study.order===2?'Includes both sets of papers and the frozen findings.':''} The estimate uses serialized request size. Actual usage appears in the timeline.</small>
 {estimate>3400000&&<p role="alert">Reduce the selection to stay below the 3.4M estimated input limit.</p>}
 <button disabled={locked||!library.live||estimate>3400000} onClick={()=>launch(study.order===1?'discover':'challenge')}>{study.retryable?'Retry':'Run'} Order {study.order} with Savant</button></>:<>
 <p>Prepare the selected full texts to check licenses, extract pages and estimate input tokens. Figures may be omitted.</p>
 <button disabled={locked||selection.length<(study.order===1?2:1)} onClick={()=>launch('prepare')}>Prepare {selection.length} {selection.length===1?'paper':'papers'}</button></>}
 {prepared?.rejected?.length?<p>{prepared.rejected.length} excluded during preparation. Review the selection before continuing.</p>:null}
 </div></>}
 </section>}
 {activity}
 </>}
 </div></div>
}

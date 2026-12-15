import React,{useState} from 'react'
import data from './context-window.json' with {type:'json'}
import './showcase.css'

const fmt=(n:number)=>n.toLocaleString('en-US')
const primaryCount=data.papers.filter(p=>p.role==='PRIMARY').length
const externalCount=data.papers.length-primaryCount
const tabs=['Conclusion','Evidence','Requests','Sources']
type Evidence=typeof data.evidence[number]

function EvidenceCard({item}:{item:Evidence}){
 return <details className="evidenceItem">
  <summary><span>{item.id}　/　{item.title}</span><b className={'relation '+item.relation.toLowerCase()}>Savant: {item.relation}</b></summary>
  <p>{item.statement}</p>
  <div className="evidenceMeta"><span>{item.integrity==='EXACT'?'Exact':'Normalized'} citation text match · support reviewed separately</span><span>{item.paper} · p. {item.page}</span></div>
  {item.rationale&&<p className="evidenceRationale">Savant’s interpretation · {item.rationale}</p>}
  <a href={'https://arxiv.org/pdf/'+item.paper+'#page='+item.page} target="_blank" rel="noreferrer">Open cited page ↗</a>
 </details>
}

function FindingsEvidence(){
 return <div className="evidenceFindings">{data.findings.map(f=>{
  const evidence=data.evidence.filter(item=>item.stage==='ORDER1'&&item.findingId===f.id)
  return <article key={f.id}><small>{f.id}　/　{f.selected?'SELECTED FOR CHALLENGE':'NOT CHALLENGED'}</small><h2>{f.title}</h2><p>{f.claim}</p>
   {evidence.map(item=><EvidenceCard key={item.id} item={item}/>)}
   {!f.selected&&<div className="auditNote"><b>Relevance check</b><p>{data.audit.secondaryFinding}</p></div>}
  </article>
 })}
 <article><small>ORDER 2　/　EXTERNAL CHALLENGE</small><h2>What the challenge cited</h2><p>{data.audit.finding}</p>
  {data.evidence.filter(item=>item.stage==='ORDER2').map(item=><EvidenceCard key={item.id} item={item}/>)}
  <div className="auditNote"><b>Evidence check</b><p>{data.audit.disposition}</p></div>
 </article></div>
}

function Conclusion(){
 const selected=data.findings.find(f=>f.selected)!
 const unselected=data.findings.find(f=>!f.selected)
 const first=data.evidence.filter(e=>e.findingId===selected.id&&e.id.startsWith('O1-'))
 const external=data.evidence.filter(e=>e.findingId===selected.id&&e.id.startsWith('O2-'))
 return <section>
  <div className="outcome"><small>SECONDORDER REVIEW　 /　 {data.assessment}</small>
   <h2>Some models struggle within their advertised window. Where does the middle penalty peak?</h2>
   <p>{data.summary}</p>
  </div>
  <div className="pair">
   <article><small>01　/　{first.length} CITED OBSERVATIONS</small><h2>What the first review proposed</h2>
    <h3>{selected.title}</h3><p>{selected.claim}</p>
    {unselected&&<p className="secondaryFinding"><b>Also proposed, not challenged</b><br/>{unselected.title}</p>}
    <button onClick={()=>document.querySelector<HTMLButtonElement>('.switch button:nth-child(2)')?.click()}>Inspect the evidence →</button>
   </article>
   <article><small>02　/　{external.length} CITED EXTERNAL OBSERVATIONS</small><h2>What the challenge could test</h2>
    <p>{data.audit.finding}</p>
    <div className="auditNote"><b>Comparison · {data.comparison}</b><p>{data.comparisonExplanation}</p></div>
    <p>{data.reviewReasons[0]}</p>
   </article>
  </div>
  <h2>What would resolve the question?</h2><p>{data.nextTest.setup}</p>
  <details className="limitations"><summary>Study limits and review notes</summary>

   <ul>{data.limitations.map(item=><li key={item}>{item}</li>)}</ul>
   <p>{data.audit.disposition}</p>
  </details>
 </section>
}

function Requests(){
 return <section className="requestView"><h2>Two completed reviews</h2>
  <p>Order 1 read all {primaryCount} primary papers. Order 2 reread them with {externalCount} new papers and the frozen finding. SubQ reported the token counts below for the two completed reviews.</p>
  <div className="requestGrid">{data.calls.map((call,i)=><article key={call.stage}>
   <small>ORDER {i+1}　/　{call.papers} PAPERS IN REQUEST</small>
   <h2>{fmt(call.inputTokens)}</h2><p>measured input tokens</p>
   <dl><div><dt>Model</dt><dd>{call.model}</dd></div><div><dt>Reasoning effort</dt><dd>{call.reasoningEffort}</dd></div><div><dt>Output tokens</dt><dd>{fmt(call.outputTokens)}</dd></div></dl>
  </article>)}</div>
  <p>{data.attemptNote}</p>
  <div className="auditNote"><b>What these counts show</b><p>They record the amount of text sent in each successful request. They do not measure answer accuracy, prove that every token was used equally, or establish a safe context limit.</p></div>
 </section>
}

export function Sources({papers=data.papers}:{papers?:Array<{
 id:string;title:string;pages?:number;role:string;authors?:string[];url:string;license?:string
}>}){
 const [filter,setFilter]=useState('')
 const visible=papers.filter(p=>(p.title+p.id+(p.authors??[]).join(' ')).toLowerCase().includes(filter.toLowerCase()))
 return <section className="sourceView"><h2>Source register</h2><p>{papers.length} versioned papers were included. The full texts are not bundled with this report.</p>
  <input placeholder="Filter by title or arXiv ID" aria-label="Filter sources" value={filter} onChange={e=>setFilter(e.target.value)}/>
  <p>{visible.length} of {papers.length} sources</p>
  {visible.map(p=><article className="source" key={p.id}>
   <small>{p.role} · {p.pages!==undefined&&p.pages+' pages · '}{p.id}</small>
   <a href={p.url} target="_blank" rel="noreferrer">{p.title} ↗</a>
   {p.authors&&<p>{p.authors.join('; ')}</p>}
   {p.license&&<a className="licenseLink" href={p.license} target="_blank" rel="noreferrer">License ↗</a>}
  </article>)}
 </section>
}

export function Showcase(){
 const [tab,show]=useState(0)
 return <main className="study caseView">
  <ReportHeader title={data.title} question={data.question} recorded
   primary={primaryCount} external={externalCount}
   pages={data.pages} tokens={data.calls[0].inputTokens+data.calls[1].inputTokens} tab={tab} show={show} download={data}/>
  {tab===0?<Conclusion/>:tab===1?<section><h2>Trace the findings</h2><p>Statements below paraphrase Savant’s structured observations. A matching citation anchors text to a source page; it does not establish that the paper supports the interpretation.</p><FindingsEvidence/></section>:tab===2?<Requests/>:<Sources/>}
 </main>
}

export function ReportHeader({title,question,primary,external,pages,tokens,tab,show,download,recorded=false}:{
 title:string;question:string;primary:number;external:number;pages?:number;tokens?:number
 tab:number;show:(i:number)=>void;download:unknown;recorded?:boolean
}){
 return <>
  <div className="tools"><small>{recorded?'RECORDED STUDY':'STUDY REPORT'}　/　HUMAN REVIEW PENDING</small>
   <button onClick={()=>window.print()}>Print / PDF</button>
   <a download={recorded?'context-window-study.json':'review.json'} href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(download,null,2))}>Save study data ↓</a>
  </div>
  <h1>{title}</h1>{title!==question&&<p className="researchQuestion">{question}</p>}
  <div className="stats">
   <span>{primary} primary papers</span><span>{external} challenge papers</span>
   {pages!==undefined&&<span>{fmt(pages)} extracted pages</span>}
   {tokens!==undefined&&<span>{fmt(tokens)} input tokens across both reviews</span>}
  </div>
  <div className="switch">{tabs.map((label,i)=><button key={label} aria-pressed={tab===i} onClick={()=>show(i)}>{label}</button>)}</div>
 </>
}

export function Home({local}:{local:boolean}){
 return <main className="home">
  <svg className="paperLines" aria-hidden="true" viewBox="0 0 1440 860" preserveAspectRatio="none" fill="none">
   {Array.from({length:64},(_,i)=>
    <path key={i} vectorEffect="non-scaling-stroke"
     d={`M -20 ${650+i*9} C 440 ${460+i*14} 810 ${1080-i*3} ${1040+i*6} ${385+i*5} S 1500 ${80+i*9} 1720 ${-200+i*10}`}/>
   )}
  </svg>
  <section className="intro">
   <h1>See what research papers reveal together.</h1>
   <p>Analyze entire collections of papers to uncover patterns, compare findings, challenge assumptions, and identify gaps in existing research. Trace each finding back to its source.</p>
   <div className="homeActions">
    {local&&<a href="#/workspace/new">Start a study →</a>}
    <a href="#/context-window">View demo study</a>
   </div>
  </section>
 </main>
}

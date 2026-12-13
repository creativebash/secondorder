import React,{useState} from 'react'
import data from './context-window.json' with {type:'json'}
import './showcase.css'

const fmt=(n:number)=>n.toLocaleString('en-US')
const tabs=['Conclusion','Evidence','Requests','Sources']
type Evidence=typeof data.evidence[number]

export function Feature(){
 const second=data.calls[1]
 return <section className="feature">
  <div><small>RECORDED STUDY　 /　 SUBQ SAVANT</small><h2>{data.title}</h2>
   <p>Follow a 45-paper review through a 19-paper challenge, then inspect why the final assessment remains inconclusive.</p>
   <a className="loadCase" href="#/context-window">Open the recorded study　→</a>
  </div>
  <div className="matrix" aria-label="Study overview">
   <div className="featureMetric"><strong>{fmt(second.inputTokens)}</strong><span>measured input tokens in the challenge request</span></div>
   <div className="featureStats"><span><b>45</b> primary papers</span><span><b>19</b> challenge papers</span><span><b>{fmt(data.pages)}</b> extracted pages</span></div>
  </div>
 </section>
}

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
 <article><small>ORDER 2　/　EXTERNAL CHALLENGE</small><h2>What the challenge cited</h2><p>The two anchored external observations concern position and document separation. They do not directly test the selected context-length claim.</p>
  {data.evidence.filter(item=>item.stage==='ORDER2').map(item=><EvidenceCard key={item.id} item={item}/>)}
  <div className="auditNote"><b>Unanchored counterexample</b><p>{data.audit.finding}</p></div>
 </article></div>
}

function Conclusion(){
 const selected=data.findings.find(f=>f.selected)!
 const unselected=data.findings.find(f=>!f.selected)
 const first=data.evidence.filter(e=>e.findingId===selected.id&&e.id.startsWith('O1-'))
 const external=data.evidence.filter(e=>e.findingId===selected.id&&e.id.startsWith('O2-'))
 return <section>
  <div className="outcome"><small>SECONDORDER REVIEW　 /　 {data.assessment}</small>
   <h2>The papers don’t settle how much context models can use reliably.</h2>
   <p>Order 1 proposed that advertised context length can exceed reliable use. Order 2 found evidence of position and separation effects, but it did not directly test the length claim. Its rationale also invoked a counterexample with no citation anchor in the saved evidence.</p>
  </div>
  <div className="pair">
   <article><small>01　/　{first.length} CITED OBSERVATIONS</small><h2>What the first review proposed</h2>
    <h3>{selected.title}</h3><p>{selected.claim}</p>
    {unselected&&<p className="secondaryFinding"><b>Also proposed, not challenged</b><br/>{unselected.title}</p>}
    <button onClick={()=>document.querySelector<HTMLButtonElement>('.switch button:nth-child(2)')?.click()}>Inspect the evidence →</button>
   </article>
   <article><small>02　/　{external.length} CITED EXTERNAL OBSERVATIONS</small><h2>What the challenge could test</h2>
    <p>The two anchored papers support position sensitivity and the difficulty of separating evidence across documents. They do not provide a matched context-length sweep.</p>
    <div className="auditNote"><b>Source check</b><p>{data.audit.finding}</p></div>
    <p>The model proposed <b>{data.proposedStatus}</b>. The reviewed status remains <b>{data.assessment}</b> because study conditions differ and the rationale reports no direct counterexample.</p>
   </article>
  </div>
  <h2>What would resolve the question?</h2><p>{data.nextTest.setup}</p>
  <details className="limitations"><summary>Study limits and review notes</summary>
   <p>{data.comparisonExplanation}</p>
   <ul>{data.limitations.map(item=><li key={item}>{item}</li>)}</ul>
   <p>{data.audit.disposition}</p>
  </details>
 </section>
}

function Requests(){
 return <section className="requestView"><h2>Two full-corpus requests</h2>
  <p>Order 1 read all 45 selected primary papers. Order 2 reread those papers with 19 new external papers and the frozen finding. Counts below are actual provider usage.</p>
  <div className="requestGrid">{data.calls.map((call,i)=><article key={call.stage}>
   <small>ORDER {i+1}　/　{call.papers} PAPERS IN REQUEST</small>
   <h2>{fmt(call.inputTokens)}</h2><p>measured input tokens</p>
   <dl><div><dt>Model</dt><dd>{call.model}</dd></div><div><dt>Output tokens</dt><dd>{fmt(call.outputTokens)}</dd></div></dl>
  </article>)}</div>
  <div className="auditNote"><b>What these counts show</b><p>They record the amount of text sent in each successful request. They do not measure answer accuracy, prove that every token was used equally, or establish a safe context limit.</p></div>
 </section>
}

function Sources(){
 const [filter,setFilter]=useState('')
 const visible=data.papers.filter(p=>(p.title+p.id+p.authors.join(' ')).toLowerCase().includes(filter.toLowerCase()))
 return <section className="sourceView"><h2>Source register</h2><p>{data.papers.length} versioned papers were included. The full texts are not bundled with this report.</p>
  <input placeholder="Filter by title, author or arXiv ID" aria-label="Filter sources" value={filter} onChange={e=>setFilter(e.target.value)}/>
  <p>{visible.length} of {data.papers.length} sources</p>
  {visible.map(p=><article className="source" key={p.id}>
   <small>{p.role} · {p.pages} pages · {p.id}</small>
   <a href={p.url} target="_blank" rel="noreferrer">{p.title} ↗</a>
   <p>{p.authors.join('; ')}</p>
   <a className="licenseLink" href={p.license} target="_blank" rel="noreferrer">License ↗</a>
  </article>)}
 </section>
}

export function Showcase(){
 const [tab,show]=useState(0)
 return <main className="study caseView">
  <div className="tools"><small>RECORDED STUDY　/　HUMAN REVIEW PENDING</small><button onClick={()=>window.print()}>Print / PDF</button><a download="context-window-study.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(data,null,2))}>Save study data ↓</a></div>
  <h1>{data.title}</h1><p className="researchQuestion">{data.question}</p>
  <div className="stats">{[`${data.papers.filter(p=>p.role==='PRIMARY').length} primary papers`,`${data.papers.filter(p=>p.role==='EXTERNAL').length} challenge papers`,`${fmt(data.pages)} extracted pages`,`${fmt(data.calls[0].inputTokens+data.calls[1].inputTokens)} total input tokens`].map(s=><span key={s}>{s}</span>)}</div>
  <div className="switch">{tabs.map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>show(i)}>{t}</button>)}</div>
  {tab===0?<Conclusion/>:tab===1?<section><h2>Trace the findings</h2><p>Statements below paraphrase Savant’s structured observations. A matching citation anchors text to a source page; it does not establish that the paper supports the interpretation.</p><FindingsEvidence/></section>:tab===2?<Requests/>:<Sources/>}
 </main>
}

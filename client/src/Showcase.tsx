import React,{useEffect,useState} from 'react'
import data from './context-window.json' with {type:'json'}
import split from './split-check.json' with {type:'json'}
import {wordDiff} from '../../shared/src/diff.ts'
import './showcase.css'

const fmt=(n:number)=>n.toLocaleString('en-US')
const label=(value:string)=>value.charAt(0)+value.slice(1).toLowerCase().replaceAll('_',' ')
const findingLabel=(id:string)=>'Hypothesis '+id.replace(/^H-/,'')
const day=(iso:string)=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
const stamp=(iso:string)=>new Date(iso).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
const duration=(from:string,to:string)=>{
 const seconds=Math.max(0,Math.round((Date.parse(to)-Date.parse(from))/1000))
 return seconds>=60?Math.floor(seconds/60)+'m '+(seconds%60)+'s':seconds+'s'
}
const short=(value:string,length=14)=>value.slice(0,length)+'…'
const countBy=(values:string[])=>values.reduce<Record<string,number>>((counts,value)=>(counts[value]=(counts[value]??0)+1,counts),{})

const primaryCount=data.papers.filter(p=>p.role==='PRIMARY').length
const externalCount=data.papers.length-primaryCount
const tabs=['Conclusion','Evidence','Requests','Sources']
type Evidence=typeof data.evidence[number]
type Paper=typeof data.papers[number]
const paperById=new Map<string,Paper>(data.papers.map(paper=>[paper.id,paper]))
const evidenceByFinding=new Map<string,Evidence[]>()
for(const item of data.evidence){
 evidenceByFinding.set(item.findingId,[...(evidenceByFinding.get(item.findingId)??[]),item])
}
const citedPaperCount=new Set(data.evidence.map(item=>item.paper)).size
const integrityCounts=countBy(data.evidence.map(item=>item.integrity))
const relationCounts=countBy(data.evidence.map(item=>item.relation))
const supportCounts=countBy(data.evidence.map(item=>item.semanticSupport))
const lineageCounts=countBy(data.evidence.map(item=>item.lineage.kind))

function dossierMarkdown(){
 const selected=data.findings.find(finding=>finding.id===data.revision.hypothesisId)
 const lines=[
  '# '+data.title,'',
  '> '+data.question,'',
  `**Assessment:** ${label(data.assessment)} · Savant proposed ${label(data.proposedStatus)}`,
  `**Recorded:** ${new Date(data.recordedAt).toISOString()} · **Model:** ${data.model}`,
  `**Corpus:** ${primaryCount} primary + ${externalCount} external papers · ${fmt(data.pages)} pages`,'',
  '## Summary','',data.summary,'',
  '## Findings','',
  ...data.findings.flatMap(finding=>[
   `### ${findingLabel(finding.id)} (${finding.id}) · ${finding.title}`,'',finding.claim,'',
   ...(evidenceByFinding.get(finding.id)??[]).flatMap(item=>[
    `- **${item.id}** · ${item.stage==='ORDER1'?'Order 1':'Order 2'} · Savant: ${item.relation.toLowerCase()} · text match: ${item.integrity.toLowerCase()} · [${item.paper} p. ${item.page}](https://arxiv.org/pdf/${item.paper}#page=${item.page})`,
    `  > “${item.quote}”`,
    `  ${item.statement}`,
    item.rationale?`  _Savant’s interpretation:_ ${item.rationale}`:''
   ].filter(Boolean))
  ]),
  '## Revision','',
  `- Frozen finding: ${selected?.claim??''}`,
  `- Revised claim: ${data.revision.revisedClaim}`,
  `- Revised scope: ${data.revision.revisedScope}`,
  `- Proposed: ${label(data.revision.proposedStatus)} → Published: ${label(data.revision.publishedStatus)}`,
  `- Savant’s explanation: ${data.revision.changedBecause}`,
  `- Remaining uncertainty: ${data.revision.residualUncertainty}`,
  `- What would resolve it: ${data.nextTest.setup}`,'',
  '## Limitations','',...data.limitations.map(item=>'- '+item),'',
  '## Request receipts','',
  ...data.calls.map(call=>`- ${call.stage}: ${call.model} · ${call.papers} papers · ${fmt(call.inputTokens)} input / ${fmt(call.outputTokens)} output tokens · ${call.startedAt} → ${call.endedAt} · reasoning ${call.reasoningEffort}`)
 ]
 return lines.join('\n')
}

function IntegritySummary(){
 const groups=[['Text match',integrityCounts],['Savant relation',relationCounts],['Support depth',supportCounts],['Lineage',lineageCounts]] as const
 return <div className="integritySummary" aria-label="Evidence summary">
  <div className="summaryLead"><strong>{data.evidence.length} observations</strong><span>across {citedPaperCount} of the {data.papers.length} included papers</span></div>
  {groups.map(([title,counts])=><div key={title}><small>{title}</small>{Object.entries(counts).map(([name,count])=><span key={name}>{label(name)} <b>{count}</b></span>)}</div>)}
  <p className="summaryCaveat">Distinct paper IDs are not independent evidence. Same-paper citations are grouped in each source card; lineage is only claimed where the study recorded it.</p>
 </div>
}

function StatusChange(){
 const changed=data.proposedStatus!==data.assessment
 return <div className={changed?'statusChange adjusted':'statusChange'}>
  <div><small>Savant proposed</small><strong>{label(data.proposedStatus)}</strong></div>
  <span aria-hidden="true">→</span>
  <div><small>Published after source and comparability checks</small><strong>{label(data.assessment)}</strong></div>
  {changed&&<p>{data.reviewReasons[0]??'The proposal was adjusted by the post-response checks.'}</p>}
 </div>
}

function Glance(){
 return <div className="glance" aria-label="Study at a glance">
  <span className="glanceVerdict">{label(data.assessment)}</span>
  <span>{data.findings.length} findings</span>
  <span>{data.evidence.length} cited observations</span>
  <span>{primaryCount} + {externalCount} papers</span>
  <span>{fmt(data.pages)} pages</span>
  <span>{data.model}</span>
  <span>Recorded {day(data.recordedAt)}</span>
 </div>
}

function FindingIndex({jump}:{jump:(tab:number,id:string)=>void}){
 return <nav className="findingIndex" aria-label="Findings">
  {data.findings.map(finding=><button key={finding.id} onClick={()=>jump(1,'finding-'+finding.id)}>
   <small>{findingLabel(finding.id)} · {evidenceByFinding.get(finding.id)?.length??0} observations{finding.selected?' · challenged in Order 2':''}{finding.selected&&data.revision?' · '+label(data.revision.publishedStatus):''}</small>
   <span>{finding.title}</span>
  </button>)}
 </nav>
}

function BeliefDiff(){
 const revision=data.revision
 const frozen=data.findings.find(finding=>finding.id===revision.hypothesisId)
 const tokens=wordDiff(frozen?.claim??'',revision.revisedClaim)
 return <details className="beliefDiff">
  <summary><span>How the finding changed</span><b>{label(revision.proposedStatus)} → {label(revision.publishedStatus)}</b></summary>
  <div className="beliefGrid">
   <article><small>ORIGINAL · FROZEN BEFORE SEARCH</small><p>{frozen?.claim}</p></article>
   <article><small>REVISION AFTER ORDER 2</small>
    <p className="diffText">{tokens.map((token,index)=>token.type==='same'?<React.Fragment key={index}>{token.text}</React.Fragment>:token.type==='del'?<del key={index} title="Removed in the revision">{token.text}</del>:<ins key={index} title="Added in the revision">{token.text}</ins>)}</p>
   </article>
  </div>
  <dl className="beliefFacts">
   <div><dt>Scope</dt><dd>{revision.revisedScope}</dd></div>
   <div><dt>Savant’s explanation</dt><dd>{revision.changedBecause}</dd></div>
   {revision.validationReasons.length>0&&<div><dt>Validation notes</dt><dd>{revision.validationReasons.join(' · ')}</dd></div>}
   <div><dt>Remaining uncertainty</dt><dd>{revision.residualUncertainty}</dd></div>
   <div><dt>What would resolve it</dt><dd>{data.nextTest.setup}</dd></div>
  </dl>
 </details>
}

function ComparisonMatrix(){
 const [chosen,setChosen]=useState(data.comparisons.find(c=>c.id==='C2-1')?.id??data.comparisons[0]?.id)
 const comparison=data.comparisons.find(c=>c.id===chosen)??data.comparisons[0]
 if(!comparison)return null
 const observations=comparison.observationIds.map(id=>data.evidence.find(item=>item.id===id)).filter((item):item is Evidence=>!!item)
 const rows=[...new Set(comparison.materialConditionNames)]
 return <details className="comparisonMatrix">
  <summary>Compare conditions · {comparison.id} · {label(comparison.status)}</summary>
  <p>{comparison.explanation}</p>
  {data.comparisons.length>1&&<label className="matrixPicker">Comparison
   <select value={comparison.id} onChange={event=>setChosen(event.target.value)}>
    {data.comparisons.map(item=><option key={item.id} value={item.id}>{item.id} · {item.observationIds.length} observations · {label(item.status)}</option>)}
   </select>
  </label>}
  <div className="matrixScroll">
   <table>
    <caption>Material conditions across {observations.length} cited observations. Missing cells are explicit, not blank confidence.</caption>
    <thead><tr><th scope="col">Condition</th>{observations.map(item=><th key={item.id} scope="col"><a href={item.url} target="_blank" rel="noreferrer">{item.id}<small>{item.paper} · p. {item.page}</small></a></th>)}</tr></thead>
    <tbody>{rows.map(row=><tr key={row}>
     <th scope="row">{row.replaceAll('_',' ')}</th>
     {observations.map(item=>{
      const condition=item.conditions.find(entry=>entry.name===row)
      const missing=!condition||condition.value===null
      return <td key={item.id} className={missing?'missing':''}>
       {missing?<span>missing{condition?.missingReason?' · '+condition.missingReason:''}</span>:<>{String(condition.value)}{condition.unit&&<small> {condition.unit}</small>}</>}
       {condition?.page?<a href={'https://arxiv.org/pdf/'+item.paper+'#page='+condition.page} target="_blank" rel="noreferrer">p. {condition.page} ↗</a>:null}
      </td>
     })}
    </tr>)}</tbody>
   </table>
  </div>
  <p className="matrixLimit">A condition match is not a numeric winner and does not establish that the studies share a model, task or metric. Overall review comparability: {label(data.comparison)}.</p>
 </details>
}

function EvidenceCard({item,jump}:{item:Evidence;jump:(tab:number,id:string)=>void}){
 const siblings=data.evidence.filter(other=>other.paper===item.paper&&other.id!==item.id)
 const paper=paperById.get(item.paper)
 return <details className="evidenceItem" id={'evidence-'+item.id}>
  <summary><span>{item.id}　/　{item.title}</span><b className={'relation '+item.relation.toLowerCase()}>Savant: {item.relation.toLowerCase()}</b></summary>
  <blockquote className="sourceQuote">“{item.quote}”</blockquote>
  <div className="trustLines">
   <span className={'integrity '+item.integrity.toLowerCase()}>Text match: {label(item.integrity)}</span>
   <span>Savant relation: {item.relation.toLowerCase()}</span>
   <span>Support depth: {label(item.semanticSupport)}</span>
   <span>Observation kind: {label(item.kind)}</span>
  </div>
  <p>{item.statement}</p>
  <div className="evidenceMeta">
   <button className="linkButton" onClick={()=>jump(3,'source-'+item.paper)}>{item.paper} · p. {item.page}</button>
   <span>{item.stage==='ORDER1'?'Order 1 · primary corpus':'Order 2 · external evidence'}</span>
   <button className="linkButton" onClick={()=>jump(1,'finding-'+item.findingId)}>Linked finding · {findingLabel(item.findingId)}</button>
  </div>
  {item.contextBefore||item.contextAfter?<details className="context"><summary>Surrounding text</summary>
   <p>{item.contextBefore} <mark>{item.quote}</mark> {item.contextAfter}</p>
   <small>Excerpt from the same block, bounded to 240 characters each side. The quote is marked, not re-typed.</small>
  </details>:null}
  {item.conditions.length>0&&<details className="context"><summary>Reported conditions ({item.conditions.length})</summary>
   <dl className="conditionList">{item.conditions.map((condition,index)=><div key={index}>
    <dt>{condition.name.replaceAll('_',' ')}</dt>
    <dd>{condition.value===null?<i>missing{condition.missingReason?' · '+condition.missingReason:''}</i>:String(condition.value)}{condition.unit?' '+condition.unit:''}{condition.page?' · p. '+condition.page:''}</dd>
   </div>)}</dl>
  </details>}
  <p className="evidenceRationale">Savant’s interpretation · {item.rationale}</p>
  {item.lineage.explanation&&<p className="lineageNote"><b>Lineage · {label(item.lineage.kind)}</b> {item.lineage.explanation}</p>}
  {siblings.length>0&&<details className="alsoCited"><summary>Also cited from this paper ({siblings.length})</summary>
   <ul>{siblings.map(other=><li key={other.id}><button className="linkButton" onClick={()=>jump(1,'evidence-'+other.id)}>{other.id}</button> {other.statement}</li>)}</ul>
  </details>}
  <p className="sourceLine">{paper?.authors?.slice(0,3).join(', ')}{paper&&paper.authors&&paper.authors.length>3?' et al.':''}{paper?.license&&<> · <a href={paper.license} target="_blank" rel="noreferrer">License ↗</a></>}</p>
  <a href={'https://arxiv.org/pdf/'+item.paper+'#page='+item.page} target="_blank" rel="noreferrer">Open cited page ↗</a>
 </details>
}

function EvidenceTrace({finding,jump}:{finding:typeof data.findings[number];jump:(tab:number,id:string)=>void}){
 const primary=(evidenceByFinding.get(finding.id)??[]).filter(item=>item.stage==='ORDER1')
 const external=(evidenceByFinding.get(finding.id)??[]).filter(item=>item.stage==='ORDER2')
 const comparison=data.comparisons.find(item=>item.id==='C2-1')
 const node=(item:Evidence)=><li key={item.id}>
  <span className={'traceEdge '+item.relation.toLowerCase()}>{item.relation.toLowerCase()}</span>
  <button className="linkButton" onClick={()=>jump(1,'evidence-'+item.id)}>{item.id}</button>
  <span>{item.statement}</span>
  <small>{item.paper} · p. {item.page} · text match: {item.integrity.toLowerCase()} · support: {item.semanticSupport.toLowerCase()}</small>
 </li>
 return <details className="evidenceTrace">
  <summary>Trace this finding · {primary.length} primary + {external.length} external observations</summary>
  <div className="trace">
   <div className="traceNode claimNode"><small>FROZEN CLAIM</small><strong>{finding.id} · {finding.title}</strong></div>
   {primary.length>0&&<ul className="traceList">{primary.map(node)}</ul>}
   {comparison&&<div className="traceNode"><small>ORDER 1 COMPARISON</small><strong>{comparison.id} · {label(comparison.status)}</strong><span>{comparison.observationIds.join(' · ')}</span></div>}
   <div className="traceNode revisionNode"><small>REVISION AFTER ORDER 2</small><strong>{label(data.revision.proposedStatus)} → {label(data.revision.publishedStatus)}</strong><span>{findingLabel(data.revision.hypothesisId)} · {external.length} new external observations</span></div>
   {external.length>0&&<ul className="traceList">{external.map(node)}</ul>}
  </div>
  <p className="traceLimit">Edges come from the stored relations and revision. This is not a model-attention map, and papers are not independent evidence merely because they have different IDs.</p>
 </details>
}

function FindingsEvidence({jump}:{jump:(tab:number,id:string)=>void}){
 return <div className="evidenceFindings">{data.findings.map(finding=><article key={finding.id} id={'finding-'+finding.id}>
  <small>{findingLabel(finding.id)}　/　{finding.selected?'SELECTED FOR CHALLENGE':'NOT CHALLENGED'}</small>
  <h2>{finding.title}</h2><p>{finding.claim}</p>
  <p className="findingCount">{evidenceByFinding.get(finding.id)?.length??0} linked observations · {new Set((evidenceByFinding.get(finding.id)??[]).map(item=>item.paper)).size} distinct papers</p>
  {(evidenceByFinding.get(finding.id)??[]).map(item=><EvidenceCard key={item.id} item={item} jump={jump}/>)}
  {finding.selected&&<EvidenceTrace finding={finding} jump={jump}/>}
  {finding.selected&&<ComparisonMatrix/>}
  {!finding.selected&&<div className="auditNote"><b>Relevance check</b><p>{data.audit.secondaryFinding}</p></div>}
 </article>)}
 <article id="finding-external"><small>ORDER 2　/　EXTERNAL CHALLENGE</small><h2>What the challenge cited</h2><p>{data.audit.finding}</p>
  {data.evidence.filter(item=>item.stage==='ORDER2').map(item=><EvidenceCard key={item.id} item={item} jump={jump}/>)}
  <div className="auditNote"><b>Evidence check</b><p>{data.audit.disposition}</p></div>
 </article></div>
}

function Conclusion({jump}:{jump:(tab:number,id:string)=>void}){
 const selected=data.findings.find(finding=>finding.selected)!
 const unselected=data.findings.find(finding=>!finding.selected)
 const first=evidenceByFinding.get(selected.id)?.filter(item=>item.stage==='ORDER1')??[]
 const external=evidenceByFinding.get(selected.id)?.filter(item=>item.stage==='ORDER2')??[]
 const wide=split.results.find(result=>result.budgetTokens===128000)!
 return <section>
  <div className="outcome"><small>SECONDORDER REVIEW　 /　 {data.assessment}</small>
   <h2>Some models struggle within their advertised window. Where does the middle penalty peak?</h2>
   <p>{data.summary}</p>
  </div>
  <StatusChange/>
  <Glance/>
  <FindingIndex jump={jump}/>
  <div className="pair">
   <article><small>01　/　{first.length} CITED OBSERVATIONS</small><h2>What the first review proposed</h2>
    <h3>{selected.title}</h3><p>{selected.claim}</p>
    {unselected&&<p className="secondaryFinding"><b>Also proposed, not challenged</b><br/>{unselected.title}</p>}
    <button onClick={()=>jump(1,'finding-'+selected.id)}>Inspect the evidence →</button>
   </article>
   <article><small>02　/　{external.length} CITED EXTERNAL OBSERVATIONS</small><h2>What the challenge could test</h2>
    <p>{data.audit.finding}</p>
    <div className="auditNote"><b>Comparison · {data.comparison}</b><p>{data.comparisonExplanation}</p></div>
    <p>{data.reviewReasons[0]}</p>
   </article>
  </div>
  <BeliefDiff/>
  <div className="auditNote"><b>Split-input check · 128k retrieval window</b><p>{wide.documentsIncluded} of {wide.documentsTotal} papers and {wide.anchorsRecovered} of {wide.anchorsTotal} cited pages were visible, against all {split.corpus.documents} papers and {split.anchors} cited pages in the full request. This is page coverage, not answer accuracy. See Requests for the method and limits.</p></div>
  <h2>What would resolve the question?</h2><p>{data.nextTest.setup}</p>
  <details className="limitations"><summary>Study limits and review notes</summary>
   <ul>{data.limitations.map(item=><li key={item}>{item}</li>)}</ul>
   <p>{data.audit.disposition}</p>
  </details>
 </section>
}

function SplitCheck(){
 const at=(budget:number)=>split.results.find(result=>result.budgetTokens===budget)!
 const wide=at(128000),narrow=at(32000)
 const missed=wide.perAnchor.filter(anchor=>!anchor.included)
 const questionOnly=split.sensitivity['question only'].find(result=>result.budgetTokens===128000)!
 return <section className="splitCheck">
  <h2>What a split input would have missed</h2>
  <p>Same {split.corpus.documents} papers, same question and frozen finding, but the corpus is cut into chunks and only the highest-ranked BM25 matches fit in a bounded window. This checks whether the cited pages survive that split. It is not a model run.</p>
  <div className="splitGrid">
   <article><small>ONE REQUEST</small><h2>{split.anchors}/{split.anchors}</h2><p>cited pages in the request</p><b>{fmt(data.calls[1].inputTokens)} tokens · all {split.corpus.documents} papers</b></article>
   <article><small>128K RETRIEVAL WINDOW</small><h2>{wide.anchorsRecovered}/{wide.anchorsTotal}</h2><p>cited pages recovered</p><b>{wide.documentsIncluded} of {wide.documentsTotal} papers visible · {(wide.corpusShare*100).toFixed(1)}% of corpus text</b></article>
   <article><small>32K RETRIEVAL WINDOW</small><h2>{narrow.anchorsRecovered}/{narrow.anchorsTotal}</h2><p>cited pages recovered</p><b>{narrow.documentsIncluded} of {narrow.documentsTotal} papers visible · {(narrow.corpusShare*100).toFixed(1)}% of corpus text</b></article>
  </div>
  {missed.length>0&&<p className="splitMiss">Outside the 128k window: {missed.map(anchor=>`${anchor.id} · ${anchor.paper} p.${anchor.page}${anchor.firstRank?` (rank ${anchor.firstRank})`:''}`).join('; ')}.</p>}
  <details className="limitations"><summary>Method and limits</summary>
   <ul>{split.limitations.map(item=><li key={item}>{item}</li>)}
    <li>Query used: the study question plus the frozen finding. Without the finding, the 128k window recovers {questionOnly.anchorsRecovered}/{questionOnly.anchorsTotal}.</li>
   </ul>
  </details>
 </section>
}

function SearchAudit(){
 const audit=data.searchAudit
 const intents=countBy(audit.queries.map(query=>query.intent))
 return <details className="searchAudit">
  <summary>External search audit · {audit.queries.length} unique queries · {intents.SUPPORT??0} support, {intents.DISCONFIRM??0} disconfirm</summary>
  <table>
   <caption>Executed arXiv queries. Candidate counts are after the search returned; this is not a claim of exhaustive search.</caption>
   <thead><tr><th scope="col">Intent</th><th scope="col">Query</th><th scope="col">Why</th><th scope="col">Candidates</th><th scope="col">Last attempt</th></tr></thead>
   <tbody>{audit.queries.map((query,index)=><tr key={index}>
    <td>{query.intent.toLowerCase()}</td><td>{query.query}</td><td>{query.rationale}</td><td>{query.candidates}{query.error?<small> · {query.error}</small>:null}</td><td>{query.attempts>1&&<small>{query.attempts} attempts · </small>}<time dateTime={query.lastAt}>{stamp(query.lastAt)}</time></td>
   </tr>)}</tbody>
  </table>
  <p>Frozen Order 1 snapshot <code>{short(audit.order1Hash)}</code> · external corpus <code>{short(audit.externalCorpus)}</code> frozen {stamp(audit.externalFrozenAt)}. The search is bounded; a null result would be a limitation, not proof that no counterexample exists.</p>
 </details>
}

function Requests(){
 return <section className="requestView"><h2>Two completed reviews</h2>
  <p>Order 1 read all {primaryCount} primary papers. Order 2 reread them with {externalCount} new papers and the frozen finding. Subquadratic reported the token counts below for the two completed reviews.</p>
  <div className="requestGrid">{data.calls.map((call,i)=><article key={call.stage}>
   <small>ORDER {i+1}　/　{call.papers} PAPERS IN REQUEST</small>
   <h2>{fmt(call.inputTokens)}</h2><p>measured input tokens</p>
   <dl><div><dt>Model</dt><dd>{call.model}</dd></div><div><dt>Reasoning effort</dt><dd>{call.reasoningEffort}</dd></div><div><dt>Output tokens</dt><dd>{fmt(call.outputTokens)}</dd></div><div><dt>Duration</dt><dd>{duration(call.startedAt,call.endedAt)}</dd></div></dl>
   <details className="receipt"><summary>Receipt</summary><dl>
    <div><dt>Started</dt><dd>{stamp(call.startedAt)}</dd></div>
    <div><dt>Ended</dt><dd>{stamp(call.endedAt)}</dd></div>
    <div><dt>Request SHA-256</dt><dd><code title={call.requestSha256}>{short(call.requestSha256)}</code></dd></div>
    <div><dt>Prompt SHA-256</dt><dd><code title={call.promptSha256}>{short(call.promptSha256)}</code></dd></div>
    <div><dt>Schema SHA-256</dt><dd><code title={call.schemaSha256}>{short(call.schemaSha256)}</code></dd></div>
   </dl></details>
  </article>)}</div>
  <p>{data.attemptNote}</p>
  <div className="auditNote"><b>What these counts show</b><p>They record the amount of text sent in each successful request. They do not measure answer accuracy, prove that every token was used equally, or establish a safe context limit.</p></div>
  <SearchAudit/>
  <SplitCheck/>
 </section>
}

type SourcePaper={id:string;title:string;pages?:number;role:string;authors?:string[];url:string;license?:string}
type SourceCitation={id:string;paper:string;page:number;statement:string}
export function Sources({papers=data.papers,evidence,jump}:{papers?:SourcePaper[];evidence?:SourceCitation[];jump?:(tab:number,id:string)=>void}){
 const [filter,setFilter]=useState('')
 const shortId=(value:string)=>value.replace(/^arxiv:/,'')
 const visible=papers.filter(paper=>(paper.title+paper.id+(paper.authors??[]).join(' ')).toLowerCase().includes(filter.toLowerCase()))
 return <section className="sourceView"><h2>Source register</h2><p>{papers.length} versioned papers were included. The full texts are not bundled with this report; each card lists what the study cited from that paper.</p>
  <input placeholder="Filter by title, author or arXiv ID" aria-label="Filter sources" value={filter} onChange={event=>setFilter(event.target.value)}/>
  <p>{visible.length} of {papers.length} sources</p>
  {visible.map(paper=>{
   const cited=(evidence??[]).filter(item=>shortId(item.paper)===paper.id)
   return <article className="source" key={paper.id} id={'source-'+paper.id}>
    <small>{paper.role} · {paper.pages!==undefined&&paper.pages+' pages · '}{paper.id}</small>
    <a href={paper.url} target="_blank" rel="noreferrer">{paper.title} ↗</a>
    {paper.authors&&<p>{paper.authors.join('; ')}</p>}
    {paper.license&&<a className="licenseLink" href={paper.license} target="_blank" rel="noreferrer">License ↗</a>}
    {cited.length>0&&<details className="sourceCitations"><summary>{cited.length} cited {cited.length===1?'observation':'observations'}</summary>
     <ul>{cited.map(item=><li key={item.id}>
      {jump?<button className="linkButton" onClick={()=>jump(1,'evidence-'+item.id)}>{item.id}</button>:<b>{item.id}</b>} · p. {item.page} · {item.statement}
     </li>)}</ul>
    </details>}
   </article>
  })}
 </section>
}

export function Showcase(){
 const [tab,show]=useState(0)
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
 const jump=(targetTab:number,id:string)=>{show(targetTab);setFocus(current=>({id,n:(current?.n??0)+1}))}
 return <main className="study caseView">
  <ReportHeader title={data.title} question={data.question} recorded
   primary={primaryCount} external={externalCount}
   pages={data.pages} tokens={data.calls[0].inputTokens+data.calls[1].inputTokens}
   recordedAt={data.recordedAt} model={data.model} tab={tab} show={show}
   download={data} markdown={dossierMarkdown()}/>
  {tab===0?<Conclusion jump={jump}/>:tab===1?<section>
   <h2>Trace the findings</h2><p>Statements below paraphrase Savant’s structured observations. Each card shows the verbatim quote that anchored the observation, the text-match result, and Savant’s separate interpretation. A matching citation anchors text to a source page; it does not establish that the paper supports the interpretation.</p>
   <p className="idLegend">IDs: <b>H</b> hypothesis · <b>O1</b> Order 1 observation · <b>O2</b> Order 2 observation. For example, O1-1-2 is Order 1, hypothesis 1, observation 2.</p>
   <IntegritySummary/>
   <FindingsEvidence jump={jump}/>
  </section>:tab===2?<Requests/>:<Sources evidence={data.evidence} jump={jump}/>}
 </main>
}

export function ReportHeader({title,question,primary,external,pages,tokens,tab,show,download,markdown,recorded=false,recordedAt,model}:{
 title:string;question:string;primary:number;external:number;pages?:number;tokens?:number
 tab:number;show:(i:number)=>void;download:unknown;markdown?:string;recorded?:boolean;recordedAt?:string;model?:string
}){
 return <>
  <div className="tools"><small>{recorded?'RECORDED STUDY':'STUDY REPORT'}　/　HUMAN REVIEW PENDING</small>
   <button onClick={()=>window.print()}>Print / PDF</button>
   <a download={recorded?'context-window-study.json':'review.json'} href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(download,null,2))}>Save study data ↓</a>
   {markdown&&<a download="secondorder-dossier.md" href={'data:text/markdown;charset=utf-8,'+encodeURIComponent(markdown)}>Save dossier (Markdown) ↓</a>}
  </div>
  <h1>{title}</h1>{title!==question&&<p className="researchQuestion">{question}</p>}
  <div className="stats">
   <span>{primary} primary papers</span><span>{external} challenge papers</span>
   {pages!==undefined&&<span>{fmt(pages)} extracted pages</span>}
   {tokens!==undefined&&<span>{fmt(tokens)} input tokens across both reviews</span>}
  </div>
  {(recordedAt||model)&&<p className="reportMeta">{model&&<>Model <b>{model}</b> by </>}<a href="https://subq.ai" target="_blank" rel="noreferrer">Subquadratic ↗</a>{recordedAt&&<> · Recorded <time dateTime={recordedAt}>{day(recordedAt)}</time></>} · Human review pending</p>}
  <div className="switch">{tabs.map((name,index)=><button key={name} aria-pressed={tab===index} onClick={()=>show(index)}>{name}</button>)}</div>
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

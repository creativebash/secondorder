import {Workspace} from './Workspace.tsx'
import React,{useEffect,useState}from'react'
import{createRoot}from'react-dom/client'
import './style.css'
type Study={
 title:string;review:string;papers:number;summary:string;verdict:string
 proposed?:string;reason?:string;next?:string;usage?:string;notes?:string
 checks?:{title:string;document:string;page:number;reason:string;compare:string;comparePage:number;source:string}[]
 comparison?:{title:string;intro:string;arms:string[][];limit:string}
}
import {Feature,Showcase} from './Showcase.tsx'
function App(){
 const [route,setRoute]=useState(location.hash)
 const [local,setLocal]=useState(false)
 const [privateRows,rows]=useState<{id:string,title:string,finished:boolean}[]>([])
 useEffect(()=>{if(local&&!route.startsWith('#/workspace'))fetch('/api/workspace').then(r=>r.json()).then(x=>rows(x.studies.filter((s:any)=>s.finished))).catch(()=>rows([]))},[local,route])


 const [studies,setStudies]=useState<(Study&{id:string})[]>([])
 const [status,setStatus]=useState('loading')
 useEffect(()=>{
  fetch('/api/health').then(r=>r.json()).then(d=>setLocal(!!d.workspace)).catch(()=>{})
  fetch('/api/studies',{cache:'no-store'}).then(async response=>{
   if(!response.ok)throw Error()
   const rows=await response.json()
   if(!Array.isArray(rows))throw Error()
   setStudies(rows)
   setStatus('ready')
  }).catch(()=>setStatus('error'))
 },[])

 const [query,search]=useState('')
 useEffect(()=>{
  const change=()=>{setRoute(location.hash);window.scrollTo(0,0)}
  window.addEventListener('hashchange',change)
  return ()=>window.removeEventListener('hashchange',change)
 },[])
 const id=route ? route.split('/')[1] : 'context-window'
 if(local&&id==='workspace')return <Workspace initial={/^[a-f0-9-]{36}$/.test(route.split('/')[2])?route.split('/')[2]:undefined} key={route}/>
 const study=studies.find(s=>s.id===id)
 const matches=studies.filter(s=>[s.title,s.summary,s.review,s.id,s.verdict].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 return <div className="shell">
 <header className="topbar"><a className="brand" href="#/"><b>S</b> SecondOrder</a>
 <nav><a href="#/">{study||id==='context-window'?'← Study library':'Study library'}</a>
 {local&&<a href="#/workspace">Local workspace →</a>}</nav>
 <span className="recorded">{study?.review||'Recorded studies'}</span></header>
 {id==='context-window'?<Showcase/>:!study?<div className="study library">
 <div className="eyebrow">SECONDORDER / RESEARCH ARCHIVE</div><h1>Study library</h1>
 <Feature/>
 {privateRows.length>0&&<><h2>Completed on this device</h2>{privateRows.map(r=><a className="source" key={r.id} href={'#/workspace/'+r.id}>{r.title} →</a>)}</>}
 {id&&status==="ready"&&<p>That study could not be found.</p>}
 {status==='loading'?<p>Loading studies…</p>:status==='error'?<p role="alert">Could not load the library. <button onClick={()=>location.reload()}>Retry</button></p>:studies.length===0?null:<><input type="search" aria-label="Search studies" placeholder="Search questions, topics or review status" value={query} onChange={e=>search(e.target.value)}/>
 <p>{matches.length} of {studies.length} studies</p>
 <div className="shelves">{matches.map(s=><a key={s.id} href={'#/'+s.id}>
 <small>{s.papers} papers · {s.review}</small><h2>{s.title}</h2><p>{s.summary}</p>
 <strong>{s.verdict}　·　Open study →</strong></a>)}</div>
 {!matches.length&&<button onClick={()=>search('')}>Clear search</button>}</>}
 </div>:<StudyReport key={id} study={study}/>}
 </div>
}
function StudyReport({study:s}:{study:Study&{id:string}}){
 const [index,select]=useState(0)
 const check=s.checks?.[index],c=s.comparison
 return <div className="study">
 <a href={`/api/studies/${s.id}`} download={s.id+".json"}>Download report</a><div className="eyebrow">{s.papers} PAPERS · {s.review}</div>
 <h1>{s.title}</h1><p>{s.summary}</p>
 <div className="decision">{s.proposed&&<><div><small>Savant proposed</small>{s.proposed}</div><span>→</span></>}<div><small>SecondOrder checked</small>{s.verdict}</div><p>{s.reason}</p></div>
 {check&&<><h2>Inspect the citations</h2><div className="auditGrid"><div>{s.checks?.map((item,i)=><button key={i} aria-pressed={index===i} onClick={()=>select(i)}>{item.title}<small>{item.document} · p. {item.page}</small></button>)}</div>
 <div aria-live="polite"><small>PAGE CHECK FAILED · {check.source} paper</small><h2>{check.title}</h2><p>{check.reason}</p>
 <a href={'https://arxiv.org/pdf/'+check.document+'#page='+check.page} target="_blank" rel="noreferrer">Cited page {check.page} ↗</a>
 <a href={'https://arxiv.org/pdf/'+check.compare+'#page='+check.comparePage} target="_blank" rel="noreferrer">Compare {check.compare} · p. {check.comparePage} ↗</a></div></div></>}
 {s.next&&<p><strong>What would settle it?</strong> {s.next}</p>}
 {s.usage&&<details><summary>{s.usage}</summary><p>{s.notes}</p></details>}
 {c&&<><h2>{c.title}</h2><p>{c.intro}</p><div className="auditGrid">{c.arms.map(([name,count,result])=><div key={name}><strong>{name} · {count} input tokens</strong><p>{result}</p></div>)}</div><p>{c.limit}</p></>}
 </div>
}

createRoot(document.getElementById('root')!).render(<App/>)

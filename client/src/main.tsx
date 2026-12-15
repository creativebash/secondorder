import {Header,Workspace} from './Workspace.tsx'
import React,{useEffect,useState}from'react'
import{createRoot}from'react-dom/client'
import './style.css'
type Study={
 title:string;review:string;papers:number;summary:string;verdict:string
 proposed?:string;reason?:string;next?:string;usage?:string;notes?:string
 checks?:{title:string;document:string;page:number;reason:string;compare:string;comparePage:number;source:string}[]
 comparison?:{title:string;intro:string;arms:string[][];limit:string}
}
import {Home,Showcase} from './Showcase.tsx'
function App(){
 const [route,setRoute]=useState(location.hash)
 const [workspace,setLocal]=useState<boolean>()
 const local=!!workspace
 const id=route.split('/')[1]
 useEffect(()=>{
  fetch('/api/health').then(r=>r.json()).then(d=>setLocal(!!d.workspace)).catch(()=>{})
  const change=()=>{setRoute(location.hash);window.scrollTo(0,0)}
  window.addEventListener('hashchange',change)
  return ()=>window.removeEventListener('hashchange',change)
 },[])
 useEffect(()=>{
  if(id==='library'){history.replaceState(null,'','#/context-window');setRoute(location.hash)}
 },[id])
 if(local&&id==='workspace')return <Workspace activityLink={route.split('/')[3]==='activity'} newStudy={route==='#/workspace/new'} initial={/^[a-f0-9-]{36}$/.test(route.split('/')[2])?route.split('/')[2]:undefined} key={route}/>
 const page=id==='library'?'context-window':id
 if(page&&page!=='context-window'&&page!=='workspace')return <SavedReport key={page} id={page} local={local}/>
 return <div className="shell">
  <Header local={local} page={page}/>
  {!page?<Home local={local}/>:page==='context-window'?<Showcase/>:<p className="study">{workspace===undefined?'Opening workspace…':'Local workspace required.'}</p>}
 </div>
}

function SavedReport({id,local}:{id:string;local:boolean}){
 const [study,setStudy]=useState<Study&{id:string}>()
 const [message,setMessage]=useState('Loading study…')
 useEffect(()=>{
  fetch('/api/studies/'+encodeURIComponent(id),{cache:'no-store'}).then(async response=>{
   if(response.status===404)return setMessage('That study could not be found.')
   if(!response.ok)throw Error()
   setStudy(await response.json())
  }).catch(()=>setMessage('Could not load this study. Please reload to try again.'))
 },[id])
 return <div className="shell">
  <Header local={local} review={study?.review}/>
  {study?<StudyReport study={study}/>:<p className="study">{message}</p>}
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

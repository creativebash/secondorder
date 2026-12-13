import {XMLParser} from 'fast-xml-parser'
import {setTimeout as wait} from 'node:timers/promises'
import {query} from './evidence.ts'
import {hash,now} from '../../shared/src/core.ts'
import {progress} from './progress.ts'

export type Search={query:string;intent:string;rationale:string}
export const work=(id:string)=>id.replace(/^arxiv:/,'').split('v')[0]
type SearchDependencies={previous?:{query:string;mode?:string;error?:string;start?:number;candidates:any[]}[];fetcher?:typeof fetch;pause?:(ms:number)=>Promise<void>}
type SearchAttempt=Search&{mode:'AND'|'OR';attempt:number;at:string;url:string;candidates:any[];metadataHash?:string;error?:string}
export function parsePapers(xml:string,seen:Set<string>){
 if(xml.length>2000000||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Invalid arXiv feed')
 const feed=new XMLParser({processEntities:false,parseTagValue:false}).parse(xml).feed
 if(!feed)throw Error('Missing arXiv feed')
 return [feed.entry??[]].flat().slice(0,20).flatMap((e:any,i:number)=>{
  const pinned=String(e.id).match(/^https?:\/\/arxiv.org\/abs\/(\d{4}\.\d{4,5})v([1-9]\d{0,3})$/)
  if(!pinned||typeof e.title!=='string')return []
  const id=pinned[1]+'v'+pinned[2],key=work(id)
  const reason=seen.has(key)?'duplicate':'pending review'
  seen.add(key)
  return [{rank:i+1,id,title:e.title.replace(/\s+/g,' ').slice(0,500),abstract:String(e.summary??'').replace(/\s+/g,' ').slice(0,1800),
   authors:[e.author??[]].flat().map((a:any)=>String(a.name)),versionPublishedAt:String(e.updated??''),reason}]
 })
}
export async function findPapers(queries:Search[],exclude:string[],dependencies:SearchDependencies={}){
 const fetcher=dependencies.fetcher??fetch,pause=dependencies.pause??wait
 const log:SearchAttempt[]=[],seen=new Set<string>(exclude.map(work))
 let requestCount=0
 const maxRequests=8
 const request=async(q:Search,mode:'AND'|'OR',attempt:number):Promise<SearchAttempt>=>{
  requestCount++
  const terms=query(q.query).trim().split(/ +/)
  const url=new URL('https://export.arxiv.org/api/query')
  url.searchParams.set('search_query',terms.map(w=>'all:'+w).join(` ${mode} `))
  const pages=dependencies.previous?.filter(row=>row.query.toLowerCase()===q.query.toLowerCase()&&(row.mode??'AND')===mode&&!row.error&&row.candidates.length===20)??[]
  const start=pages.reduce((n,row)=>Math.max(n,(row.start??0)+20),0)
  if(start)url.searchParams.set('start',String(start))
  url.searchParams.set('max_results','20')
  url.searchParams.set('sortBy','relevance')
  const entry={...q,mode,start,attempt,at:now(),url:String(url)}
  progress('STAGE',mode==='OR'?'Widening arXiv search · '+q.query:attempt===1?'Searching arXiv · '+q.query:'Retrying arXiv search · '+q.query)
  try{
   const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(30000)})
   if(!r.ok)throw Error('HTTP '+r.status)
   const xml=await r.text(),candidates=parsePapers(xml,seen)
   const result={...entry,candidates,metadataHash:hash(xml)}
   log.push(result)
   return result
  }catch(error){
   const result={...entry,error:error instanceof Error&&/^HTTP [0-9]{3}$/.test(error.message)?error.message:'arXiv request failed',candidates:[]}
   log.push(result)
   return result
  }finally{
   await pause(3200)
  }
 }
 for(const q of queries){
  if(requestCount>=maxRequests)break
  let exact=await request(q,'AND',1)
  if(exact.error){
   if(requestCount>=maxRequests){progress('ERROR','arXiv retry limit reached.');continue}
   progress('WAITING','One arXiv request failed; retrying once after a short pause.')
   exact=await request(q,'AND',2)
  }
  if(exact.error){
   progress('ERROR','arXiv unavailable for “'+q.query+'” ('+exact.error+'). Try again later.')
   continue
  }
  const newCount=exact.candidates.filter((c:any)=>c.reason==='pending review').length
  const termCount=query(q.query).trim().split(/ +/).length
  if(newCount<10&&termCount>1){
   if(requestCount>=maxRequests){progress('STAGE','Search expansion limit reached; review the results collected so far.');break}
   progress('STAGE','The narrow search found '+newCount+' new papers; widening it to include related wording.')
   const broad=await request(q,'OR',1)
   if(broad.error)progress('ERROR','The broader arXiv search failed for “'+q.query+'”.')
  }
 }
 return log
}
export function candidates(log:any[]){
 return log.flatMap(q=>q.candidates?.filter((c:any)=>c.reason==='pending review').map((c:any)=>({...c,intent:q.intent,searchMode:q.mode??'AND'}))??[])
}

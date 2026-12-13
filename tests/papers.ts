import test from 'node:test'
import assert from 'node:assert/strict'
import {candidates,findPapers} from '../server/src/papers.ts'

function feed(ids:string[]){
 return `<feed xmlns="http://www.w3.org/2005/Atom">${ids.map(id=>`<entry><id>https://arxiv.org/abs/${id}</id><title>Paper ${id}</title><summary>Research metadata</summary><author><name>Researcher</name></author><updated>2026-01-01T00:00:00Z</updated></entry>`).join('')}</feed>`
}

test('low-yield arXiv AND search widens once with OR and labels newly recovered papers',async()=>{
 const searches:string[]=[]
 const rows=await findPapers([{query:'patient triage safety',intent:'PRIMARY',rationale:'Find related evaluations.'}],[],{
  fetcher:async input=>{
   const search=new URL(input.toString()).searchParams.get('search_query')!
   searches.push(search)
   return new Response(feed(search.includes(' OR ')?['2401.10001v1','2401.10002v1']:['2401.10001v1']),{status:200})
  },
  pause:async()=>{}
 })
 assert.equal(searches.length,2)
 assert.equal(searches[0],'all:patient AND all:triage AND all:safety')
 assert.equal(searches[1],'all:patient OR all:triage OR all:safety')
 assert.equal(rows[0].mode,'AND')
 assert.equal(rows[0].candidates.length,1)
 assert.equal(rows[1].mode,'OR')
 assert.equal(rows[1].candidates.length,2)
 assert.deepEqual(candidates(rows).map(c=>({id:c.id,searchMode:c.searchMode})),[
  {id:'2401.10001v1',searchMode:'AND'},
  {id:'2401.10002v1',searchMode:'OR'}
 ])
})

test('failed arXiv metadata lookup retries once after the request pause',async()=>{
 let calls=0
 const rows=await findPapers([{query:'triage',intent:'PRIMARY',rationale:'Find triage papers.'}],[],{
  fetcher:async()=>{
   calls++
   if(calls===1)throw Error('temporary network failure')
   return new Response(feed(['2401.10003v1']),{status:200})
  },
  pause:async()=>{}
 })
 assert.equal(calls,2)
 assert.equal(rows.length,2)
 assert.equal(rows[0].error,'arXiv request failed')
 assert.equal(rows[0].attempt,1)
 assert.equal(rows[1].error,undefined)
 assert.equal(rows[1].attempt,2)
 assert.equal(rows[1].candidates.length,1)
})

test('arXiv continues full pages and retries failed offsets without skipping results',async()=>{
 const q={query:'long context',intent:'PRIMARY',rationale:'fixture'}
 const previous=[{...q,mode:'AND',candidates:Array(20).fill({})},{...q,mode:'AND',start:20,error:'HTTP 503',candidates:[]}]
 const log=await findPapers([q],[],{previous,pause:async()=>{},fetcher:async input=>{
  const url=new URL(String(input))
  return new Response(feed(url.searchParams.get('start')==='20'?['2401.12345v1']:[]))
 }})
 assert.equal(log[0].candidates[0].id,'2401.12345v1')
 assert.equal(new URL(log[1].url).searchParams.has('start'),false)
})

/**
 * Split-input diagnostic for the recorded 129-paper study.
 *
 * Question: if the same corpus were split into retrieval chunks and only a
 * bounded window were sent, would the evidence Savant actually cited have
 * been in that window?
 *
 * This is a retrieval-coverage check, not a model run and not a paired
 * benchmark. It uses BM25 over paragraph-sized chunks, with the study
 * question plus the frozen finding as the query. No evidence statements or
 * gold labels enter the query.
 *
 * Run: node scripts/split-check.ts
 */
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const ROOT='data/workspace/15b585ca-c0e6-4425-98c4-9f64e083abe8'
const PRIMARY='223b43133b3d1cc193ffbe96c903a008d8a42b37242a138374c0c17be91ddc6e'
const EXTERNAL='73eacaffb725fe5645cf1db6b1b6b4e5a38e118be0d6976a3d91a80017504b01'
const DEMO='client/src/context-window.json'
const OUT='client/src/split-check.json'
const K1=1.2,B=0.75
const TARGET_CHARS=2560 // ~800 tokens at the project's 0.32 tokens/byte estimator
const OVERLAP_CHARS=320 // ~100 tokens
const TOKENS_PER_BYTE=0.32 // project's conservative estimator
const BUDGETS=[32_000,128_000]

type Block={id:string;page:number;text:string}
type Source={id:string;blocks:Block[]}
type Chunk={id:string;documentId:string;pages:number[];text:string;terms:string[]}
type Anchor={id:string;stage:string;paper:string;page:number;findingId:string;relation:string}

const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const words=(text:string):string[]=>text.toLowerCase().match(/[a-z0-9]+/g)??[]
const readJson=(path:string)=>JSON.parse(readFileSync(path,'utf8'))

const demo=readJson(DEMO)
const sourceDir=ROOT+'/data/sources'
const sources:Source[]=readdirSync(sourceDir).map(file=>readJson(sourceDir+'/'+file))
const byId=new Map(sources.map(source=>[source.id,source]))
const primary=readJson(`${ROOT}/data/corpora/${PRIMARY}.json`)
const external=readJson(`${ROOT}/data/corpora/${EXTERNAL}.json`)
const ordered=[...primary.orderedDocuments,...external.orderedDocuments]
if(ordered.length!==129)throw Error(`expected 129 documents, got ${ordered.length}`)
for(const item of ordered)if(!byId.has(item.id))throw Error(`missing source ${item.id}`)

/** Paragraph-boundary chunks of ~800 estimated tokens with a short tail overlap. */
function chunkSource(source:Source):Chunk[]{
 const chunks:Chunk[]=[]
 const units:{text:string;page:number}[]=[]
 for(const block of source.blocks){
  for(const paragraph of block.text.split(/\n\s*\n/)){
   const text=paragraph.trim()
   if(text)units.push({text,page:block.page})
  }
 }
 let pending:{text:string;page:number}[]=[]
 let size=0
 const flush=()=>{
  if(!pending.length)return
  const text=pending.map(unit=>unit.text).join('\n\n')
  const pages=[...new Set(pending.map(unit=>unit.page))].sort((a,b)=>a-b)
  chunks.push({id:`${source.id}:c${String(chunks.length).padStart(4,'0')}`,documentId:source.id,pages,text,terms:words(text)})
  // Carry a short tail for overlap, keeping the page mapping exact.
  let tail='',tailPage=pending[pending.length-1].page
  for(let i=pending.length-1;i>=0&&tail.length<OVERLAP_CHARS;i--){
   tail=pending[i].text+(tail?'\n\n'+tail:'')
   tailPage=pending[i].page
  }
  if(tail.length>OVERLAP_CHARS)tail=tail.slice(-OVERLAP_CHARS)
  pending=tail?[{text:tail,page:tailPage}]:[]
  size=tail.length
 }
 for(const unit of units){
  if(size&&size+unit.text.length>TARGET_CHARS)flush()
  pending.push(unit)
  size+=unit.text.length
 }
 flush()
 return chunks
}

const chunks=ordered.flatMap(item=>chunkSource(byId.get(item.id)!))
const N=chunks.length
const avg=N?chunks.reduce((sum,chunk)=>sum+chunk.terms.length,0)/N:0
const df=new Map<string,number>()
for(const chunk of chunks)for(const term of new Set(chunk.terms))df.set(term,(df.get(term)??0)+1)

function rank(query:string){
 const terms=[...new Set(words(query))]
 const scores=new Map<Chunk,number>(chunks.map(chunk=>[chunk,0]))
 for(const term of terms){
  const freq=df.get(term)??0
  if(!freq)continue
  const idf=Math.log(1+(N-freq+.5)/(freq+.5))
  for(const chunk of chunks){
   let tf=0
   for(const word of chunk.terms)if(word===term)tf++
   if(tf)scores.set(chunk,scores.get(chunk)!+idf*tf*(K1+1)/(tf+K1*(1-B+B*chunk.terms.length/avg)))
  }
 }
 return [...chunks].sort((a,b)=>scores.get(b)!-scores.get(a)!||a.id.localeCompare(b.id)).map((chunk,index)=>({chunk,rank:index+1,score:scores.get(chunk)!}))
}

const anchors:Anchor[]=demo.evidence.map((item:Anchor)=>({id:item.id,stage:item.stage,paper:item.paper,page:item.page,findingId:item.findingId,relation:item.relation}))
const selected=demo.findings.find((finding:{selected?:boolean})=>finding.selected)
const queryVariants:Record<string,string>={
 'question+claim':`${demo.question} ${selected?.claim??''}`.trim(),
 'question only':demo.question,
}

function run(name:string,query:string){
 const ranked=rank(query)
 const results=[] as any[]
 for(const tokens of BUDGETS){
  const bytes=Math.floor(tokens/TOKENS_PER_BYTE)
  let remaining=bytes,used=0
  const included=new Set<string>()
  const includedDocs=new Set<string>()
  for(const row of ranked){
   const size=Buffer.byteLength(JSON.stringify({id:row.chunk.documentId,text:row.chunk.text}))+1
   if(size<=remaining){remaining-=size;used+=size;included.add(row.chunk.id);includedDocs.add(row.chunk.documentId)}
  }
  const perAnchor=anchors.map(anchor=>{
   const documentId='arxiv:'+anchor.paper
   const hit=ranked.find(row=>row.chunk.documentId===documentId&&row.chunk.pages.includes(anchor.page))
   return {id:anchor.id,stage:anchor.stage,paper:anchor.paper,page:anchor.page,firstRank:hit?.rank??null,chunkId:hit?.chunk.id??null,included:Boolean(hit&&included.has(hit.chunk.id))}
  })
  results.push({
   budgetTokens:tokens,budgetBytes:bytes,usedBytes:used,includedChunks:included.size,documentsIncluded:includedDocs.size,documentsTotal:ordered.length,
   corpusShare:used/(chunks.reduce((sum,chunk)=>sum+Buffer.byteLength(JSON.stringify({id:chunk.documentId,text:chunk.text}))+1,0)),
   anchorsRecovered:perAnchor.filter(anchor=>anchor.included).length,anchorsTotal:anchors.length,
   anchorsPerStage:Object.fromEntries([...new Set(anchors.map(anchor=>anchor.stage))].map(stage=>[stage,{recovered:perAnchor.filter(anchor=>anchor.stage===stage&&anchor.included).length,total:perAnchor.filter(anchor=>anchor.stage===stage).length}])),
   perAnchor,
  })
 }
 return {query,querySha256:sha(query),results}
}

const variants=Object.fromEntries(Object.entries(queryVariants).map(([name,query])=>[name,run(name,query)]))
const main=variants['question+claim']
const output={
 version:'split-check-1',
 description:'Offline BM25 retrieval-coverage diagnostic over the exact 129-paper corpus of the recorded study. Not a model run and not a paired benchmark.',
 corpus:{documents:ordered.length,chunks:N,primaryManifest:PRIMARY,externalManifest:EXTERNAL},
 retrieval:{strategy:`BM25 k1=${K1} b=${B}`,chunking:`paragraph boundaries, ~${TARGET_CHARS} chars (~800 estimated tokens), ~${OVERLAP_CHARS} char tail overlap`,budgetConversion:`${TOKENS_PER_BYTE} tokens per serialized byte (project estimator); provider usage is authoritative`,queryUsed:main.query},
 anchors:anchors.length,
 results:main.results,
 sensitivity:Object.fromEntries(Object.entries(variants).map(([name,variant])=>[name,variant.results.map(result=>({budgetTokens:result.budgetTokens,anchorsRecovered:result.anchorsRecovered,anchorsTotal:result.anchorsTotal}))])),
 limitations:[
  'BM25 is one retrieval strategy, not a state-of-the-art RAG system.',
  'The query is the study question plus the frozen finding; no evidence text or gold labels are used.',
  'The whole window is filled with evidence; a real request also needs instructions, the question and output headroom, so its evidence budget would be smaller.',
  'Page-level coverage asks whether the cited page is in the window, not whether the model would answer correctly from it.',
  'This diagnostic does not measure answer accuracy and cannot establish long-context superiority by itself.',
 ],
 generatedFrom:{questionSha256:sha(demo.question),claimSha256:sha(selected?.claim??''),sourceHashes:sha(ordered.map(item=>[item.id,item.rawSha256]))},
}
writeFileSync(OUT,JSON.stringify(output,null,2)+'\n')
console.log(JSON.stringify({
 corpus:output.corpus,
 variants:output.sensitivity,
 perAnchor:main.results.at(-1)?.perAnchor,
},null,2))

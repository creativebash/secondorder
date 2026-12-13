import {hash} from '../../../shared/src/core.ts'
import {document} from '../corpus.ts'
import {verify,type Anchor} from '../evidence.ts'
export function generate(seed=20261212,count=16){
 let state=seed
 const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32)
 const code=()=>Math.floor(random()*2**32).toString(36)
 const docs:ReturnType<typeof document>[]=[]
 function record(line:string){
 const text='SYNTHETIC ENGINEERING RECORD — NOT A REAL STUDY\n'+line
 const id='synthetic:'+code()
 docs.push(document(id,[text],hash(text)))
 return {documentId:id,blockId:'p0001',quote:line}
 }
 const rows=Array.from({length:count},(_,i)=>{
 const trial='T'+code(),protocol='P'+code(),artifact='A'+code(),run='R'+code()
 const batch=i===3?4:i===4?null:i<6?2:1+Math.floor(random()*8)
 const latency=i===0?18:i===1?24:10+Math.floor(random()*25)
 const corrected=i===0?latency+7:i>=16&&i%7===0?latency+(i%5)+1:latency
 const lineage=i===5?'L0':'L'+(i>=16&&i%11===0?i-1:i)
 const architecture='Fern-'+code(),context=i<6?8192:4096*(1+Math.floor(random()*8))
 const registry=record(trial+' approved '+protocol+' rev 1 artifact '+artifact)
 const profile=i<16?'exact lookup v2':(['exact lookup v2','multi-query lookup v3','ordered retrieval v1','exact lookup v1'][i%4])
 const precision=i<16||i%3?'BF16':'FP16'
 const hardware=i<16||i%5?'single Slate 32 GiB':'dual Opal 64 GiB'
 const method=record(protocol+' rev 1 '+profile+' '+context+' tokens '+precision+' batch '+(batch??'unreported')+' prefill '+hardware+' mean latency')
 const catalog=record(artifact+' architecture '+architecture+' independent lineage group '+lineage)
 const report=record(run+' trial '+trial+' mean latency '+latency+' ms across 100 samples, recall '+(70+Math.floor(random()*30))+'/100')
 const audit=record(run+(latency===corrected?' timing accepted':' timing superseded after clock calibration, corrected mean '+corrected+' ms'))
 return {trial,run,context,architecture,batch,corrected,lineage,registry,method,catalog,report,audit}
 })
 for(let i=docs.length-1;i>0;i--){
 const j=Math.floor(random()*(i+1));[docs[i],docs[j]]=[docs[j],docs[i]]
 }
 const [a,b,c,d,e,f]=rows
 const timing=(r:typeof a)=>[r.registry,r.method,r.report,r.audit]
 const pair=(x:typeof a,y:typeof a)=>[...timing(x),...timing(y)]
 const gold=[
 ['Precision and context in tokens for '+c.trial+'? Format precision/context','BF16/'+c.context,[c.registry,c.method]],
 ['Architecture and corrected mean ms for '+a.trial+'? Format architecture/ms',a.architecture+'/'+a.corrected,[...timing(a),a.catalog]],
 ['Do both '+a.trial+' and '+b.trial+' have corrected mean latency at most 24 ms under matching protocols? YES or NO',Math.max(a.corrected,b.corrected)<=24?'YES':'NO',pair(a,b)],
 ['Which protocol field differs between '+b.trial+' and '+d.trial+'?','batch',pair(b,d)],
 ['For '+a.trial+' does the original mean <=20 ms survive timing audit? UNCHANGED or REFUTED',a.corrected<=20?'UNCHANGED':'REFUTED',[a.registry,a.report,a.audit]],
 ['Count distinct lineage groups of '+a.trial+' and '+f.trial,String(new Set([a.lineage,f.lineage]).size),[a.registry,a.catalog,f.registry,f.catalog]],
 ['What missing protocol field prevents matching '+b.trial+' to '+e.trial+'?','batch',pair(b,e)]
 ] as [string,string,Anchor[]][]
 return {docs,gold,questions:gold.map(([question])=>question)}
}
type Docs=ReturnType<typeof generate>['docs']
export function score(docs:Docs,gold:[string,string,Anchor[]],answer:string,anchors:Anchor[]){
 const unique=[...new Map(anchors.map(a=>[hash(a),a])).values()]
 const valid=unique.filter(a=>verify(docs,a).startOffsetUtf16!==null)
 const matches=(a:Anchor,b:Anchor)=>a.documentId===b.documentId&&a.blockId===b.blockId&&a.quote.includes(b.quote)
 const recovered=gold[2].filter(b=>valid.some(a=>matches(a,b))).length
 const relevant=valid.filter(a=>gold[2].some(b=>matches(a,b))).length
 return {correct:answer===gold[1],recall:recovered/gold[2].length,precision:unique.length?relevant/unique.length:null,grounded:answer===gold[1]&&recovered===gold[2].length&&relevant===unique.length}
}
const words=(s:string):string[]=>s.toLowerCase().match(/[a-z0-9]+/g)??[]
export function retrieve(docs:Docs,q:string,bytes:number,hops=2){
 const index=docs.flatMap(d=>d.blocks.map(b=>({id:d.id,block:b,tokens:words(b.text)})))
 const n=index.length,avg=index.reduce((s,r)=>s+r.tokens.length,0)/n
 function rank(terms:string[]){
 const scores=new Map(index.map(r=>[r,0]))
 for(const t of new Set(terms)){
 const df=index.filter(r=>r.tokens.includes(t)).length
 for(const r of index){
 const f=r.tokens.filter(w=>w===t).length
 scores.set(r,scores.get(r)!+Math.log(1+(n-df+.5)/(df+.5))*f*2.2/(f+1.2*(.25+.75*r.tokens.length/avg)))
 }
 }
 return [...index].sort((a,b)=>scores.get(b)!-scores.get(a)!)
 }
 let terms=words(q)
 for(let hop=0;hop<hops;hop++){
 const links=rank(terms).flatMap(r=>{
 const codes=(r.block.text.match(/\b[TRAP][a-z0-9]{4,7}\b/g)??[]).map(x=>x.toLowerCase())
 return codes.some(t=>terms.includes(t))?codes:[]
 })
 terms=[...new Set([...terms,...links])]
 }
 const selected=[]
 for(const {id,block} of rank(terms)){
 const size=Buffer.byteLength(JSON.stringify({id,block}))+1
 if(size<=bytes){bytes-=size;selected.push({id,block})}
 }
 return {terms,selected}
}

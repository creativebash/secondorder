import {progress} from './progress.ts'
import {hash,save,now} from '../../shared/src/core.ts'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,statSync} from 'node:fs'
export function document(id:string,pages:string[],rawSha256:string){
 if(!pages.length||pages.some(t=>!t.trim()))throw Error('empty page')
 const blocks=pages.map((text,i)=>({id:'p'+String(i+1).padStart(4,'0'),page:i+1,text,sha256:hash(text)}))
 return {id,workId:id.replace(/v\d+$/,''),rawSha256,blocks,canonicalSha256:hash({id,blocks})}
}
type Doc=ReturnType<typeof document>
export function pack(docs:Doc[]){
 const seen=new Set<string>()
 for(const d of docs){
 if(hash({id:d.id,blocks:d.blocks})!==d.canonicalSha256||d.blocks.some(b=>hash(b.text)!==b.sha256))throw Error('tampered')
 for(const k of [d.workId,d.rawSha256,hash(d.blocks.map(b=>b.text))]){
 if(seen.has(k))throw Error('duplicate')
 seen.add(k)
 }
 }
 return docs.map(({id,blocks})=>({id,blocks}))
}
export async function build(config:any){
 const frozenAt=now(),exclusions=[],docs:Doc[]=[]
 if(config.seeds?.length&&!config.documents.length){
 const ids=config.seeds
 if(ids.length>60||ids.some((s:string)=>!/^\d{4}\.\d{4,5}$/.test(s)))throw Error('seed')
 const url='https://export.arxiv.org/api/query?id_list='+ids.join(',')+'&max_results=60'
 try{
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)})
 if(!res.ok)throw Error()
 const xml=await res.text()
 if(xml.length>2000000||!xml.includes('<feed')||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error()
 save('data/metadata/'+hash(xml)+'.json',{url,xml,frozenAt})
 }catch{exclusions.push({candidateId:ids.join(','),reason:'metadata unavailable'})}
 }
 let bytes=0
 for(const m of config.documents.slice(0,config.maxDocuments??60)){
 try{
 if(!/^\d{4}\.\d{4,5}v[1-9]\d*$/.test(m.id)||!m.licenseUrl||!m.versionPublishedAt||m.approved!==true)throw Error('approval or version missing')
 const path='data/pdf/'+m.id+'.pdf',size=statSync(path).size
 bytes+=size
 if(size>30*1024**2||bytes>1024**3)throw Error('size')
 const raw=readFileSync(path)
 if(raw.subarray(0,5).toString()!=='%PDF-'||!raw.subarray(-1024).includes('%%EOF'))throw Error('invalid PDF')
 const options=config.extraction==='reading-order'?[]:['-layout']
 let pages=execFileSync('pdftotext',[...options,path,'-'],{timeout:15000,maxBuffer:8000000}).toString().replace(/\f$/,'').split('\f')
 const count=Number(execFileSync('pdfinfo',[path],{timeout:5000}).toString().match(/^Pages:\s+(\d+)/m)?.[1])
 if(!count||count>300)throw Error('invalid page count')
 if(pages.length!==count){
 pages=Array.from({length:count},(_,i)=>execFileSync('pdftotext',[...options,'-nopgbrk','-f',String(i+1),'-l',String(i+1),path,'-'],{timeout:5000,maxBuffer:1000000}).toString().replaceAll('\f',' '))
 }
 const d={...document('arxiv:'+m.id,pages,hash(raw)),metadata:m,extractionMethod:config.extraction==='reading-order'?'pdftotext reading-order':'pdftotext -layout',extractionStatus:'PARTIAL_TEXT',warnings:['Figures omitted. Check tables and equations against PDF.']}
 pack([...docs,d])
 const target='data/sources/'+hash(d)+'.json'
 if(!existsSync(target))save(target,d)
 else if(hash(JSON.parse(readFileSync(target,'utf8')))!==hash(d))throw Error('cache mismatch')
 docs.push(d)
 progress('SOURCE_ACCEPTED',m.id+' · '+pages.length+' pages extracted')
 }catch(error){progress('SOURCE_REJECTED',m.id+' · extraction failed');console.error(String(error).slice(0,120));exclusions.push({candidateId:m.id,reason:'failed eligibility, duplicate or extraction'})}
 }
 const record={schemaVersion:'2.0',role:config.role==='EXTERNAL'?'EXTERNAL':'PRIMARY',policy:config.policy,frozenAt:now(),exclusions,orderedDocuments:docs.map(d=>({id:d.id,rawSha256:d.rawSha256,canonicalSha256:d.canonicalSha256,source:hash(d),blockCount:d.blocks.length}))}
 const id=hash(record)
 save('data/corpora/'+id+'.json',{...record,hash:id})
 console.log(id,docs.length,exclusions)
 if(!docs.length)process.exitCode=1
 return {id,count:docs.length}
}

import {acquire} from './acquire.ts'
import {existsSync} from 'node:fs'
import {read,corpus} from './live.ts'
import {hash,now,save} from '../../shared/src/core.ts'
import {build} from './corpus.ts'
const [id,...ids]=process.argv.slice(2)
if(!/^[a-f0-9-]{36}$/.test(id)||!ids.length||ids.length>12||new Set(ids).size!==ids.length)throw Error('arguments')
const dir='data/runs/'+id
const {hash:digest,...snapshot}=read(dir+'/order1.json')
const search=read(existsSync(dir+'/search-final.json')?dir+'/search-final.json':dir+'/search.json')
if(hash(snapshot)!==digest||search.digest!==digest||snapshot.selectedHypothesisIds.length!==1)throw Error('freeze')
const A=corpus(snapshot.corpusId)
const docs:any[]=[],decisions=[]
const title=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
for(const key of ids){
 if(!/^\d{4}\.\d{4,5}v[1-9]\d*$/.test(key))throw Error('bad key')
 const request=search.log.find((q:any)=>q.candidates?.some((c:any)=>c.id===key&&c.reason==='pending review'))
 if(!request)throw Error('not in search')
 const c=request.candidates.find((c:any)=>c.id===key)
 const sourceUrl='https://arxiv.org/abs/'+key,fullTextUrl='https://arxiv.org/pdf/'+key
 try{
 if(docs.filter(d=>d.intent===request.intent).length>=2)throw Error('intent limit')
 if([...A.map((d:any)=>d.metadata),...docs].some(d=>title(d.title)===title(c.title)))throw Error('duplicate title')
 const {licenseUrl}=await acquire(key)
 const sharedAuthors=c.authors.filter((a:string)=>A.some((d:any)=>d.metadata.authors.includes(a)))
 docs.push({...c,reason:'eligible for extraction',intent:request.intent,sourceUrl,fullTextUrl,licenseUrl,sharedAuthors,lineage:'UNKNOWN',approved:true,retrievedAt:now()})
 decisions.push({key,reason:'eligible for extraction',sharedAuthors})
 }catch(e){decisions.push({key,reason:String(e)})}
 console.log(decisions.at(-1))
}
const config={role:'EXTERNAL',extraction:'reading-order',policy:'Disjoint query results after '+digest+'; relevant CC BY, BY-SA 4.0 or CC0, two per intent. Independent evidence not assumed.',documents:docs}
save(dir+'/eligibility-'+hash(ids)+'.json',{config,decisions})
if(docs.length)await build(config)
else process.exitCode=1

import {findPapers} from './papers.ts'
import {hash,now,save} from '../../shared/src/core.ts'
import {corpus,read,selectedHypothesis} from './live.ts'
import {query} from './evidence.ts'
const id=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id')
const dir='data/runs/'+id
const {hash:digest,...snapshot}=read(dir+'/order1.json')
const chosen=selectedHypothesis(snapshot)
if(hash(snapshot)!==digest||!chosen)throw Error('freeze')
const docs=corpus(snapshot.corpusId)
const selected=snapshot.hypotheses.find((h:any)=>h.id===chosen)
const log=await findPapers(selected.searchQueries.slice(0,4),docs.map((d:any)=>d.id))
log.forEach((entry,index)=>save(dir+'/search-'+(index+1)+'.json',entry))
save(dir+'/search.json',{digest,log})

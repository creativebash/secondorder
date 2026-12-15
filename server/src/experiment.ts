import {existsSync} from 'node:fs'
import {call,corpus,format,read} from './live.ts'
import {pack} from './corpus.ts'
import {hash,now,save} from '../../shared/src/core.ts'
import {progress} from './progress.ts'
import {MAX_OUTPUT_TOKENS} from './limits.ts'
import {instructions,linkedWire,decodeLinked,decodeLinkedWire} from './prompts/linked.ts'
import {researchQuestion} from './prompts/orders.ts'
const question=researchQuestion()
import {freeze} from './validate.ts'
const key=process.argv[2],docs=corpus(key),input={question,A:pack(docs)}
const plan={version:'linked-2-paired-evidence',kind:'REAL',stage:'ORDER1',model:'subq-savant-1.4',reasoning:'high',maxOutputTokens:MAX_OUTPUT_TOKENS,corpus:key,inputHash:hash(input),promptHash:hash(instructions),schemaHash:hash(format(linkedWire)),selection:'Most distinct grounded sources then ID. Require condition substring, valid references and both intents. Model assessment only.',limitations:['Model assessment pending review.','One focal condition per observation.']}
const path='data/experiments/'+hash(plan)
if(process.send&&existsSync(path+'/plan.json')){
 const {registeredAt,...prior}=read(path+'/plan.json')
 if(hash(prior)!==hash(plan)||existsSync(path+'/result.json'))throw Error('plan already exists')
}else save(path+'/plan.json',{...plan,registeredAt:now()})
const result=await call('ORDER1',instructions,input,linkedWire,[key])
const normalizedPaths:string[]=[]
const output=decodeLinked(decodeLinkedWire(result.output),normalizedPaths)
save(path+'/result.json',{id:result.id})
if(normalizedPaths.length){
 const excluded=normalizedPaths.filter(item=>item.includes('excluded because evidence')).length
 const rules=Array.from(new Set(normalizedPaths.map(item=>item.includes('excluded because evidence')?'Proposed findings without evidence from two distinct papers were excluded.':'Empty lineage.dataset values were normalized to null.')))
 save('data/runs/'+result.id+'/normalizations.json',{rules,paths:normalizedPaths})
 if(excluded)progress('NORMALIZATION',`Excluded ${excluded} proposed finding${excluded===1?'':'s'} because its evidence did not span two distinct papers.`,{excludedFindings:excluded})
}
freeze(key,docs,result.id,output,question)

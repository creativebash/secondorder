import {existsSync} from 'node:fs'
import {call,corpus,format,read} from './live.ts'
import {pack} from './corpus.ts'
import {hash,now,save} from '../../shared/src/core.ts'
import {instructions,linked,decodeLinked} from './prompts/linked.ts'
import {researchQuestion} from './prompts/orders.ts'
const question=researchQuestion()
import {freeze} from './validate.ts'
const key=process.argv[2],docs=corpus(key),input={question,A:pack(docs)}
const plan={version:'linked-1',kind:'REAL',stage:'ORDER1',model:'subq-savant-1.4',reasoning:'high',maxOutputTokens:32000,corpus:key,inputHash:hash(input),promptHash:hash(instructions),schemaHash:hash(format(linked)),selection:'Most distinct grounded sources then ID. Require condition substring, valid references and both intents. Model assessment only.',limitations:['Model assessment pending review.','One focal condition per observation.']}
const path='data/experiments/'+hash(plan)
if(process.send&&existsSync(path+'/plan.json')){
 const {registeredAt,...prior}=read(path+'/plan.json')
 if(hash(prior)!==hash(plan)||existsSync(path+'/result.json'))throw Error('plan already exists')
}else save(path+'/plan.json',{...plan,registeredAt:now()})
const result=await call('ORDER1',instructions,input,linked,[key])
const normalizedPaths:string[]=[]
const output=decodeLinked(result.output,normalizedPaths)
save(path+'/result.json',{id:result.id})
if(normalizedPaths.length)save('data/runs/'+result.id+'/normalizations.json',{rule:'empty lineage.dataset converted to null',paths:normalizedPaths})
freeze(key,docs,result.id,output,question)

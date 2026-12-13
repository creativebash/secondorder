import {call,corpus} from './live.ts'
import {first,discovery,researchQuestion} from './prompts/orders.ts'
const question=researchQuestion()
import {pack} from './corpus.ts'
const key=process.argv[2]
const docs=corpus(key)
if(process.argv.includes('--probe'))await call('SMOKE',discovery,{question,A:[]},first,[])
else if(process.argv.includes('--check'))console.log(docs.length)
else {
 const {id,output}=await call('ORDER1',discovery,{question,A:pack(docs)},first,[key],process.argv[3]==='--retry'?process.argv[4]:undefined)
 const {freeze}=await import('./validate.ts')
 freeze(key,docs,id,output,question)
}

import {call,corpus,preview} from './live.ts'
import {first,discovery,researchQuestion} from './prompts/orders.ts'
import {accessMode,MAX_REQUEST_INPUT_TOKENS} from './limits.ts'
const question=researchQuestion()
import {pack} from './corpus.ts'
const key=process.argv[2]
const docs=corpus(key)
const retryAt=process.argv.indexOf('--retry'),retryOf=retryAt>0?process.argv[retryAt+1]:undefined
if(process.argv.includes('--probe'))await call('SMOKE',discovery,{question,A:[]},first,[],retryOf)
else if(process.argv.includes('--check')){
 const estimate=preview('ORDER1',discovery,{question,A:pack(docs)},first).estimatedInputTokens
 console.log({question,papers:docs.length,estimatedInputTokens:estimate,ceiling:MAX_REQUEST_INPUT_TOKENS,dailyCap:Number(process.env.MAX_DAILY_INPUT_TOKENS),access:accessMode()})
}
else {
 const {id,output}=await call('ORDER1',discovery,{question,A:pack(docs)},first,[key],retryOf)
 const {freeze}=await import('./validate.ts')
 freeze(key,docs,id,output,question)
}

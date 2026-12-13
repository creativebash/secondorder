import {call,corpus,read} from './live.ts'
import {hash,stable} from '../../shared/src/core.ts'
import {pack} from './corpus.ts'
import {researchQuestion} from './prompts/orders.ts'
const question=researchQuestion()
import {instructions,decodeLinked} from './prompts/linked.ts'
import {focused,focusedPrompt,expand} from './prompts/linked-repair.ts'
import {freeze} from './validate.ts'
const parent=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(parent))throw Error('parent')
const prior=read('data/receipts/'+parent+'.json')
const req=read('data/runs/'+parent+'/request.json')
const key=prior.corpusIds[0],docs=corpus(key),input={question,A:pack(docs)}
if(prior.stage!=='ORDER1'||prior.promptSha256!==hash(instructions)||prior.errorCode!=='INVALID_RESPONSE'||hash(req)!==prior.requestSha256||req.input!==stable(input))throw Error('repair mismatch')
const result=await call('REPAIR',focusedPrompt,input,focused,[key],undefined,parent)
const decoded=decodeLinked(expand(result.output))
decoded.hypotheses.forEach((h,i)=>h.assumptions=result.output.findings[i].assumptions)
freeze(key,docs,result.id,decoded,question)

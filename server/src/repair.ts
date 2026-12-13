import {call,corpus,read} from './live.ts'
import {hash,stable} from '../../shared/src/core.ts'
import {pack} from './corpus.ts'
import {repairWire,decodeRepair,repairInstructions,researchQuestion} from './prompts/orders.ts'
const question=researchQuestion()
import {freeze} from './validate.ts'
const parent=process.argv[2]
if(!/^[a-f0-9-]{36}$/.test(parent))throw Error('parent')
const prior=read('data/receipts/'+parent+'.json')
const req=read('data/runs/'+parent+'/request.json')
const key=prior.corpusIds[0],docs=corpus(key),input={question,A:pack(docs)}
if(prior.stage!=='ORDER1'||prior.errorCode!=='INVALID_RESPONSE'||hash(req)!==prior.requestSha256||req.input!==stable(input))throw Error('repair mismatch')
const result=await call('REPAIR',repairInstructions+' Document IDs include arxiv: and version. Block IDs are p plus four digits. Use short single-line verbatim phrases unique within their page. Return 4 to 6 observations, no more than 8. Every comparison references grounded observations.',input,repairWire,[key],undefined,parent)
freeze(key,docs,result.id,decodeRepair(result.output),question)

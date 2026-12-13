import {generate,retrieve} from './ledger.ts'
import {hash,save} from '../../../shared/src/core.ts'
const {docs,gold,questions}=generate()
const plan={kind:'DEVELOPMENT',seed:20261212,questions,corpusHash:hash(docs),goldHash:hash(gold),status:'NOT_RUN'}
const root='data/eval/'+hash(plan)
save(root+'/plan.json',plan)
save(root+'/private-gold.json',gold)
save(root+'/documents.json',docs)
save(root+'/retrieval.json',questions.map(q=>retrieve(docs,q,96000)))
console.log(root,docs.length,questions.length)

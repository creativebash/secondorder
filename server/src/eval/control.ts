import {suite} from './tasks.ts'
import {retrieve} from './ledger.ts'
import {call} from '../live.ts'
import {answers,instructions} from '../prompts/eval.ts'
import {pack} from '../corpus.ts'
import {hash} from '../../../shared/src/core.ts'
const {docs,gold}=suite(true)
const tasks=gold.map(g=>g.task)
const result=retrieve(docs,tasks.map(t=>t.question).join(' '),240000)
const A=pack(result.selected.map(s=>docs.find(d=>d.id===s.id)!))
const out=await call('EVAL_RETRIEVAL',instructions,{tasks,A},answers,['dev-'+hash(docs)])
console.log(out.output.answers.map(a=>[a.taskId,a.answer,a.evidence.length]))

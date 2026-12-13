import {hash} from '../../../shared/src/core.ts'
import {verify} from '../evidence.ts'
import type {answers} from '../prompts/eval.ts'
import type {suite} from './tasks.ts'
import type {z} from 'zod'
type SetData=ReturnType<typeof suite>
export function evaluate(docs:SetData['docs'],g:SetData['gold'][number],output:z.infer<typeof answers>|null,status:string){
 const matches=output?.answers.filter(a=>a.taskId===g.task.taskId)??[]
 const a=matches.length===1?matches[0]:null
 if(status==='COMPLETED'&&(!a||!g.task.allowedOutcomes.includes(a.outcome)))status='INVALID_TASK'
 const citations=[...new Map([...(a?.evidence??[]),...(a?.facts??[]).flatMap(f=>f.evidence)].map(e=>[hash(e),e])).values()].filter(e=>e.quote.trim())
 const verified=citations.map(e=>verify(docs,e))
 const relevant=verified.filter(e=>e.startOffsetUtf16!==null&&g.required.some(r=>r.documentId===e.documentId&&r.blockId===e.blockId&&e.quote.includes(r.quote)))
 const missed=g.required.filter(r=>!relevant.some(e=>e.documentId===r.documentId))
 const correct=!!a&&status==='COMPLETED'&&a.outcome===g.expected&&a.answer.trim()===g.value&&a.facts.every(f=>f.key==='result'&&f.value===g.value&&f.unit===null)
 const grounded=correct&&!missed.length&&relevant.length===verified.length
 return {taskId:g.task.taskId,status,answer:a,correct,grounded,verified,missed,required:g.required.length,recovered:g.required.length-missed.length,relevant:relevant.length,submitted:verified.length,precision:verified.length?relevant.length/verified.length:null,recall:1-missed.length/g.required.length}
}

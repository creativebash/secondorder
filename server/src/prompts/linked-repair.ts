import {z} from 'zod'
import {linked,fact,instructions} from './linked.ts'
const candidate=linked.shape.findings.element
const item=fact.omit({lineage:true}).extend({lineageAssessment:z.string().min(1).max(1200)})
export const focused=linked.extend({findings:z.array(candidate.omit({assumption:true}).extend({
 assumptions:z.array(z.string().min(1).max(1000)).max(4),evidence:z.array(item).min(2).max(4)
})).max(2)})
export const focusedPrompt=instructions+`
Correction: use only 5-10 consecutive words from a SINGLE printed line for each quote. Some pages interleave columns. Never join lines or restore split words. Copy exact substrings including conditionValue; avoid typography changes. Use two sources per finding if sufficient. Explicitly state assumptions as an array, empty only when none are required. For each lineageAssessment give a sentence describing what is known or why independence cannot be determined. No claim of independent replication. All string fields must contain text.`
export function expand(data:z.infer<typeof focused>){
 return {summary:data.summary,limitations:data.limitations,findings:data.findings.map(({assumptions,evidence,...h})=>({...h,assumption:assumptions.join(' '),evidence:evidence.map(({lineageAssessment,...e})=>({...e,lineage:{kind:'UNKNOWN' as const,dataset:null,relatedDocumentIds:[],explanation:lineageAssessment}}))}))}
}

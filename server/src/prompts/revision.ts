import {z} from 'zod'
import {fact} from './linked.ts'
import {second,challenge} from './orders.ts'
const revision=second.shape.revisions.element
export const verdict=revision.omit({comparisonIds:true,evidence:true}).extend({
 reused:revision.shape.evidence,
 external:z.array(fact.omit({lineage:true}).extend({lineageAssessment:z.string().min(1).max(1800)})).max(6),
 comparison:second.shape.comparisons.element.omit({observationIds:true,id:true}),
 limitations:second.shape.limitations
})
export const reviewInstructions=challenge+` A REFUTED verdict requires a COMPARABLE test. Describe the original prediction, matched conditions, and incompatible outcome in changedBecause. If no direct counterexample exists, never label evidence as a direct contradiction. Only assess the one selected hypothesis. Reused entries must cite O1 IDs of this hypothesis. In external include 1-3 atomic facts from B only if relevant, each with a unique verbatim prose phrase of 5-10 consecutive words within one printed line from its exact page. Copy the documentId with version and blockId. Use short phrases preserving case and punctuation. conditionValue must occur literally in that source quote. It anchors both the condition and the fact. Avoid numeric rankings. Explain the comparison across reused and external evidence including missing conditions. Distinguish independent data from reuse or theory. The server assigns O2 IDs. Include no empty strings. Each lineageAssessment must explain possible reuse or uncertainty. Inspect surrounding context for scope restrictions on every claim. Do not treat separate papers as proof of independence. Check all claims of comparable experiments. Use the exact selected hypothesis ID and cite only its original IDs in reused. Include a concrete nextTest.`
export function decodeVerdict(v:z.infer<typeof verdict>){
 const {reused,external,comparison,limitations,...rest}=v
 const observations=external.map((e,i)=>({id:'O2-'+(i+1),statement:e.statement,kind:e.kind,anchors:[e.source],lineage:{kind:'UNKNOWN',dataset:null,relatedDocumentIds:[],explanation:e.lineageAssessment},measurement:null,conditions:[{name:e.condition,label:e.condition,value:e.conditionValue,unit:null,missingReason:null,anchor:e.source}]}))
 const evidence=[...reused,...external.map((e,i)=>({observationId:observations[i].id,relation:e.relation,rationale:e.rationale,semanticSupport:e.semanticSupport}))]
 const observationIds=[...new Set(evidence.map(e=>e.observationId))]
 const comparisons=observationIds.length>=2?[{...comparison,id:'C2-1',observationIds}]:[]
 return second.parse({observations,comparisons,limitations,revisions:[{...rest,evidence,comparisonIds:comparisons.map(c=>c.id)}]})
}

import {z} from 'zod'
import {fact,outcomeKind} from './linked.ts'
import {second,challenge} from './orders.ts'
const revision=second.shape.revisions.element
export const verdict=revision.omit({comparisonIds:true,evidence:true}).extend({
 reused:revision.shape.evidence,
 external:z.array(fact.omit({lineage:true}).extend({lineageAssessment:z.string().min(1).max(1800)})).max(6),
 comparison:second.shape.comparisons.element.omit({observationIds:true,id:true}),
 limitations:second.shape.limitations
})
export const reviewInstructions=challenge+` A REFUTED verdict requires a COMPARABLE test. Describe the original prediction, matched conditions, and incompatible outcome in changedBecause. If no direct counterexample exists, never label evidence as a direct contradiction. Only assess the one selected hypothesis. Reused entries must cite O1 IDs of this hypothesis. In external include 1-3 atomic facts from B only if relevant, each with a unique verbatim prose phrase of 5-10 consecutive words within one printed line from its exact page. Copy the documentId with version and blockId. Use short phrases preserving case and punctuation. conditionValue must occur literally in that source quote. It anchors both the condition and the fact. Avoid numeric rankings. Explain the comparison across reused and external evidence including missing conditions. Distinguish independent data from reuse or theory. The server assigns O2 IDs. Include no empty strings. Each lineageAssessment must explain possible reuse or uncertainty. Inspect surrounding context for scope restrictions on every claim. Do not treat separate papers as proof of independence. Check all claims of comparable experiments. Use the exact selected hypothesis ID and cite only its original IDs in reused. Include a concrete nextTest.`
const match=z.enum(['MATCHED','DIFFERENT','UNKNOWN'])
const optionalMatch=z.enum(['MATCHED','DIFFERENT','UNKNOWN','NOT_APPLICABLE'])
const check=z.strictObject({
 outcomeKind,
 primaryId:revision.shape.evidence.element.shape.observationId,
 dimensions:z.strictObject({
  task:match,metric_definition:match,protocol:match,model:optionalMatch,
  context_length:optionalMatch,evidence_position:optionalMatch,other_controls:optionalMatch
 }),
 outcome:z.enum(['CONSISTENT','INCOMPATIBLE','NOT_TESTED','UNCLEAR']),
 metFalsifier:z.string().trim().min(1).max(2000).nullable(),
 incompatibleOutcome:z.string().trim().min(1).max(1800).nullable()
})
export const reviewWire=verdict.extend({
 external:z.array(verdict.shape.external.element.extend({check})).max(6)
})
export const checkedInstructions=reviewInstructions+`
Test the selected claim against its frozen falsification criterion. Keep the original relations for reused observations. For each external item, set check.primaryId to the reused O1 observation it tests. Compare the task, exact outcome metric, protocol, model, length scale, evidence position and remaining material controls for this pair. Use UNKNOWN for missing information. NOT_APPLICABLE is only for irrelevant dimensions. Include every material condition in materialConditionNames. COMPARABLE requires all material dimensions to match.
Classify what each external observation actually measures in outcomeKind. A single score (LEVEL), a gap (DIFFERENCE), a TREND, a THRESHOLD and the location of a maximum (PEAK_LOCATION) are distinct. An absolute length and a fraction of a model window are different scales unless the conversion is established. Testing a peak requires a sweep on that scale. Non-replication or lack of recovery alone cannot establish a contradiction.
Only a DIRECT external CONTRADICTS item may have outcome INCOMPATIBLE. For that item copy the exact satisfied criterion from the selected hypothesis's falsificationCriteria into metFalsifier. State the measured incompatible outcome and how it satisfies the falsifier in incompatibleOutcome. Otherwise use null for both fields. Cite a passage that states the result. For a compound legacy claim distinguish the clauses in changedBecause and identify exactly which prediction was tested. Give an actionable nextTest measuring the original outcome under controlled conditions. Explain uncertainty in words.`

export function decodeVerdict(v:z.infer<typeof verdict>,offset:{observations?:number;comparisons?:number}={}){
 const base=offset.observations??0, comparisonBase=offset.comparisons??0
 const {reused,external,comparison,limitations,...rest}=v
 const observations=external.map((e,i)=>({id:'O2-'+(base+i+1),statement:e.statement,kind:e.kind,anchors:[e.source],lineage:{kind:'UNKNOWN',dataset:null,relatedDocumentIds:[],explanation:e.lineageAssessment},measurement:null,conditions:[{name:e.condition,label:e.condition,value:e.conditionValue,unit:null,missingReason:null,anchor:e.source}]}))
 const evidence=[...reused,...external.map((e,i)=>({observationId:observations[i].id,relation:e.relation,rationale:e.rationale,semanticSupport:e.semanticSupport}))]
 const observationIds=[...new Set(evidence.map(e=>e.observationId))]
 const comparisons=observationIds.length>=2?[{...comparison,id:'C2-'+(comparisonBase+1),observationIds}]:[]
 return second.parse({observations,comparisons,limitations,revisions:[{...rest,evidence,comparisonIds:comparisons.map(c=>c.id)}]})
}

export function reviewReasons(revision:{proposedStatus?:string,status:string,changedBecause:string,residualUncertainty:string},comparison?:string){
 if((revision.proposedStatus??revision.status)!=='REFUTED')return []
 const reasons:string[]=[]
 if(comparison!=='COMPARABLE')reasons.push('The comparison does not establish that the studies tested the same conditions.')
 if(/\b(?:no|without|lacks?|failed to find)\b[^.!?]{0,85}\b(?:counter[- ]?example|contradiction|refutation)\b/i.test(revision.changedBecause+' '+revision.residualUncertainty))reasons.push('The written assessment says it found no direct counterexample.')
 return reasons
}

type EvidenceLink={observationId:string;relation:string;semanticSupport:string}
type PairCheck={
 observationId:string
 primaryId:string
 outcomeKind:string
 dimensions:Record<string,string>
 outcome:string
 metFalsifier:string|null
 incompatibleOutcome:string|null
}
type ReviewResult={
 revision:Parameters<typeof reviewReasons>[0]&{
  validationReasons:string[]
  evidence?:EvidenceLink[]
  hypothesisId?:string
  expectedOutcomeKind?:string|null
  checks?:PairCheck[]
 }
 comparison?:{status:string;explanation?:string;materialConditionNames?:string[]}|null
 originalEvidence?:EvidenceLink[]
 falsificationCriteria?:string[]
 evidence?:{id:string;statement:string;integrity:string}[]
}

const missingCounterexample='No verified external observation directly contradicts the selected prediction.'
const partialMatch=/\b(?:only partially matched|partially matched|not (?:directly |fully )?comparable|different task families|do not share the same|no (?:direct |like-for-like )?comparison)\b/i

function pairStatus(check:PairCheck,material:string[],expected?:string|null){
 if(check.outcomeKind==='UNKNOWN'||expected==='UNKNOWN')return 'UNKNOWN'
 if(expected&&check.outcomeKind!==expected)return 'INCOMPARABLE'
 const required=['task','metric_definition','protocol',...material.map(name=>{
  if(name==='architecture'||name==='model_size')return 'model'
  if(name==='metric_unit')return 'metric_definition'
  return Object.hasOwn(check.dimensions,name)?name:'other_controls'
 })]
 if(Object.values(check.dimensions).includes('DIFFERENT'))return 'INCOMPARABLE'
 if(Object.values(check.dimensions).includes('UNKNOWN')||required.some(k=>check.dimensions[k]!=='MATCHED'))return 'UNKNOWN'
 return 'COMPARABLE'
}

// Saved dossiers and new challenges use the same checks. Keep the model's
// original comparison, links and narrative available for inspection.
export function reviewedOutcome({revision,comparison,evidence,originalEvidence,falsificationCriteria}:ReviewResult){
 const proposed=revision.proposedStatus??revision.status
 const links=revision.evidence??[]
 const external=links.filter(e=>e.observationId.startsWith('O2-'))
 const direct=external.filter(e=>e.relation==='CONTRADICTS'&&e.semanticSupport==='DIRECT')
 const pairs=(revision.checks??[]).map(check=>({...check,status:pairStatus(check,comparison?.materialConditionNames??[],revision.expectedOutcomeKind)}))
 const explanation=comparison?.explanation??''
 let comparability=comparison?.status??'UNKNOWN'
 if(comparability==='COMPARABLE'){
  if(partialMatch.test(explanation))comparability='CONDITIONAL'
  else if(pairs.length&&pairs.every(c=>c.status==='INCOMPARABLE'))comparability='INCOMPARABLE'
  else if(pairs.some(c=>c.status==='INCOMPARABLE'))comparability='CONDITIONAL'
  else if(pairs.some(c=>c.status==='UNKNOWN'))comparability='UNKNOWN'
 }
 const reasons=revision.validationReasons.map(r=>r==='no direct counterexample'?missingCounterexample:r)
 reasons.push(...reviewReasons(revision,comparability))
 if(proposed==='REFUTED'){
  if(revision.expectedOutcomeKind&&pairs.some(c=>c.outcomeKind!==revision.expectedOutcomeKind&&direct.some(e=>e.observationId===c.observationId)))
   reasons.push('The proposed counterexample measures a different outcome from the frozen prediction.')
  if(!direct.length)reasons.push(missingCounterexample)
  if(links.some(e=>e.observationId.startsWith('O1-')&&e.relation==='CONTRADICTS')&&!direct.length)
   reasons.push('The contradiction label refers to original evidence. It cannot serve as an external counterexample.')
  if(revision.checks&&!direct.some(e=>pairs.some(c=>c.observationId===e.observationId&&
   c.status==='COMPARABLE'&&c.outcome==='INCOMPATIBLE'&&c.incompatibleOutcome?.trim()&&c.metFalsifier&&
   falsificationCriteria?.some(f=>f.trim()===c.metFalsifier)&&
   c.primaryId.startsWith('O1-')&&links.some(l=>l.observationId===c.primaryId))))
   reasons.push('Refutation requires a matched external result that conflicts with the frozen prediction on the same measure.')
 }
 const warnings=[...new Set(reasons)]
 const assessment=warnings.length?'INCONCLUSIVE':revision.status
 const cited=(evidence??[]).filter(o=>links.some(e=>e.observationId===o.id)&&['EXACT','NORMALIZED'].includes(o.integrity))
 const primary=cited.filter(o=>o.id.startsWith('O1-')).map(o=>({
  ...o,relation:originalEvidence?.find(e=>e.observationId===o.id)?.relation
 }))
 const additional=cited.filter(o=>o.id.startsWith('O2-'))
 const positionGap=assessment==='INCONCLUSIVE'&&proposed==='REFUTED'&&!direct.length&&
  primary.some(o=>/lost.in.the.middle|middle (?:penalty|effect)/i.test(o.statement)&&/window/i.test(o.statement))&&
  /relative (?:input )?length|length normalization/i.test(explanation)&&/absolute/i.test(explanation)
 const performance=primary.find(o=>/maintain|sustain/i.test(o.statement)&&/performance|accuracy/i.test(o.statement)&&/claim|advertis/i.test(o.statement))
 const summary=positionGap
  ? [performance?.statement,'Overall accuracy can fall as inputs grow even while the gap between middle and edge accuracy shrinks. The cited comparisons cannot establish where that gap peaks as a fraction of the context window.'].filter(Boolean).join(' ')
  : warnings.length?warnings[0]:revision.changedBecause
 const nextTest=positionGap
  ? 'For each model, test the same task at 25%, 50%, 75% and 100% of its available input window. At each length, move the same evidence between the beginning, middle and end while keeping distractor count and content type fixed. Report overall accuracy separately from the gap between average edge accuracy and middle accuracy. Compare the gap across lengths with uncertainty intervals.'
  : undefined
 return {assessment,warnings,comparability,pairs,summary,nextTest,primary,additional}
}

export function studySummary(study:{
 created:string;papers:string[];closed:boolean
 runs:{stage:string;created:string;selection?:string[];events:{at:string;kind:string;result?:unknown}[]}[]
}){
 const last=study.runs.at(-1)
 const event=last?.events.at(-1)
 const report=study.runs.find(run=>run.stage==='challenge'&&run.events.at(-1)?.kind==='COMPLETED')
 const result=report?.events.at(-1)?.result as ReviewResult|undefined
 const status=event?.kind??'DRAFT'
 const phase=report?'Report ready':!last?'Draft':
  ['FAILED','CANCELLED','INTERRUPTED'].includes(status)?'Needs attention':
  study.closed?'Closed':'In progress'
 return {
  status,phase,finished:!!report,updatedAt:event?.at??last?.created??study.created,
  paperCount:new Set([...study.papers,...(report?.selection??[])]).size,
  assessment:result?.revision?reviewedOutcome(result).assessment:undefined
 }
}

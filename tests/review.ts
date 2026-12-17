import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewedOutcome} from '../shared/src/review.ts'
import {format} from '../server/src/live.ts'
import {reviewWire,decodeVerdict} from '../server/src/prompts/revision.ts'
import {linkedWire} from '../server/src/prompts/linked.ts'

const primary={observationId:'O1-1-1',relation:'SUPPORTS',semanticSupport:'DIRECT'}
const external={observationId:'O2-1',relation:'CONTRADICTS',semanticSupport:'DIRECT'}
const comparison={status:'COMPARABLE',explanation:'Same task and conditions',materialConditionNames:['context_length']}
const revision={status:'REFUTED',changedBecause:'Opposite result.',residualUncertainty:'Other models untested.',validationReasons:[],evidence:[primary,external]}
const dimensions={task:'MATCHED',metric_definition:'MATCHED',protocol:'MATCHED',model:'MATCHED',context_length:'MATCHED',evidence_position:'MATCHED',other_controls:'NOT_APPLICABLE'}
const criterion='The maximum occurs beyond half the window.'
const check={primaryId:primary.observationId,observationId:external.observationId,dimensions,outcomeKind:'PEAK_LOCATION',outcome:'INCOMPATIBLE',metFalsifier:criterion,incompatibleOutcome:'The maximum occurs at a higher fraction.'}

test('a matched direct counterexample must measure the frozen outcome and reference the tested pair',()=>{
 const assess=(item:typeof check)=>reviewedOutcome({comparison,falsificationCriteria:[criterion],revision:{...revision,expectedOutcomeKind:'PEAK_LOCATION',checks:[item]}}).assessment
 assert.equal(assess(check),'REFUTED')
 for(const changed of [{metFalsifier:'Something else'},{outcomeKind:'LEVEL'},{outcomeKind:'TREND'},{outcome:'NOT_TESTED'},{primaryId:'O1-9'},{observationId:'O2-2'},{incompatibleOutcome:''},
  {dimensions:{...dimensions,task:'DIFFERENT'}},{dimensions:{...dimensions,metric_definition:'UNKNOWN'}},{dimensions:{...dimensions,context_length:'NOT_APPLICABLE'}}]){
  assert.equal(assess({...check,...changed}),'INCONCLUSIVE')
 }
})

test('saved proposals keep original evidence roles and distinguish absolute accuracy from a position penalty',()=>{
 const result={comparison:{...comparison,explanation:'Only partially matched. Relative length and absolute length differ.'},
  revision:{...revision,validationReasons:['no direct counterexample'],evidence:[{...primary,relation:'CONTRADICTS'},{...external,relation:'SUPPORTS'}]},
  originalEvidence:[primary],evidence:[{id:primary.observationId,statement:'The middle penalty peaks near half the window.',integrity:'NORMALIZED'},
   {id:external.observationId,statement:'Low overall accuracy.',integrity:'EXACT'}]}
 const before=structuredClone(result)
 const review=reviewedOutcome(result)
 assert.equal(review.assessment,'INCONCLUSIVE')
 assert.equal(review.comparability,'CONDITIONAL')
 assert.equal(review.primary[0].relation,'SUPPORTS')
 assert.match(review.summary,/middle and edge/)
 assert.match(review.nextTest!,/middle accuracy/)
 assert.deepEqual(result,before)
})

test('provider schemas require an outcome for the finding and a comparison per external observation',()=>{
 assert.ok(format(linkedWire).properties.findings.items.required.includes('outcomeKind'))
 const item=format(reviewWire).properties.external.items
 assert.ok(item.required.includes('check'))
 assert.ok(item.properties.check.required.includes('dimensions'))
 assert.ok(item.properties.check.properties.dimensions.required.includes('metric_definition'))
})

test('a follow-up challenge numbers new observations and comparisons after the prior revision',()=>{
 const source={documentId:'arxiv:2401.10001v1',blockId:'p0001',quote:'a short verbatim quote'}
 const fact={source,statement:'The model reports a lower accuracy at longer inputs.',kind:'REPORTED_CLAIM' as const,condition:'context_length',conditionValue:'32K',
  lineage:{kind:'UNKNOWN' as const,dataset:null,relatedDocumentIds:[],explanation:'Separate paper.'},relation:'SUPPORTS' as const,semanticSupport:'DIRECT' as const,rationale:'Reports the frozen outcome.'}
 const check={outcomeKind:'LEVEL' as const,primaryId:'O1-1-1',dimensions:{task:'MATCHED' as const,metric_definition:'MATCHED' as const,protocol:'MATCHED' as const,model:'UNKNOWN' as const,context_length:'DIFFERENT' as const,evidence_position:'NOT_APPLICABLE' as const,other_controls:'UNKNOWN' as const},outcome:'NOT_TESTED' as const,metFalsifier:null,incompatibleOutcome:null}
 const verdict={reused:[{observationId:'O1-1-1',relation:'SUPPORTS' as const,semanticSupport:'DIRECT' as const,rationale:'Same finding.'}],
  external:[{...fact,lineageAssessment:'Separate paper with its own benchmark.',check}],
  comparison:{status:'CONDITIONAL' as const,materialConditionNames:['context_length' as const],explanation:'Different length scale.'},
  limitations:['Small set.'],hypothesisId:'H-1',status:'INCONCLUSIVE' as const,revisedClaim:'Narrower claim.',revisedScope:'Same task.',changedBecause:'Different length scale.',
  noveltyAssessment:'NOT_ASSESSED' as const,residualUncertainty:'Few papers.',nextTest:{question:'Does it hold?',setup:'Run a matched sweep.',controlledVariables:['model'],outcomeThatChangesVerdict:'A matched counterexample.'}}
 const first=decodeVerdict(verdict)
 assert.equal(first.observations[0].id,'O2-1')
 assert.equal(first.comparisons[0].id,'C2-1')
 const second=decodeVerdict(verdict,{observations:3,comparisons:1})
 assert.equal(second.observations[0].id,'O2-4')
 assert.equal(second.comparisons[0].id,'C2-2')
 assert.equal(second.revisions[0].evidence.find(e=>e.observationId==='O2-4')?.relation,'SUPPORTS')
})

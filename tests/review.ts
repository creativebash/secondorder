import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewedOutcome} from '../shared/src/review.ts'
import {format} from '../server/src/live.ts'
import {reviewWire} from '../server/src/prompts/revision.ts'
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

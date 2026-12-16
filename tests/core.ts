import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtempSync,existsSync} from 'node:fs'
import {document,pack} from '../server/src/corpus.ts'
import {verify,compare,query,fixtureRun} from '../server/src/evidence.ts'
import {parse} from '../server/src/prompts/smoke.ts'
import {paperSearchPrompt,paperSearchSchema} from '../server/src/paper-search.ts'
import {stable,save} from '../shared/src/core.ts'
const a=document('a',['😀 Cafe\u0301  x. aa aa'],'1'),b=document('b',['batch 4'],'2'),c=document('c',['batch 8'],'3')
const anchor=(documentId:string,quote:string)=>({documentId,quote,blockId:'p0001'})
test('NFC, whitespace and original UTF16 offsets',()=>{
 const r=verify([a],anchor('a','Café x'))
 assert.equal(r.textIntegrity,'NORMALIZED')
 assert.equal(a.blocks[0].text.slice(r.startOffsetUtf16!,r.endOffsetUtf16!),'Cafe\u0301  x')
})
test('invalid and repeated anchors',()=>{
 for(const [q,status] of [['aa','AMBIGUOUS'],['x!','NOT_FOUND'],['😀','EXACT']])assert.equal(verify([a],anchor('a',q)).textIntegrity,status)
 assert.equal(verify([a],anchor('z','x')).textIntegrity,'INVALID_REFERENCE')
 assert.throws(()=>verify([a],anchor('a',' ')))
})
test('identity and immutability',()=>{
 assert.equal(stable({b:2,a:1}),'{"a":1,"b":2}')
 assert.throws(()=>pack([a,a]))
 const d=structuredClone(a);d.blocks[0].text='tampered';assert.throws(()=>pack([d]))
 assert.throws(()=>document('bad',[''],'x'))
})
test('conditions and search constraints',()=>{
 assert.equal(compare([{batch:'4'},{batch:'8'}],['batch']),'INCOMPARABLE')
 assert.equal(compare([{batch:null},{batch:'8'}],['batch']),'UNKNOWN')
 assert.throws(()=>query('https://example.org'))
})
test('terminal schema',()=>{
 const response=(text:string)=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]})
 assert.deepEqual(parse(response('{"sum":5}')),{sum:5})
 for(const r of [response(''),response('{"sum":5,"x":1}'),{...response('{"sum":5}'),status:'incomplete'},{status:'completed',output:[]}])assert.throws(()=>parse(r))
})
test('paper search accepts descriptive rationales and asks Savant to keep them concise',()=>{
 const rationale='A detailed rationale. '.repeat(17)
 const parsed=paperSearchSchema.parse({queries:[{query:'symptom triage language model',intent:'PRIMARY',rationale}]})
 assert.equal(parsed.queries[0].rationale.length,rationale.length)
 assert.ok(rationale.length>300)
 assert.match(paperSearchPrompt,/no longer than 250 characters/)
})
test('freeze before search, disjoint challenge and downgrade',async()=>{
 const dir=mkdtempSync('/tmp/secondorder-')
 const result=await fixtureRun(dir,[a,b],()=>({id:'H-1',claim:'fixture',support:'batch size',disconfirm:'batch limits',anchors:[anchor('a','😀'),anchor('b','batch 4')]}),()=>{
 assert.ok(existsSync(dir+'/order1.json'));assert.throws(()=>save(dir+'/order1.json',{}));return [c]
 },input=>{assert.equal(input.length,3);return {id:'H-1',claim:'changed',status:'REFUTED',anchors:[anchor('c','batch 2')]}})
 assert.equal(result.status,'INCONCLUSIVE')
})
import {generate,retrieve,score} from '../server/src/eval/ledger.ts'
test('development records deterministic and all required evidence locatable',()=>{
 const {docs,gold}=generate()
 assert.deepEqual(docs,generate().docs)
 assert.notDeepEqual(docs,generate(42).docs)
 for(const task of gold){
 assert.equal(score(docs,task,task[1],task[2]).grounded,true)
 assert.equal(score(docs,task,'wrong',task[2]).grounded,false)
 assert.equal(score(docs,task,task[1],[]).precision,null)
 assert.equal(score(docs,task,task[1],[task[2][0],task[2][0]]).recall,1/task[2].length)
 }
 assert.equal(retrieve(docs,gold[0][0],1).selected.length,0)
 assert.equal(retrieve(docs,gold[0][0],96000).selected.length,docs.length)
})
import {corpus,format} from '../server/src/live.ts'
import {first,second} from '../server/src/prompts/orders.ts'
import {watchForCancellation} from '../server/src/cancellation.ts'
test('operator cancellation is observable and listeners are disposed',()=>{
 for(const interrupt of ['SIGINT','SIGTERM'] as const){
  const source=new EventEmitter(),watch=watchForCancellation(source)
  assert.equal(source.listenerCount('SIGINT'),1)
  assert.equal(source.listenerCount('SIGTERM'),1)
  source.emit(interrupt)
  assert.equal(watch.signal.aborted,true)
  assert.equal((watch.signal.reason as Error).message,interrupt)
  watch.dispose()
  assert.equal(source.listenerCount('SIGINT'),0)
  assert.equal(source.listenerCount('SIGTERM'),0)
 }
})
test('provider schema keeps strict objects and local cardinality rules',()=>{
 for(const schema of [first,second]){
 const json=format(schema)
 assert.equal(json.additionalProperties,false)
 assert.deepEqual(json.required,Object.keys(json.properties))
 }
 const empty={summary:'insufficient',observations:[],hypotheses:[],comparisons:[],limitations:[]}
 assert.ok(first.safeParse(empty).success)
 assert.ok(!first.safeParse({...empty,confidence:1}).success)
 assert.ok(!first.safeParse({...empty,comparisons:[{id:'c',status:'UNKNOWN',materialConditionNames:[],observationIds:[],explanation:'empty'}]}).success)
 assert.throws(()=>corpus('../.env'))
})
import {repairWire} from '../server/src/prompts/orders.ts'
test('repair schema mandates a source object without provider array bounds',()=>{
 const item=format(repairWire).properties.observations.items
 assert.ok(item.required.includes('primaryAnchor'))
 assert.equal(item.properties.primaryAnchor.type,'object')
 assert.deepEqual(item.properties.primaryAnchor.required,['documentId','blockId','quote'])
})
import {linked,linkedWire,decodeLinkedWire,decodeLinked,instructions as linkedInstructions} from '../server/src/prompts/linked.ts'
import {freeze} from '../server/src/validate.ts'
import {read} from '../server/src/live.ts'
import {chdir,cwd} from 'node:process'
test('nested fixture links sources and condition fields, rejects unsupported values',()=>{
 const docs=[document('synthetic:a',['Testing batch four with fixed controls.'],'raw1'),document('synthetic:b',['Testing batch eight with fixed controls.'],'raw2')]
 const evidence=docs.map((d,i)=>({source:anchor(d.id,d.blocks[0].text),condition:'batch_size',conditionValue:i?'eight':'four',kind:'METHOD',statement:'protocol',lineage:{kind:'UNKNOWN',dataset:null,relatedDocumentIds:[],explanation:'missing'},semanticSupport:'DIRECT',relation:'QUALIFIES',rationale:'different batch'}))
 const value=linked.parse({summary:'fixture',limitations:[],findings:[{title:'fixture',type:'METHODOLOGICAL_CONFLICT',claim:'conditions differ',scope:'fixture',evidence,inference:'batch differs',assumption:'fixed controls',comparability:'INCOMPARABLE',comparisonReason:'batch differs',falsifier:'same batch',uncertainty:'protocol',support:{query:'batch comparison',rationale:'control'},disconfirm:{query:'batch equivalence',rationale:'check'}}]})
 const emptyDataset=structuredClone(value)
 const wire=linkedWire.parse({...value,findings:[{...value.findings[0],outcomeKind:'DIFFERENCE',
  evidence:{primary:evidence[0],secondary:evidence[1],additionalOne:null,additionalTwo:null}}]})
 const decoded=decodeLinked(decodeLinkedWire(wire))
 assert.equal(decoded.hypotheses[0].outcomeKind,'DIFFERENCE')
 emptyDataset.findings[0].evidence[0].lineage.dataset=''
 const paths:string[]=[]
 const normalized=decodeLinked(linked.parse(emptyDataset),paths)
 assert.equal(normalized.observations[0].lineage.dataset,null)
 assert.deepEqual(paths,['findings.0.evidence.0.lineage.dataset'])
 assert.match(linkedInstructions,/lineage\.dataset to null; never use an empty string/)
 const old=cwd()
 try{
 chdir(mkdtempSync('/tmp/linked-'))
 for(const valid of [true,false]){
 if(!valid)value.findings[0].evidence[0].conditionValue='sixteen'
 freeze('fixture',docs,String(valid),decodeLinked(value))
 const snapshot=read('data/runs/'+valid+'/order1.json')
 assert.deepEqual(snapshot.selectedHypothesisIds,valid?['H-1']:[])
 assert.equal(snapshot.comparisons[0].check,'INCOMPARABLE')
 }
 }finally{chdir(old)}
})
import {decodeVerdict,verdict} from '../server/src/prompts/revision.ts'
test('external revision keeps original IDs and external evidence provenance',()=>{
 const v=verdict.parse({hypothesisId:'H-1',status:'QUALIFIED',revisedClaim:'limited',revisedScope:'batch four',changedBecause:'different batch',noveltyAssessment:'NOT_ASSESSED',residualUncertainty:'device',nextTest:null,limitations:[],
 reused:[{observationId:'O1-1-1',relation:'SUPPORTS',semanticSupport:'DIRECT',rationale:'original'}],
 external:[{source:anchor('synthetic:b','testing batch eight'),condition:'batch_size',conditionValue:'eight',statement:'other batch',kind:'METHOD',lineageAssessment:'unknown',relation:'QUALIFIES',semanticSupport:'DIRECT',rationale:'different conditions'}],
 comparison:{status:'INCOMPARABLE',materialConditionNames:['batch_size'],explanation:'batch differs'}})
 const result=decodeVerdict(v)
 assert.deepEqual(result.comparisons[0].observationIds,['O1-1-1','O2-1'])
 assert.equal(result.observations[0].lineage.kind,'UNKNOWN')
 assert.equal(result.observations[0].conditions[0].anchor?.documentId,'synthetic:b')
 assert.equal(result.revisions[0].hypothesisId,'H-1')
})
import {refutationFailure} from '../server/src/evidence.ts'
test('qualifications and primary-only conflicts cannot establish external refutation',()=>{
 const ids=new Set(['O2-1'])
 const qualification={observationId:'O2-1',relation:'QUALIFIES',semanticSupport:'DIRECT'}
 const conflict={...qualification,relation:'CONTRADICTS'}
 assert.equal(refutationFailure('REFUTED',[qualification],ids),'no direct counterexample')
 assert.ok(refutationFailure('REFUTED',[{...conflict,observationId:'O1-1'}],ids))
 assert.ok(refutationFailure('REFUTED',[{...conflict,semanticSupport:'INFERRED'}],ids))
 assert.equal(refutationFailure('REFUTED',[conflict],ids),null)
 assert.equal(refutationFailure('QUALIFIED',[qualification],ids),null)
})
import {suite} from '../server/src/eval/tasks.ts'
import {evaluate} from '../server/src/eval/scorer.ts'
test('controls, correction boundary, duplicate lineage and missing fields',()=>{
 const {gold,docs}=suite(false)
 assert.deepEqual(gold.map(g=>g.value),['BF16/8192','Fern-dhwqmk/25','NO','batch','REFUTED','1','batch'])
 assert.equal(gold[6].expected,'UNKNOWN')
 assert.ok(gold[2].required.some(a=>a.quote.includes('24 ms')))
 assert.equal(evaluate(docs,gold[0],null,'FAILED').precision,null)
 assert.equal(evaluate(docs,gold[0],null,'FAILED').grounded,false)
 const control=gold[0],answer={taskId:control.task.taskId,answer:control.value,outcome:'ANSWERED' as const,facts:[],evidence:control.required,explanation:'fixture',missingInformation:[]}
 assert.ok(evaluate(docs,control,{answers:[answer]},'COMPLETED').grounded)
 assert.ok(!evaluate(docs,control,{answers:[answer]},'PROTOCOL_VIOLATION').grounded)
 assert.ok(!evaluate(docs,control,{answers:[answer,answer]},'COMPLETED').grounded)
})

import {reviewReasons} from '../shared/src/review.ts'
import sample from '../client/src/context-window.json' with {type:'json'}
test('recorded context-window case exposes its audit gap and actual request usage',()=>{
 assert.equal(sample.proposedStatus,'REFUTED')
 assert.equal(sample.assessment,'INCONCLUSIVE')
 assert.equal(sample.papers.length,129)
 assert.equal(sample.papers.filter(p=>p.role==='PRIMARY').length,100)
 assert.equal(sample.papers.filter(p=>p.role==='EXTERNAL').length,29)
 assert.deepEqual(sample.calls.map(c=>c.inputTokens),[2092633,2762886])
 assert.equal(sample.evidence.filter(e=>e.id.startsWith('O2-')).length,3)
 assert.equal(sample.comparison,'CONDITIONAL')
 assert.equal(sample.pages,2628)
 assert.equal(sample.papers.reduce((sum,p)=>sum+p.pages,0),sample.pages)
 assert.equal(new Set(sample.papers.map(p=>p.id)).size,129)
 for(const e of sample.evidence){
  const paper=sample.papers.find(p=>p.id===e.paper)
  assert.ok(paper&&e.page>0&&e.page<=paper.pages)
  assert.equal(paper.role,e.stage==='ORDER1'?'PRIMARY':'EXTERNAL')
 }
 assert.equal(sample.evidence.find(e=>e.id==='O1-1-2')?.relation,'SUPPORTS')
 assert.ok(sample.evidence.every(e=>typeof e.quote==='string'&&e.quote.length>0&&e.quote.length<=500))
 assert.ok(sample.evidence.every(e=>!('text' in e)&&!('blocks' in e)))
 assert.deepEqual(reviewReasons({status:'REFUTED',changedBecause:'Matched cases directly contradict the claim.',residualUncertainty:'Other populations remain untested.'},'COMPARABLE'),[])
})

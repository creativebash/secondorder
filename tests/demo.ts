import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const data=JSON.parse(readFileSync(new URL('../client/src/context-window.json',import.meta.url),'utf8'))
const hex64=/^[0-9a-f]{64}$/
const iso=(value:string)=>/^\d{4}-\d{2}-\d{2}T/.test(value)&&!Number.isNaN(Date.parse(value))

test('recorded demo evidence keeps a verbatim quote and separate trust labels',()=>{
 assert.ok(iso(data.recordedAt))
 assert.equal(typeof data.model,'string')
 assert.equal(data.papers.reduce((sum:number,p:any)=>sum+p.pages,0),data.pages)
 const paperPages=new Map<string,number>(data.papers.map((paper:any)=>[String(paper.id),Number(paper.pages)]))
 const findingIds=new Set(data.findings.map((finding:any)=>finding.id))
 const ids=new Set<string>()
 for(const item of data.evidence){
  assert.ok(!ids.has(item.id),'duplicate evidence id '+item.id)
  ids.add(item.id)
  assert.ok(typeof item.quote==='string'&&item.quote.trim().length>0&&item.quote.length<=500,item.id+' quote')
  assert.ok(['EXACT','NORMALIZED'].includes(item.integrity),item.id+' text integrity')
  assert.ok(['SUPPORTS','CONTRADICTS','QUALIFIES'].includes(item.relation),item.id+' relation')
  assert.ok(['DIRECT','INFERRED','CONFLICTING','INSUFFICIENT','NOT_ASSESSED'].includes(item.semanticSupport),item.id+' support')
  assert.ok(findingIds.has(item.findingId),item.id+' finding')
  assert.ok(paperPages.has(item.paper),item.id+' paper')
  assert.ok(Number.isInteger(item.page)&&item.page>=1&&item.page<=paperPages.get(item.paper)!,item.id+' page')
  assert.ok(Number.isInteger(item.startOffsetUtf16)&&item.endOffsetUtf16>item.startOffsetUtf16,item.id+' offsets')
  assert.ok(hex64.test(item.blockId)||/^p\d+$/.test(item.blockId),item.id+' block id')
  assert.ok(Array.isArray(item.conditions),item.id+' conditions')
  assert.ok(['EMPIRICAL_RESULT','REPORTED_CLAIM','THEORETICAL_RESULT','METHOD','REVIEW','LIMITATION'].includes(item.kind),item.id+' kind')
  assert.ok(['ORIGINAL_EXPERIMENT','REPLICATION','REUSED','THEORETICAL','SECONDARY','UNKNOWN'].includes(item.lineage.kind),item.id+' lineage')
 }
 for(const finding of data.findings){
  for(const id of finding.evidenceIds)assert.ok(ids.has(id),'finding references missing evidence '+id)
 }
})

test('recorded demo receipts, revision and search audit are complete and internally consistent',()=>{
 assert.equal(data.calls.length,2)
 const [first,second]=data.calls
 assert.equal(first.stage,'ORDER1')
 assert.equal(second.stage,'ORDER2')
 for(const call of data.calls){
  assert.ok(iso(call.startedAt)&&iso(call.endedAt))
  assert.ok(Date.parse(call.endedAt)>=Date.parse(call.startedAt))
  assert.ok(call.inputTokens>0&&call.outputTokens>0)
  for(const key of ['promptSha256','schemaSha256','requestSha256'])assert.match(call[key],hex64,key)
 }
 assert.ok(first.inputTokens<second.inputTokens,'Order 2 rereads the primary papers and adds external ones')
 const findingIds=new Set(data.findings.map((finding:any)=>finding.id))
 assert.ok(findingIds.has(data.revision.hypothesisId))
 assert.ok(['UNCHANGED','STRENGTHENED','QUALIFIED','WEAKENED','REFUTED','INCONCLUSIVE'].includes(data.revision.proposedStatus))
 assert.ok(['UNCHANGED','STRENGTHENED','QUALIFIED','WEAKENED','REFUTED','INCONCLUSIVE'].includes(data.revision.publishedStatus))
 assert.ok(data.revision.revisedClaim&&data.revision.changedBecause&&data.revision.residualUncertainty)
 const evidenceIds=new Set(data.evidence.map((item:any)=>item.id))
 for(const comparison of data.comparisons){
  assert.ok(comparison.materialConditionNames.length>0)
  for(const id of comparison.observationIds)assert.ok(evidenceIds.has(id),'comparison references missing observation '+id)
 }
 assert.match(data.searchAudit.order1Hash,hex64)
 assert.match(data.searchAudit.externalCorpus,hex64)
 assert.ok(iso(data.searchAudit.externalFrozenAt))
 assert.ok(data.searchAudit.queries.length>0)
 for(const query of data.searchAudit.queries)assert.ok(['SUPPORT','DISCONFIRM','PRIMARY'].includes(query.intent))
 assert.ok(data.proposedStatus!==data.assessment?data.reviewReasons.length>0:true,'an adjusted status needs a recorded reason')
})

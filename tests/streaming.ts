import test from 'node:test'
import assert from 'node:assert/strict'
import {streamedSearchAngles} from '../client/src/streaming.ts'

test('streaming search output reveals only complete schema-shaped suggestions',()=>{
 const first='{"queries":[{"query":"LLM symptom triage","intent":"PRIMARY","rationale":"Targets evaluations across patient symptoms."}'
 assert.deepEqual(streamedSearchAngles(first),[
  {query:'LLM symptom triage',intent:'PRIMARY',rationale:'Targets evaluations across patient symptoms.'}
 ])
 const second=first+',{"query":"dialogue safety","intent":"DISCONFIRM","rationale":"Looks for evidence that challenges the main claim."}]}'
 assert.deepEqual(streamedSearchAngles(second),[
  {query:'LLM symptom triage',intent:'PRIMARY',rationale:'Targets evaluations across patient symptoms.'},
  {query:'dialogue safety',intent:'DISCONFIRM',rationale:'Looks for evidence that challenges the main claim.'}
 ])
})

test('stream parser handles escaped quotes and ignores malformed or unsupported fields',()=>{
 const text='{"queries":[{"query":"model safety","intent":"SUPPORT","rationale":"Looks for \\"direct\\" support."},{"query":"bad/query","intent":"PRIMARY","rationale":"Invalid query characters."},{"query":"extra field","intent":"PRIMARY","rationale":"Not accepted","confidence":"high"}]}'
 assert.deepEqual(streamedSearchAngles(text),[
  {query:'model safety',intent:'SUPPORT',rationale:'Looks for "direct" support.'}
 ])
})

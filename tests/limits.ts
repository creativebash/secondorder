import test from 'node:test'
import assert from 'node:assert/strict'
import {z} from 'zod'
import {preview} from '../server/src/live.ts'
import {accessMode, MAX_REQUEST_INPUT_TOKENS} from '../server/src/limits.ts'

test('access mode distinguishes paid, local session and free window',()=>{
 assert.equal(accessMode({SECONDORDER_PAID_ACCESS:'1'}),'PAID')
 assert.equal(accessMode({SECONDORDER_LOCAL_SESSION:'1',SECONDORDER_BUDGET_ROOT:'data'}),'SESSION')
 assert.equal(accessMode({}),'FREE_WINDOW')
})

test('Order 2 uses max reasoning while earlier stages use high',()=>{
 assert.equal(preview('ORDER1','Instructions',{A:[]},z.object({})).request.reasoning.effort,'high')
 assert.equal(preview('ORDER2','Instructions',{A:[],B:[]},z.object({})).request.reasoning.effort,'max')
})

test('a 3.5M-scale request passes the 3.8M preflight guard with the 96k output allowance',()=>{
 const p=preview('ORDER1','Instructions',{A:[{id:'doc',text:'a'.repeat(11_000_000)}]},z.object({ok:z.boolean()}))
 assert.equal(p.max_output_tokens,96_000)
 assert.equal(MAX_REQUEST_INPUT_TOKENS,3_800_000)
 assert.ok(p.estimatedInputTokens>3_400_000)
 assert.ok(p.estimatedInputTokens<MAX_REQUEST_INPUT_TOKENS)
})

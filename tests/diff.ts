import test from 'node:test'
import assert from 'node:assert/strict'
import {wordDiff} from '../shared/src/diff.ts'

const rebuilt=(before:string,after:string)=>{
 const tokens=wordDiff(before,after)
 return {
  before:tokens.filter(token=>token.type!=='ins').map(token=>token.text).join(''),
  after:tokens.filter(token=>token.type!=='del').map(token=>token.text).join(''),
  inserted:tokens.filter(token=>token.type==='ins').map(token=>token.text).join(''),
  deleted:tokens.filter(token=>token.type==='del').map(token=>token.text).join('')
 }
}

test('word diff marks only real insertions and deletions',()=>{
 const before='H-1 is refuted as a general rule.'
 const after='H-1 is not refuted as a general rule by B.'
 const result=rebuilt(before,after)
 assert.equal(result.before,before)
 assert.equal(result.after,after)
 assert.ok(result.inserted.includes('not')&&result.inserted.includes('by B'))
})

test('word diff is a no-op for identical text and never loses content',()=>{
 assert.deepEqual(wordDiff('same claim','same claim'),[{type:'same',text:'same claim'}])
 for(const [before,after] of [['a b c','a x c d'],['one two','one  two'],['','added words']]){
  const result=rebuilt(before,after)
  assert.equal(result.before,before)
  assert.equal(result.after,after)
 }
})

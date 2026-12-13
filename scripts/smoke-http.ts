import assert from 'node:assert/strict'
import {library} from '../server/src/library.ts'
const base=process.env.SECONDORDER_BASE_URL??'http://127.0.0.1:3012'
const get=(path:string)=>fetch(base+path,{signal:AbortSignal.timeout(3000)})
assert.match(await (await get('/')).text(),/SecondOrder/)
const health=await (await get('/api/health')).json() as any
assert.equal(health.ok,true)
assert.equal(health.modelCalls,false)
if(!health.workspace)assert.equal(health.liveEnabled,false)
const studies=library()
assert.deepEqual(await (await get('/api/studies')).json(),studies)
for(const s of studies)assert.deepEqual(await (await get('/api/studies/'+s.id)).json(),s)
for(const path of ['/api/demo','/api/studies/_missing','/api/dossiers/flagship/export'])assert.equal((await get(path)).status,404)
assert.equal((await get('/api/workspace')).status,health.workspace?200:404)
console.log({ok:true,studies:studies.length})

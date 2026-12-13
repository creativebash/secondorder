import {read} from '../live.ts'
import {hash,save} from '../../../shared/src/core.ts'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import type {evaluate} from './scorer.ts'
import type {suite} from './tasks.ts'
const id=process.argv[2]
if(!/^[a-f0-9]{64}$/.test(id))throw Error('plan ID')
const root='data/eval/'+id,dir=root+'/bundle'
const plan=read(root+'/plan.json')
const scores=read(root+'/scores.json')
const results=read(root+'/results.json')
const gold:ReturnType<typeof suite>['gold']=read(root+'/gold.json')
if(plan.kind!=='SYNTHETIC'||hash(gold)!==plan.goldHash||results.length!==4)throw Error('incomplete synthetic results')
mkdirSync(dir,{recursive:true})
const receipts=results.map((r:any)=>{
 if(!/^[a-f0-9-]{36}$/.test(r.receiptId))throw Error('receipt')
 const {providerResponseId,...safe}=read('data/receipts/'+r.receiptId+'.json')
 return safe
})
const documents=read(root+'/documents.json')
const selections=read(root+'/retrieval.json').map((r:any)=>({terms:r.terms,ids:r.selected.map((s:any)=>s.id)}))
const {instructions,text}=read('data/runs/'+receipts[0].id+'/request.json')
save(dir+'/experiment.json',{plan,scores,results,gold,documents,selections,receipts,instructions,schema:text.format.schema})
const esc=(v:unknown)=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const label=(arm:string)=>arm==='F'?'Full context':'BM25 retrieval'
const pct=(n:number)=>(n*100).toFixed(1)+'%'
const html=[`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SecondOrder · Context Lab</title>
<style>body{margin:auto;padding:4vw;max-width:1050px;font:16px/1.55 system-ui;color:#182936;background:#f5f6f3;overflow-wrap:anywhere}header,section{border-top:1px solid #b9c7cb;padding:1em 0}h1{font:normal clamp(36px,6vw,68px) Georgia;margin:.25em 0}h2{font-size:20px}small,summary{color:#265969;font-weight:650}summary{cursor:pointer;padding:8px 0}summary:focus-visible{outline:3px solid #0060bb}article{border:1px solid #d7dddb;background:white;padding:16px;border-radius:8px;min-width:0}main{display:grid;grid-template-columns:1fr 1fr;gap:12px}strong{font-size:26px}p{max-width:78ch}code{font-size:14px}li{margin:.65em 0}mark{background:#ffe4b7}table{border-collapse:collapse;width:100%;text-align:left;font-variant-numeric:tabular-nums}td,th{padding:.55em;border-bottom:1px solid #ccc;white-space:nowrap}aside{overflow:auto}@media(max-width:650px){main{grid-template-columns:1fr}}</style>
<header><small>SECONDORDER &nbsp; / &nbsp; CONTEXT LAB &nbsp; / &nbsp; RECORDED SYNTHETIC RUN</small><h1>LedgerBench</h1>
<p>${esc(plan.model)} · ${esc(plan.frozenAt)} · 320 fictional trials · 1,600 records</p>
<p>Grounding requires a correct answer and outcome, complete evidence and no invalid citations. Open each evidence list to compare the submitted text with the source.</p></header><main>`]
for(const s of scores)html.push(`<article><small>${label(s.arm)}</small><p><strong>${s.grounded}/7</strong> grounded · ${s.correct}/7 correct</p>${s.relevant}/${s.submitted} relevant citations · ${pct(s.macroRecall)} macro recall<br>${s.input.toLocaleString('en-US')} input tokens · ${s.output.toLocaleString('en-US')} output tokens</article>`)
html.push('<\/main><h2>Measured calls</h2><aside><table><thead><tr><th>Arm</th><th>Batch</th><th>Input</th><th>Output</th><th>Seconds</th><th>Status</th></tr></thead><tbody>')
for(const r of results)html.push(`<tr><td>${label(r.arm)}</td><td>${r.b+1}</td><td>${r.usage?.inputTokens??'unknown'}</td><td>${r.usage?.outputTokens??'unknown'}</td><td>${(r.latencyMs/1000).toFixed(1)}</td><td>${esc(r.status)}</td></tr>`)
html.push('</tbody></table></aside><p>Usage is shared across tasks in each batch. This small diagnostic favors identifier matching. It cannot establish accuracy on research papers or general superiority.</p>')
for(const [i,g] of gold.entries()){
 html.push(`<section><small>0${i+1} / 07</small><h2>${esc(g.task.question)}</h2><p>Expected <b>${esc(g.expected)} · ${esc(g.value)}</b></p><main>`)
 for(const arm of ['F','R']){
 const s:ReturnType<typeof evaluate>=results.filter((r:any)=>r.arm===arm).flatMap((r:any)=>r.scores).find((s:any)=>s.taskId===g.task.taskId)
 html.push(`<article><small>${label(arm)}</small><h3>${s.grounded?'Grounded':s.correct?'Correct · incomplete evidence':'Outcome or answer mismatch'}</h3><b>${esc(s.answer?.outcome)} · ${esc(s.answer?.answer)}</b><p>${esc(s.answer?.explanation)}</p><details><summary>Evidence · ${s.recovered}/${s.required} recovered</summary><ol>`)
 for(const e of s.verified){
 const source=g.required.find(t=>t.documentId===e.documentId)
 html.push(`<li><small>${esc(e.documentId)} · ${esc(e.textIntegrity)}</small><br><code>${esc(e.quote)}</code>${e.startOffsetUtf16===null?'<br><mark>Expected passage</mark><br><code>'+esc(source?.quote)+'</code>':''}</li>`)
 }
 html.push('</ol></details></article>')
 }
 html.push('</main></section>')
}
html.push(`<section><h2>Frozen methodology</h2><p>${esc(plan.strategy)}</p><p>${esc(plan.rubric)}</p><p>${esc(id)}</p></section></html>`)
writeFileSync(dir+'/context-lab.html',html.join(''),{flag:'wx'})
writeFileSync(dir+'/report.md',readFileSync(root+'/report.md'),{flag:'wx'})

import {generate} from './ledger.ts'
import {hash} from '../../../shared/src/core.ts'
export function suite(dev:boolean){
 const seed=dev?20261212:20261213
 const generated=generate(seed,dev?16:320)
 const rules=[
 ['ANSWERED','Cite registry and protocol.'],
 ['ANSWERED','Cite registry, protocol, catalog, report and audit.'],
 ['SUPPORTED CONTRADICTED','SUPPORTED means both meet the bound. Cite registry, protocol, report and audit for each trial.'],
 ['INCOMPARABLE ANSWERED','Use INCOMPARABLE for differing workloads. Give the differing field name in lowercase or none. Cite registry, protocol, report and audit for each trial.'],
 ['UNCHANGED REFUTED','Cite registry, original report and audit.'],
 ['ANSWERED','Give an integer. Cite both registries and catalogs.'],
 ['UNKNOWN ANSWERED','Use UNKNOWN when required information is missing. Give the missing field name in lowercase or none. Cite registry, protocol, report and audit for each trial.']
 ]
 const expected=['ANSWERED','ANSWERED',generated.gold[2][1]==='YES'?'SUPPORTED':'CONTRADICTED','INCOMPARABLE',generated.gold[4][1],'ANSWERED','UNKNOWN']
 const gold=generated.gold.map(([question,value,required],i)=>{
 const taskId='q'+hash([seed,i]).slice(0,7)
 const task={taskId,question:question+' '+rules[i][1],allowedOutcomes:[...rules[i][0].split(' '),'INCONCLUSIVE']}
 return {task,expected:expected[i],value,required}
 })
 return {seed,docs:generated.docs,gold:dev?gold.slice(0,2):gold}
}

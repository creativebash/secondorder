import {pack,document} from './corpus.ts'
import {hash,now,save} from '../../shared/src/core.ts'
type Doc=ReturnType<typeof document>
export type Anchor={documentId:string,blockId:string,quote:string}
function normalize(text:string){
 let value=''
 const starts:number[]=[],ends:number[]=[]
 for(const {segment,index} of new Intl.Segmenter('en',{granularity:'grapheme'}).segment(text)){
 const s=/^\s+$/.test(segment)?' ':segment.normalize('NFC')
 if(s===' '&&value.endsWith(' ')){ends[value.length-1]=index+segment.length;continue}
 value+=s
 for(let i=0;i<s.length;i++){starts.push(index);ends.push(index+segment.length)}
 }
 return {value,starts,ends}
}
export function verify(docs:Doc[],a:Anchor){
 const d=docs.find(d=>d.id===a.documentId),b=d?.blocks.find(b=>b.id===a.blockId)
 const result=(textIntegrity:string,startOffsetUtf16:number|null=null,endOffsetUtf16:number|null=null)=>({...a,id:hash(a),textIntegrity,startOffsetUtf16,endOffsetUtf16,page:b?.page??null,documentSha256:d?.canonicalSha256??null,blockSha256:b?.sha256??null})
 if(!b)return result('INVALID_REFERENCE')
 if(!a.quote.trim())throw Error('empty quote')
 const at=b.text.indexOf(a.quote)
 if(at>=0)return b.text.lastIndexOf(a.quote)===at?result('EXACT',at,at+a.quote.length):result('AMBIGUOUS')
 const n=normalize(b.text),q=normalize(a.quote).value,i=n.value.indexOf(q)
 if(i<0)return result('NOT_FOUND')
 if(n.value.lastIndexOf(q)!==i)return result('AMBIGUOUS')
 const start=n.starts[i],end=n.ends[i+q.length-1]
 return normalize(b.text.slice(start,end)).value===q?result('NORMALIZED',start,end):result('NOT_FOUND')
}
export function compare(rows:Record<string,string|null>[],keys:string[]){
 if(rows.length<2||!keys.length||keys.some(k=>rows.some(r=>!Object.hasOwn(r,k)||!r[k])))return 'UNKNOWN'
 return keys.some(k=>new Set(rows.map(r=>r[k])).size>1)?'INCOMPARABLE':'COMPARABLE'
}
export function query(q:string){
 if(!/^[a-zA-Z0-9][a-zA-Z0-9 -]{1,119}$/.test(q))throw Error('unsafe search')
 return q
}
type Finding={id:string,claim:string,anchors:Anchor[],support:string,disconfirm:string}
type Change={id:string,status:string,anchors:Anchor[],claim:string}
export async function fixtureRun(dir:string,A:Doc[],discover:(input:ReturnType<typeof pack>)=>Finding,search:(queries:string[])=>Doc[],revise:(input:ReturnType<typeof pack>,snapshot:Finding)=>Change){
 const finding=discover(pack(A))
 const anchors=finding.anchors.map(a=>verify(A,a))
 const frozen={kind:'FIXTURE',finding,anchors,frozenAt:now(),primary:hash(A)}
 const digest=hash(frozen)
 save(dir+'/order1.json',{...frozen,hash:digest})
 const partial=(reason:string)=>({kind:'FIXTURE',status:'PARTIAL',reason})
 if(anchors.some(a=>a.startOffsetUtf16===null)||new Set(anchors.map(a=>a.documentId)).size<2)return partial('insufficient primary anchors')
 const queries=[query(finding.support),query(finding.disconfirm)]
 const B=search(queries)
 const input=pack([...A,...B])
 save(dir+'/external.json',{queries,hash:hash(B),frozenAt:now()})
 if(!B.length)return partial('empty external corpus')
 const change=revise(input,structuredClone(finding))
 if(change.id!==finding.id||hash(frozen)!==digest)throw Error('snapshot mismatch')
 const external=change.anchors.map(a=>verify(B,a))
 const result={kind:'FIXTURE',original:finding.claim,proposedStatus:change.status,change,external,status:'INCONCLUSIVE',reason:!external.length||external.some(a=>a.startOffsetUtf16===null)?'missing external evidence':'semantic review required'}
 save(dir+'/revision.json',result)
 return result
}

export function refutationFailure(status:string,evidence:{observationId:string,relation:string,semanticSupport:string}[],externalIds:Set<string>){
 if(status!=='REFUTED')return null
 return evidence.some(e=>externalIds.has(e.observationId)&&e.relation==='CONTRADICTS'&&e.semanticSupport==='DIRECT')?null:'no direct counterexample'
}

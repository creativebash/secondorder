import {duration,fmt,label} from './format.ts'

type Citation={id:string;statement:string;paper:string;page:number;quote:string;integrity:string}
type Finding={id:string;title:string;claim:string;selected:boolean}
type Source={id:string;title:string;pages?:number;role:string;url:string;license?:string}
export type Receipt={label:string;papers?:number;usage?:{
 model?:string;inputTokens:number;outputTokens:number;reasoningTokens?:number|null
 startedAt?:string;endedAt?:string;reasoningEffort?:string
 requestSha256?:string;promptSha256?:string;schemaSha256?:string
}}
type Revision={
 hypothesisId?:string;revisedClaim?:string;revisedScope?:string;proposedStatus?:string;status?:string
 changedBecause?:string;residualUncertainty?:string;validationReasons?:string[]
}
type Note={targetId:string;kind:string;outcome?:string;text:string;at:string}
type Dossier={
 study:{id:string;title:string;question:string}
 assessment:string
 summary:string
 warnings:string[]
 revision:Revision
 comparison?:{status?:string;explanation?:string}|null
 findings:Finding[]
 evidence:Citation[]
 order2Evidence:Citation[]
 sources:Source[]
 receipts:Receipt[]
 notes?:Note[]
 completedAt?:string
 nextTest?:string
 falsificationCriteria?:string[]
}

const clean=(value?:string)=>value?.replace(/\s+/g,' ').trim()??''
const paperId=(paper:string)=>paper.replace(/^arxiv:/,'')
const paperLink=(item:{paper:string;page:number})=>{
 const id=paperId(item.paper)
 return /^\d{4}\.\d{4,5}v\d+$/.test(id)?`[${id} p. ${item.page}](https://arxiv.org/pdf/${id}#page=${item.page})`:`${item.paper} p. ${item.page}`
}
const citation=(item:Citation)=>[
 `- **${item.id}** · text match: ${item.integrity.toLowerCase()} · ${paperLink(item)}`,
 `  > “${clean(item.quote)}”`,
 `  ${clean(item.statement)}`
].join('\n')

export function studyDossierMarkdown(s:Dossier){
 const primary=s.sources.filter(source=>source.role==='PRIMARY').length
 const external=s.sources.length-primary
 const totalPages=s.sources.length&&s.sources.every(source=>source.pages!==undefined)?s.sources.reduce((total,source)=>total+(source.pages??0),0):undefined
 const model=s.receipts.find(receipt=>receipt.usage?.model)?.usage?.model
 const proposed=s.revision.proposedStatus??s.revision.status
 const groups=new Map<string,Citation[]>(s.findings.map(finding=>[finding.id,[]]))
 const other:Citation[]=[]
 for(const item of s.evidence){
  const match=/^O1-(\d+)-\d+$/.exec(item.id)
  const group=match&&groups.get('H-'+match[1])
  if(group)group.push(item)
  else other.push(item)
 }
 const lines=[
  '# '+s.study.title,'',
  '> '+s.study.question,'',
  `**Assessment:** ${label(s.assessment)}${proposed&&proposed!==s.assessment?` · Savant proposed ${label(proposed)}`:''}`,
  `**Completed:** ${s.completedAt?new Date(s.completedAt).toISOString():'unrecorded'}${model?` · **Model:** ${model}`:''}`,
  `**Corpus:** ${primary} primary + ${external} external papers${totalPages!==undefined?` · ${fmt(totalPages)} pages`:''}`,
  `**Study ID:** ${s.study.id}`,'',
  '## Summary','',s.summary,''
 ]
 lines.push('## Order 1 findings','')
 for(const finding of s.findings){
  const items=groups.get(finding.id)??[]
  lines.push(`### ${finding.id.replace(/^H-/,'Hypothesis ')} · ${finding.title}`,'',finding.claim,'')
  if(items.length)lines.push(...items.map(citation),'')
 }
 if(other.length)lines.push('### Other evidence','',...other.map(citation),'')
 if(s.order2Evidence.length)lines.push('## Order 2 evidence','',...s.order2Evidence.map(citation),'')
 const revision=s.revision
 const frozen=s.findings.find(finding=>finding.id===revision.hypothesisId)
 lines.push('## Revision','')
 if(frozen)lines.push(`- Frozen finding: ${frozen.claim}`)
 if(revision.revisedClaim)lines.push(`- Revised claim: ${revision.revisedClaim}`)
 if(revision.revisedScope)lines.push(`- Revised scope: ${revision.revisedScope}`)
 if(proposed)lines.push(`- Proposed: ${label(proposed)} → Published: ${label(revision.status??s.assessment)}`)
 if(revision.changedBecause)lines.push(`- Savant’s explanation: ${revision.changedBecause}`)
 if(revision.validationReasons?.length)lines.push(`- Validation notes: ${revision.validationReasons.join(' · ')}`)
 if(revision.residualUncertainty)lines.push(`- Remaining uncertainty: ${revision.residualUncertainty}`)
 if(s.comparison?.status)lines.push(`- Comparison: ${label(s.comparison.status)}${s.comparison.explanation?' · '+s.comparison.explanation:''}`)
 lines.push('')
 if(s.nextTest)lines.push('## What would resolve the question?','',s.nextTest,'')
 lines.push('## Review notes and limits','')
 for(const warning of s.warnings)lines.push('- '+warning)
 for(const criterion of s.falsificationCriteria??[])lines.push('- Would count against the finding: '+criterion)
 lines.push('- Text-match checks anchor each quote to the cited page; they do not establish that the paper supports the interpretation.')
 lines.push('- Distinct paper IDs are not independent evidence. The study does not establish causal generality.')
 lines.push('- Model output, not scientific proof. Human review pending.','')
 if(s.notes?.length){
  lines.push('## Researcher notes and open questions','')
  for(const note of s.notes)lines.push(`- **${note.kind.replaceAll('_',' ').toLowerCase()}** · ${note.targetId}${note.outcome?` · ${note.outcome.toLowerCase()}`:''} · ${note.text}`)
  lines.push('')
 }
 lines.push('## Sources','')
 for(const source of s.sources)lines.push(`- **${source.id}** · ${source.role}${source.pages!==undefined?` · ${source.pages} pages`:''} · [${source.title}](${source.url})`)
 lines.push('','## Request receipts','')
 for(const receipt of s.receipts){
  const usage=receipt.usage
  if(!usage){lines.push(`- ${receipt.label}: no completed request`);continue}
  lines.push(`- ${receipt.label}: ${usage.model??'model unreported'} · ${receipt.papers??'unrecorded'} papers · ${fmt(usage.inputTokens)} input / ${fmt(usage.outputTokens)} output tokens${usage.reasoningTokens!=null?` (${fmt(usage.reasoningTokens)} reasoning)`:''}${usage.startedAt&&usage.endedAt?` · ${usage.startedAt} → ${usage.endedAt} · ${duration(usage.startedAt,usage.endedAt)}`:''}${usage.reasoningEffort?` · reasoning ${usage.reasoningEffort}`:''}`)
  if(usage.requestSha256)lines.push(`  - request \`${usage.requestSha256}\` · prompt \`${usage.promptSha256??'unreported'}\` · schema \`${usage.schemaSha256??'unreported'}\``)
 }
 return lines.join('\n')
}

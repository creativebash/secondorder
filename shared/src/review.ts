export function reviewReasons(revision:{proposedStatus?:string,status:string,changedBecause:string,residualUncertainty:string},comparison?:string){
 if((revision.proposedStatus??revision.status)!=='REFUTED')return []
 const reasons:string[]=[]
 if(comparison!=='COMPARABLE')reasons.push('The comparison does not establish that the studies tested the same conditions.')
 if(/\b(?:no|without|lacks?|failed to find)\b[^.!?]{0,85}\b(?:counter[- ]?example|contradiction|refutation)\b/i.test(revision.changedBecause+' '+revision.residualUncertainty))reasons.push('The written assessment says it found no direct counterexample.')
 return reasons
}

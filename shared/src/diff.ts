export type DiffToken={type:'same'|'del'|'ins';text:string}

/** Word-level diff for showing a frozen claim against its revision.
 *  Deterministic LCS over whitespace-preserving tokens; ties prefer deletion. */
export function wordDiff(before:string,after:string):DiffToken[]{
 const a=before.split(/(\s+)/).filter(Boolean)
 const b=after.split(/(\s+)/).filter(Boolean)
 const n=a.length,m=b.length
 const dp=Array.from({length:n+1},()=>new Uint32Array(m+1))
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)
  dp[i][j]=a[i]===b[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1])
 const tokens:DiffToken[]=[]
 let i=0,j=0
 while(i<n&&j<m){
  if(a[i]===b[j]){tokens.push({type:'same',text:a[i]});i++;j++}
  else if(dp[i+1][j]>=dp[i][j+1]){tokens.push({type:'del',text:a[i]});i++}
  else{tokens.push({type:'ins',text:b[j]});j++}
 }
 while(i<n)tokens.push({type:'del',text:a[i++]})
 while(j<m)tokens.push({type:'ins',text:b[j++]})
 return tokens.reduce<DiffToken[]>((merged,token)=>{
  const last=merged.at(-1)
  if(last&&last.type===token.type)last.text+=token.text
  else merged.push({...token})
  return merged
 },[])
}

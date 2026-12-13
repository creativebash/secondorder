export type SearchIntent='PRIMARY'|'SUPPORT'|'DISCONFIRM'
export type StreamedSearchAngle={query:string;intent:SearchIntent;rationale:string}

/** Extract only complete query objects from the streamed structured response. */
export function streamedSearchAngles(text:string):StreamedSearchAngle[]{
 const property=/"queries"\s*:\s*\[/.exec(text)
 if(!property)return []
 let depth=0,start=-1,inString=false,escaped=false
 const angles:StreamedSearchAngle[]=[]
 for(let i=property.index+property[0].length;i<text.length;i++){
  const char=text[i]
  if(inString){
   if(escaped)escaped=false
   else if(char==='\\')escaped=true
   else if(char==='"')inString=false
   continue
  }
  if(char==='"'){inString=true;continue}
  if(char==='{'){
   if(depth===0)start=i
   depth++
   continue
  }
  if(char==='}'){
   depth--
   if(depth!==0||start<0)continue
   try{
    const value=JSON.parse(text.slice(start,i+1))
    const keys=Object.keys(value)
    if(keys.length===3&&keys.every(key=>['query','intent','rationale'].includes(key))&&
       typeof value.query==='string'&&/^[A-Za-z0-9][A-Za-z0-9 -]{1,119}$/.test(value.query)&&
       ['PRIMARY','SUPPORT','DISCONFIRM'].includes(value.intent)&&
       typeof value.rationale==='string'&&value.rationale.length>0&&value.rationale.length<=1000){
     angles.push({query:value.query,intent:value.intent,rationale:value.rationale})
    }
   }catch{}
   start=-1
   if(angles.length===3)break
   continue
  }
  if(char===']'&&depth===0)break
 }
 return angles
}

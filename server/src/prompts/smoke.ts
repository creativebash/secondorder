export const instructions='Return the integer sum of the two supplied numbers as JSON.'
export const schema={type:'object',properties:{sum:{type:'integer'}},required:['sum'],additionalProperties:false}
export function parse(r:any){
 if(r.status!=='completed')throw Error('nonterminal or incomplete')
 const items=r.output.filter((i:any)=>i.type==='message'&&i.role==='assistant').flatMap((i:any)=>i.content)
 if(items.length!==1||items[0].type!=='output_text')throw Error('refusal or missing message')
 const value=JSON.parse(items[0].text)
 if(value?.sum!==5||Object.keys(value).length!==1)throw Error('invalid answer')
 return value
}

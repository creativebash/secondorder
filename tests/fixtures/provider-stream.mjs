globalThis.fetch=async(url,opts)=>{
 const request=JSON.parse(opts.body)
 if(!request.stream)throw Error('Expected streaming')
 const text=JSON.stringify({summary:'Synthetic visible preview',findings:[],limitations:['Offline only']})
 const parts=[{type:'response.created',response:{id:'offline'}},{type:'response.reasoning_text.delta',delta:'NEVER_FORWARD'},{type:'response.output_text.delta',delta:text},{type:'response.completed',response:{id:'offline',status:'completed',usage:{input_tokens:101,output_tokens:25},output:[{type:'message',content:[{type:'output_text',text}]}]}}]
 return new Response(parts.map(p=>'data: '+JSON.stringify(p)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
}

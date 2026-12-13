export function progress(kind:string,message:string,extra:Record<string,unknown>={}){
 if(process.send&&process.connected)process.send({kind,message,...extra})
}

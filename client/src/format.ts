export const fmt=(n:number)=>n.toLocaleString('en-US')
export const label=(value:string)=>value.charAt(0)+value.slice(1).toLowerCase().replaceAll('_',' ')
export const day=(iso:string)=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
export const stamp=(iso:string)=>new Date(iso).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
export const duration=(from:string,to:string)=>{
 const seconds=Math.max(0,Math.round((Date.parse(to)-Date.parse(from))/1000))
 return seconds>=60?Math.floor(seconds/60)+'m '+(seconds%60)+'s':seconds+'s'
}
export const short=(value:string,length=14)=>value.slice(0,length)+'…'

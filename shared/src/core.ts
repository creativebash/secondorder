import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync,linkSync,unlinkSync,renameSync} from 'node:fs'
import {dirname} from 'node:path'
export const now=()=>new Date().toISOString()
export function stable(x:unknown):string{
 if(Array.isArray(x))return '['+x.map(stable).join(',')+']'
 if(x && typeof x==='object')return '{'+Object.entries(x).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+stable(v)).join(',')+'}'
 if(x===undefined||typeof x==='number'&&!Number.isFinite(x))throw Error('invalid JSON')
 return JSON.stringify(x)
}
export const hash=(x:unknown)=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:stable(x)).digest('hex')
export function save(path:string,x:unknown){
 mkdirSync(dirname(path),{recursive:true,mode:0o700})
 const tmp=path+'.'+randomUUID()
 writeFileSync(tmp,stable(x)+'\n',{mode:0o600,flag:'wx'})
 try{linkSync(tmp,path)}finally{unlinkSync(tmp)}
}
export function replace(path:string,x:unknown){
 mkdirSync(dirname(path),{recursive:true,mode:0o700})
 const tmp=path+'.'+randomUUID()
 writeFileSync(tmp,stable(x)+'\n',{mode:0o600,flag:'wx'})
 renameSync(tmp,path)
}

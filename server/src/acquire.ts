import {setTimeout as wait} from 'node:timers/promises'
import {existsSync,writeFileSync,readFileSync,mkdirSync} from 'node:fs'
import {progress} from './progress.ts'
async function download(url:string,pdf:boolean){
 await wait(3200)
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(45000)})
 if(!r.ok||!r.body||!r.headers.get('content-type')?.startsWith(pdf?'application/pdf':'text/html'))throw Error('HTTP/MIME '+r.status)
 const chunks:Uint8Array[]=[]
 let size=0
 for await(const c of r.body){
 size+=c.length
 if(size>(pdf?30:2)*1024**2)throw Error('size')
 chunks.push(c)
 }
 return Buffer.concat(chunks)
}
export async function acquire(key:string){
 if(!/^\d{4}\.\d{4,5}v[1-9]\d*$/.test(key))throw Error('Invalid paper ID')
 mkdirSync('data/pdf',{recursive:true})
 const sourceUrl='https://arxiv.org/abs/'+key,fullTextUrl='https://arxiv.org/pdf/'+key
 const html=(await download(sourceUrl,false)).toString()
 const match=html.match(/class="abs-license">\s*<a href="https?:\/\/creativecommons\.org\/(licenses\/by(?:-sa)?\/4\.0|publicdomain\/zero\/1\.0)\//i)
 if(!match)throw Error('license outside pilot policy')
 const path='data/pdf/'+key+'.pdf'
 const bytes=existsSync(path)?readFileSync(path):await download(fullTextUrl,true)
 if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('magic')
 if(!existsSync(path))writeFileSync(path,bytes,{flag:'wx',mode:0o600})
 progress('STAGE',key+' · PDF acquired')
 return {sourceUrl,fullTextUrl,licenseUrl:'https://creativecommons.org/'+match[1]+'/',html}
}

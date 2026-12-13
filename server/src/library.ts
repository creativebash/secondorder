import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {z} from 'zod'

const text=z.string().trim().min(1)
const paper=z.string().regex(/^\d{4}\.\d{4,5}v\d+$/)
const page=z.number().int().positive()
const report=z.strictObject({
 title:text,review:text,papers:page,summary:text,verdict:text,
 proposed:text.optional(),reason:text.optional(),next:text.optional(),usage:text.optional(),notes:text.optional(),
 checks:z.array(z.strictObject({title:text,document:paper,page,reason:text,compare:paper,comparePage:page,source:text})).optional(),
 comparison:z.strictObject({title:text,intro:text,arms:z.array(z.tuple([text,text,text])),limit:text}).optional()
})
export function library(root='data/studies'){
 if(!existsSync(root))return []
 return readdirSync(root,{withFileTypes:true}).flatMap(entry=>{
  const id=entry.name,file=root+'/'+id+'/study.json'
  if(!entry.isDirectory()||!existsSync(file))return []
  if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))throw Error('Invalid study directory '+id)
  const parsed=report.safeParse(JSON.parse(readFileSync(file,'utf8')))
  if(!parsed.success)throw Error('Invalid public report '+id+': '+parsed.error.message)
  return [{id,...parsed.data}]
 })
}

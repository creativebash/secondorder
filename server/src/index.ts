import {workspace} from './workspace.ts'
import {library} from './library.ts'
import {Hono} from 'hono'
import {serveStatic} from '@hono/node-server/serve-static'
import {serve} from '@hono/node-server'
import {readFileSync,existsSync} from 'node:fs'
const app=new Hono()
const local=process.argv.includes('--workspace')&&(!process.env.HOST||process.env.HOST==='127.0.0.1')
const operator=local?workspace():undefined
app.use('*',async(c,next)=>{
 await next()
 c.header('X-Content-Type-Options','nosniff')
 c.header('Referrer-Policy','strict-origin-when-cross-origin')
 c.header('X-Frame-Options','DENY')
 c.header('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
})
app.get('/api/health',c=>c.json({ok:true,liveEnabled:operator?.enabled()??false,modelCalls:false,workspace:local}))
app.use('/api/*',async(c,next)=>{c.header('Cache-Control','no-store');await next()})
app.get('/api/studies',c=>c.json(library()))
app.get('/api/studies/:id',c=>{
 const study=library().find(s=>s.id===c.req.param('id'))
 return study?c.json(study):c.json({error:{code:'NOT_FOUND'}},404)
})
if(operator)app.route('/api',operator)
app.all('/api/*',c=>c.json({error:{code:'NOT_FOUND'}},404))
app.use('/assets/*',serveStatic({root:'./client/dist'}))
app.get('*',c=>{
 const file='./client/dist/index.html'
 if(!existsSync(file))return c.text('Run npm run build before starting SecondOrder.',503)
 return c.html(readFileSync(file,'utf8'))
})
const port=Number(process.env.PORT??3012),host=process.env.HOST??'127.0.0.1'
serve({fetch:app.fetch,port,hostname:host})
console.log('SecondOrder recorded view on '+host+':'+port+(local?' (enter your own Savant key in the workspace)':' (read only)'))

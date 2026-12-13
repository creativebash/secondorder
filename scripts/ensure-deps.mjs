import {existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'

if (!existsSync('node_modules/vite/package.json') || !existsSync('node_modules/concurrently/package.json')) {
  console.log('Installing dependencies for the first run…')
  execFileSync(process.execPath, [process.env.npm_execpath, 'ci'], {stdio:'inherit'})
}

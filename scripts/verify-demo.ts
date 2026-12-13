import {library} from '../server/src/library.ts'
console.log({studies:library().map(s=>s.id)})

import {EventEmitter} from 'node:events'

export function watchForCancellation(source:EventEmitter=process){
 const controller=new AbortController()
 const onInterrupt=()=>controller.abort(new Error('SIGINT'))
 const onTerminate=()=>controller.abort(new Error('SIGTERM'))
 source.once('SIGINT',onInterrupt)
 source.once('SIGTERM',onTerminate)
 return {
  signal:controller.signal,
  dispose(){
   source.removeListener('SIGINT',onInterrupt)
   source.removeListener('SIGTERM',onTerminate)
  },
 }
}

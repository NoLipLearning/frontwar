import {parentPort} from 'node:worker_threads'
import {simulate} from './engine.mjs'
parentPort.on('message', task => {
 try {
  const r=simulate(task)
  parentPort.postMessage({ok:true,r})
 } catch(err){parentPort.postMessage({ok:false,error:err.stack||String(err)})}
})

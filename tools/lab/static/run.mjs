import {Worker} from 'node:worker_threads'
import {availableParallelism,totalmem} from 'node:os'
import {createHash} from 'node:crypto'
import {readFileSync,existsSync,mkdirSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {preset,checkPlan,version,int} from './config.mjs'
import {write,small,finish} from './report.mjs'
const root=dirname(fileURLToPath(import.meta.url)),out=join(root,'output')
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const maxWorkers=Math.max(1,Math.min(availableParallelism(),Math.floor(totalmem()/1024**3/1.25),64))
const help=`FrontWar offline lab
node run.mjs demo
node run.mjs run battle|matrix|west|east|winter|china|campaign|continuation|sweep|file.json
    [--jobs N] [--count N] [--seed N] [--dry-run]
node run.mjs check
Use the same plan and seed range to resume. Per-setting counts multiply by the number of groups.`
async function main(){
 if(+process.versions.node.split('.')[0]<22)throw Error('Please install Node 22 or 24.')
 const [cmd,kind,...flags]=process.argv.slice(2)
 if(cmd==='check'){await import('./check.mjs');return}
 if(cmd==='demo'){
  const raw=read(join(root,'sample.json')),rows=raw.map(small)
  const settings=Array.from(new Map(rows.map(r=>[r.name,{name:r.name,values:r.values}])).values())
  const dir=join(out,'demo');mkdirSync(dir,{recursive:true})
  finish(dir,{name:'FrontWar • Saved balance study',mode:'continuation',count:8,seed:1,settings},rows,true);return
 }
 if(!cmd||cmd==='--help'||cmd==='help'){console.log(help);return}
 if(cmd!=='run'||!kind)throw Error(help)
 const plan=kind.endsWith('.json')?read(resolve(kind)):preset(kind)
 let jobs=Math.min(maxWorkers,4),dry=false
 for(let i=0;i<flags.length;i++){
  const k=flags[i]
  if(k==='--jobs')jobs=Math.min(maxWorkers,int(Number(flags[++i]),1,64,'jobs'))
  else if(k==='--seed'||k==='--count')plan[k.slice(2)]=Number(flags[++i])
  else if(k==='--dry-run')dry=true
  else throw Error('Unknown option '+k)
 }
 checkPlan(plan)
 const battle=plan.mode==='battle',chunk=battle?50:1
 const total=plan.count*plan.settings.length
 const hash=createHash('sha256').update(version+JSON.stringify(plan)).update(readFileSync(join(root,'engine.mjs'))).digest('hex').slice(0,14)
 const dir=join(out,plan.mode+'-'+hash),raw=join(dir,'raw')
 console.log(plan.name,'|',plan.settings.length,'settings |',total,battle?'battle rolls':'simulations','| up to',jobs,'workers')
 if(dry){console.log('Plan verified. No simulations started.');return}
 mkdirSync(raw,{recursive:true});write(join(dir,'plan.json'),JSON.stringify(plan,null,2))
 const queue=[],rows=[]
 let done=0,stop=false,failed=false
 for(let i=0;i<plan.count;i+=chunk)for(const [idx,g] of plan.settings.entries()){
  const seed=plan.seed+i,f=join(raw,idx+'-'+seed+'.json.gz'),runs=Math.min(chunk,plan.count-i)
  const task={mode:plan.mode,seed,values:g.values,...battle?{battle:{...g.battle,runs}}:{}}
  if(existsSync(f)){
   const r=JSON.parse(gunzipSync(readFileSync(f)))
   if(r.seed!==seed||r.name!==g.name||r.mode!==plan.mode||battle&&r.runs!==runs)throw Error('Inconsistent cached file '+f)
   rows.push(small(r));done+=runs
  }else queue.push({task,f,name:g.name,runs})
 }
 console.log(done,'already completed. Output folder',dir)
 const workers=new Set()
 function halt(){
  if(stop)return
  stop=true
  for(const w of workers)w.terminate()
 }
 process.once('SIGINT',()=>{console.log('Paused. Completed work is on disk.');halt()})
 let next=0,started=Date.now(),prior=done
 const lane=()=>new Promise((res,rej)=>{
  const worker=new Worker(new URL('./worker.mjs',import.meta.url));workers.add(worker)
  let job
  function complete(){workers.delete(worker);worker.terminate();res()}
  function fail(e){failed=true;halt();rej(e)}
  function dispatch(){
   if(stop||next===queue.length)return complete()
   job=queue[next++];worker.postMessage(job.task)
  }
  worker.on('error',fail)
  worker.on('exit',code=>{if(workers.has(worker)&&!stop)fail(Error('Worker stopped unexpectedly '+code));else res()})
  worker.on('message',({ok,r,error})=>{
   if(!ok)return fail(Error(error))
   try{
    r.name=job.name;write(job.f,gzipSync(JSON.stringify(r),{level:2}));rows.push(small(r));done+=job.runs
    const eta=Math.ceil((Date.now()-started)/1000*(total-done)/(done-prior))
    console.log(done+'/'+total,r.name,'seed',r.seed,Number(r.seconds).toFixed(1)+'s', 'rough remaining',eta+'s')
    dispatch()
   }catch(e){fail(e)}
  })
  dispatch()
 })
 await Promise.all(Array.from({length:Math.min(jobs,queue.length)},lane))
 if(failed)return
 const order=new Map(plan.settings.map((g,i)=>[g.name,i]))
 rows.sort((a,b)=>order.get(a.name)-order.get(b.name)||a.seed-b.seed)
 if(rows.length)finish(dir,plan,rows)
 if(stop)process.exitCode=130
}
main().catch(e=>{console.error(e.message);process.exitCode=1})

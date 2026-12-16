import {writeFileSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {rank} from './predict.mjs'
import {render} from './view.mjs'
import {defaults,version} from './config.mjs'
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null
const med=a=>{a=a.filter(Number.isFinite).sort((a,b)=>a-b);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null}
const pct=a=>100*a.filter(Boolean).length/a.length
const onTime=p=>p>='1940-05-01'&&p<='1940-08-31'
const inside=(d,y)=>d?.startsWith(y)??false
const near=r=>Number.isFinite(r.moscowKm)&&r.moscowKm<=200
export function write(file,data){
 const tmp=file+'.'+process.pid+'.tmp';writeFileSync(tmp,data);renameSync(tmp,file)
}
const cell=v=>{
 let t=String(v??'')
 if(typeof v==='string'&&/^[\s]*[=+@-]/.test(t))t="'"+t
 return /[",\r\n]/.test(t)?'"'+t.replaceAll('"','""')+'"':t
}
export function csv(rows){
 const keys=Array.from(new Set(rows.flatMap(r=>Object.keys(r))))
 return [keys.map(cell).join(','),...rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n')+'\r\n'
}
export function small(r){
 const {name,mode,seed,worldSeed,seconds,values}=r
 const common={name,mode,seed,worldSeed,seconds,values}
 if(mode==='battle')return {...common,runs:r.runs,wins:r.wins,draws:r.draws,losses:r.losses,score:r.winPct,marginPct:r.marginPct}
 const {events:e,paris,men,helsinki,moscowKm,history,log}=r
 const rear=log.filter(x=>Number.isFinite(x.capNeed)&&Number.isFinite(x.capRear))
 const metrics={paris,men,helsinki,moscowKm,history,warsaw:e.POL?.date,beijing:e.beijing?.date,nanking:e.nanking?.date,spain:e.spain?.date}
 const west=onTime(paris)&&men>0&&e.FRA?.by==='DEU'
 const east=near(r)&&!r.moscow&&!r.berlin
 const china=[inside(metrics.beijing,'1937'),inside(metrics.nanking,'1937')]
 const scores={west:[west],east:[east],winter:[!helsinki],china,continuation:[west,east],campaign:[metrics.warsaw>='1939-09-01'&&metrics.warsaw<='1939-10-31',west,east,!helsinki,...china,inside(metrics.spain,'1939')]}
 return {...common,...metrics,score:pct(scores[mode]),start:r.start,end:r.end,by:e.FRA?.by,onTime:west,near:near(r),men30:e.after30?.men,menExit:e.franceExit?.men,exitDate:e.franceExit?.date,finalMen:r.finalMen,endKm:r.endKm,berlin:r.berlin,moscow:r.moscow,alarms:r.alarms.length,fingerprint:r.fingerprint,
 firstRearExcess:rear.find(x=>x.capRear>x.capNeed)?.date??null,maxRearExcess:rear.length?Math.max(0,...rear.map(x=>x.capRear-x.capNeed)):null,
 firstLowSupply:log.find(x=>x.units>0&&x.supply<500)?.date??null,firstStall:log.find(x=>x.units>0&&x.exec>0&&x.recent===0&&x.moving===0)?.date??null}
}
export function group(rows){
 const by=new Map()
 for(const r of rows){if(!by.has(r.name))by.set(r.name,[]);by.get(r.name).push(r)}
 return [...by].map(([name,g])=>{
  const count=f=>g.filter(f).length,rolls=g.reduce((n,r)=>n+(r.runs||0),0),wins=g.reduce((n,r)=>n+(r.wins||0),0)
  const winPct=rolls?100*wins/rolls:null
  return {name,n:rolls||g.length,warsaw39:count(r=>r.warsaw>='1939-09-01'&&r.warsaw<='1939-10-31'),spain39:count(r=>inside(r.spain,'1939')),beijing37:count(r=>inside(r.beijing,'1937')),nanking37:count(r=>inside(r.nanking,'1937')),score:winPct??avg(g.map(r=>r.score)),history:avg(g.map(r=>r.history).filter(Number.isFinite)),paris:count(r=>r.paris),onTime:count(r=>r.onTime),helsinkiLost:count(r=>r.helsinki),near:count(near),medMen:med(g.map(r=>r.men)),menN:count(r=>Number.isFinite(r.men)),medKm:med(g.map(r=>r.moscowKm)),kmN:count(r=>Number.isFinite(r.moscowKm)),wins,rolls,winPct,alarms:count(r=>r.alarms>0),rearExcess:count(r=>r.maxRearExcess>0)}
 })
}
function screen(rows,plan,dir,warnings){
 if(plan.mode==='battle')return
 const n=plan.count
 const byName=Object.groupBy(rows,r=>r.name)
 const usable=rows.filter(r=>byName[r.name].length===n&&r.alarms===0)
 if(usable.length!==rows.length)warnings.push('Only complete settings with clean results enter the model. Partial rows remain in the observed tables.')
 const clean=Object.groupBy(usable,r=>r.name), data=usable.filter(r=>clean[r.name].length===n)
 const keys=Object.keys(defaults).filter(k=>new Set(data.map(r=>r.values[k]??defaults[k])).size>1)
 if(!keys.length||new Set(data.map(r=>JSON.stringify(keys.map(k=>r.values[k]??defaults[k])))).size<3)return
 const fixed=Object.fromEntries(Object.entries(data[0].values).filter(([k,v])=>!keys.includes(k)&&v!==defaults[k]))
 
 const samples=data.map(r=>({seed:r.seed,target:r.score,values:Object.fromEntries(keys.map(k=>[k,r.values[k]??defaults[k]]))}))
 const ranges=keys.map(k=>{const a=samples.map(s=>s.values[k]);return [a.reduce((x,y)=>Math.min(x,y)),a.reduce((x,y)=>Math.max(x,y))]})
 let state=1936,rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)
 const pool=new Map()
 for(let j=0;j<25000&&pool.size<1000;j++){
  const point=Object.fromEntries(keys.map((k,i)=>[k,ranges[i][0]+Math.floor(rand()*(ranges[i][1]-ranges[i][0]+1))]))
  pool.set(JSON.stringify(point),point)
 }
 const t=performance.now(),p=rank(samples,[...pool.values()]);for(const item of p.recommendations)item.values={...fixed,...item.values};p.milliseconds=performance.now()-t
 p.warnings.push('Predicted points are unverified. Combinations can be untested even within each parameter range. No candidate is applied automatically.')
 if(!p.validation.beatsNaiveBaseline)p.warnings.push('No demonstrated advantage over the training mean. Treat ordering as exploratory only.')
 warnings.push(...p.warnings)
 write(join(dir,'predictions.json'),JSON.stringify(p,null,2))
 write(join(dir,'predictions.csv'),csv(p.recommendations.map((v,i)=>({rank:i+1,predictedScore:v.prediction,extrapolated:v.extrapolated,...v.values}))))
 write(join(dir,'training.csv'),csv(samples.map(r=>({seed:r.seed,target:r.target,...r.values}))))
 const shortlist=p.recommendations.filter(x=>Object.entries(x.values).some(([k,v])=>v!==defaults[k])).slice(0,5)
 write(join(dir,'verify.json'),JSON.stringify({name:'Prediction check on new seeds',mode:plan.mode,seed:plan.seed+plan.count<=4294967288?plan.seed+plan.count:1,count:8,settings:[{name:'Control',values:{}},...shortlist.map((x,i)=>({name:'Candidate '+(i+1),values:x.values}))]},null,2))
 return {count:pool.size,validation:p.validation,top:shortlist}
}
export function finish(dir,plan,rows,demo=false){
 const battle=plan.mode==='battle'
 const groups=group(rows),completed=groups.reduce((a,g)=>a+g.n,0),total=demo?rows.length:plan.settings.length*plan.count
 const warnings=[]
 if(demo)warnings.push('Frozen study · 56 measured runs from eight configurations. Only the five complete groups with the same eight seeds train the model. Alert diagnostics are missing in some archived logs.')
 if(!['battle','china','campaign'].includes(plan.mode))warnings.push('These scenarios share nine starting worlds. Seeds above nine reroll later decisions. A city already lost at the start shows the start date.')
 if(battle)warnings.push('Battle rows are batches of at most 50 rolls. A seed is the first roll in its batch. Win totals use every roll.')
 if(rows.some(r=>r.alarms>0))warnings.push('Invariant alarms occurred. Inspect raw results before acting on any score.')
 const model=screen(rows,plan,dir,warnings)
 const explain={west:'On-time German control of Paris with reserves earns 100.',east:'Near Moscow while both capitals hold earns 100.',winter:'Helsinki held earns 100.',china:'Each 1937 objective earns 50.',campaign:'Seven equally weighted targets. History follows the original league.',continuation:'Paris on time with reserves and reaching the Moscow area while both capitals hold each earn 50. Helsinki may be lost at the start.',battle:'The target score is the attacker win percentage.'}[plan.mode]
 const summary={explain,name:plan.name,mode:plan.mode,version,groups,rows,completed,total,model,warnings,parameters:plan.settings.map(g=>g.name+' · '+Object.entries(g.values).map(([k,v])=>k+'='+v).join(' '))}
 write(join(dir,'summary.json'),JSON.stringify(summary))
 write(join(dir,'groups.csv'),csv(groups))
 write(join(dir,'runs.csv'),csv(rows.map(({values,...r})=>({...r,...Object.fromEntries(Object.entries(values).map(([k,v])=>['set_'+k,v]))}))))
 write(join(dir,'index.html'),render(summary))
 const columns={battle:[['Attacker wins','wins']],west:[['Paris on time','onTime'],['Paris lost','paris']],winter:[['Helsinki lost','helsinkiLost']],east:[['Within 200 km','near']],china:[['Beijing proxy 1937','beijing37'],['Nanking 1937','nanking37']],continuation:[['Paris on time','onTime'],['Within 200 km','near'],['Helsinki lost','helsinkiLost']],campaign:[['Warsaw on time','warsaw39'],['Paris on time','onTime'],['Within 200 km','near'],['Helsinki lost','helsinkiLost'],['Beijing proxy 1937','beijing37'],['Nanking 1937','nanking37'],['Spain 1939','spain39']]}[plan.mode]
 const handoff=['# FrontWar local test results','',plan.name+' · '+version,'',completed+' of '+total+' completed in '+plan.mode+' mode. '+explain,'','The table shows observed results. Predictions appear in separate files.','',...warnings.map(w=>'- '+w),'','| Setting | n | Score | '+columns.map(([label])=>label).join(' | ')+' |','|---|---:|---:|'+columns.map(()=>'---:|').join(''),...groups.map(g=>'| '+g.name.replaceAll('|','/').replace(/[\r\n]/g,' ')+' | '+g.n+' | '+g.score.toFixed(1)+' | '+columns.map(([,k])=>g[k]).join(' | ')+' |'),'','Use runs.csv and groups.csv for exact observations. Inspect raw data for dates and invariant alarms.']
 write(join(dir,'Engineer-brief.md'),handoff.join('\n')+'\n')
 console.log('Results:',join(dir,'index.html'))
 if(model)console.log('Predictions:',model.count,'| Validation:',model.validation)
 return summary
}

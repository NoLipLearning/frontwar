import {readFileSync} from 'node:fs'
const here=p=>new URL(p,import.meta.url)
const info=JSON.parse(readFileSync(here('./version.json'),'utf8'))
// The text shown in every report: game version, the commit the lab was built from, and when.
export const version=info.text
export const built=info
// What each setting is in the game this lab was built from (written by npm run lab:pack).
export const defaults=JSON.parse(readFileSync(here('./defaults.json'),'utf8'))
export const sweep={forts:100,attack:24,refill:40,odds:280,org:300,breakthrough:90,france:100,soviet:0}
export const modes=['west','east','winter','china','campaign','continuation','battle']
export const ranges={attack:[1,100],breakthrough:[0,500],forts:[0,1000],org:[0,1000],refill:[0,1000],odds:[1,3000],reserve:[0,1000],france:[0,1000],soviet:[-500,500],border:[0,1000],spainDays:[0,3000],japanOdds:[1,3000]}
export const battle={terrain:'plains',forts:0,river:0,attacker:'armour',defender:'infantry',attackers:2,defenders:3}
export function int(i,min,max,key){
 if(!Number.isSafeInteger(i)||i<min||i>max)throw Error(key+' must be an integer between '+min+' and '+max)
 return i
}
export function checkPlan(plan) {
 const {mode,count,seed,settings}=plan
 if(!modes.includes(mode))throw Error('Unknown mode. Choose '+modes.join(', '))
 int(count,1,mode==='battle'?1000000:100000,'count');int(seed,1,4294967296-count,'seed')
 if(!Array.isArray(settings)||!settings.length||settings.length>2000)throw Error('Provide 1 to 2,000 named settings.')
 const names=new Set()
 for (const g of settings){
  if(typeof g.name!=='string'||!g.name.trim()||names.has(g.name.toLowerCase())||g.name.length>100)throw Error('Setting names must be unique and 1–100 characters.')
  names.add(g.name.toLowerCase())
  if(typeof g.values!=='object'||!g.values||Array.isArray(g.values))throw Error('Expected a values object in '+g.name)
  for(const [k,v] of Object.entries(g.values)){
   if(!Object.hasOwn(ranges,k))throw Error('Unknown parameter '+k)
   int(v,...ranges[k],k)
   if((k==='france'||k==='soviet')&&!['west','continuation'].includes(mode))throw Error(k+' is only supported in March 1940 starts')
   if(mode==='battle'&&!['attack','forts','org','breakthrough'].includes(k))throw Error('Invalid battle knob '+k)
  }
  if(mode==='battle'){
   g.battle={...battle,...plan.battle,...g.battle}
   const b=g.battle
   int(b.forts,0,10,'forts');int(b.river,0,2,'river');int(b.attackers,1,100,'attackers');int(b.defenders,1,100,'defenders')
   for(const k of ['terrain','attacker','defender'])if(!/^[a-z][a-z0-9_]*$/.test(b[k])||Object.hasOwn(Object.prototype,b[k]))throw Error('Invalid '+k)
  }
 }
 if(settings.length*Math.ceil(count/(mode==='battle'?50:1))>250000)throw Error('Split this plan into batches of at most 250,000 work items.')
 return plan
}
export function preset(kind){
 const mode=kind==='matrix'?'battle':kind==='sweep'?'continuation':kind
 let settings=[{name:'Control',values:{}}]
 if(kind==='sweep')settings.push(...Object.entries(sweep).map(([k,v])=>({name:k+' '+v,values:{[k]:v}})))
 if(kind==='matrix')settings=['plains','forest','hills'].flatMap(terrain=>[0,2].map(forts=>({name:terrain+' • fort '+forts,values:{},battle:{terrain,forts}})))
 return {name:'FrontWar • '+kind,mode,seed:1,count:kind==='matrix'?250:mode==='battle'?1000:kind==='sweep'?8:1,settings}
}

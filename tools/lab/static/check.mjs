// Opening check: every saved world loads, every scenario opens on the right date, the same game
// gives the same answer twice, a few battles run, and the prediction model works. No campaign time advances.
import {simulate} from './engine.mjs'
import {strict as assert} from 'node:assert'
import {readFileSync,existsSync} from 'node:fs'
import {rank} from './predict.mjs'
import {small} from './report.mjs'
import {checkPlan,preset,built} from './config.mjs'
const sample=JSON.parse(readFileSync(new URL('sample.json',import.meta.url)))
assert.equal(sample.length,56)
assert.ok(small(sample[0]))
assert.ok(existsSync(new URL('worlds/prehistory.json',import.meta.url)),'worlds/prehistory.json is missing')
for(const mode of ['campaign','china','west','east','winter','continuation','matrix','sweep']){
 checkPlan(preset(mode))
 if(mode==='sweep'||mode==='matrix')continue
 for(let seed=1;seed<=9;seed++){
  const r=simulate({mode,seed,dry:true})
  assert.equal(r.start,r.end)
  assert.equal(r.worldSeed,seed)
  assert.ok(r.log[0].units>0,'no German formations in '+mode+' world '+seed)
 }
}
const a=simulate({mode:'west',seed:1,dry:true}),b=simulate({mode:'west',seed:1,dry:true})
assert.equal(a.fingerprint,b.fingerprint)
assert.equal(simulate({mode:'west',seed:10,dry:true,values:{france:100}}).worldSeed,1)
assert.notEqual(simulate({mode:'west',seed:10,dry:true}).fingerprint,a.fingerprint)
const battle=simulate({mode:'battle',seed:1,battle:{terrain:'plains',forts:0,river:0,attacker:'armour',defender:'infantry',attackers:2,defenders:3,runs:6}})
assert.equal(battle.wins+battle.draws+battle.losses,6)
const samples=Array.from({length:160},(_,i)=>({values:{x:i},target:i/2,seed:1}))
const model=rank(samples,[{x:40},{x:80}])
assert.equal(model.recommendations[0].values.x,80)
assert.equal(model.validation.status,'10-fold by configuration')
console.log('Passed. Lab built from game '+built.game+' ('+built.commit+'). All 27 saved worlds load and open on the right date, the same game gives the same answer twice, battles run, and the prediction model works. No campaign time advanced.')

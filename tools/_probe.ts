import { readFileSync } from 'node:fs';
import { RULES, newGameState, type Scenario } from '../src/game/setup';
import { economyLedger } from '../src/sim';
const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8')) as Scenario;
const state = newGameState(scenario);
for (const c of ['DEU','SUN','GBR','FRA','USA','JPN','ITA']) {
  const l = economyLedger(state, RULES, c);
  console.log(c, 'workshops', l.workshops, 'needs', l.civilianNeeds, `(${l.needsMilli})`, 'traded', l.traded, 'available', l.available, 'law', JSON.stringify(state.politics?.[c]?.laws ?? (state as any).countries[c].laws));
}

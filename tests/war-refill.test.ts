import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLand, newGameState, type Scenario } from '../src/game/setup';
import { dailyTraining, openWar, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);

// On the first of a month, a country at war on a harsher conscription law gets its unmobilised men
// forward faster than one on the plain law; a border war gives no such boost.
function refill(law: string, limited: boolean): number {
  const state = newGameState(scenario, 1);
  state.countries.DEU!.recruitable = 3_000_000;
  state.countries.DEU!.manpower = 0;
  state.politics.DEU!.laws.conscription = law;
  openWar(state, 'DEU', 'POL', 'leader', limited);
  dailyTraining(state, land, ['DEU']);
  return state.countries.DEU!.manpower;
}

describe('the wartime refill of the manpower pool by conscription law', () => {
  it('is faster under extended and total levy in a full war, and not in a border war', () => {
    const plain = refill('universal', false);
    expect(refill('extended', false)).toBeGreaterThan(plain);
    expect(refill('total_levy', false)).toBeGreaterThan(refill('extended', false));
    expect(refill('total_levy', true)).toBe(plain);
  });
});

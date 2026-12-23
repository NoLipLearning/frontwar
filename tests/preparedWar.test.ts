import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadGame, planOperations, strategyOf, type Campaign, type CampaignBook, type GameState, type WorldMap } from '../src/sim';
import { buildingUpOn } from '../src/sim/ai';
import { dayFromDate } from '../src/sim/calendar';
import { RULES, buildLand, type Scenario } from '../src/game/setup';

// How a great power gathers for a war still to come while it fights a smaller one
// (`leadMilli` and `holdKeepMilli` in data/ai/campaigns.json). Germany on 31 August 1939 stands
// in for Germany in the spring of 1941: Poland is the great war being prepared, the Netherlands
// the small one already on.
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);
const save = (read('public/scenario/1939.json') as { save: string }).save;
const strategy = strategyOf(RULES.strategy!, 'DEU');
const list: Campaign[] = [{ id: 'small', enemies: ['NLD'] }, { id: 'poland', enemies: ['POL'], buildUp: '1939-07-01' }];

function start(enemy = 'NLD'): GameState {
  const state = loadGame(save);
  state.wars.push(['DEU', enemy].sort().join('|'));
  state.wars.sort();
  return state;
}
const plan = (state: GameState, book: Partial<CampaignBook>) => planOperations(state, land, 'DEU', undefined, strategy, undefined, { buildUpMilli: 600, list, ...book });
const mainOf = (state: GameState, book: Partial<CampaignBook>) => {
  const order = plan(state, book).find((c) => c.type === 'ai.main');
  return order?.type === 'ai.main' ? order.theatre : 'unchanged';
};
const german = (state: GameState) => Object.keys(state.armies).sort().map((id) => state.armies[id]!).filter((a) => a.owner === 'DEU');

describe('a war being prepared', () => {
  it('stays the main effort while only a much weaker enemy is at war', () => {
    // Germany's main effort is Poland already; without the rule the small war takes it over.
    expect(mainOf(start(), {})).toBe('NLD');
    expect(mainOf(start(), { leadMilli: 500 })).toBe('unchanged');
  });

  it('gives way to an enemy at war who is strong enough', () => {
    expect(mainOf(start('FRA'), { leadMilli: 500 })).toBe('FRA');
  });

  it('goes by the name of the enemy on that front, not of the first of a group of allies', () => {
    // Once the ground of France and Poland touches (here: a French foothold in Poland) they are one
    // group. Its front in Poland used to be called "FRA#1", and the air force flew to France.
    const state = loadGame(save);
    const inside = Object.keys(land.state).map(Number).find((p) => land.state[p]!.startsWith('POL') && land.neighbours[p]!.length > 3 && land.neighbours[p]!.every((n) => land.state[n]?.startsWith('POL')))!;
    state.control[inside] = 'FRA';
    state.wars = [...state.wars, 'DEU|FRA', 'DEU|POL'].sort();
    const main = mainOf(state, { list: [{ id: 'poland', enemies: ['POL'] }, { id: 'west', enemies: ['FRA'] }] });
    expect(main === 'unchanged' ? state.strategy!.DEU!.main : main).toMatch(/^POL/);
  });

  it('takes the spare formations of an army that only holds a small front', () => {
    const state = start();
    const holder = german(state)[0]!;
    holder.enemy = 'NLD';
    const released = (book: Partial<CampaignBook>) => plan(state, book).flatMap((c) => (c.type === 'army.release' ? c.units.filter((u) => holder.units.includes(u)) : []));
    expect(released({ leadMilli: 500 })).toEqual([]);
    const spare = released({ leadMilli: 500, holdKeepMilli: 1500 });
    expect(spare.length).toBeGreaterThan(0);
    expect(spare.length).toBeLessThanOrEqual(6);
    expect(holder.units.length - spare.length).toBeGreaterThanOrEqual(6);
  });

  it('joins thin armies of the main effort, one a day, only when the others have room', () => {
    const disbanded = (state: GameState, book: Partial<CampaignBook>) => plan(state, book).filter((c) => c.type === 'army.disband').length;
    const thin = start();
    for (const army of german(thin).slice(1, 3)) army.units = army.units.slice(0, 8);
    expect(disbanded(thin, { leadMilli: 500 })).toBe(0);
    expect(disbanded(thin, { leadMilli: 500, holdKeepMilli: 1500 })).toBe(1);
    // The armies as they stand are full: nothing to join.
    expect(disbanded(start(), { leadMilli: 500, holdKeepMilli: 1500 })).toBe(0);
  });
});

describe("Germany's campaigns", () => {
  it('end the plan for the west before the one against the Soviet Union takes over', () => {
    const own = RULES.strategy!.campaigns!.countries.DEU!;
    const on = (id: string, year: number, month: number, day: number) => buildingUpOn(own.find((c) => c.id === id)!, dayFromDate(year, month, day));
    expect(on('west', 1940, 5, 10)).toBe(true);
    expect(on('west', 1941, 4, 1)).toBe(false);
    expect(on('barbarossa', 1941, 4, 1)).toBe(true);
  });
});

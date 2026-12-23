import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MILLI,
  buildLandData,
  createInitialState,
  fingerprint,
  openWar,
  supplyKey,
  supplyTable,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const landRules = read('data/rules/land.json') as LandRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
// Calm seas throughout, so the raiding figures below do not depend on the weather (tests/navy-depth.test.ts covers that).
const navyRules = { ...(read('data/rules/navy.json') as NavyRules), weather: undefined };
const land = buildLandData(world, landRules, read('data/rules/terrain.json') as TerrainRules, navyRules);
// Winter wear on foreign ground is covered in tests/landwar.test.ts; here only hunger counts.
delete land.rules.supply.weatherAttrition;
const stateNamed = (name: string) => world.states.find((s) => s.name === name)!;
const eastPrussia = stateNamed('East Prussia');
const capitalOf = (id: string) => scenario.countries.find((c: { id: string }) => c.id === id).capital as number;

const setup = (units: { owner: string; formation: string; province: number }[]) => {
  const state = createInitialState({ seed: 6, countries: scenario.countries, states: scenario.states, units, navalBases: scenario.navalBases, ports: scenario.ports, fleets: scenario.fleets });
  return { state, session: new GameSession(state, rules, land) };
};
const inEastPrussia = (n: number) => Array.from({ length: n }, () => ({ owner: 'DEU', formation: 'infantry', province: eastPrussia.provinces[0]! }));
const line = (state: ReturnType<typeof setup>['state'], stateId: string) => supplyTable(state, land).get(supplyKey('DEU', stateId))!;

describe('the link to the capital', () => {
  it('is free overland', () => {
    const { state } = setup([{ owner: 'DEU', formation: 'infantry', province: capitalOf('DEU') }]);
    const here = line(state, land.state[capitalOf('DEU')]!);
    expect(here.link).toBe('land');
    expect(here.convoys).toBe(0);
    expect(here.supplyMilli).toBe(MILLI);
  });

  it('goes by sea between ports where the land way is cut, and ties up convoys', () => {
    const { state } = setup(inEastPrussia(3));
    const here = line(state, eastPrussia.id);
    expect(here.link).toBe('sea');
    expect(here.farPort).toBeGreaterThan(0);
    expect(here.homePort).toBeGreaterThan(0);
    expect(land.state[here.homePort]).not.toBe(eastPrussia.id);
    expect(here.route.length).toBeGreaterThan(0);
    expect(here.convoys).toBeGreaterThanOrEqual(3 * landRules.supply.convoysPerFormation);
    expect(here.supplyMilli).toBe(MILLI);
  });

  it('carries less when there are too few convoys, and nothing with none', () => {
    const { state } = setup(inEastPrussia(3));
    const needed = line(state, eastPrussia.id).convoys;
    state.countries.DEU!.convoys = Math.floor(needed / 2);
    const short = line(state, eastPrussia.id);
    expect(short.linkMilli).toBe(Math.floor((MILLI * Math.floor(needed / 2)) / needed));
    state.countries.DEU!.convoys = 0;
    expect(line(state, eastPrussia.id).supplyMilli).toBe(0);
  });

  it('leaves formations with no way home cut off', () => {
    // A German formation deep in France at peace: no German ground or coast anywhere near.
    const german = new Set(scenario.states.filter((s: { owner: string }) => s.owner === 'DEU').map((s: { id: string }) => s.id));
    const far = world.states.find((s) => scenario.states.find((x: { id: string }) => x.id === s.id).owner === 'FRA'
      && s.provinces.every((p) => !world.provinces[p - 1]!.coastal)
      && land.stateNeighbours[land.stateIndex[s.id]!]!.every((n) => !german.has(land.stateIds[n]!)))!;
    const { state, session } = setup([{ owner: 'DEU', formation: 'infantry', province: far.provinces[0]! }]);
    const here = line(state, far.id);
    expect(here.link).toBe('none');
    expect(here.supplyMilli).toBe(landRules.supply.cutOffMilli);
    // It wastes away, since its country is at war (at peace short supply costs no strength).
    openWar(state, 'DEU', 'JPN');
    expect(line(state, far.id).supplyMilli).toBe(landRules.supply.cutOffMilli);
    session.advance(24 * 3);
    expect(Object.values(state.units)[0]!.strengthMilli).toBe(MILLI - 3 * landRules.supply.attritionDailyMilli);
  });
});

describe('convoy raiding', () => {
  /** Three German formations in East Prussia, at war with Britain, with a British fleet in the first zone of the route. */
  const raid = (british: Record<string, number>, escorts: Record<string, number> | null) => {
    const { state, session } = setup(inEastPrussia(3));
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' });
    const zone = line(state, eastPrussia.id).route[0]!;
    const raider = Object.values(state.fleets).find((f) => f.owner === 'GBR')!;
    raider.ships = british; raider.sea = zone;
    for (const f of Object.values(state.fleets)) if (f.owner === 'DEU') { if (escorts && f.sea === 0) { f.ships = escorts; f.sea = zone; escorts = null; } }
    return { state, session, zone };
  };

  it('sinks convoys on a route with enemy submarines in it', () => {
    const { state, session } = raid({ submarine: 40 }, null);
    const before = state.countries.DEU!.convoys;
    const sailing = line(state, eastPrussia.id).convoys;
    session.advance(24 * 100);
    // Forty submarines could sink 1.6 convoys a day, but a route loses at most a small share of
    // the convoys sailing it in a day (half a percent): a few a hundred days on a short route.
    const most = Math.floor((100 * sailing * landRules.convoys.maxDailyShareMilli!) / MILLI);
    expect(state.countries.DEU!.convoysSunk).toBeGreaterThan(0);
    expect(state.countries.DEU!.convoysSunk).toBeLessThanOrEqual(most);
    expect(state.countries.DEU!.convoys).toBe(before - state.countries.DEU!.convoysSunk);
  });

  it('does nothing in peacetime or away from the route', () => {
    const { state, session } = setup(inEastPrussia(3));
    const raider = Object.values(state.fleets).find((f) => f.owner === 'GBR')!;
    raider.ships = { submarine: 10 }; raider.sea = line(state, eastPrussia.id).route[0]!;
    session.advance(24 * 3);
    expect(state.countries.DEU!.convoysSunk).toBe(0);
  });

  it('is held off by escorts, and replays identically', () => {
    const run = () => {
      const { state, session } = raid({ submarine: 4 }, { destroyer: 12 });
      session.advance(24 * 2);
      return { sunk: state.countries.DEU!.convoysSunk, print: fingerprint(state) };
    };
    const a = run(), b = run();
    expect(a.sunk).toBe(0);
    expect(a.print).toBe(b.print);
  });
});

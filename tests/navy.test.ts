import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  STATE_VERSION,
  buildLandData,
  createInitialState,
  fingerprint,
  fleetCount,
  loadGame,
  saveGame,
  shipTotals,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const navyRules = read('data/rules/navy.json') as NavyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const start = () => createInitialState({ seed: 2, countries: scenario.countries, states: scenario.states, navalBases: scenario.navalBases, fleets: scenario.fleets });

/** Ships built in the historical file, with unsplit cruisers added to the two cruiser classes together. */
const builtInFile = (country: string) => {
  const rows = readFileSync('data/history/navy_1936.csv', 'utf8').trim().split('\n').slice(1).map((line) => line.split(','));
  let total = 0;
  for (const [id, , built] of rows) if (id === country) total += Number(built) || 0;
  return total;
};

describe('the 1936 navies', () => {
  it('start with every built ship in the historical file', () => {
    const state = start();
    for (const country of ['GBR', 'FRA', 'JPN', 'USA', 'SUN', 'DEU', 'ITA']) {
      const totals = shipTotals(state, country);
      expect(Object.values(totals).reduce((a, b) => a + b, 0), country).toBe(builtInFile(country));
      for (const kind of Object.keys(totals)) expect(navyRules.classes[kind], kind).toBeDefined();
      expect(fleetCount(state, country)).toBeLessThanOrEqual(navyRules.maxFleetsPerCountry);
    }
    expect(shipTotals(state, 'GBR').battleship).toBe(15);
    expect(shipTotals(state, 'DEU').submarine).toBe(20);
  });

  it('lie at naval bases on the coast of their own country', () => {
    const state = start();
    const coastal = new Set(world.provinces.filter((p) => p.coastal).map((p) => p.id));
    expect(scenario.navalBases.length).toBeGreaterThan(60);
    for (const base of scenario.navalBases) expect(coastal.has(base.province), base.name).toBe(true);
    for (const fleet of Object.values(state.fleets)) {
      expect(state.navalBases[fleet.base]).toBeGreaterThan(0);
      expect(state.states[land.state[fleet.base]!]!.owner).toBe(fleet.owner);
    }
  });

  it('come with merchant convoys in proportion to real tonnage', () => {
    const state = start();
    expect(state.countries.GBR!.convoys).toBe(Math.round(17285459 / 25000));
    expect(state.countries.GBR!.convoys).toBeGreaterThan(state.countries.USA!.convoys);
    expect(state.countries.NOR!.convoys).toBeGreaterThan(state.countries.DEU!.convoys);
    expect(state.countries.CHE!.convoys).toBe(0);
  });
});

describe('fleets', () => {
  it('can be sent to another base their country holds, and nowhere else', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    const mine = Object.values(state.fleets).filter((f) => f.owner === 'DEU');
    const [first, second] = mine;
    const french = Object.values(state.fleets).find((f) => f.owner === 'FRA')!;
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: french.base }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: first!.base }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'FRA', fleet: first!.id, base: second!.base }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: 1 }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: second!.base }).ok).toBe(true);
    session.advance(1);
    expect(first!.base).toBe(second!.base);
  });

  it('survive saving and loading, and old saves gain an empty navy', () => {
    const state = start();
    const again = loadGame(saveGame(state));
    expect(fingerprint(again)).toBe(fingerprint(state));

    const old = JSON.parse(saveGame(state));
    old.version = 6;
    old.state.version = 6;
    delete old.state.fleets;
    delete old.state.nextFleetId;
    delete old.state.navalBases;
    for (const id of Object.keys(old.state.countries)) delete old.state.countries[id].convoys;
    const upgraded = loadGame(JSON.stringify(old));
    expect(upgraded.version).toBe(STATE_VERSION);
    expect(upgraded.fleets).toEqual({});
    expect(upgraded.countries.GBR!.convoys).toBe(0);
  });
});

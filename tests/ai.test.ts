import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, buildLandData, createInitialState, planArmyOrders, landWorth, type EconomyRules, type LandRules, type TerrainRules, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const start = () => createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });

describe('the army AI', () => {
  it('gives no orders in peacetime', () => {
    expect(planArmyOrders(start(), land, 'DEU')).toEqual([]);
  });

  it('fights a war on its own: ground changes hands and formations are lost or worn down', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = ['DEU', 'POL'];
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    const state = session.state;
    const polishStates = scenario.states.filter((s: { owner: string }) => s.owner === 'POL').map((s: { id: string }) => s.id);
    // Ground changes hands at some point in the four months, even if the defender wins some of it back.
    let lost = 0;
    for (let week = 0; week < 17; week++) {
      session.advance(24 * 7);
      lost = Math.max(lost, polishStates.filter((id: string) => state.states[id]!.owner === 'DEU').length + Object.values(state.control).filter((c) => c === 'DEU').length);
    }
    expect(lost).toBeGreaterThan(0);
    const worn = Object.values(state.units).filter((u) => (u.owner === 'DEU' || u.owner === 'POL') && u.strengthMilli < 1000).length;
    expect(worn).toBeGreaterThan(0);
    // Only legal orders were given: every command in the record was accepted when issued.
    expect(session.commandHistory().length).toBeGreaterThan(10);
    // Four months of war for two armies: about 3 seconds locally, twice that on the shared build machines.
  }, 30000);

  it('leaves a record that replays to the same game without the AI running', () => {
    const first = new GameSession(start(), rules, land);
    first.aiCountries = ['POL', 'DEU'];
    first.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    first.advance(24 * 40);
    const replay = new GameSession(start(), rules, land);
    for (const command of first.commandHistory()) replay.schedule(command);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  }, 30000);
});

describe('the army AI and land worth taking', () => {
  const withPeople = { ...rules, population: read('data/rules/population.json') };
  it('aims for the most valuable of the enemy provinces equally near', () => {
    const state = start();
    state.wars = ['DEU|POL'];
    const owner = (p: number) => state.states[land.state[p]!]!.owner;
    const population = withPeople.population;
    const worth = (p: number) => landWorth(state.states[land.state[p]!]!, population);
    // A German province touching Polish provinces of two states, the first of them in map order the poorer.
    const polishNext = (p: number) => land.neighbours[p]!.filter((n) => owner(n) === 'POL');
    const spot = world.provinces.find((p) => owner(p.id) === 'DEU' && polishNext(p.id).some((n) => worth(n) > worth(polishNext(p.id)[0]!)))!;
    expect(spot).toBeDefined();
    const polish = polishNext(spot.id);
    for (const id of Object.keys(state.units)) if (state.units[id]!.owner === 'DEU') delete state.units[id];
    state.units.U9 = { id: 'U9', owner: 'DEU', formation: 'infantry', province: spot.id, strengthMilli: 1000, organisationMilli: 1000, lastCombatHour: -1, path: [], progressMilli: 0 };
    for (const id of Object.keys(state.units)) if (state.units[id]!.owner === 'POL') delete state.units[id];
    const richest = [...polish].sort((a, b) => worth(b) - worth(a) || a - b)[0]!;
    const [order] = planArmyOrders(state, land, 'DEU', population) as { path: number[] }[];
    expect(order!.path).toEqual([richest]);
    // Without the rule it takes the first Polish province in map order.
    const [plain] = planArmyOrders(state, land, 'DEU') as { path: number[] }[];
    expect(plain!.path).toEqual([polish[0]]);
    expect(richest).not.toBe(polish[0]);
  });

  it('still fights a war that replays exactly', () => {
    const first = new GameSession(start(), withPeople, land);
    first.aiCountries = ['POL', 'DEU'];
    first.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    first.advance(24 * 40);
    const replay = new GameSession(start(), withPeople, land);
    for (const command of first.commandHistory()) replay.schedule(command);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  });
});

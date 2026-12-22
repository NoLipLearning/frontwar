import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  cappedBonusMilli,
  supplyCombatMilli,
  createInitialState,
  findPath,
  hoursToArrive,
  loadGame,
  railKmPerDay,
  railStepsOf,
  saveGame,
  stepCost,
  type EconomyRules,
  type GameState,
  type LandRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, { ...read('data/rules/terrain.json'), weather: undefined } as TerrainRules);
// Seasons are switched off here so marches and battles take the same time in every month; tests/terrain.test.ts covers them.

const start = (): GameState => createInitialState({ seed: 3, countries: scenario.countries, states: scenario.states, units: scenario.units });
const german = (state: GameState, formation = 'infantry') => Object.values(state.units).find((u) => u.owner === 'DEU' && u.formation === formation)!;
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
/** The province of the same country that is the most steps away over its own soil. */
const farGermanProvince = (from: number) => {
  const owner = ownerOf(from);
  const seen = new Set([from]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    for (const n of land.neighbours[queue[i]!]!) {
      if (!seen.has(n) && ownerOf(n) === owner) { seen.add(n); queue.push(n); }
    }
  }
  return queue[queue.length - 1]!;
};

describe('the 1936 armies', () => {
  it('start from the historical army sizes', () => {
    const state = start();
    const count = (id: string) => Object.values(state.units).filter((u) => u.owner === id).length;
    expect(count('DEU')).toBe(37);
    expect(count('SUN')).toBeGreaterThan(count('DEU'));
    expect(Object.values(state.units).filter((u) => u.owner === 'DEU' && u.formation === 'armour').length).toBe(3);
    // Every formation stands on its own country's ground, or a subject's (Japan's Kwantung Army in Manchukuo).
    for (const unit of Object.values(state.units)) {
      const owner = state.states[land.state[unit.province]!]!.owner;
      expect(owner === unit.owner || (unit.owner === 'JPN' && owner === 'XMC'), `${unit.id} in ${owner}`).toBe(true);
    }
  });
});

describe('marching', () => {
  it('takes longer over rough ground and across rivers', () => {
    const plain = world.provinces.find((p) => p.neighbours.some((n) => world.provinces[n - 1]!.terrain === 'plains' && !p.rivers.some(([o]) => o === n)))!;
    const toPlain = plain.neighbours.find((n) => world.provinces[n - 1]!.terrain === 'plains' && !plain.rivers.some(([o]) => o === n))!;
    const flat = stepCost(land, 'infantry', plain.id, toPlain)!;
    expect(flat.hoursMilli).toBe(Math.floor((flat.km * 24 * 1000) / 30));

    const crossing = world.provinces.find((p) => p.rivers.length > 0)!;
    const [across] = crossing.rivers[0]!;
    const wet = stepCost(land, 'infantry', crossing.id, across)!;
    expect(wet.river).not.toBeNull();
    expect(wet.hoursMilli).toBeGreaterThan(Math.floor((wet.baseHoursMilli * wet.terrainCostMilli) / 1000));

    const hill = world.provinces.find((p) => p.neighbours.some((n) => world.provinces[n - 1]!.terrain === 'mountain'))!;
    const up = hill.neighbours.find((n) => world.provinces[n - 1]!.terrain === 'mountain')!;
    expect(stepCost(land, 'infantry', hill.id, up)!.terrainCostMilli).toBeGreaterThan(1000);
    expect(stepCost(land, 'mountain' in land.rules.formations ? 'mountain' : 'armour', hill.id, up)!.hoursMilli).toBeGreaterThan(0);
    expect(stepCost(land, 'infantry', hill.id, hill.id)).toBeNull();
  });

  it('moves a formation along its route and stops on arrival', () => {
    const session = new GameSession(start(), rules, land);
    const unit = german(session.state);
    const target = farGermanProvince(unit.province);
    const path = findPath(session.state, land, 'DEU', unit.formation, unit.province, target)!;
    expect(path.length).toBeGreaterThan(2);
    expect(path[path.length - 1]).toBe(target);
    expect(session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path }).ok).toBe(true);
    expect(session.state.marching).toEqual([unit.id]);
    const hours = hoursToArrive(land, unit);
    session.advance(hours - 1);
    expect(unit.province).not.toBe(target);
    session.advance(1);
    expect(unit.province).toBe(target);
    expect(unit.path).toEqual([]);
    expect(session.state.marching).toEqual([]);
  });

  it('goes by train over its own ground, many times faster, and stops being on the train on arrival', () => {
    const walk = new GameSession(start(), rules, land), ride = new GameSession(start(), rules, land);
    const a = german(walk.state), b = german(ride.state);
    const target = farGermanProvince(a.province);
    const path = findPath(walk.state, land, 'DEU', a.formation, a.province, target)!;
    expect(walk.issue({ type: 'unit.move', country: 'DEU', unit: a.id, path }).ok).toBe(true);
    expect(ride.issue({ type: 'unit.move', country: 'DEU', unit: b.id, path, rail: true }).ok).toBe(true);
    // At peace every step is its own ground with no enemy near: all of it by train.
    expect(b.railSteps).toBe(path.length);
    const hours = hoursToArrive(land, a);
    let rode = 0;
    while (b.path.length > 0 && rode < hours) { ride.advance(1); rode++; }
    expect(b.province).toBe(target);
    expect(rode * 3).toBeLessThan(hours);
    expect(b.railSteps).toBeUndefined();
    // Not across a border: the train runs only on its own ground.
    const foreign = land.neighbours[target]!.find((n) => ownerOf(n) !== 'DEU');
    if (foreign !== undefined) expect(ride.issue({ type: 'unit.move', country: 'DEU', unit: b.id, path: [foreign], rail: true }).ok).toBe(false);
  });

  it('rides as fast as the railways of each state allow, and not where there are none', () => {
    const state = start();
    const unit = german(state);
    const path = findPath(state, land, 'DEU', unit.formation, unit.province, farGermanProvince(unit.province))!;
    const rail = land.rules.redeploy!;
    const first = state.states[land.state[path[0]!]!]!;
    first.infrastructure = 4;
    expect(railKmPerDay(state, land, rail, path[0]!)).toBe(Math.min(rail.kmPerDay, 4 * rail.kmPerInfrastructure!));
    first.infrastructure = 1;
    expect(railKmPerDay(state, land, rail, path[0]!)).toBe(rail.kmPerInfrastructure);
    // A state with no infrastructure has no railway: the march starts on foot.
    first.infrastructure = 0;
    expect(railStepsOf(state, land, 'DEU', path)).toBe(0);
  });

  it('tells the time to arrive by train as well as on foot', () => {
    const state = start();
    const unit = german(state);
    unit.path = findPath(state, land, 'DEU', unit.formation, unit.province, farGermanProvince(unit.province))!;
    const walking = hoursToArrive(land, unit, state);
    unit.railSteps = railStepsOf(state, land, 'DEU', unit.path);
    expect(unit.railSteps).toBeGreaterThan(0);
    expect(hoursToArrive(land, unit, state)).toBeLessThan(walking);
  });

  it('is faster for motorised and armoured formations', () => {
    const state = start();
    const infantry = german(state), armour = german(state, 'armour');
    const target = farGermanProvince(armour.province);
    const slow = { ...infantry, province: armour.province, path: findPath(state, land, 'DEU', 'infantry', armour.province, target)! };
    const fast = { ...armour, path: findPath(state, land, 'DEU', 'armour', armour.province, target)! };
    expect(hoursToArrive(land, fast)).toBeLessThan(hoursToArrive(land, slow));
  });

  it('refuses routes that are broken, foreign or not its own', () => {
    const session = new GameSession(start(), rules, land);
    const unit = german(session.state);
    const here = world.provinces[unit.province - 1]!;
    const notNext = world.provinces.find((p) => p.id !== here.id && !here.neighbours.includes(p.id))!.id;
    expect(session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path: [notNext] }).ok).toBe(false);
    expect(session.issue({ type: 'unit.move', country: 'FRA', unit: unit.id, path: [here.neighbours[0]!] }).ok).toBe(false);
    expect(session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path: [] }).ok).toBe(false);
    const paris = world.provinces.find((p) => ownerOf(p.id) === 'FRA')!.id;
    expect(findPath(session.state, land, 'DEU', 'infantry', unit.province, paris)).toBeNull();
    const border = world.provinces.find((p) => ownerOf(p.id) === 'DEU' && p.neighbours.some((n) => ownerOf(n) === 'FRA'))!;
    const french = border.neighbours.find((n) => ownerOf(n) === 'FRA')!;
    unit.province = border.id;
    const refused = session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path: [french] });
    expect(refused.ok).toBe(false);
  });

  it('halts on a stop order and loses the ground covered', () => {
    const session = new GameSession(start(), rules, land);
    const unit = german(session.state);
    const path = findPath(session.state, land, 'DEU', unit.formation, unit.province, farGermanProvince(unit.province))!;
    session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path });
    session.advance(5);
    expect(unit.progressMilli).toBe(5000);
    session.issue({ type: 'unit.stop', country: 'DEU', unit: unit.id });
    expect(unit.path).toEqual([]);
    expect(unit.progressMilli).toBe(0);
    expect(session.state.marching).toEqual([]);
  });

  it('replays to the same result and survives saving', () => {
    const play = (session: GameSession) => {
      const units = Object.values(session.state.units).filter((u) => u.owner === 'DEU').slice(0, 6);
      for (const unit of units) {
        const path = findPath(session.state, land, 'DEU', unit.formation, unit.province, farGermanProvince(unit.province))!;
        session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path });
        session.advance(30);
      }
    };
    const first = new GameSession(start(), rules, land);
    play(first);
    const replay = new GameSession(start(), rules, land);
    for (const command of first.commandHistory()) replay.schedule(command);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());

    const restored = new GameSession(loadGame(saveGame(first.state)), rules, land);
    first.advance(500);
    restored.advance(500);
    expect(restored.fingerprint()).toBe(first.fingerprint());
  });

  it('gives old saves an empty army list', () => {
    const old = JSON.parse(saveGame(createInitialState({ seed: 1, countries: [{ id: 'DEU', name: 'Germany' }] })));
    old.version = 4;
    old.state.version = 4;
    delete old.state.units;
    delete old.state.nextUnitId;
    delete old.state.marching;
    const state = loadGame(JSON.stringify(old));
    expect(state.units).toEqual({});
    expect(state.marching).toEqual([]);
  });
});

describe('battle limits', () => {
  it('bonuses on top of a formation never add more than the cap', () => {
    const combat = land.rules.combat;
    const most = 1000 + combat.maxBonusMilli!;
    expect(cappedBonusMilli(combat, 1200)).toEqual({ milli: 1200, cutMilli: 0 });
    expect(cappedBonusMilli(combat, most + 250)).toEqual({ milli: most, cutMilli: 250 });
    // Penalties are never capped.
    expect(cappedBonusMilli(combat, 400)).toEqual({ milli: 400, cutMilli: 0 });
  });

  it('with no supply a formation defends better than it attacks', () => {
    expect(supplyCombatMilli(land, 0)).toBe(land.rules.supply.minCombatMilli);
    expect(supplyCombatMilli(land, 0, true)).toBe(land.rules.supply.minDefenceMilli);
    expect(supplyCombatMilli(land, 1000)).toBe(1000);
    expect(supplyCombatMilli(land, 1000, true)).toBe(1000);
  });
});

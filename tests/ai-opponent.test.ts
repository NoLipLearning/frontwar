import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MAX_COOLDOWNS,
  aiRound,
  buildLandData,
  coolingDown,
  createInitialState,
  findPath,
  newFleet,
  planFleetOrders,
  musterPoint,
  planGuardOrders,
  planRearOrders,
  planOperations,
  planningMaxMilli,
  shortOfMen,
  type AirRules,
  type Command,
  type EconomyRules,
  type GameState,
  type LandRules,
  type NavyRules,
  type Strategy,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';
import { STRATEGIES } from '../src/game/strategyBook';

// The computer opponent's fighting rules (plan step 7): when it attacks, when it waits, when it only defends.

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
const ops = land.rules.operations!;
const strategy: Strategy = { ...STRATEGIES.default };
const berlin = scenario.countries.find((c: { id: string }) => c.id === 'DEU').capital as number;
const warsaw = scenario.countries.find((c: { id: string }) => c.id === 'POL').capital as number;

/** Germany at war with Poland, with one German army facing Poland, its arrow on Warsaw, and Poland's army gone. */
const offensiveReady = () => {
  const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });
  const session = new GameSession(state, rules, land);
  session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
  const german = Object.keys(state.units).sort().filter((id) => state.units[id]!.owner === 'DEU' && findPath(state, land, 'DEU', 'infantry', state.units[id]!.province, berlin, true) !== null);
  expect(session.issue({ type: 'army.create', country: 'DEU', units: german.slice(0, 12) })).toEqual({ ok: true });
  const army = Object.values(state.armies)[0]!;
  expect(session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'POL', sector: [] })).toEqual({ ok: true });
  expect(session.issue({ type: 'army.arrow', country: 'DEU', army: army.id, target: warsaw, style: 'broad' })).toEqual({ ok: true });
  // Let the formations reach the border, then clear Poland's army away so the odds are plainly good.
  session.advance(24 * 20);
  for (const id of Object.keys(state.units)) if (state.units[id]!.owner === 'POL') delete state.units[id];
  for (const id of army.units) state.units[id]!.organisationMilli = 1000;
  // Every other German formation is put in an army too, so the plan only looks at this one.
  const rest = Object.keys(state.units).sort().filter((id) => state.units[id]!.owner === 'DEU' && !army.units.includes(id));
  if (rest.length > 0) expect(session.issue({ type: 'army.create', country: 'DEU', units: rest.slice(0, ops.maxUnitsPerArmy) })).toEqual({ ok: true });
  return { state, session, army };
};

const executes = (commands: Command[], army: string) => commands.some((c) => c.type === 'army.execute' && c.army === army && c.on);

describe('the computer opponent attacks', () => {
  it('only once planning is two-thirds full', () => {
    const { state, army } = offensiveReady();
    const max = planningMaxMilli(ops, army);
    army.planningMilli = Math.floor((max * 2) / 3) - 20;
    expect(executes(planOperations(state, land, 'DEU', undefined, strategy), army.id)).toBe(false);
    army.planningMilli = max;
    expect(executes(planOperations(state, land, 'DEU', undefined, strategy), army.id)).toBe(true);
  });

  it('only defends when below a tenth of its recruitable men, and halts an attack under way', () => {
    const { state, army } = offensiveReady();
    army.planningMilli = planningMaxMilli(ops, army);
    const germany = state.countries.DEU!;
    germany.recruitable = 1_000_000;
    germany.manpower = 99_000;
    expect(shortOfMen(state, 'DEU', strategy)).toBe(true);
    expect(executes(planOperations(state, land, 'DEU', undefined, strategy), army.id)).toBe(false);
    army.executing = true;
    expect(planOperations(state, land, 'DEU', undefined, strategy)).toContainEqual({ type: 'army.execute', country: 'DEU', army: army.id, on: false });
    germany.manpower = 100_000;
    expect(shortOfMen(state, 'DEU', strategy)).toBe(false);
  });

  it('leaves a target alone for 30 days after an attack on it breaks down, and aims elsewhere meanwhile', () => {
    const { state, session, army } = offensiveReady();
    army.executing = true;
    for (const id of army.units) state.units[id]!.organisationMilli = 200;
    const halt = planOperations(state, land, 'DEU', undefined, strategy);
    expect(halt).toContainEqual({ type: 'army.execute', country: 'DEU', army: army.id, on: false });
    const wait = halt.find((c) => c.type === 'ai.cooldown');
    expect(wait).toEqual({ type: 'ai.cooldown', country: 'DEU', target: land.state[warsaw], days: 30 });
    for (const c of halt) expect(session.issue(c)).toEqual({ ok: true });
    expect(coolingDown(state, 'DEU', land.state[warsaw]!)).toBe(true);
    // Resting, the army takes a new arrow at somewhere else in Poland.
    for (const id of army.units) state.units[id]!.organisationMilli = 1000;
    const next = planOperations(state, land, 'DEU', undefined, strategy).find((c) => c.type === 'army.arrow');
    expect(next).toBeDefined();
    const target = (next as { target: number }).target;
    expect(land.state[target]).not.toBe(land.state[warsaw]);
    expect(state.states[land.state[target]!]!.owner).toBe('POL');
    // A month later Warsaw may be tried again.
    session.advance(24 * 31);
    expect(coolingDown(state, 'DEU', land.state[warsaw]!)).toBe(false);
  });

  it('gives the same orders with the round worked out once as without', () => {
    const { state, army } = offensiveReady();
    army.planningMilli = planningMaxMilli(ops, army);
    const round = aiRound(state, land);
    expect(planOperations(state, land, 'DEU', round, strategy)).toEqual(planOperations(state, land, 'DEU', undefined, strategy));
  });
});

describe('the computer remembers what to wait on', () => {
  it('checks waits and keeps no more than the cap', () => {
    const state: GameState = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [] });
    const session = new GameSession(state, rules, land);
    expect(session.issue({ type: 'ai.cooldown', country: 'DEU', target: 'nowhere', days: 30 }).ok).toBe(false);
    expect(session.issue({ type: 'ai.cooldown', country: 'DEU', target: scenario.states[0].id, days: 0 }).ok).toBe(false);
    for (const s of scenario.states.slice(0, MAX_COOLDOWNS + 10)) expect(session.issue({ type: 'ai.cooldown', country: 'DEU', target: s.id, days: 30 })).toEqual({ ok: true });
    expect(Object.keys(state.strategy!.DEU!.cooldowns!).length).toBe(MAX_COOLDOWNS);
    // A monthly plan keeps them.
    session.issue({ type: 'ai.plan', country: 'DEU', posture: 'war', rival: 'POL' });
    expect(Object.keys(state.strategy!.DEU!.cooldowns!).length).toBe(MAX_COOLDOWNS);
    // Once over, they are forgotten at the next wait.
    session.advance(24 * 40);
    session.issue({ type: 'ai.cooldown', country: 'DEU', target: scenario.states[0].id, days: 5 });
    expect(Object.keys(state.strategy!.DEU!.cooldowns!)).toEqual([scenario.states[0].id]);
  });
});

describe('the computer at sea', () => {
  it('keeps a fleet of fewer than three warships in port', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [], navalBases: scenario.navalBases, ports: scenario.ports });
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'FRA' });
    const base = Object.keys(state.navalBases).map(Number).sort((a, b) => a - b).find((b) => state.states[land.state[b]!]!.owner === 'GBR' && land.seaOf[b] !== 0)!;
    state.fleets['F-small'] = newFleet('F-small', 'GBR', base, { destroyer: 2 });
    expect(planFleetOrders(state, land, 'GBR', strategy).some((c) => c.type === 'fleet.sail' && c.fleet === 'F-small')).toBe(false);
    state.fleets['F-small'] = newFleet('F-small', 'GBR', base, { destroyer: 3 });
    expect(planFleetOrders(state, land, 'GBR', strategy).some((c) => c.type === 'fleet.sail' && c.fleet === 'F-small')).toBe(true);
  });
});

describe('the computer guards its capital', () => {
  it('sends a formation to stand in the capital first, at peace or war', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units, navalBases: scenario.navalBases, ports: scenario.ports });
    for (const id of Object.keys(state.units)) if (state.units[id]!.owner === 'DEU' && state.units[id]!.province === berlin) delete state.units[id];
    const orders = planGuardOrders(state, land, 'DEU');
    const move = orders.find((c) => c.type === 'unit.move') as { path: number[] } | undefined;
    expect(move).toBeDefined();
    expect(move!.path[move!.path.length - 1]).toBe(berlin);
  });
});

describe('the computer clears raiders behind its lines', () => {
  const setupRaid = () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'diplomacy.declareWar', country: 'LUX', target: 'DEU' });
    const german = Object.values(state.units).find((u) => u.owner === 'DEU')!;
    const hops = new Map<number, number>([[berlin, 0]]);
    let ring = [berlin];
    for (let h = 1; h <= 6; h++) { const next: number[] = []; for (const at of ring) for (const n of land.neighbours[at]!) if (!hops.has(n)) { hops.set(n, h); next.push(n); } ring = next; }
    const raid = (province: number, count: number) => {
      for (let i = 0; i < count; i++) state.units[`RAID${i}`] = { ...german, id: `RAID${i}`, owner: 'LUX', province, path: [] };
      state.control[province] = 'LUX';
    };
    return { state, hops, raid };
  };

  it('sends the nearest idle formations at a stray enemy division deep in its land, but leaves a big invasion to its armies', () => {
    const { state, hops, raid } = setupRaid();
    const far = [...hops.keys()].sort((a, b) => a - b).find((p) => hops.get(p)! >= 5 && state.states[land.state[p]!]!.owner === 'DEU' && land.neighbours[p]!.every((n) => state.states[land.state[n]!]?.owner === 'DEU'))!;
    raid(far, 1);
    const orders = planRearOrders(state, land, 'DEU');
    expect(orders.length).toBe(2);
    for (const o of orders) expect(o).toMatchObject({ type: 'unit.move', country: 'DEU' });
    for (const o of orders) expect((o as { path: number[] }).path.at(-1)).toBe(far);
    // Four raiders together are an invasion: that is for the armies.
    raid(far, 4);
    expect(planRearOrders(state, land, 'DEU')).toEqual([]);
  });

  it('blocks the way to the capital when an enemy of any size comes near it', () => {
    const { state, hops, raid } = setupRaid();
    const near = [...hops.keys()].sort((a, b) => a - b).find((p) => hops.get(p) === 2 && state.states[land.state[p]!]!.owner === 'DEU')!;
    raid(near, 4);
    const orders = planRearOrders(state, land, 'DEU');
    expect(orders.length).toBeGreaterThan(0);
    for (const o of orders) {
      const to = (o as { path: number[] }).path.at(-1)!;
      // Never into the enemy: to German ground next to it, or the capital.
      expect(to).not.toBe(near);
      expect(to === berlin || land.neighbours[to]!.includes(near)).toBe(true);
    }
  });
});

describe('the computer musters where it can fight', () => {
  it('trains Japan\'s new formations on the mainland once China is its rival, and Germany\'s at Berlin', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [] });
    const session = new GameSession(state, rules, land);
    expect(musterPoint(state, land, 'JPN')).toBe(state.countries.JPN!.capital);
    session.issue({ type: 'ai.plan', country: 'JPN', posture: 'prepare', rival: 'CHN' });
    const point = musterPoint(state, land, 'JPN');
    expect(state.states[land.state[point]!]!.owner).toBe('JPN');
    expect(land.state[point]!.startsWith('JPN')).toBe(false);
    session.issue({ type: 'ai.plan', country: 'DEU', posture: 'prepare', rival: 'POL' });
    expect(musterPoint(state, land, 'DEU')).toBe(berlin);
  });
});

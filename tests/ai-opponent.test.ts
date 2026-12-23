import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MAX_COOLDOWNS,
  aiRound,
  onRearDuty,
  buildLandData,
  coolingDown,
  createInitialState,
  findPath,
  newFleet,
  planFleetOrders,
  planEconomyOrders,
  planLandingOrders,
  arsenalTotals,
  formationRule,
  productionTargets,
  musterPoint,
  musterWithRoom,
  supplyCapacityMilli,
  planGuardOrders,
  planRearOrders,
  planOperations,
  planningMaxMilli,
  runOperations,
  shortOfMen,
  strategyOf,
  withLeadersHold,
  heldBack,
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
  it('only once planning is two-thirds full, unless it far outmatches what faces it', () => {
    const { state, army } = offensiveReady();
    const max = planningMaxMilli(ops, army);
    army.planningMilli = Math.floor((max * 2) / 3) - 20;
    // Nobody stands in its way: it rushes without waiting for its plan.
    expect(executes(planOperations(state, land, 'DEU', undefined, strategy), army.id)).toBe(true);
    // Without the rush, it waits for the plan.
    const careful: Strategy = { ...strategy, habits: { ...strategy.habits!, rushOddsMilli: 0 } };
    expect(executes(planOperations(state, land, 'DEU', undefined, careful), army.id)).toBe(false);
    army.planningMilli = max;
    expect(executes(planOperations(state, land, 'DEU', undefined, careful), army.id)).toBe(true);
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

  it('draws a fallback line one province behind its front, and keeps it while the front holds', () => {
    const { state, session, army } = offensiveReady();
    const order = planOperations(state, land, 'DEU', undefined, strategy).find((c) => c.type === 'army.fallback' && c.army === army.id);
    expect(order).toBeDefined();
    const line = (order as { provinces: number[] }).provinces;
    expect(line.length).toBeGreaterThan(0);
    for (const p of line) {
      expect(state.control[p] ?? state.states[land.state[p]!]!.owner).toBe('DEU');
      for (const n of land.neighbours[p]!) expect(state.control[n] ?? state.states[land.state[n]!]?.owner).toBe('DEU');
    }
    expect(session.issue(order!)).toEqual({ ok: true });
    expect(planOperations(state, land, 'DEU', undefined, strategy).some((c) => c.type === 'army.fallback')).toBe(false);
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

describe('an offensive spreads out', () => {
  it('sends no more formations at one province than fight there at full strength', () => {
    const { state, army } = offensiveReady();
    // Every formation of the army crowds into one border province facing a single Polish one.
    const border = Object.keys(land.state).map(Number).sort((a, b) => a - b).find((p) => state.states[land.state[p]!]?.owner === 'DEU' && land.neighbours[p]!.filter((n) => state.states[land.state[n]!]?.owner === 'POL').length === 1)!;
    for (const id of army.units) Object.assign(state.units[id]!, { province: border, path: [], progressMilli: 0, organisationMilli: 1000 });
    state.marching = state.marching.filter((id) => !army.units.includes(id));
    army.executing = true;
    runOperations(state, land);
    const at = new Map<number, number>();
    for (const id of army.units) {
      const goal = state.units[id]!.path.at(-1);
      if (goal !== undefined && state.states[land.state[goal]!]?.owner === 'POL') at.set(goal, (at.get(goal) ?? 0) + 1);
    }
    expect(at.size).toBeGreaterThan(0);
    for (const n of at.values()) expect(n).toBeLessThanOrEqual(land.rules.combat.stacking!.freeFormations);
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

describe('the computer keeps a beaten fleet in being', () => {
  it('stays in port while a stronger enemy holds its home waters, and runs for port when outgunned at sea', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [], navalBases: scenario.navalBases, ports: scenario.ports });
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'FRA' });
    const base = Object.keys(state.navalBases).map(Number).sort((a, b) => a - b).find((b) => state.states[land.state[b]!]!.owner === 'GBR' && land.seaOf[b] !== 0)!;
    const home = land.seaOf[base]!;
    const habits = { ...strategy, habits: { ...strategy.habits!, fleetRunOddsMilli: 1200 } };
    state.fleets['F-home'] = newFleet('F-home', 'GBR', base, { destroyer: 10 });
    const sails = () => planFleetOrders(state, land, 'GBR', habits).some((c) => c.type === 'fleet.sail' && c.fleet === 'F-home');
    expect(sails()).toBe(true);
    // A French fleet twice as strong lies off the base: the British stay in.
    const other = Object.keys(state.navalBases).map(Number).sort((a, b) => a - b).find((b) => state.states[land.state[b]!]!.owner === 'FRA' && land.seaOf[b] !== 0)!;
    state.fleets['F-foe'] = { ...newFleet('F-foe', 'FRA', other, { destroyer: 20 }), sea: home };
    expect(sails()).toBe(false);
    // Caught at sea by it, they make for port.
    state.fleets['F-home']!.sea = home;
    expect(planFleetOrders(state, land, 'GBR', habits).some((c) => c.type === 'fleet.rebase' && c.fleet === 'F-home')).toBe(true);
    // A side that is breaking off takes only part of the enemy's fire.
    expect(land.navy!.battle.breakOffMilli).toBeLessThan(1000);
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

describe('the computer keeps blockers out of its armies', () => {
  it('takes formations sent to block the way to the capital out of their army, and leaves them out while the enemy is near', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'diplomacy.declareWar', country: 'LUX', target: 'DEU' });
    // Every German formation goes into an army first.
    for (const c of planOperations(state, land, 'DEU')) session.issue(c);
    const inArmy = () => new Set(Object.values(state.armies).filter((a) => a.owner === 'DEU').flatMap((a) => a.units));
    expect(inArmy().size).toBeGreaterThan(0);
    const german = Object.values(state.units).find((u) => u.owner === 'DEU')!;
    const near = land.neighbours[berlin]!.find((p) => state.states[land.state[p]!]!.owner === 'DEU' && land.neighbours[p]!.some((n) => n !== berlin && state.states[land.state[n]!]!.owner === 'DEU' && !land.neighbours[berlin]!.includes(n)))!;
    const raidAt = land.neighbours[near]!.find((n) => n !== berlin && state.states[land.state[n]!]!.owner === 'DEU' && !land.neighbours[berlin]!.includes(n))!;
    for (let i = 0; i < 3; i++) state.units[`RAID${i}`] = { ...german, id: `RAID${i}`, owner: 'LUX', province: raidAt, path: [] };
    state.control[raidAt] = 'LUX';
    const orders = planRearOrders(state, land, 'DEU');
    const sent = orders.filter((o) => o.type === 'unit.move').map((o) => (o as { unit: string }).unit);
    const released = orders.filter((o) => o.type === 'army.release').flatMap((o) => (o as { units: string[] }).units);
    expect(released.length).toBeGreaterThan(0);
    for (const id of released) expect(inArmy().has(id)).toBe(true);
    for (const o of orders) session.issue(o);
    for (const id of [...sent, ...released]) expect(inArmy().has(id)).toBe(false);
    // The next day's army plan does not take them back while the enemy stands there.
    const next = planOperations(state, land, 'DEU', aiRound(state, land));
    const taken = next.filter((c) => c.type === 'army.assign' || c.type === 'army.create').flatMap((c) => (c as { units: string[] }).units);
    for (const id of [...sent, ...released]) expect(taken).not.toContain(id);
  });
});

describe('the computer redraws a stale sector', () => {
  it('gives an army facing one enemy a fresh front when its old sector no longer belongs to the border, keeping the plan', () => {
    const { state, army } = offensiveReady();
    army.sector = ['NLD-001'];
    army.planningMilli = 200;
    const commands = planOperations(state, land, 'DEU', undefined, strategy);
    expect(commands.some((c) => c.type === 'army.front' && c.army === army.id)).toBe(true);
  });
});

describe('the computer keeps its fronts steady', () => {
  it('does not redraw a sector for a border state that a neighbouring army already holds', () => {
    const { state, session } = offensiveReady();
    for (let round = 0; round < 2; round++) for (const c of planOperations(state, land, 'DEU', undefined, strategy)) if (c.type === 'army.front') session.issue(c);
    const [a, b] = Object.values(state.armies).filter((x) => x.owner === 'DEU').sort((x, y) => (x.id < y.id ? -1 : 1));
    expect([a!.plan, b!.plan, a!.enemy, b!.enemy]).toEqual(['front', 'front', 'POL', 'POL']);
    // The cut between the two armies has moved by a state, as it does when a province changes hands.
    // Drawn afresh, the first army would take Silesia's two states; the second holds one of them.
    a!.sector = ['DEU-010']; b!.sector = ['DEU-009', 'DEU-006', 'DEU-011'];
    expect(planOperations(state, land, 'DEU', undefined, strategy).filter((c) => c.type === 'army.front')).toEqual([]);
    // A state that neither holds is still drawn in, by one of the two; the other keeps its front.
    b!.sector = ['DEU-006', 'DEU-011'];
    const drawn = planOperations(state, land, 'DEU', undefined, strategy).filter((c) => c.type === 'army.front') as { sector: string[] }[];
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.sector).toContain('DEU-009');
  });
});

describe('the computer\'s main effort', () => {
  it('gives the sector where the enemy line is thinnest to the army with the armour', () => {
    const { state } = offensiveReady();
    const [a, b] = Object.values(state.armies).filter((x) => x.owner === 'DEU').sort((x, y) => (x.id < y.id ? -1 : 1));
    // The second army has the armour.
    for (const id of a!.units) if (state.units[id]!.formation === 'armour') state.units[id]!.formation = 'infantry';
    for (const id of b!.units.slice(0, 4)) state.units[id]!.formation = 'armour';
    const draw = () => {
      a!.plan = 'none'; b!.plan = 'none';
      const fronts = planOperations(state, land, 'DEU', undefined, strategy).filter((c) => c.type === 'army.front') as { army: string; sector: string[] }[];
      return { a: fronts.find((c) => c.army === a!.id)?.sector ?? [], b: fronts.find((c) => c.army === b!.id)?.sector ?? [] };
    };
    const first = draw();
    expect(first.a.length * first.b.length).toBeGreaterThan(0);
    // Poland masses everything opposite the armour army's stretch.
    const facing = new Set<number>();
    for (const st of first.b) for (const p of land.provincesOfState[st] ?? []) for (const n of land.neighbours[p]!) if (state.states[land.state[n]!]!.owner === 'POL') facing.add(n);
    const template = state.units[a!.units[0]!]!;
    [...facing].sort((x, y) => x - y).forEach((p, i) => {
      for (let k = 0; k < 6; k++) state.units[`POLX${i}-${k}`] = { ...template, id: `POLX${i}-${k}`, owner: 'POL', province: p, path: [] };
    });
    // Drawn afresh, the armour army takes the thinly held stretch, the other army the crowded one.
    const second = draw();
    expect(second.b).toEqual(first.a);
    expect(second.a).toEqual(first.b);
  });
});

describe('the computer releases surplus blockers', () => {
  it('keeps only as many formations at a block as it asks for and frees the rest for the armies', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });
    new GameSession(state, rules, land).issue({ type: 'diplomacy.declareWar', country: 'LUX', target: 'DEU' });
    const german = Object.values(state.units).find((u) => u.owner === 'DEU')!;
    const near = land.neighbours[berlin]!.find((p) => state.states[land.state[p]!]!.owner === 'DEU' && land.neighbours[p]!.some((n) => n !== berlin && state.states[land.state[n]!]!.owner === 'DEU' && !land.neighbours[berlin]!.includes(n)))!;
    const raidAt = land.neighbours[near]!.find((n) => n !== berlin && state.states[land.state[n]!]!.owner === 'DEU' && !land.neighbours[berlin]!.includes(n))!;
    state.units['RAID0'] = { ...german, id: 'RAID0', owner: 'LUX', province: raidAt, path: [] };
    state.control[raidAt] = 'LUX';
    // Eight idle formations all stand in Berlin; the block asks for one.
    const ids = Object.keys(state.units).filter((id) => state.units[id]!.owner === 'DEU').sort().slice(0, 8);
    for (const id of ids) { state.units[id]!.province = berlin; state.units[id]!.path = []; }
    const round = aiRound(state, land);
    const kept = ids.filter((id) => onRearDuty(state, land, state.units[id]!, round));
    expect(kept.length).toBeLessThanOrEqual(2);
    expect(kept.length).toBeLessThan(ids.length);
  });
});

describe('the computer\'s industry', () => {
  it('moves Arsenals to the equipment its divisions lack when the strategy\'s share gives it too few', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });
    const japan = state.countries.JPN!;
    const total = arsenalTotals(state).JPN!;
    const plan = { strategy: strategyOf(STRATEGIES, 'JPN'), posture: 'war' as const };
    const allowed = (id: string) => !!rules.equipment[id] && !rules.equipment[id]!.requires;
    const targets = productionTargets(plan.strategy, plan.posture, total, allowed);
    japan.production = Object.keys(targets).sort().filter((k) => targets[k]! > 0).map((equipment) => ({ ...japan.production[0]!, equipment, arsenals: targets[equipment]! }));
    const needs = formationRule(state, land, 'infantry')!.equipment;
    japan.stockpile = { ...japan.stockpile, infantry_kit: 20 * needs.infantry_kit!, artillery: 20 * needs.artillery!, support_kit: 0 };
    // Its lines match the share, and yet it would never train a division: support equipment is the bottleneck.
    const orders = planEconomyOrders(state, 'JPN', undefined, rules, needs, plan);
    const support = japan.production.findIndex((l) => l.equipment === 'support_kit');
    const raised = orders.some((o) => (o.type === 'production.setArsenals' && o.index === support && o.arsenals > japan.production[support]!.arsenals) || (o.type === 'production.addLine' && o.equipment === 'support_kit'));
    expect(raised).toBe(true);
    // With the stores in balance, it keeps the strategy's share.
    japan.stockpile = { ...japan.stockpile, infantry_kit: 2 * needs.infantry_kit!, artillery: 2 * needs.artillery!, support_kit: 2 * needs.support_kit! };
    expect(planEconomyOrders(state, 'JPN', undefined, rules, needs, plan)).toEqual([]);
  });
});

describe('the computer lands from the sea', () => {
  it('lands on empty enemy coast beside ports the enemy guards', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units, ports: scenario.ports, fleets: scenario.fleets, navalBases: scenario.navalBases });
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'diplomacy.declareWar', country: 'JPN', target: 'CHN' });
    // A Japanese division waits in a home port with no way to China overland.
    const home = state.ports.find((p) => land.state[p] === 'JPN-001')!;
    const waiting = Object.values(state.units).find((u) => u.owner === 'JPN' && land.state[u.province] === 'JPN-001')!;
    waiting.province = home;
    // China stands a formation in every port it has.
    const chinese = Object.values(state.units).find((u) => u.owner === 'CHN')!;
    for (const p of state.ports) if (state.states[land.state[p]!]?.owner === 'CHN') state.units[`G${p}`] = { ...chinese, id: `G${p}`, province: p, path: [] };
    const orders = planLandingOrders(state, land, 'JPN', undefined, strategy);
    const landings = orders.filter((o) => o.type === 'unit.land') as Array<{ target: number }>;
    expect(landings.length).toBeGreaterThan(0);
    for (const l of landings) {
      expect(state.ports.includes(l.target)).toBe(false);
      expect(state.states[land.state[l.target]!]!.owner).toBe('CHN');
      expect(land.seaOf[l.target]).not.toBe(0);
    }
  });
});

describe('the computer musters where it can fight', () => {
  it('trains Japan\'s new formations on the mainland once China is its rival, and Germany\'s at Berlin', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [] });
    if (state.countries.XMC) state.countries.XMC.overlord = 'JPN';
    const session = new GameSession(state, rules, land);
    expect(musterPoint(state, land, 'JPN')).toBe(state.countries.JPN!.capital);
    session.issue({ type: 'ai.plan', country: 'JPN', posture: 'prepare', rival: 'CHN' });
    const point = musterPoint(state, land, 'JPN');
    // On the mainland, on Japan's own ground or Manchukuo's.
    const owner = state.states[land.state[point]!]!.owner;
    expect(['JPN', 'XMC']).toContain(owner);
    expect(land.state[point]!.startsWith('JPN')).toBe(false);
    session.issue({ type: 'ai.plan', country: 'DEU', posture: 'prepare', rival: 'POL' });
    expect(musterPoint(state, land, 'DEU')).toBe(berlin);
  });

  it('in the next state with room once the muster state holds all it can feed', () => {
    const empty = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [] });
    const capital = empty.countries.USA!.capital;
    const home = land.state[capital]!;
    expect(musterWithRoom(empty, land, 'USA', capital, 1)).toBe(capital);
    const fed = Math.floor(supplyCapacityMilli(empty, land, 'USA', home) / 1000);
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: Array.from({ length: fed }, () => ({ owner: 'USA', formation: 'infantry', province: capital })) });
    const next = musterWithRoom(state, land, 'USA', capital, 1);
    expect(land.state[next]).not.toBe(home);
    expect(state.states[land.state[next]!]!.owner).toBe('USA');
  });
});

describe('the computer fights beside allies', () => {
  /** Germany and Manchukuo (Japan's puppet, which borders China) at war with China, Manchukuo letting German armies through; Germany's plans played for three rounds. */
  const fronts = (strat: Strategy) => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'diplomacy.declareWar', country: 'XMC', target: 'CHN' });
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'CHN' });
    state.diplomacy.accessGrants = ['DEU>XMC'];
    state.diplomacy.access = { 'DEU>XMC': 1 };
    for (let round = 0; round < 3; round++) for (const c of planOperations(state, land, 'DEU', undefined, strat)) session.issue(c);
    return Object.values(state.armies).filter((a) => a.owner === 'DEU').map((a) => a.enemy);
  };

  it('only against its own rivals: Germany sends no army to Japan\'s war in China', () => {
    expect(fronts(strategyOf(STRATEGIES, 'DEU'))).not.toContain('CHN');
    // A country with no rivals of its own (a dominion) follows its allies anywhere.
    expect(fronts(strategy)).toContain('CHN');
  });
});

describe('the computer takes back its own ground', () => {
  it('where the enemy landed, before it strikes on into the enemy\'s ground', () => {
    const { state, army } = offensiveReady();
    army.planningMilli = planningMaxMilli(ops, army);
    // Poland lands on a German province inside Germany: the army's arrow turns from Warsaw to it.
    const deu = (p: number) => state.states[land.state[p]!]?.owner === 'DEU';
    const german = Object.keys(land.provincesOfState).filter((s) => state.states[s]?.owner === 'DEU').sort().flatMap((s) => land.provincesOfState[s]!);
    const inside = german.filter((p) => p !== berlin && land.neighbours[p]!.every(deu));
    const lost = inside[0]!;
    // Ground Poland took over the border is not a landing: the front moves on over it.
    const border = german.find((p) => land.neighbours[p]!.some((n) => state.states[land.state[n]!]?.owner === 'POL'))!;
    state.control[border] = 'POL';
    expect(planOperations(state, land, 'DEU', undefined, strategy).find((c) => c.type === 'army.arrow' && c.army === army.id)).toBeUndefined();
    state.control[lost] = 'POL';
    const arrow = planOperations(state, land, 'DEU', undefined, strategy).find((c) => c.type === 'army.arrow' && c.army === army.id);
    expect(arrow).toMatchObject({ target: lost });
    // Taken back, it goes on to Warsaw.
    delete state.control[lost];
    delete state.control[border];
    army.target = lost;
    expect(planOperations(state, land, 'DEU', undefined, strategy).find((c) => c.type === 'army.arrow' && c.army === army.id)).toMatchObject({ target: warsaw });
  });
});

describe('the computer waits as history did', () => {
  it('takes no offensive into an enemy its strategy holds back from until a day, except in Free play', () => {
    const { state, army } = offensiveReady();
    army.planningMilli = planningMaxMilli(ops, army);
    const waits: Strategy = { ...strategy, holdUntil: { POL: '1950-01-01' } };
    expect(executes(planOperations(state, land, 'DEU', undefined, waits), army.id)).toBe(false);
    expect(executes(planOperations(state, land, 'DEU', undefined, { ...strategy, holdUntil: { POL: '1936-01-02' } }), army.id)).toBe(true);
    state.options = { ...state.options, computer: 'free' };
    expect(executes(planOperations(state, land, 'DEU', undefined, waits), army.id)).toBe(true);
  });
});

describe('allies wait with their leader', () => {
  it('a faction member or subject takes on its leader\'s waiting years under its own', () => {
    const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [] });
    state.diplomacy.factions['1'] = { id: '1', name: 'Allies', leader: 'GBR', members: ['GBR', 'IND'] };
    const india = withLeadersHold(state, STRATEGIES, 'IND', strategyOf(STRATEGIES, 'IND'));
    expect(india.holdUntil?.DEU).toBe(strategyOf(STRATEGIES, 'GBR').holdUntil!.DEU);
    expect(heldBack(state, india, 'DEU')).toBe(true);
    // Its own date wins over the leader's.
    expect(withLeadersHold(state, STRATEGIES, 'IND', { ...strategy, holdUntil: { DEU: '1936-01-01' } }).holdUntil!.DEU).toBe('1936-01-01');
  });
});

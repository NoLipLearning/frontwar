import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  contactsOf,
  createInitialState,
  findPath,
  currentBattles,
  holders,
  loadGame,
  portGuards,
  saveGame,
  supplyCapacityMilli,
  operationPicture,
  targetHopsOf,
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
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
land.commanders = { DEU: [{ name: 'Test General', skill: 3 }] };
const ops = land.rules.operations!;
const start = () => createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units: scenario.units });
const berlin = scenario.countries.find((c: { id: string }) => c.id === 'DEU').capital as number;
/** German formations that can reach Berlin over German ground (so not in East Prussia). */
const german = (state: GameState) =>
  Object.keys(state.units).sort().filter((id) => {
    const u = state.units[id]!;
    return u.owner === 'DEU' && findPath(state, land, 'DEU', u.formation, u.province, berlin, true) !== null;
  });
const warsaw = scenario.countries.find((c: { id: string }) => c.id === 'POL').capital as number;

/** German provinces that touch Polish ground. */
const polishBorder = (state: GameState) => new Set(contactsOf(land, holders(state, land), 'DEU').filter((c) => c.enemy === 'POL').map((c) => c.own));
/** The same, leaving out East Prussia, which cannot be reached overland. */
const reachableBorder = (state: GameState) => [...polishBorder(state)].filter((p) => findPath(state, land, 'DEU', 'infantry', p, berlin, true) !== null);

const withArmy = (units = 12) => {
  const session = new GameSession(start(), rules, land);
  const r = session.issue({ type: 'army.create', country: 'DEU', units: german(session.state).slice(0, units) });
  expect(r).toEqual({ ok: true });
  const army = Object.values(session.state.armies)[0]!;
  return { session, army };
};

describe('armies and generals', () => {
  it('raises an army under the next general on record, then unnamed officers', () => {
    const { session, army } = withArmy();
    expect(army.general).toEqual({ name: 'Test General', skill: 3 });
    expect(army.number).toBe(1);
    expect(army.units).toHaveLength(12);
    const rest = german(session.state).slice(12, 14);
    session.issue({ type: 'army.create', country: 'DEU', units: rest });
    const second = session.state.armies['A0000002']!;
    expect(second.general.name).toBe('');
    expect(second.number).toBe(2);
  });

  it('moves a formation from one army to another and refuses an army too big', () => {
    const { session, army } = withArmy();
    const ids = german(session.state);
    session.issue({ type: 'army.create', country: 'DEU', units: [ids[20]!] });
    expect(session.issue({ type: 'army.assign', country: 'DEU', army: 'A0000002', units: [ids[0]!] })).toEqual({ ok: true });
    expect(session.state.armies[army.id]!.units).not.toContain(ids[0]);
    expect(session.issue({ type: 'army.create', country: 'DEU', units: ids.slice(0, ops.maxUnitsPerArmy + 1) }).ok).toBe(false);
    expect(session.issue({ type: 'army.create', country: 'POL', units: [ids[0]!] }).ok).toBe(false);
  });
});

describe('fronts', () => {
  it('spreads the army along the border it is given, even in peacetime', () => {
    const { session, army } = withArmy();
    session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'POL', sector: [] });
    session.advance(24 * 40);
    const border = polishBorder(session.state);
    const places = army.units.map((u) => session.state.units[u]!.province);
    expect(places.every((p) => border.has(p))).toBe(true);
    // Spread out along it, not piled in one place.
    expect(new Set(places).size).toBeGreaterThanOrEqual(4);
  });

  it('builds planning while the army holds, up to the general\'s maximum', () => {
    const { session, army } = withArmy();
    session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'POL', sector: [] });
    session.advance(24 * 60);
    expect(session.state.armies[army.id]!.planningMilli).toBe(ops.planningMaxMilli + 2 * ops.planningMaxPerSkillMilli);
  });

  it('holds a defensive line where it is painted', () => {
    const { session, army } = withArmy(4);
    const line = reachableBorder(session.state).slice(0, 3);
    expect(session.issue({ type: 'army.line', country: 'DEU', army: army.id, provinces: line })).toEqual({ ok: true });
    session.advance(24 * 40);
    const places = army.units.map((u) => session.state.units[u]!.province);
    expect(places.every((p) => line.includes(p))).toBe(true);
    expect(new Set(places).size).toBe(3);
    // A line can only be drawn on your own ground.
    expect(session.issue({ type: 'army.line', country: 'DEU', army: army.id, provinces: [warsaw] }).ok).toBe(false);
  });

  it('keeps the formations a state of the line cannot feed in reserve where they are fed', () => {
    const { session, army } = withArmy(ops.maxUnitsPerArmy);
    const line = reachableBorder(session.state).slice(0, 1);
    const lineState = land.state[line[0]!]!;
    // Poor roads: the state feeds only a handful of formations.
    session.state.states[lineState]!.infrastructure = 1;
    const feeds = Math.floor(supplyCapacityMilli(session.state, land, 'DEU', lineState) / 1000);
    expect(army.units.length).toBeGreaterThan(feeds + 2);
    session.issue({ type: 'army.line', country: 'DEU', army: army.id, provinces: line });
    session.advance(24 * 40);
    const units = army.units.map((u) => session.state.units[u]!);
    // The line is held...
    expect(units.some((u) => u.province === line[0])).toBe(true);
    // ...but no more German formations stand in its state than it can feed (or one on the line).
    const there = Object.values(session.state.units).filter((u) => u.owner === 'DEU' && land.state[u.province] === lineState).length;
    expect(there).toBeLessThanOrEqual(Math.max(1, feeds));
    // The rest wait on German ground, not across a border.
    expect(units.every((u) => session.state.states[land.state[u.province]!]!.owner === 'DEU')).toBe(true);
  });
});

describe('offensives', () => {
  const run = (execute: boolean) => {
    const { session, army } = withArmy(ops.maxUnitsPerArmy);
    session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'POL', sector: [] });
    session.advance(24 * 20);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    expect(session.issue({ type: 'army.arrow', country: 'DEU', army: army.id, target: warsaw, style: 'broad' })).toEqual({ ok: true });
    session.issue({ type: 'army.aggression', country: 'DEU', army: army.id, aggression: 'bold' });
    if (execute) expect(session.issue({ type: 'army.execute', country: 'DEU', army: army.id, on: true })).toEqual({ ok: true });
    session.advance(24 * 40);
    return session.state;
  };

  it('attacks on its own towards the target once executed, and not before', () => {
    const held = (state: GameState) => Object.values(state.control).filter((c) => c === 'DEU').length + scenario.states.filter((s: { owner: string; id: string }) => s.owner === 'POL' && state.states[s.id]!.owner === 'DEU').length;
    expect(held(run(false))).toBe(0);
    expect(held(run(true))).toBeGreaterThan(0);
  });

  it('gives the plan\'s bonus in battle and shows it', () => {
    const { session, army } = withArmy(ops.maxUnitsPerArmy);
    session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'POL', sector: [] });
    session.advance(24 * 45);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    session.issue({ type: 'army.arrow', country: 'DEU', army: army.id, target: warsaw, style: 'spearhead' });
    session.issue({ type: 'army.aggression', country: 'DEU', army: army.id, aggression: 'bold' });
    session.issue({ type: 'army.execute', country: 'DEU', army: army.id, on: true });
    let found = 0;
    for (let h = 0; h < 24 * 10 && found === 0; h++) {
      session.advance(1);
      for (const b of currentBattles(session.state, land)) for (const line of b.attackers.lines) if (army.units.includes(line.unit)) found = line.planMilli;
    }
    expect(found).toBeGreaterThan(2 * ops.skillAttackMilli);
  });

  it('puts its spearhead where the enemy is weakest on the way, not into a fortified crowd', () => {
    const { session, army } = withArmy(ops.maxUnitsPerArmy);
    session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'POL', sector: [] });
    session.advance(24 * 20);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    session.issue({ type: 'army.arrow', country: 'DEU', army: army.id, target: warsaw, style: 'spearhead' });
    const state = session.state;
    const picture = () => {
      const held = holders(state, land);
      return operationPicture(state, land, state.armies[army.id]!, held, contactsOf(land, held, 'DEU'), targetHopsOf(land, warsaw, ops.targetSearchDepth));
    };
    const before = picture();
    expect(before.spearhead.length).toBeGreaterThan(0);
    // The ways nearest Warsaw: fill them with Polish formations behind forts.
    const hops = targetHopsOf(land, warsaw, ops.targetSearchDepth);
    const nearest = Math.min(...before.contacts.map((c) => hops[c.foe]!));
    const blocked = new Set(before.contacts.filter((c) => hops[c.foe] === nearest).map((c) => c.foe));
    const polish = Object.values(state.units).filter((u) => u.owner === 'POL').sort((a, b) => (a.id < b.id ? -1 : 1));
    [...blocked].sort((a, b) => a - b).forEach((foe, i) => {
      state.states[land.state[foe]!]!.forts = 4;
      for (const u of polish.filter((_, k) => k % blocked.size === i)) u.province = foe;
    });
    const after = picture();
    // It now goes in a province further round, where no fortified crowd stands in the way.
    expect(after.spearhead).not.toEqual(before.spearhead);
    for (const p of after.spearhead) expect(after.contacts.some((c) => c.own === p && !blocked.has(c.foe))).toBe(true);
  });

  it('gathers a broad front at a point of its own, each army of the country at a different one', () => {
    const { session, army } = withArmy(ops.maxUnitsPerArmy);
    session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'POL', sector: [] });
    session.issue({ type: 'army.arrow', country: 'DEU', army: army.id, target: warsaw, style: 'broad' });
    const state = session.state;
    const held = holders(state, land), hops = targetHopsOf(land, warsaw, ops.targetSearchDepth);
    const look = () => operationPicture(state, land, state.armies[army.id]!, held, contactsOf(land, held, 'DEU'), hops);
    const first = look();
    expect(first.focus).toBeGreaterThan(0);
    // At least the rule's share of the army stands round its point.
    const massed = first.front.reduce((n, p, i) => n + (first.spearhead.includes(p) ? first.wanted[i]! : 0), 0);
    expect(massed * 1000).toBeGreaterThanOrEqual(ops.focus!.broadShareMilli! * army.units.length);
    // Another German army already has that point: this one picks another.
    state.armies['ZZ-other'] = { ...state.armies[army.id]!, id: 'ZZ-other', units: [], focus: first.focus! };
    expect(look().focus).not.toBe(first.focus);
  });

  it('cannot run without an arrow, and an arrow needs a front', () => {
    const { session, army } = withArmy();
    expect(session.issue({ type: 'army.execute', country: 'DEU', army: army.id, on: true }).ok).toBe(false);
    expect(session.issue({ type: 'army.arrow', country: 'DEU', army: army.id, target: warsaw, style: 'broad' }).ok).toBe(false);
  });
});

describe('plans in saves and replays', () => {
  it('saves, loads and replays a game with armies to the same fingerprint', () => {
    const first = new GameSession(start(), rules, land);
    first.issue({ type: 'army.create', country: 'DEU', units: german(first.state).slice(0, 10) });
    first.issue({ type: 'army.front', country: 'DEU', army: 'A0000001', enemy: 'POL', sector: [] });
    first.advance(24 * 10);
    first.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    first.issue({ type: 'army.arrow', country: 'DEU', army: 'A0000001', target: warsaw, style: 'broad' });
    first.issue({ type: 'army.execute', country: 'DEU', army: 'A0000001', on: true });
    first.advance(24 * 10);
    const loaded = new GameSession(loadGame(saveGame(first.state)), rules, land);
    expect(loaded.fingerprint()).toBe(first.fingerprint());
    const replay = new GameSession(start(), rules, land);
    for (const c of first.commandHistory()) replay.schedule(c);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  });
});

describe('the computer and Operations', () => {
  it('raises armies, gives them fronts and offensives, and takes ground with them', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = ['DEU', 'POL'];
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    session.advance(24 * 5);
    const armies = Object.values(session.state.armies);
    const germanArmies = armies.filter((a) => a.owner === 'DEU');
    expect(germanArmies.length).toBeGreaterThan(0);
    expect(armies.filter((a) => a.owner === 'POL').length).toBeGreaterThan(0);
    expect(germanArmies.some((a) => a.plan === 'front' && a.enemy === 'POL')).toBe(true);
    // Every German formation is in an army, but for the guards on the capital and the ports.
    const inArmy = new Set(germanArmies.flatMap((a) => a.units));
    const guards = new Set(portGuards(session.state, land, 'DEU').values());
    expect(Object.values(session.state.units).filter((u) => u.owner === 'DEU' && !inArmy.has(u.id) && !guards.has(u.id))).toEqual([]);
    // Offensives come and go as targets fall, so look for one over the months of war.
    let offensive = false;
    for (let day = 0; day < 115; day += 5) {
      session.advance(24 * 5);
      offensive ||= germanArmies.some((a) => (session.state.armies[a.id]?.target ?? 0) > 0);
    }
    expect(offensive).toBe(true);
    const taken = Object.values(session.state.control).filter((c) => c === 'DEU').length + scenario.states.filter((s: { owner: string; id: string }) => s.owner === 'POL' && session.state.states[s.id]!.owner === 'DEU').length;
    expect(taken).toBeGreaterThan(0);
    // Months of war on the whole map: GitHub's machines need longer than the default 5 seconds.
  }, 30_000);
});

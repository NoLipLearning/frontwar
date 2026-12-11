import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  STATS_CAP,
  STAT_KEYS,
  buildLandData,
  createInitialState,
  fingerprint,
  measureCountries,
  newStatsHistory,
  recordStats,
  statSeries,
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
const start = (): GameState =>
  createInitialState({ seed: 7, countries: scenario.countries, states: scenario.states, units: scenario.units });
const col = (key: (typeof STAT_KEYS)[number]) => STAT_KEYS.indexOf(key);

describe('country statistics', () => {
  it('measures what each country holds', () => {
    const state = start();
    const m = measureCountries(state, land);
    const deu = m.DEU!;
    const states = Object.values(state.states).filter((s) => s.owner === 'DEU');
    expect(deu[col('states')]).toBe(states.length);
    expect(deu[col('workshops')]).toBe(states.reduce((n, s) => n + s.workshops, 0));
    expect(deu[col('factories')]).toBe(deu[col('workshops')]! + deu[col('arsenals')]!);
    expect(deu[col('formations')]).toBe(37);
    expect(deu[col('armyStrength')]).toBe(37_000);
    expect(deu[col('provinces')]).toBe(states.reduce((n, s) => n + land.provincesOfState[s.id]!.length, 0));
  });

  it('samples weekly and stays under its cap however long the game runs', () => {
    const history = newStatsHistory();
    const sample = { DEU: STAT_KEYS.map(() => 1) };
    for (let week = 0; week < 164 * 53; week++) {
      const hour = week * 7 * 24;
      if (hour - (history.hours.at(-1) ?? -Infinity) >= history.gapDays * 24) recordStats(history, hour, sample);
    }
    expect(history.hours.length).toBeLessThanOrEqual(STATS_CAP);
    expect(history.hours.length).toBeGreaterThan(STATS_CAP / 2);
    expect(history.hours[0]).toBe(0);
    expect(statSeries(history, 'DEU', 'states').length).toBe(history.hours.length);
  });

  it('breaks the line for a country that disappears', () => {
    const history = newStatsHistory();
    recordStats(history, 0, { A: STAT_KEYS.map(() => 1), B: STAT_KEYS.map(() => 2) });
    recordStats(history, 168, { A: STAT_KEYS.map(() => 1) });
    recordStats(history, 336, { A: STAT_KEYS.map(() => 1), C: STAT_KEYS.map(() => 3) });
    expect(statSeries(history, 'B', 'states')).toEqual([2, null, null]);
    expect(statSeries(history, 'C', 'states')).toEqual([null, null, 3]);
  });

  it('is recorded by the session without touching the game', () => {
    const plain = new GameSession(start(), rules, land);
    const recorded = new GameSession(start(), rules, land);
    recorded.advance(24 * 30);
    plain.advance(24 * 30);
    expect(recorded.stats.hours).toEqual([0, 168, 336, 504, 672]);
    expect(fingerprint(recorded.state)).toBe(fingerprint(plain.state));
  });
});

describe('cheats', () => {
  it('add equipment, resources, mandate and convoys, never below zero', () => {
    const session = new GameSession(start(), rules, land);
    const had = session.state.countries.DEU!.stockpile.infantry_kit ?? 0;
    expect(session.issue({ type: 'cheat.equipment', country: 'DEU', equipment: 'infantry_kit', amount: 500 })).toEqual({ ok: true });
    expect(session.state.countries.DEU!.stockpile.infantry_kit).toBe(had + 500);
    session.issue({ type: 'cheat.equipment', country: 'DEU', equipment: 'infantry_kit', amount: -9_000_000 });
    expect(session.state.countries.DEU!.stockpile.infantry_kit).toBe(0);
    session.issue({ type: 'cheat.resource', country: 'DEU', resource: 'oil', amount: 1000 });
    expect(session.state.countries.DEU!.resourceStock.oil).toBeGreaterThanOrEqual(1000);
    session.issue({ type: 'cheat.mandate', country: 'DEU', amount: 50 });
    expect(session.state.countries.DEU!.mandateMilli).toBe(50_000);
    expect(session.issue({ type: 'cheat.equipment', country: 'DEU', equipment: 'death_ray', amount: 1 }).ok).toBe(false);
    expect(session.issue({ type: 'cheat.mandate', country: 'DEU', amount: 1.5 }).ok).toBe(false);
  });

  it('hand over a state and clear the new owner\'s occupation of it', () => {
    const session = new GameSession(start(), rules, land);
    const target = Object.values(session.state.states).find((s) => s.owner === 'POL')!;
    const province = land.provincesOfState[target.id]![0]!;
    session.state.control[province] = 'DEU';
    expect(session.issue({ type: 'cheat.giveState', country: 'DEU', state: target.id }).ok).toBe(true);
    expect(session.state.states[target.id]!.owner).toBe('DEU');
    expect(session.state.control[province]).toBeUndefined();
  });

  it('add factories, making room, and spawn formations', () => {
    const session = new GameSession(start(), rules, land);
    const home = Object.values(session.state.states).find((s) => s.owner === 'FRA')!;
    session.issue({ type: 'cheat.build', country: 'FRA', state: home.id, building: 'arsenal', amount: 40 });
    expect(home.arsenals).toBeGreaterThanOrEqual(40);
    expect(home.slots).toBeGreaterThanOrEqual(home.workshops + home.arsenals);
    const province = land.provincesOfState[home.id]![0]!;
    const before = Object.keys(session.state.units).length;
    expect(session.issue({ type: 'cheat.spawn', country: 'FRA', formation: 'armour', province }).ok).toBe(true);
    expect(Object.keys(session.state.units).length).toBe(before + 1);
  });

  it('are refused when cheats are off, as in multiplayer', () => {
    const session = new GameSession(start(), rules, land);
    session.allowCheats = false;
    expect(session.issue({ type: 'cheat.mandate', country: 'DEU', amount: 50 }).ok).toBe(false);
    session.schedule({ hour: 1, seq: 0, command: { type: 'cheat.mandate', country: 'DEU', amount: 50 } });
    session.advance(2);
    expect(session.state.countries.DEU!.mandateMilli).toBe(0);
  });

  it('replay exactly like any other command', () => {
    const session = new GameSession(start(), rules, land);
    session.advance(5);
    session.issue({ type: 'cheat.equipment', country: 'DEU', equipment: 'artillery', amount: 300 });
    session.issue({ type: 'cheat.giveState', country: 'DEU', state: Object.values(session.state.states).find((s) => s.owner === 'CSK')!.id });
    session.advance(24 * 10);
    const replay = new GameSession(start(), rules, land);
    for (const c of session.commandHistory()) replay.schedule(c);
    replay.advance(24 * 10 + 5);
    expect(fingerprint(replay.state)).toBe(fingerprint(session.state));
  });
});

describe('dates to hours', async () => {
  const { hourFromDate, dateFromHour } = await import('../src/sim');
  it('turns a date back into a game hour', () => {
    expect(hourFromDate(1936, 1, 1)).toBe(0);
    expect(hourFromDate(1939, 9, 1)).toBe(1339 * 24);
    expect(hourFromDate(2100, 1, 1)).toBe(59901 * 24);
    for (const h of [0, 24 * 59, 24 * 60, 24 * 4000, 24 * 30000]) {
      const d = dateFromHour(h);
      expect(hourFromDate(d.year, d.month, d.day)).toBe(h);
    }
  });
});

describe('the computer builds', async () => {
  const { planConstructionOrders, economyLedger } = await import('../src/sim');
  it('fills its free Workshops with sites: Workshops first, Arsenals from 1938 or at war', () => {
    const state = start();
    const orders = planConstructionOrders(state, rules, 'DEU');
    const idle = economyLedger(state, rules, 'DEU').idle;
    expect(orders).toHaveLength(Math.ceil(idle / rules.maxWorkshopsPerProject));
    // At most one of them is a special site (a refinery while oil is short); the rest are Workshops.
    expect(orders.filter((c) => c.type === 'construction.add' && c.building !== 'workshop').length).toBeLessThanOrEqual(1);
    expect(orders.filter((c) => c.type === 'construction.add' && c.building === 'workshop').length).toBeGreaterThanOrEqual(orders.length - 1);
    state.wars.push('DEU|POL');
    expect(planConstructionOrders(state, rules, 'DEU').filter((c) => c.type === 'construction.add' && c.building !== 'arsenal').length).toBeLessThanOrEqual(1);
  });

  it('grows every major economy over two years', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = Object.keys(session.state.countries);
    const factories = (id: string) => Object.values(session.state.states).filter((s) => s.owner === id).reduce((n, s) => n + s.workshops + s.arsenals, 0);
    const before = Object.fromEntries(['DEU', 'FRA', 'GBR', 'SUN', 'USA'].map((id) => [id, factories(id)]));
    session.advance(24 * 730);
    for (const id of Object.keys(before)) expect(factories(id), id).toBeGreaterThan(before[id]!);
    const deuStates = Object.values(session.state.states).filter((s) => s.owner === 'DEU');
    expect(deuStates.reduce((n, s) => n + s.arsenals, 0)).toBeGreaterThan(0);
  }, 30000); // two years with every country played by the computer: slow on shared build machines
});

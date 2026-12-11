import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  STATE_VERSION,
  buildLandData,
  createInitialState,
  currentBattles,
  dailyIntel,
  decryptionDays,
  estimate,
  intelContext,
  intelReport,
  landNeighbours,
  loadGame,
  nationFigures,
  planIntelOrders,
  saveGame,
  type EconomyRules,
  type IntelRules,
  type LandRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const INTEL = read('data/rules/intel.json') as IntelRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, undefined, undefined, { intel: INTEL });
// These tests were written for open ground on the French-German border; woods (tests/cover.test.ts) are covered elsewhere.
land.terrain = land.terrain.map((t) => (t === 'forest' || t === 'jungle' ? 'plains' : t));
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;

const setup = (units: { owner: string; formation: string; province: number }[] = [], intel = scenario.intel) => {
  const state = createInitialState({ seed: 5, countries: scenario.countries, states: scenario.states, units, intel });
  return { state, session: new GameSession(state, rules, land) };
};

describe('intel levels', () => {
  it('starts from the 1936 record: Poland reads German codes until December 1938', () => {
    const { state } = setup();
    expect(state.countries.POL!.intelBureau).toBe(3);
    expect(state.countries.POL!.codesBroken.DEU).toBe(1079);
    expect(state.countries.SUN!.intelCounter).toBe(4);
    expect(state.countries.ESP!.intelBureau).toBe(0);
  });

  it('adds up bureau, focus, border, codes and the target\'s counter-intelligence', () => {
    const { state } = setup();
    const context = intelContext(state, land, 'POL');
    expect(context.neighbours).toContain('DEU');
    const report = intelReport(state, INTEL, context, 'POL', 'DEU');
    // 3 bureau levels (24), shared border, codes read, minus 3 levels of German counter-intelligence (18).
    expect(report.levels.army).toBe(24 + 20 + 25 - 18);
    expect(report.levels.navy).toBe(24 + 0 + 40 - 18);
    expect(report.causes.map((c) => c.cause)).toEqual(['bureau', 'sharedBorder', 'codesBroken', 'counter']);
    state.countries.POL!.intelFocus = 'DEU';
    expect(intelReport(state, INTEL, context, 'POL', 'DEU').levels.army).toBe(24 + 15 + 20 + 25 - 18);
  });

  it('gives nothing below zero, caps at 100 and knows its own country fully', () => {
    const { state } = setup();
    const context = intelContext(state, land, 'USA');
    expect(intelReport(state, INTEL, context, 'USA', 'SUN').levels).toEqual({ army: 0, navy: 0, air: 0, industry: 0 });
    expect(intelReport(state, INTEL, context, 'USA', 'USA').levels.army).toBe(100);
  });

  it('finds land neighbours', () => {
    const { state } = setup();
    const n = landNeighbours(state, land, 'FRA');
    expect(n).toContain('DEU');
    expect(n).toContain('ESP');
    expect(n).not.toContain('POL');
  });
});

describe('estimates', () => {
  it('hides a figure under 10, shows it exactly from 95, and a range between', () => {
    expect(estimate(INTEL, 120, 5, 'k', 0)).toEqual({ kind: 'unknown' });
    expect(estimate(INTEL, 120, 95, 'k', 0)).toEqual({ kind: 'exact', value: 120 });
    for (const level of [10, 30, 50, 70, 90]) {
      for (const value of [1, 7, 120, 3500]) {
        for (const key of ['a', 'b', 'c', 'd']) {
          const e = estimate(INTEL, value, level, key, 0);
          expect(e.kind).toBe('range');
          if (e.kind !== 'range') continue;
          expect(e.low).toBeLessThanOrEqual(value);
          expect(e.high).toBeGreaterThanOrEqual(value);
          expect(e.low).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('narrows as intel rises', () => {
    const width = (level: number) => {
      const e = estimate(INTEL, 1000, level, 'w', 0);
      return e.kind === 'range' ? e.high - e.low : 0;
    };
    expect(width(20)).toBeGreaterThan(width(50));
    expect(width(50)).toBeGreaterThan(width(90));
  });

  it('holds still within a week and moves the next', () => {
    const a = estimate(INTEL, 400, 40, 'x', 0);
    expect(estimate(INTEL, 400, 40, 'x', 24 * 6)).toEqual(a);
    const later = [1, 2, 3, 4, 5].map((w) => estimate(INTEL, 400, 40, 'x', 24 * 7 * w));
    expect(later.some((e) => JSON.stringify(e) !== JSON.stringify(a))).toBe(true);
  });

  it('counts the real figures behind the tab', () => {
    const { state } = setup([{ owner: 'DEU', formation: 'infantry', province: 1 }, { owner: 'DEU', formation: 'armour', province: 1 }]);
    const f = nationFigures(state, 'DEU');
    expect(f.formations).toBe(2);
    expect(f.formationsByKind).toEqual({ armour: 1, infantry: 1 });
    expect(f.workshops).toBeGreaterThan(0);
  });
});

describe('the daily round', () => {
  it('charges Mandate and drops levels it cannot pay for', () => {
    const { state } = setup([], []);
    const c = state.countries.FRA!;
    c.intelBureau = 2;
    c.intelCounter = 1;
    c.mandateMilli = 1000;
    dailyIntel(state, INTEL);
    expect(c.mandateMilli).toBe(1000 - 300);
    c.mandateMilli = 150;
    dailyIntel(state, INTEL);
    expect([c.intelBureau, c.intelCounter]).toEqual([0, 1]);
    expect(c.mandateMilli).toBe(50);
  });

  it('breaks codes after the work is done, reads them for a year, then loses them', () => {
    const { state, session } = setup([], []);
    state.countries.FRA!.mandateMilli = 1_000_000;
    expect(session.issue({ type: 'intel.budget', country: 'FRA', bureau: 2, counter: 0 }).ok).toBe(true);
    expect(session.issue({ type: 'intel.decrypt', country: 'FRA', target: 'ITA' }).ok).toBe(true);
    // Italy has no counter-intelligence here: 400 days of work at 2 a day.
    expect(decryptionDays(state, INTEL, 'FRA', 'ITA')).toBe(200);
    for (let d = 0; d < 199; d++) dailyIntel(state, INTEL);
    expect(state.countries.FRA!.codesBroken.ITA).toBeUndefined();
    dailyIntel(state, INTEL);
    expect(state.countries.FRA!.codesBroken.ITA).toBe(365);
    expect(state.countries.FRA!.decryptTarget).toBe('');
    for (let d = 0; d < 365; d++) dailyIntel(state, INTEL);
    expect(state.countries.FRA!.codesBroken.ITA).toBeUndefined();
  });

  it('runs inside the game day and replays identically', () => {
    const play = () => {
      const { state, session } = setup();
      session.issue({ type: 'intel.decrypt', country: 'GBR', target: 'DEU' });
      session.advance(24 * 40);
      return { state, fp: session.fingerprint(), history: session.commandHistory() };
    };
    const a = play();
    expect(a.state.countries.GBR!.decryptMilli).toBe(40 * Math.floor(3000 / 4));
    expect(a.state.countries.POL!.codesBroken.DEU).toBe(1079 - 40);
    expect(play().fp).toBe(a.fp);
  });
});

describe('commands', () => {
  it('checks levels, targets and the need for a bureau', () => {
    const { session, state } = setup([], []);
    expect(session.issue({ type: 'intel.budget', country: 'FRA', bureau: 6, counter: 0 }).ok).toBe(false);
    expect(session.issue({ type: 'intel.budget', country: 'FRA', bureau: 1.5, counter: 0 }).ok).toBe(false);
    expect(session.issue({ type: 'intel.focus', country: 'FRA', target: 'FRA' }).ok).toBe(false);
    expect(session.issue({ type: 'intel.focus', country: 'FRA', target: 'DEU' }).ok).toBe(true);
    expect(state.countries.FRA!.intelFocus).toBe('DEU');
    expect(session.issue({ type: 'intel.decrypt', country: 'FRA', target: 'DEU' }).ok).toBe(false);
    session.issue({ type: 'intel.budget', country: 'FRA', bureau: 1, counter: 1 });
    expect(session.issue({ type: 'intel.decrypt', country: 'FRA', target: 'DEU' }).ok).toBe(true);
    expect(session.issue({ type: 'intel.decrypt', country: 'FRA', target: 'DEU' }).ok).toBe(false);
    expect(session.issue({ type: 'intel.decrypt', country: 'FRA', target: '' }).ok).toBe(true);
  });
});

describe('codes in battle', () => {
  it('makes the side that reads the enemy\'s codes 5% stronger', () => {
    let pair: { german: number; french: number } | undefined;
    for (const p of world.provinces) {
      if (pair || ownerOf(p.id) !== 'DEU') continue;
      const i = p.neighbours.findIndex((n, k) => ownerOf(n) === 'FRA' && land.terrain[n] === 'plains' && land.river[p.id]![k] === 0);
      if (i >= 0 && land.terrain[p.id] === 'plains') pair = { german: p.id, french: p.neighbours[i]! };
    }
    const { german, french } = pair!;
    const power = (reads: boolean) => {
      const { state, session } = setup([{ owner: 'DEU', formation: 'infantry', province: german }, { owner: 'FRA', formation: 'infantry', province: french }], []);
      if (reads) state.countries.DEU!.codesBroken.FRA = 30;
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
      const attacker = Object.values(state.units).find((u) => u.owner === 'DEU')!;
      session.issue({ type: 'unit.move', country: 'DEU', unit: attacker.id, path: [french] });
      const battle = currentBattles(state, land)[0]!;
      return battle.attackers;
    };
    const plain = power(false), reading = power(true);
    expect(reading.intelMilli).toBe(50);
    expect(plain.intelMilli).toBe(0);
    expect(reading.power).toBe(Math.floor((plain.power * 1050) / 1000));
  });
});

describe('computer and saves', () => {
  it('focuses on its enemy in war and starts on their codes', () => {
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'ITA', target: 'GBR' });
    const orders = planIntelOrders(state, 'ITA');
    expect(orders).toEqual([
      { type: 'intel.focus', country: 'ITA', target: 'GBR' },
      { type: 'intel.decrypt', country: 'ITA', target: 'GBR' },
    ]);
    expect(planIntelOrders(state, 'USA')).toEqual([]);
  });

  it('upgrades a version 10 save with no intelligence', () => {
    const { state } = setup();
    const old = JSON.parse(saveGame(state));
    old.version = 10;
    old.state.version = 10;
    for (const id of Object.keys(old.state.countries)) {
      for (const k of ['intelBureau', 'intelCounter', 'intelFocus', 'decryptTarget', 'decryptMilli', 'codesBroken']) delete old.state.countries[id][k];
    }
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded.version).toBe(STATE_VERSION);
    expect(loaded.countries.POL!.codesBroken).toEqual({});
    expect(loaded.countries.POL!.intelBureau).toBe(0);
  });
});

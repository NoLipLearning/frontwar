import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  contactsOf,
  createInitialState,
  findPath,
  fingerprint,
  holders,
  pincerClosed,
  type EconomyRules,
  type LandRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const start = () => createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units: scenario.units });
const berlin = scenario.countries.find((c: { id: string }) => c.id === 'DEU').capital as number;
const warsaw = scenario.countries.find((c: { id: string }) => c.id === 'POL').capital as number;

/** Two German armies of six formations, each with a front against Poland. */
const twoArmies = () => {
  const session = new GameSession(start(), rules, land);
  const ids = Object.keys(session.state.units).sort().filter((id) => {
    const u = session.state.units[id]!;
    return u.owner === 'DEU' && findPath(session.state, land, 'DEU', u.formation, u.province, berlin, true) !== null;
  });
  for (const units of [ids.slice(0, 6), ids.slice(6, 12)]) expect(session.issue({ type: 'army.create', country: 'DEU', units })).toEqual({ ok: true });
  const [a, b] = Object.keys(session.state.armies).sort() as [string, string];
  for (const army of [a, b]) expect(session.issue({ type: 'army.front', country: 'DEU', army, enemy: 'POL', sector: [] })).toEqual({ ok: true });
  return { session, a, b, get: (id: string) => session.state.armies[id]! };
};
const pincer = (a: string, b: string, target = warsaw) => ({ type: 'army.pincer' as const, country: 'DEU', armies: [a, b] as [string, string], target });

describe('pincers', () => {
  it('gives both armies a spearhead at the meeting point and links them', () => {
    const { session, a, b, get } = twoArmies();
    expect(session.issue(pincer(a, b))).toEqual({ ok: true });
    for (const [id, partner] of [[a, b], [b, a]] as const) expect(get(id)).toMatchObject({ target: warsaw, style: 'spearhead', pincer: partner });
  });

  it('refuses orders that make no sense', () => {
    const { session, a, b, get } = twoArmies();
    expect(session.issue(pincer(a, a)).ok).toBe(false);
    expect(session.issue(pincer(a, 'A9999999')).ok).toBe(false);
    expect(session.issue(pincer(a, b, berlin)).ok).toBe(false);
    expect(session.issue({ ...pincer(a, b), country: 'POL' }).ok).toBe(false);
    session.issue({ type: 'army.clearPlan', country: 'DEU', army: b });
    expect(session.issue(pincer(a, b)).ok).toBe(false);
    expect(get(a).pincer).toBeUndefined();
  });

  it('breaks the link on both when either plan changes', () => {
    for (const type of ['army.arrow', 'army.clearPlan', 'army.disband'] as const) {
      const { session, a, b, get } = twoArmies();
      session.issue(pincer(a, b));
      const command = type === 'army.arrow' ? { type, country: 'DEU', army: a, target: warsaw, style: 'broad' as const } : { type, country: 'DEU', army: a };
      expect(session.issue(command)).toEqual({ ok: true });
      expect(get(b).pincer).toBeUndefined();
      if (type !== 'army.disband') expect(get(a).pincer).toBeUndefined();
    }
  });

  it('keeps the arrows and stops driving once the ring is closed', () => {
    const { session, a, b, get } = twoArmies();
    const state = session.state;
    const own = new Set(contactsOf(land, holders(state, land), 'DEU').filter((c) => c.enemy === 'POL').map((c) => c.foe));
    const target = [...own].sort((x, y) => x - y)[0]!;
    expect(session.issue(pincer(a, b, target))).toEqual({ ok: true });
    for (const army of [a, b]) session.issue({ type: 'army.execute', country: 'DEU', army, on: true });
    // The meeting province is in German hands, but only one spearhead is there.
    state.control[target] = 'DEU';
    const u = state.units[get(a).units[0]!]!;
    u.province = target;
    for (const id of get(b).units) state.units[id]!.province = berlin;
    expect(pincerClosed(state, land, get(a), holders(state, land))).toBe(false);
    state.units[get(b).units[0]!]!.province = land.neighbours[target]!.find((p) => p !== 0)!;
    expect(pincerClosed(state, land, get(a), holders(state, land))).toBe(true);
    session.advance(24);
    for (const army of [a, b]) expect(get(army)).toMatchObject({ target, executing: true });
  });

  it('is the same game on every machine', () => {
    const run = () => {
      const { session, a, b } = twoArmies();
      session.issue(pincer(a, b));
      for (const army of [a, b]) session.issue({ type: 'army.execute', country: 'DEU', army, on: true });
      session.advance(24 * 20);
      return fingerprint(session.state);
    };
    expect(run()).toBe(run());
  });
});

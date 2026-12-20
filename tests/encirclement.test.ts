import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  createInitialState,
  currentBattles,
  supplyLineOf,
  supplyTable,
  type EconomyRules,
  type LandRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
// These tests were written for open ground on the French-German border; woods (tests/cover.test.ts) are covered elsewhere.
land.terrain = land.terrain.map((t) => (t === 'forest' || t === 'jungle' ? 'plains' : t));
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const setup = (units: { owner: string; formation: string; province: number }[]) => {
  const state = createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units });
  return { session: new GameSession(state, rules, land), state, units: Object.values(state.units) as UnitState[] };
};

/** An inland French province, away from the capital, whose state has other provinces too. */
const inland = () => {
  const paris = scenario.countries.find((c: { id: string }) => c.id === 'FRA').capital as number;
  for (const p of world.provinces) {
    if (ownerOf(p.id) !== 'FRA' || p.id === paris || land.seaOf[p.id]! > 0) continue;
    const others = land.provincesOfState[land.state[p.id]!]!.filter((q) => q !== p.id && !p.neighbours.includes(q));
    if (others.length > 0 && p.neighbours.every((n) => n !== paris)) return { pocket: p.id, elsewhere: others[0]! };
  }
  throw new Error('no inland French province');
};

describe('encirclement', () => {
  it('cuts off formations ringed by enemy-held ground, and only them', () => {
    const { pocket, elsewhere } = inland();
    const { session, state, units } = setup([
      { owner: 'FRA', formation: 'infantry', province: pocket },
      { owner: 'FRA', formation: 'infantry', province: elsewhere },
    ]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    session.advance(1);
    const trapped = units.find((u) => u.province === pocket)!, free = units.find((u) => u.province === elsewhere)!;
    expect(supplyLineOf(supplyTable(state, land), land, trapped)!.pocket).toBeUndefined();
    for (const n of land.neighbours[pocket]!) state.control[n] = 'DEU';
    const table = supplyTable(state, land);
    const line = supplyLineOf(table, land, trapped)!;
    expect(line.pocket).toBe(true);
    expect(line.supplyMilli).toBe(0);
    expect(supplyLineOf(table, land, free)!.pocket).toBeUndefined();
    expect(supplyLineOf(table, land, free)!.supplyMilli).toBe(1000);
    // A day in the pocket wears the formation down.
    const before = trapped.strengthMilli;
    session.advance(24);
    expect(trapped.strengthMilli).toBeLessThan(before);
    // Peace lifts it.
    session.issue({ type: 'diplomacy.makePeace', country: 'FRA', target: 'DEU' });
    expect(supplyLineOf(supplyTable(state, land), land, trapped)!.pocket).toBeUndefined();
  });

  it('starves a small pocket until it surrenders, but not a large one', () => {
    const pocketRule = land.rules.supply.pocket!;
    const trap = (maxProvinces: number) => {
      const { pocket } = inland();
      const { session, state, units } = setup([{ owner: 'FRA', formation: 'infantry', province: pocket }]);
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
      for (const n of land.neighbours[pocket]!) state.control[n] = 'DEU';
      expect(supplyLineOf(supplyTable(state, land), land, units[0]!)!.pocketProvinces).toBe(1);
      land.rules.supply.pocket = { ...pocketRule, maxProvinces };
      try {
        session.advance(24 * 14);
      } finally {
        land.rules.supply.pocket = pocketRule;
      }
      return { state, id: units[0]!.id };
    };
    // About twelve days at 6% a day takes a full formation under 30%.
    const small = trap(pocketRule.maxProvinces);
    expect(small.state.units[small.id]).toBeUndefined();
    // A stretch of ground larger than the rule's lives off the land: the formation wastes only to the floor.
    const large = trap(0);
    expect(large.state.units[large.id]!.strengthMilli).toBeGreaterThanOrEqual(land.rules.supply.attritionFloorMilli!);
  });

  it("does not cut off ground that touches a friend's ground it may march through", () => {
    // As Japan's formations in north China next to Manchukuo: ringed by the enemy but for one
    // province a friend holds, they are fed over the friend's ground and are no pocket.
    const { pocket } = inland();
    const { session, state, units } = setup([{ owner: 'FRA', formation: 'infantry', province: pocket }]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    const [gate, ...rest] = land.neighbours[pocket]!;
    for (const n of rest) state.control[n] = 'DEU';
    state.control[gate!] = 'GBR';
    // Without the right to march through, the friend's province is a wall like any other.
    expect(supplyLineOf(supplyTable(state, land), land, units[0]!)!.pocket).toBe(true);
    state.diplomacy!.access = { ...(state.diplomacy!.access ?? {}), 'FRA>GBR': 1 };
    expect(supplyLineOf(supplyTable(state, land), land, units[0]!)!.pocket).toBeUndefined();
  });
});

describe('armour', () => {
  /** A German plains province next to a French plains one, no river. */
  const border = () => {
    for (const p of world.provinces) {
      if (ownerOf(p.id) !== 'DEU') continue;
      for (let i = 0; i < p.neighbours.length; i++) {
        const n = p.neighbours[i]!;
        if (ownerOf(n) === 'FRA' && land.terrain[n] === 'plains' && land.river[p.id]![i] === 0) return { german: p.id, french: n };
      }
    }
    throw new Error('no border');
  };
  const battle = (formation: string) => {
    const { german, french } = border();
    const { session, units } = setup([{ owner: 'DEU', formation, province: german }, { owner: 'FRA', formation: 'infantry', province: french }]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    session.issue({ type: 'unit.move', country: 'DEU', unit: units[0]!.id, path: [french] });
    return currentBattles(session.state, land)[0]!;
  };

  it('cuts the losses of tanks fighting troops that cannot pierce them', () => {
    const b = battle('armour');
    const f = land.rules.formations, cut = land.rules.combat.armourCutMilli!;
    expect(b.attackers.hardnessMilli).toBe(f.armour!.hardnessMilli);
    expect(b.attackers.armourMilli).toBe(Math.floor(Math.floor((f.armour!.hardnessMilli! * (1000 - f.infantry!.piercingMilli!)) / 1000) * cut / 1000));
    expect(b.defenders.armourMilli).toBe(0);
    // Without the armour the tanks would lose more.
    const raw = Math.floor((land.rules.combat.baseOrgLossMilli * b.defenders.power) / b.attackers.power);
    expect(b.attackers.orgLossMilli).toBeLessThan(raw);
  });

  it('gives infantry no armour', () => {
    expect(battle('infantry').attackers.armourMilli).toBe(0);
  });
});

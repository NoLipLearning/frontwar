import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  dailyArmies,
  GameSession,
  MILLI,
  buildLandData,
  createInitialState,
  currentBattles,
  fingerprint,
  openWar,
  planEconomyOrders,
  supplyDemandMilli,
  supplyKey,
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
const landRules = read('data/rules/land.json') as LandRules;
const terrainRules = read('data/rules/terrain.json') as TerrainRules;
const land = buildLandData(world, landRules, terrainRules);
// These tests were written for open ground on the French-German border; woods (tests/cover.test.ts) are covered elsewhere.
land.terrain = land.terrain.map((t) => (t === 'forest' || t === 'jungle' ? 'plains' : t));
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const supply = landRules.supply;

/** A province of the given owner, optionally of one terrain. */
const provinceOf = (owner: string, terrain?: string) => {
  const found = world.provinces.find((p) => ownerOf(p.id) === owner && (!terrain || land.terrain[p.id] === terrain));
  if (!found) throw new Error(`No ${terrain ?? ''} province for ${owner}`);
  return found.id;
};

const setup = (units: { owner: string; formation: string; province: number }[]) => {
  const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units, navalBases: scenario.navalBases, ports: scenario.ports });
  const session = new GameSession(state, rules, land);
  return { session, state, units: Object.values(state.units) as UnitState[] };
};
const many = (n: number, owner: string, province: number) => Array.from({ length: n }, () => ({ owner, formation: 'infantry', province }));

describe('supply', () => {
  it('feeds as many formations as the region\'s infrastructure allows', () => {
    const province = provinceOf('DEU', 'plains');
    const stateId = land.state[province]!;
    const { state } = setup(many(1, 'DEU', province));
    const infrastructure = state.states[stateId]!.infrastructure;
    const line = supplyTable(state, land).get(supplyKey('DEU', stateId))!;
    expect(line.capacityMilli).toBe((supply.baseCapacity + infrastructure * supply.capacityPerInfrastructure) * MILLI);
    expect(line.supplyMilli).toBe(MILLI);

    const fits = line.capacityMilli / MILLI;
    const crowded = setup(many(fits * 2, 'DEU', province));
    const packed = supplyTable(crowded.state, land).get(supplyKey('DEU', stateId))!;
    expect(packed.formations).toBe(fits * 2);
    expect(packed.supplyMilli).toBe(MILLI / 2);
  });

  it('asks for more on ground that lets less through', () => {
    const { units } = setup([
      { owner: 'DEU', formation: 'infantry', province: provinceOf('DEU', 'plains') },
      { owner: 'DEU', formation: 'infantry', province: provinceOf('DEU', 'mountain') },
    ]);
    const [plain, mountain] = units.map((u) => supplyDemandMilli(land, u));
    expect(plain).toBe(MILLI);
    expect(mountain!).toBeGreaterThan(plain!);
    expect(mountain).toBe(Math.floor((MILLI * MILLI) / terrainRules.terrain.mountain!.supplyMilli));
  });

  it('gives less on foreign ground', () => {
    const province = provinceOf('FRA', 'plains');
    const stateId = land.state[province]!;
    const { state } = setup([{ owner: 'DEU', formation: 'infantry', province }, { owner: 'FRA', formation: 'infantry', province: provinceOf('FRA', 'plains') }]);
    const table = supplyTable(state, land);
    const guest = table.get(supplyKey('DEU', stateId))!, host = table.get(supplyKey('FRA', stateId))!;
    expect(guest.foreign).toBe(true);
    expect(guest.capacityMilli).toBe(Math.floor((host.capacityMilli * supply.foreignGroundMilli) / MILLI));
  });

  it('makes hungry formations fight worse', () => {
    let pair: { german: number; french: number } | undefined;
    for (const p of world.provinces) {
      if (ownerOf(p.id) !== 'DEU' || pair) continue;
      const n = p.neighbours.find((x) => ownerOf(x) === 'FRA' && land.terrain[x] === 'plains');
      if (n !== undefined) pair = { german: p.id, french: n };
    }
    const { german, french } = pair!;
    const fight = (crowd: number) => {
      const { session, state, units } = setup([...many(crowd, 'DEU', german), { owner: 'FRA', formation: 'infantry', province: french }]);
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
      // Fed at midnight, and for the day after on what came up then.
      dailyArmies(state, land);
      session.issue({ type: 'unit.move', country: 'DEU', unit: units[0]!.id, path: [french] });
      return currentBattles(state, land)[0]!.attackers.lines[0]!;
    };
    const fed = fight(1), hungry = fight(60);
    expect(fed.supplyMilli).toBe(MILLI);
    expect(hungry.supplyMilli).toBeLessThan(supply.lowSupplyMilli);
    expect(hungry.power).toBeLessThan(fed.power);
  });

  it('wears down formations left with under half their supply', () => {
    const province = provinceOf('DEU', 'plains');
    const { session, state, units } = setup(many(60, 'DEU', province));
    // At peace an army crowded together is short of supply but does not waste away.
    session.advance(24 * 5);
    expect(units[0]!.strengthMilli).toBe(MILLI);
    openWar(state, 'DEU', 'JPN');
    session.advance(24 * 5);
    expect(units[0]!.strengthMilli).toBe(MILLI - 5 * supply.attritionDailyMilli);
  });

  it('never wears a formation down below the floor from hunger alone', () => {
    const { session, state, units } = setup(many(60, 'DEU', provinceOf('DEU', 'plains')));
    openWar(state, 'DEU', 'JPN');
    for (const u of units) u.strengthMilli = supply.attritionFloorMilli! + 15;
    session.advance(24 * 5);
    expect(units[0]!.strengthMilli).toBe(supply.attritionFloorMilli);
  });
});

describe('reinforcement', () => {
  const weakened = (stock: number) => {
    const { session, state, units } = setup(many(2, 'DEU', provinceOf('DEU', 'plains')));
    for (const u of units) u.strengthMilli = 500;
    state.countries.DEU!.stockpile = { infantry_kit: stock, artillery: 10_000, support_kit: 10_000 };
    return { session, state, units };
  };

  it('rebuilds rested formations from the equipment stockpile', () => {
    const { session, state, units } = weakened(10_000);
    session.advance(24);
    // Both formations' rifles for the day, in whole items.
    const used = Math.ceil((2 * land.rules.formations.infantry!.equipment.infantry_kit! * supply.reinforceDailyMilli) / MILLI);
    expect(units.map((u) => u.strengthMilli)).toEqual([500 + supply.reinforceDailyMilli, 500 + supply.reinforceDailyMilli]);
    expect(state.countries.DEU!.stockpile.infantry_kit).toBe(10_000 - used);
  });

  it('draws guns in proportion to rifles: a small daily refill does not round each gun up', () => {
    const { session, state, units } = weakened(10_000);
    const guns = land.rules.formations.infantry!.equipment.artillery!;
    session.advance(24 * 10);
    // Two formations, ten days at 2% a day: 2 x 10 x 24 x 2% = 9.6 guns, so 10 leave the store
    // (rounding each formation's half gun a day up to one took 20).
    expect(units.map((u) => u.strengthMilli)).toEqual([500 + 10 * supply.reinforceDailyMilli, 500 + 10 * supply.reinforceDailyMilli]);
    expect(10_000 - state.countries.DEU!.stockpile.artillery!).toBe(Math.ceil((2 * 10 * guns * supply.reinforceDailyMilli) / MILLI));
  });

  it('stops when the stockpile is empty, lowest ID first', () => {
    const { session, state, units } = weakened(5);
    session.advance(24 * 3);
    expect(state.countries.DEU!.stockpile.infantry_kit).toBe(0);
    expect(units[0]!.strengthMilli).toBeGreaterThan(500);
    expect(units[0]!.strengthMilli).toBeLessThan(500 + supply.reinforceDailyMilli);
    expect(units[1]!.strengthMilli).toBe(500);
  });

  it('the computer moves Arsenals to the equipment its divisions are shortest of', () => {
    const { state } = setup([]);
    const own = state.countries.DEU!;
    const needs = { infantry_kit: 960, artillery: 24, support_kit: 25 };
    own.production = [{ equipment: 'infantry_kit', arsenals: 5, efficiencyMilli: 500, progressMilli: 0 }, { equipment: 'artillery', arsenals: 1, efficiencyMilli: 500, progressMilli: 0 }];
    own.stockpile = { infantry_kit: 9600, artillery: 240, support_kit: 0 };
    const totals = { DEU: 6 };
    // Rifles and guns for ten divisions, no support equipment at all: one Arsenal starts a line for it.
    expect(planEconomyOrders(state, 'DEU', totals, rules, needs)).toEqual([
      { type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 4 },
      { type: 'production.addLine', country: 'DEU', equipment: 'support_kit' },
      { type: 'production.setArsenals', country: 'DEU', index: 2, arsenals: 1 },
    ]);
    // New Arsenals go to the scarcest kind too.
    expect(planEconomyOrders(state, 'DEU', { DEU: 8 }, rules, needs)).toEqual([
      { type: 'production.addLine', country: 'DEU', equipment: 'support_kit' },
      { type: 'production.setArsenals', country: 'DEU', index: 2, arsenals: 2 },
    ]);
    // In balance, nothing moves.
    own.stockpile = { infantry_kit: 9600, artillery: 240, support_kit: 250 };
    expect(planEconomyOrders(state, 'DEU', totals, rules, needs)).toEqual([]);
  });

  it('the computer puts idle Arsenals to work, and games with it still replay', () => {
    const { session, state } = setup([]);
    // One line and its Arsenals per kind of equipment needed; Germany's 25 Arsenals in 1936 fill more than two.
    const first = planEconomyOrders(state, 'DEU').map((c) => c.type);
    expect(first.slice(0, 4)).toEqual(['production.addLine', 'production.setArsenals', 'production.addLine', 'production.setArsenals']);
    session.aiCountries = ['DEU', 'FRA'];
    session.advance(24 * 40);
    expect(state.countries.DEU!.production.map((l) => l.equipment).slice(0, 2)).toEqual(['infantry_kit', 'artillery']);
    expect(state.countries.DEU!.stockpile.infantry_kit ?? 0).toBeGreaterThan(0);
    expect(planEconomyOrders(state, 'DEU')).toEqual([]);

    const again = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [], navalBases: scenario.navalBases, ports: scenario.ports });
    const replay = new GameSession(again, rules, land);
    for (const entry of session.commandHistory()) replay.schedule(entry);
    replay.advance(24 * 40);
    expect(fingerprint(again)).toBe(fingerprint(state));
  });
});

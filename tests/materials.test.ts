import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MILLI,
  buildLandData,
  createInitialState,
  materialNeeds,
  openWar,
  planTradeOrders,
  resourceLedger,
  spareTable,
  type AirRules,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const economy = read('data/rules/economy.json') as EconomyRules;
const rules: EconomyRules = { ...economy, politics: read('data/rules/politics.json') };
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
const start = () => createInitialState({ seed: 5, countries: scenario.countries, states: scenario.states, units: [], navalBases: scenario.navalBases, fleets: scenario.fleets, ports: scenario.ports });
const sum = (state: ReturnType<typeof start>, country: string, resource: string) =>
  Object.values(state.states).filter((s) => s.owner === country).reduce((n, s) => n + (s.resources[resource] ?? 0), 0);

describe('the 1936 deposits', () => {
  it('put bauxite, chromite, tungsten and rubber where they were mined', () => {
    const state = start();
    // Aluminium is the metal in mined bauxite: France 649.5 kt of bauxite, a quarter of it.
    expect(sum(state, 'FRA', 'aluminium')).toBe(162);
    expect(sum(state, 'HUN', 'aluminium')).toBeGreaterThan(sum(state, 'DEU', 'aluminium'));
    // Chromite: Turkey and the Soviet Union; tungsten ore in tonnes: China first; rubber: Malaya and the Indies.
    expect(sum(state, 'TUR', 'chromium')).toBe(164);
    expect(sum(state, 'CHN', 'tungsten')).toBe(7638);
    expect(sum(state, 'MYS', 'rubber')).toBe(389);
    expect(sum(state, 'IDN', 'rubber')).toBe(315);
    // Germany has none of its own rubber, tungsten or chromite.
    for (const r of ['rubber', 'tungsten', 'chromium']) expect(sum(state, 'DEU', r)).toBe(0);
  });

  it('counts tungsten in tonnes, not thousand tonnes', () => {
    const state = start();
    const line = resourceLedger(state, rules, 'CHN').find((r) => r.resource === 'tungsten')!;
    expect(Math.abs(line.outputDaily - Math.floor(7638 / 365))).toBeLessThanOrEqual(1);
  });
});

describe('production lines need their own raw materials', () => {
  const fighters = (state: ReturnType<typeof start>, arsenals: number) => {
    state.countries.DEU!.production = [{ equipment: 'fighter', arsenals, efficiencyMilli: 500, progressMilli: 0 }];
  };

  it('a line with its materials in store works at full output and uses them up', () => {
    const session = new GameSession(start(), rules, land);
    fighters(session.state, 10);
    const before = session.state.countries.DEU!.resourceStock.aluminium!;
    session.advance(24);
    const line = session.state.countries.DEU!.production[0]!;
    expect(line.materialMilli).toBeUndefined();
    // Ten Arsenals use 120 t of aluminium a day; the ground gives back a little.
    const used = before - session.state.countries.DEU!.resourceStock.aluminium!;
    expect(used).toBeGreaterThan(120 - 50);
    expect(used).toBeLessThanOrEqual(120);
  });

  it('short of aluminium, an aircraft line works at the share in store, never under the floor', () => {
    const session = new GameSession(start(), rules, land);
    fighters(session.state, 10);
    session.state.countries.DEU!.resourceStock.aluminium = 60;
    session.advance(24);
    const share = session.state.countries.DEU!.production[0]!.materialMilli!;
    expect(share).toBe(500);
    session.state.countries.DEU!.resourceStock.aluminium = 0;
    session.advance(24);
    expect(session.state.countries.DEU!.production[0]!.materialMilli).toBe(rules.trade!.shortageFloorMilli);
  });

  it('a line that needs nothing special is not slowed', () => {
    const session = new GameSession(start(), rules, land);
    session.state.countries.DEU!.production = [{ equipment: 'infantry_kit', arsenals: 5, efficiencyMilli: 500, progressMilli: 0 }];
    session.state.countries.DEU!.resourceStock.aluminium = 0;
    session.advance(24);
    expect(session.state.countries.DEU!.production[0]!.materialMilli).toBeUndefined();
  });

  it('counts line needs in the ledger and keeps them off the market', () => {
    const state = start();
    fighters(state, 10);
    expect(materialNeeds(state, rules, 'DEU').aluminium).toBe(120);
    const line = resourceLedger(state, rules, 'DEU').find((r) => r.resource === 'aluminium')!;
    expect(line.linesDaily).toBe(120);
    expect(line.needDaily).toBe(120);
    // Hungary has bauxite to spare until its own lines use it.
    // (Without trade laws, so the export share does not cap what is for sale.)
    const free = { ...rules, politics: undefined };
    const spare = spareTable(state, free).HUN!.aluminium!;
    expect(spare).toBeGreaterThan(150);
    state.countries.HUN!.production = [{ equipment: 'bomber', arsenals: 10, efficiencyMilli: 500, progressMilli: 0 }];
    expect(spareTable(state, free).HUN!.aluminium).toBe(spare - 140);
  });

  it('warships need chromium for armour: a battleship short of it is built slower', () => {
    const run = (chromium: number) => {
      const session = new GameSession(start(), rules, land);
      const gbr = session.state.countries.GBR!;
      gbr.yardEfficiency = { battleship: 500 };
      gbr.resourceStock.chromium = chromium;
      session.issue({ type: 'shipyard.queue', country: 'GBR', kind: 'battleship' });
      session.advance(24 * 2);
      return session.state.countries.GBR!.shipQueue![0]!.progressMilli;
    };
    expect(run(0)).toBeLessThan(run(100000));
  });
});

describe('the computer buys what its lines lack', () => {
  it('Germany, short of aluminium for its aircraft, buys from a country with bauxite to spare', () => {
    const state = start();
    state.countries.DEU!.production = [{ equipment: 'bomber', arsenals: 12, efficiencyMilli: 500, progressMilli: 0 }];
    state.countries.DEU!.resourceStock.aluminium = 0;
    const orders = planTradeOrders(state, rules, 'DEU', land);
    const buy = orders.find((c) => c.type === 'trade.buy' && c.resource === 'aluminium');
    expect(buy).toBeDefined();
  });
});

describe('lend-lease of raw materials', () => {
  it('sends tonnes from the resource store to a country at war', () => {
    const session = new GameSession(start(), rules, land);
    openWar(session.state, 'CHN', 'JPN');
    session.state.countries.USA!.resourceStock.rubber = 10000;
    const china = session.state.countries.CHN!.resourceStock.rubber ?? 0;
    expect(session.issue({ type: 'diplomacy.lendLease', country: 'USA', target: 'CHN', equipment: 'rubber', amount: 3000 })).toEqual({ ok: true });
    const shipment = session.state.countries.USA!.lendLease![0]!;
    expect(shipment.raw).toBe(true);
    session.advance(24 * 40);
    const arrived = (session.state.countries.CHN!.resourceStock.rubber ?? 0) - china;
    expect(arrived).toBeGreaterThan(0);
    expect(session.state.countries.USA!.lendLease ?? []).toHaveLength(0);
    expect(arrived).toBeLessThanOrEqual(3000 + 1);
    expect(MILLI).toBe(1000);
  });
});

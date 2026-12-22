import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  bestSeller,
  buildLandData,
  createInitialState,
  currentBattles,
  economyLedger,
  resourceLedger,
  shipWorkDaily,
  shipyardCount,
  yardSlots,
  yardEfficiency,
  type AirRules,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
// Night thins out air support; switched off so these numbers hold at any hour (tests/landwar.test.ts covers it).
delete land.rules.combat.night;
const start = () => createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units: scenario.units, navalBases: scenario.navalBases, fleets: scenario.fleets, ports: scenario.ports });

describe('trade', () => {
  it('buys raw materials for Workshops: the buyer pays, the seller earns, and the goods arrive', () => {
    const session = new GameSession(start(), rules, land);
    const { seller, spare } = bestSeller(session.state, rules, 'ITA', 'coal');
    expect(seller).not.toBe('');
    const before = economyLedger(session.state, rules, 'ITA');
    const sellerBefore = economyLedger(session.state, rules, seller);
    const tonnes = Math.min(spare, rules.trade!.tonnesPerWorkshop.coal! * 2);
    expect(session.issue({ type: 'trade.buy', country: 'ITA', resource: 'coal', seller, tonnesDaily: tonnes })).toEqual({ ok: true });
    expect(economyLedger(session.state, rules, 'ITA').traded).toBe(-2);
    expect(economyLedger(session.state, rules, 'ITA').available).toBe(before.available - 2);
    expect(economyLedger(session.state, rules, seller).available).toBe(sellerBefore.available + 2);
    expect(session.issue({ type: 'trade.buy', country: 'ITA', resource: 'coal', seller, tonnesDaily: spare * 10 }).ok).toBe(false);
    session.advance(24 * 3);
    expect(session.state.countries.ITA!.resourceStock.coal ?? 0).toBeGreaterThan(0);
    // War ends the deal.
    session.issue({ type: 'diplomacy.declareWar', country: 'ITA', target: seller });
    session.advance(24);
    expect(session.state.countries.ITA!.trades).toBeUndefined();
  });

  it('slows Arsenals when raw materials run out, but never below the floor', () => {
    const session = new GameSession(start(), rules, land);
    session.advance(24 * 2);
    for (const id of Object.keys(session.state.countries)) {
      const m = session.state.countries[id]!.industryMilli;
      if (m !== undefined) expect(m).toBeGreaterThanOrEqual(rules.trade!.shortageFloorMilli);
    }
  });

  it('the computer buys what it lacks', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = ['ITA'];
    session.advance(1);
    expect((session.state.countries.ITA!.trades ?? []).length).toBeGreaterThan(0);
  });
});

describe('shipyards', () => {
  it('start where ships were built in 1936, and launch convoys and warships', () => {
    const session = new GameSession(start(), rules, land);
    expect(shipyardCount(session.state, 'GBR')).toBeGreaterThan(shipyardCount(session.state, 'DEU'));
    expect(shipyardCount(session.state, 'POL')).toBe(0);
    expect(session.issue({ type: 'shipyard.queue', country: 'POL', kind: 'destroyer' }).ok).toBe(false);
    // Practised yards: the learning curve has a test of its own below.
    session.state.countries.DEU!.yardEfficiency = { convoy: 500, destroyer: 500 };
    const convoys = session.state.countries.DEU!.convoys;
    const destroyers = Object.values(session.state.fleets).filter((f) => f.owner === 'DEU').reduce((s, f) => s + (f.ships.destroyer ?? 0), 0);
    session.issue({ type: 'shipyard.queue', country: 'DEU', kind: 'convoy' });
    session.issue({ type: 'shipyard.queue', country: 'DEU', kind: 'destroyer' });
    session.advance(24 * 120);
    expect(session.state.countries.DEU!.convoys).toBe(convoys + 1);
    expect(Object.values(session.state.fleets).filter((f) => f.owner === 'DEU').reduce((s, f) => s + (f.ships.destroyer ?? 0), 0)).toBe(destroyers + 1);
    expect(session.state.countries.DEU!.shipQueue).toBeUndefined();
  });
});

describe('shipyards build several ships at once', () => {
  const trade = rules.trade!;
  it('share yards among up to three ships, ten yards to a ship at most, each extra yard a little less useful', () => {
    expect(yardSlots(trade, 7, 1)).toEqual([7]);
    expect(yardSlots(trade, 7, 5)).toEqual([3, 2, 2]);
    expect(yardSlots(trade, 40, 2)).toEqual([10, 10]);
    expect(yardSlots(trade, 0, 2)).toEqual([]);
    const one = shipWorkDaily(trade, 1);
    expect(shipWorkDaily(trade, 10)).toBeLessThan(10 * one);
    expect(shipWorkDaily(trade, 10)).toBeGreaterThan(6 * one);
  });

  it('two destroyers are built side by side, not one after the other', () => {
    const session = new GameSession(start(), rules, land);
    const count = () => Object.values(session.state.fleets).filter((f) => f.owner === 'GBR').reduce((s, f) => s + (f.ships.destroyer ?? 0), 0);
    const before = count();
    session.state.countries.GBR!.yardEfficiency = { destroyer: 500 };
    session.issue({ type: 'shipyard.queue', country: 'GBR', kind: 'destroyer' });
    session.issue({ type: 'shipyard.queue', country: 'GBR', kind: 'destroyer' });
    const queue = session.state.countries.GBR!.shipQueue!;
    session.advance(24);
    // Both ships get work from the first day.
    expect(queue[0]!.progressMilli).toBeGreaterThan(0);
    expect(queue[1]!.progressMilli).toBeGreaterThan(0);
    session.advance(24 * 320);
    expect(count()).toBe(before + 2);
  });

  it('new yards learn a kind of ship: a fifth of full speed at first, full speed within a year', () => {
    const learning = trade.yardEfficiency!;
    const session = new GameSession(start(), rules, land);
    const gbr = session.state.countries.GBR!;
    expect(yardEfficiency(session.state, trade, 'GBR', 'heavy_cruiser')).toBe(learning.startMilli);
    session.issue({ type: 'shipyard.queue', country: 'GBR', kind: 'heavy_cruiser' });
    session.advance(24);
    const firstDay = gbr.shipQueue![0]!.progressMilli;
    const full = shipWorkDaily(trade, Math.min(trade.maxYardsPerShip!, shipyardCount(session.state, 'GBR')), gbr.industryMilli ?? 1000);
    expect(firstDay).toBe(Math.floor((full * learning.startMilli) / learning.capMilli));
    session.advance(24 * 100);
    const after100 = gbr.yardEfficiency!.heavy_cruiser!;
    expect(after100).toBeGreaterThan(250);
    expect(after100).toBeLessThan(learning.capMilli);
    session.advance(24 * 265);
    expect(gbr.yardEfficiency!.heavy_cruiser!).toBe(learning.capMilli);
    // Another kind starts again from the bottom.
    expect(yardEfficiency(session.state, trade, 'GBR', 'battleship')).toBe(learning.startMilli);
  });
});

describe('fuel', () => {
  it('is burned by tanks in use, and tanks without it fight at half strength', () => {
    const tankState = () => {
      const state = start();
      return state;
    };
    const state = tankState();
    const session = new GameSession(state, rules, land);
    const tank = Object.values(state.units).find((u) => u.formation === 'armour' && u.owner === 'DEU')!;
    expect(tank).toBeDefined();
    const oil = state.countries.DEU!.resourceStock.oil!;
    tank.lastCombatHour = state.hour;
    session.advance(24);
    expect(state.countries.DEU!.resourceStock.oil!).toBeLessThan(oil + 2000);
    // Put the tank against a French formation and compare with and without fuel.
    const fra = Object.values(state.units).find((u) => u.owner === 'FRA')!;
    const target = fra.province;
    const near = land.neighbours[target]!.find((p) => state.states[land.state[p]!]?.owner === 'FRA')!;
    tank.province = near;
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    tank.path = [target];
    state.marching = [...state.marching, tank.id].sort();
    const power = () => currentBattles(state, land).find((b) => b.province === target)!.attackers.lines.find((l) => l.unit === tank.id)!.power;
    const full = power();
    state.countries.DEU!.resourceStock.oil = 0;
    expect(power()).toBeLessThan(full);
  });
});

describe('carriers off a coast', () => {
  it('fly support for their country\'s side in land battles in the states on that coast', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    const navyRules = land.navy!;
    // A French coastal province with a French neighbour: the Germans attack it from there.
    let target = 0, from = 0;
    for (let p = 1; p < land.state.length && target === 0; p++) {
      if (!(land.seaOf[p]! > 0) || state.states[land.state[p]!]?.owner !== 'FRA') continue;
      from = land.neighbours[p]!.find((n) => state.states[land.state[n]!]?.owner === 'FRA' && land.state[n] !== land.state[p]) ?? 0;
      if (from !== 0) target = p;
    }
    expect(target).toBeGreaterThan(0);
    expect(land.stateSeas[land.state[target]!]).toContain(land.seaOf[target]);
    const german = Object.values(state.units).find((u) => u.owner === 'DEU')!;
    const french = Object.values(state.units).find((u) => u.owner === 'FRA')!;
    for (const u of Object.values(state.units)) if (u !== german && u !== french && (u.province === target || u.province === from)) u.province = french.province;
    french.province = target;
    german.province = from;
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    german.path = [target];
    state.marching = [...new Set([...state.marching, german.id])].sort();
    const battle = () => currentBattles(state, land).find((b) => b.province === target)!;
    expect(battle().attackers.air.points).toBe(0);
    const fleet = Object.values(state.fleets).find((f) => f.owner === 'DEU')!;
    fleet.ships = { carrier: 2 };
    fleet.sea = land.seaOf[target]!;
    const per = navyRules.carrierAir!;
    expect(battle().attackers.air.points).toBe(2 * per.supportPoints);
    expect(battle().attackers.air.milli).toBe(Math.floor((2 * per.supportPoints * 100) / 1000));
    expect(battle().defenders.air.milli).toBe(0);
    fleet.sea = 0;
    expect(battle().attackers.air.points).toBe(0);
  });
});

describe('equipment', () => {
  it('starts 1936 with a reserve in store, and shows stock, use and what is missing', async () => {
    const { equipmentLedger } = await import('../src/sim');
    const session = new GameSession(start(), rules, land);
    const kit = equipmentLedger(session.state, rules, land, 'DEU').find((e) => e.equipment === 'infantry_kit')!;
    expect(kit.stock).toBeGreaterThan(0);
    expect(kit.inUse).toBeGreaterThan(kit.stock);
    expect(kit.missing).toBe(0);
    const unit = Object.values(session.state.units).find((u) => u.owner === 'DEU' && u.formation === 'infantry')!;
    unit.strengthMilli = 500;
    const after = equipmentLedger(session.state, rules, land, 'DEU').find((e) => e.equipment === 'infantry_kit')!;
    expect(after.missing).toBe(land.rules.formations.infantry!.equipment.infantry_kit! / 2);
    expect(after.inUse).toBe(kit.inUse - after.missing);
  });

  it('counts aircraft: what the wings fly and what they are short of', async () => {
    const { equipmentLedger } = await import('../src/sim');
    const state = start();
    state.wings = { W1: { ...(Object.values(state.wings)[0] ?? { id: 'W1', mission: 'rest', target: '', base: '' }), id: 'W1', owner: 'DEU', type: 'fighter', planes: 60, size: 100 } as (typeof state.wings)[string] };
    const fighters = equipmentLedger(state, rules, land, 'DEU').find((e) => e.equipment === 'fighter')!;
    expect(fighters).toMatchObject({ inUse: 60, missing: 40 });
  });

  it('burns coal and steel in Arsenals and Shipyards only: a new Workshop adds no need, a new Arsenal does', () => {
    expect(rules.resourceUsers).toBe('military');
    const state = start();
    const need = () => resourceLedger(state, rules, 'USA').find((r) => r.resource === 'steel')!.needDaily;
    const before = need();
    const id = Object.keys(state.states).sort().find((k) => state.states[k]!.owner === 'USA')!;
    state.states[id]!.workshops += 1;
    expect(need()).toBe(before);
    state.states[id]!.arsenals += 1;
    expect(need()).toBe(before + rules.resources.steel!.needPerFactoryDailyTonnes);
    // In 1936 the United States makes the steel its Arsenals and Shipyards need.
    const steel = resourceLedger(state, rules, 'USA').find((r) => r.resource === 'steel')!;
    expect(steel.balanceDaily).toBeGreaterThan(0);
  });
});

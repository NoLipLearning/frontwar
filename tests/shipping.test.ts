import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MILLI,
  buildLandData,
  createInitialState,
  fingerprint,
  openWar,
  planWay,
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
const start = () => createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: [], navalBases: scenario.navalBases, fleets: scenario.fleets, ports: scenario.ports });

describe('the way goods travel', () => {
  it('goes overland between neighbours and by sea across an ocean', () => {
    const state = start();
    expect(planWay(state, land, 'DEU', 'ITA').link).toBe('land');
    const sea = planWay(state, land, 'USA', 'JPN');
    expect(sea.link).toBe('sea');
    expect(sea.route.length).toBeGreaterThan(1);
    expect(sea.km).toBeGreaterThan(3000);
  });

  it('a war in between closes the land way', () => {
    const state = start();
    // Switzerland sits between Germany and Italy only in part; close the way by putting France and
    // Austria, Switzerland and Yugoslavia at war with Italy is too much: check the rule directly.
    const session = new GameSession(state, rules, land);
    openWar(session.state, 'AUT', 'ITA');
    openWar(session.state, 'CHE', 'ITA');
    openWar(session.state, 'FRA', 'ITA');
    openWar(session.state, 'YUG', 'ITA');
    expect(['sea', 'none']).toContain(planWay(session.state, land, 'DEU', 'ITA').link);
  });
});

describe('trade by convoy', () => {
  const japanBuysOil = () => {
    const session = new GameSession(start(), rules, land);
    const tonnes = rules.trade!.tonnesPerWorkshop.oil!;
    session.state.countries.USA!.resourceStock.oil = tonnes * 100;
    session.state.countries.JPN!.resourceStock.oil = 0;
    expect(session.issue({ type: 'trade.buy', country: 'JPN', resource: 'oil', seller: 'USA', tonnesDaily: tonnes })).toEqual({ ok: true });
    return { session, tonnes };
  };

  it('ties up the buyer\'s convoys on a sea way and delivers in full in peace', () => {
    const { session, tonnes } = japanBuysOil();
    session.advance(24 * 2);
    const deal = session.state.countries.JPN!.trades![0]!;
    expect(deal.link).toBe('sea');
    expect(deal.convoys).toBeGreaterThanOrEqual(2);
    expect(deal.arrivedMilli).toBe(MILLI);
    expect(session.state.countries.JPN!.resourceStock.oil).toBeGreaterThanOrEqual(tonnes);
  });

  it('carries less with too few convoys, and nothing with none', () => {
    const { session } = japanBuysOil();
    session.advance(24);
    const deal = session.state.countries.JPN!.trades![0]!;
    session.state.countries.JPN!.convoys = Math.floor(deal.convoys! / 2);
    session.advance(24);
    expect(deal.arrivedMilli).toBeLessThan(MILLI);
    expect(deal.arrivedMilli).toBeGreaterThan(0);
    session.state.countries.JPN!.convoys = 0;
    session.advance(24);
    expect(session.state.countries.JPN!.trades![0]!.arrivedMilli).toBe(0);
  });

  it('arrives short through a contested sea, and the raiders sink convoys', () => {
    const run = () => {
      const { session } = japanBuysOil();
      session.advance(24);
      const deal = session.state.countries.JPN!.trades![0]!;
      openWar(session.state, 'CHN', 'JPN');
      // A Chinese submarine pack waits on the route.
      const raider = Object.values(session.state.fleets).find((f) => f.owner === 'CHN') ?? Object.values(session.state.fleets).find((f) => f.owner === 'GBR')!;
      raider.owner = 'CHN';
      raider.ships = { submarine: 20 };
      raider.sea = deal.route![Math.floor(deal.route!.length / 2)]!;
      const before = session.state.countries.JPN!.convoys;
      // A route loses at most half a percent of its convoys a day in a zone: give it a season.
      session.advance(24 * 90);
      return { deal: session.state.countries.JPN!.trades![0]!, sunk: session.state.countries.JPN!.convoysSunk, before, after: session.state.countries.JPN!.convoys, print: fingerprint(session.state) };
    };
    const a = run();
    expect(a.deal.arrivedMilli).toBeLessThan(MILLI);
    expect(a.sunk).toBeGreaterThan(0);
    expect(a.after).toBeLessThan(a.before);
    expect(run().print).toBe(a.print);
  });

  it('feeds industry with what it brings in: a country living on imports does not count as empty', () => {
    const session = new GameSession(start(), rules, land);
    const { ITA, DEU } = session.state.countries;
    // Nothing in store, but every tonne Italy's plants burn is on order.
    const plants = Object.values(session.state.states).filter((s) => s.owner === 'ITA').reduce((n, s) => n + s.arsenals + (s.shipyards ?? 0), 0);
    for (const resource of ['coal', 'steel']) {
      const tonnesDaily = plants * rules.resources[resource]!.needPerFactoryDailyTonnes;
      ITA!.resourceStock[resource] = 0;
      DEU!.resourceStock[resource] = tonnesDaily * 1000;
      (ITA!.trades ??= []).push({ resource, seller: 'DEU', tonnesDaily });
    }
    session.advance(24 * 15);
    expect(ITA!.industryMilli ?? MILLI).toBeGreaterThan(900);
    // The week the ships stop, the shortage shows.
    delete ITA!.trades;
    session.advance(24 * 14);
    expect(ITA!.industryMilli).toBe(rules.trade!.shortageFloorMilli);
  });

  it('overland trade needs no convoys', () => {
    const session = new GameSession(start(), rules, land);
    session.state.countries.DEU!.resourceStock.coal = 10_000_000;
    expect(session.issue({ type: 'trade.buy', country: 'ITA', resource: 'coal', seller: 'DEU', tonnesDaily: 20000 }).ok).toBe(true);
    session.advance(24);
    const deal = session.state.countries.ITA!.trades![0]!;
    expect(deal.link).toBe('land');
    expect(deal.convoys).toBe(0);
    expect(deal.arrivedMilli).toBe(MILLI);
  });
});

describe('lend-lease as a stream', () => {
  const setup = () => {
    const session = new GameSession(start(), rules, land);
    openWar(session.state, 'JPN', 'CHN');
    session.state.countries.USA!.stockpile.infantry_kit = 3000;
    const before = session.state.countries.CHN!.stockpile.infantry_kit ?? 0;
    expect(session.issue({ type: 'diplomacy.lendLease', country: 'USA', target: 'CHN', equipment: 'infantry_kit', amount: 900 })).toEqual({ ok: true });
    return { session, before };
  };

  it('leaves the sender\'s store a little each day and arrives over a month', () => {
    const { session, before } = setup();
    const stream = rules.politics!.lendLease!.stream!;
    session.advance(24);
    const shipment = session.state.countries.USA!.lendLease![0]!;
    expect(shipment.daily).toBe(900 / stream.streamDays);
    expect(shipment.link).toBe('sea');
    expect(session.state.countries.CHN!.stockpile.infantry_kit).toBe(before + 30);
    expect(session.state.countries.USA!.stockpile.infantry_kit).toBe(2970);
    session.advance(24 * 40);
    expect(session.state.countries.USA!.lendLease).toBeUndefined();
    expect(session.state.countries.CHN!.stockpile.infantry_kit).toBe(before + 900);
    expect(session.state.countries.USA!.stockpile.infantry_kit).toBe(2100);
  });

  it('stops when the receiver makes peace, and can be stopped by hand', () => {
    const { session } = setup();
    session.advance(24 * 2);
    expect(session.issue({ type: 'diplomacy.stopLendLease', country: 'USA', index: 0 }).ok).toBe(true);
    session.advance(24);
    expect(session.state.countries.USA!.lendLease).toBeUndefined();
    session.issue({ type: 'diplomacy.lendLease', country: 'USA', target: 'CHN', equipment: 'infantry_kit', amount: 300 });
    session.issue({ type: 'diplomacy.makePeace', country: 'JPN', target: 'CHN' });
    session.advance(24 * 2);
    expect(session.state.countries.USA!.lendLease).toBeUndefined();
  });
});

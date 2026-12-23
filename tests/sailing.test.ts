import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  closedStrait,
  portsTowards,
  createInitialState,
  newFleet,
  sailDays,
  holders,
  armyContacts,
  supplyLineOf,
  supplyTable,
  type AirRules,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
land.commanders = { DEU: [{ name: 'Test General', skill: 3 }] };
const ship = land.rules.landings!.ship!;
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const ports: number[] = [...new Set<number>([...scenario.ports.map((p: { province: number }) => p.province), ...scenario.navalBases.map((b: { province: number }) => b.province)])].sort((a, b) => a - b);

/** Provinces reachable from one over ground its owner holds in 1936. */
const groundOf = (from: number) => {
  const owner = ownerOf(from), seen = new Set([from]), queue = [from];
  while (queue.length > 0) for (const n of land.neighbours[queue.pop()!]!) if (!seen.has(n) && ownerOf(n) === owner) { seen.add(n); queue.push(n); }
  return seen;
};
const berlin = scenario.countries.find((c: { id: string }) => c.id === 'DEU').capital as number;
const reich = groundOf(berlin);
// East Prussia: German ground cut off from the rest of Germany by Poland and the Free City.
const eastPrussiaPort = ports.find((p) => ownerOf(p) === 'DEU' && !reich.has(p) && land.seaOf[p]! > 0)!;
const homePort = ports.find((p) => reich.has(p) && land.seaOf[p]! > 0 && sailDays(land, p, eastPrussiaPort) > 0)!;

const setup = (province: number) => {
  const state = createInitialState({
    seed: 3,
    countries: scenario.countries,
    states: scenario.states,
    units: [{ owner: 'DEU', formation: 'infantry', province }],
    navalBases: scenario.navalBases,
    ports: scenario.ports,
  });
  const session = new GameSession(state, rules, land);
  return { state, session, unit: Object.values(state.units)[0] as UnitState };
};

describe('sailing between ports of your own', () => {
  it('carries a formation from a home port to a port across the water after loading and the voyage', () => {
    expect(eastPrussiaPort).toBeGreaterThan(0);
    expect(homePort).toBeGreaterThan(0);
    const { state, session, unit } = setup(homePort);
    const days = sailDays(land, homePort, eastPrussiaPort);
    expect(days).toBeGreaterThan(ship.prepDays);
    expect(session.issue({ type: 'unit.sail', country: 'DEU', unit: unit.id, to: eastPrussiaPort })).toEqual({ ok: true });
    expect(state.landings?.[0]?.by).toBe('ship');
    // On board it takes no other orders.
    expect(session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path: [land.neighbours[homePort]![0]!] }).ok).toBe(false);
    session.advance(24 * days - 2);
    expect(unit.province).toBe(homePort);
    session.advance(3);
    expect(unit.province).toBe(eastPrussiaPort);
    expect(unit.organisationMilli).toBeLessThanOrEqual(ship.arriveOrgMilli);
    expect(state.landings).toBeUndefined();
  });

  it('only sails from and to ports of your own', () => {
    const inland = [...reich].find((p) => !ports.includes(p))!;
    const { session, unit } = setup(inland);
    expect(session.issue({ type: 'unit.sail', country: 'DEU', unit: unit.id, to: eastPrussiaPort }).ok).toBe(false);
    const there = setup(homePort);
    const foreign = ports.find((p) => ownerOf(p) === 'POL' && land.seaOf[p]! > 0)!;
    expect(there.session.issue({ type: 'unit.sail', country: 'DEU', unit: there.unit.id, to: foreign }).ok).toBe(false);
  });

  it('loses strength and stays home when enemy warships hold the sea where it would come in', () => {
    const { state, session, unit } = setup(homePort);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'SUN' });
    const soviet = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'SUN')!;
    state.fleets['F-sun'] = { ...newFleet('F-sun', 'SUN', soviet, { battleship: 4 }), sea: land.seaOf[eastPrussiaPort]! };
    expect(session.issue({ type: 'unit.sail', country: 'DEU', unit: unit.id, to: eastPrussiaPort })).toEqual({ ok: true });
    const before = unit.strengthMilli;
    session.advance(24 * sailDays(land, homePort, eastPrussiaPort) + 1);
    expect(unit.province).toBe(homePort);
    expect(unit.strengthMilli).toBe(before - ship.sunkStrengthMilli);
  });

  it('an army whose whole line is across the water marches to a port and sails to it', () => {
    // At war with Lithuania, whose only border with Germany is East Prussia's.
    const inland = [...reich].find((p) => !ports.includes(p) && land.seaOf[p] === 0)!;
    const { state, session, unit } = setup(inland);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'LTU' });
    expect(session.issue({ type: 'army.create', country: 'DEU', units: [unit.id] })).toEqual({ ok: true });
    const army = Object.values(state.armies)[0]!;
    expect(session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'LTU', sector: [] })).toEqual({ ok: true });
    let sailed = false;
    for (let day = 0; day < 60 && !groundOf(eastPrussiaPort).has(unit.province); day++) {
      session.advance(24);
      if (state.landings?.some((l) => l.unit === unit.id && l.by === 'ship')) sailed = true;
    }
    expect(sailed).toBe(true);
    expect(groundOf(eastPrussiaPort).has(unit.province)).toBe(true);
  });

  it('an army does not sail into a sea an enemy fleet holds, and goes once it is clear', () => {
    const inland = [...reich].sort((a, b) => a - b).find((p) => !ports.includes(p) && ownerOf(p) === 'DEU')!;
    const { state, session, unit } = setup(inland);
    const from = scenario.navalBases.find((b: { province: number }) => ownerOf(b.province) === 'GBR').province;
    const fleet = (state.fleets['F-foe'] = newFleet('F-foe', 'GBR', from, { battleship: 4 }));
    fleet.sea = land.seaOf[eastPrussiaPort]!;
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'LTU' });
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
    session.issue({ type: 'army.create', country: 'DEU', units: [unit.id] });
    const army = Object.values(state.armies)[0]!;
    session.issue({ type: 'army.front', country: 'DEU', army: army.id, enemy: 'LTU', sector: [] });
    for (let day = 0; day < 40; day++) {
      session.advance(24);
      fleet.sea = land.seaOf[eastPrussiaPort]!;
      expect(state.landings ?? []).toEqual([]);
    }
    expect(unit.strengthMilli).toBe(1000);
    delete state.fleets['F-foe'];
    for (let day = 0; day < 40 && !state.landings; day++) session.advance(24);
    expect(state.landings?.[0]?.by).toBe('ship');
  });

  it('troop ships do not run past a strait the enemy holds, until their side takes it', () => {
    const { state } = setup(homePort);
    const [sound] = land.rules.landings!.straits!, northSea = 97, baltic = 95;
    expect(sound!.gates.map((g) => ownerOf(g)).sort()).toEqual(['DEU', 'DNK']);
    // At peace everyone passes; at war with Germany, Britain does not, nor may it land beyond the Sound.
    expect(closedStrait(state, land, 'GBR', northSea, baltic)).toBeUndefined();
    new GameSession(state, rules, land).issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' });
    state.wars = ['DEU|GBR'];
    expect(closedStrait(state, land, 'GBR', northSea, baltic)).toBe('danish');
    expect(closedStrait(state, land, 'GBR', northSea, 123)).toBeUndefined();
    expect(portsTowards(state, land, 'GBR', eastPrussiaPort)).toEqual([]);
    // Germany's own ships use the canal at Kiel.
    expect(closedStrait(state, land, 'DEU', baltic, northSea)).toBeUndefined();
    state.control[sound!.gates[0]!] = 'GBR';
    expect(closedStrait(state, land, 'GBR', northSea, baltic)).toBeUndefined();
    expect(portsTowards(state, land, 'GBR', eastPrussiaPort).length).toBeGreaterThan(0);
  });

  it('an army facing an enemy only an ally borders sails to the ally\'s port, takes its place on the ally\'s front and is supplied there', () => {
    const london = scenario.countries.find((c: { id: string }) => c.id === 'GBR').capital as number;
    const britain = groundOf(london);
    const inland = [...britain].sort((a, b) => a - b).find((p) => !ports.includes(p))!;
    const state = createInitialState({
      seed: 3,
      countries: scenario.countries,
      states: scenario.states,
      units: [{ owner: 'GBR', formation: 'infantry', province: inland }],
      navalBases: scenario.navalBases,
      ports: scenario.ports,
    });
    const session = new GameSession(state, rules, land);
    const unit = Object.values(state.units)[0] as UnitState;
    // France lets Britain through, as allies do.
    state.diplomacy.accessGrants = ['GBR>FRA'];
    state.diplomacy.access = { 'GBR>FRA': 1 };
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' });
    const contacts = armyContacts(state, land, holders(state, land), 'GBR').filter((c) => c.enemy === 'DEU');
    expect(contacts.length).toBeGreaterThan(0);
    expect(contacts.every((c) => ownerOf(c.own) === 'FRA')).toBe(true);
    expect(session.issue({ type: 'army.create', country: 'GBR', units: [unit.id] })).toEqual({ ok: true });
    const army = Object.values(state.armies)[0]!;
    expect(session.issue({ type: 'army.front', country: 'GBR', army: army.id, enemy: 'DEU', sector: [] })).toEqual({ ok: true });
    const front = new Set(contacts.map((c) => c.own));
    let sailed = false;
    for (let day = 0; day < 60 && !front.has(unit.province); day++) {
      session.advance(24);
      if (state.landings?.some((l) => l.unit === unit.id && l.by === 'ship')) sailed = true;
    }
    expect(sailed).toBe(true);
    expect(front.has(unit.province)).toBe(true);
    // Fed by sea from home through a French port, not cut off.
    const line = supplyLineOf(supplyTable(state, land), land, unit)!;
    expect(line.link).toBe('sea');
    expect(ownerOf(line.farPort)).toBe('FRA');
  });

  it('keeps a home guard while the enemy has a fleet that could land an army', () => {
    const london = scenario.countries.find((c: { id: string }) => c.id === 'GBR').capital as number;
    const britain = [...groundOf(london)].sort((a, b) => a - b);
    const inland = britain.filter((p) => !ports.includes(p)).slice(0, 10);
    const state = createInitialState({
      seed: 3,
      countries: scenario.countries,
      states: scenario.states,
      units: inland.map((province) => ({ owner: 'GBR', formation: 'infantry', province })),
      navalBases: scenario.navalBases,
      ports: scenario.ports,
    });
    state.fleets['F-foe'] = newFleet('F-foe', 'DEU', scenario.navalBases.find((b: { country?: string; owner?: string; province: number }) => ownerOf(b.province) === 'DEU').province, { destroyer: ship.threatShips! });
    const session = new GameSession(state, rules, land);
    state.diplomacy.accessGrants = ['GBR>FRA'];
    state.diplomacy.access = { 'GBR>FRA': 1 };
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' });
    const ids = Object.keys(state.units).sort();
    expect(session.issue({ type: 'army.create', country: 'GBR', units: ids })).toEqual({ ok: true });
    const army = Object.values(state.armies)[0]!;
    expect(session.issue({ type: 'army.front', country: 'GBR', army: army.id, enemy: 'DEU', sector: [] })).toEqual({ ok: true });
    session.advance(24 * 40);
    const home = ids.filter((id) => state.units[id] && ownerOf(state.units[id]!.province) === 'GBR').length;
    const abroad = ids.length - home;
    // Some went to France, but four of the ten stayed home.
    expect(abroad).toBeGreaterThan(0);
    expect(home).toBeGreaterThanOrEqual(Math.ceil((ids.length * ship.homeKeepMilli!) / 1000));
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MILLI,
  STATE_VERSION,
  buildLandData,
  deployProvince,
  createInitialState,
  deriveFormation,
  formationRule,
  loadGame,
  orgLossFor,
  planTrainingOrders,
  leanToScarce,
  routeLossMilli,
  saveGame,
  type Command,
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
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const provinceOf = (owner: string) => world.provinces.find((p) => ownerOf(p.id) === owner)!.id;

const setup = (units: { owner: string; formation: string; province: number }[] = []) => {
  const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units, navalBases: scenario.navalBases, ports: scenario.ports });
  const session = new GameSession(state, rules, land);
  return { session, state, units: Object.values(state.units) as UnitState[] };
};
const ok = (session: GameSession, command: Command) => {
  const result = session.issue(command);
  expect(result).toEqual({ ok: true });
};
const lightInfantry = { battalions: { infantry: 6 }, support: { recon: 1 } };

describe('designs', () => {
  it('the standard infantry division matches the 1936 armies: nine battalions and an artillery regiment', () => {
    const infantry = land.rules.formations.infantry!;
    expect(land.rules.standardFormations.infantry!.battalions).toEqual({ infantry: 9, artillery: 2 });
    expect(infantry).toMatchObject({ unitType: 'infantry', width: 20, attack: 60, defence: 100, speedKmPerDay: 30, supplyMilli: MILLI });
    expect(infantry.men).toBeGreaterThan(14_000);
    expect(infantry.men).toBeLessThan(16_000);
  });

  it('adds up its parts: speed of the slowest, organisation the average, the strongest kind of ground row', () => {
    const mixed = deriveFormation(land.rules, { battalions: { light_armour: 2, motorised: 2, artillery: 1 }, support: {} });
    const b = land.rules.battalions;
    expect(mixed.speedKmPerDay).toBe(b.artillery!.speedKmPerDay);
    expect(mixed.width).toBe(2 * b.light_armour!.width + 2 * b.motorised!.width + b.artillery!.width);
    expect(mixed.organisation).toBe(Math.floor((2 * b.light_armour!.organisation + 2 * b.motorised!.organisation + b.artillery!.organisation) / 5));
    expect(mixed.unitType).toBe('armour');
    expect(mixed.equipment.light_tank).toBe(2 * b.light_armour!.equipment.light_tank!);
    expect(mixed.trainingDays).toBe(b.light_armour!.trainingDays);
    expect(deriveFormation(land.rules, { battalions: { mountaineers: 4, artillery: 1 }, support: {} }).unitType).toBe('mountain_infantry');
    // A logistics company cuts supply use.
    const plain = deriveFormation(land.rules, lightInfantry);
    const fed = deriveFormation(land.rules, { ...lightInfantry, support: { recon: 1, logistics: 1 } });
    expect(fed.supplyMilli).toBeLessThan(plain.supplyMilli);
  });

  it('checks a design before saving it', () => {
    const { session, state } = setup();
    const bad = (battalions: Record<string, number>, support: Record<string, number> = {}, name = 'Test') =>
      session.issue({ type: 'template.create', country: 'DEU', name, battalions, support }).ok;
    expect(bad({})).toBe(false);
    expect(bad({ infantry: 26 })).toBe(false);
    expect(bad({ cannons: 1 })).toBe(false);
    expect(bad({ infantry: 1.5 })).toBe(false);
    expect(bad({ infantry: 3 }, { recon: 2 })).toBe(false);
    expect(bad({ infantry: 3 }, {}, '')).toBe(false);
    expect(Object.keys(state.templates)).toEqual([]);
    ok(session, { type: 'template.create', country: 'DEU', name: 'Light Division', ...lightInfantry, battalions: { ...lightInfantry.battalions, artillery: 0 } });
    expect(state.templates.T0000001).toEqual({ id: 'T0000001', owner: 'DEU', name: 'Light Division', battalions: { infantry: 6 }, support: { recon: 1 } });
    expect(formationRule(state, land, 'T0000001')!.width).toBe(12);
    // Another country cannot use or change it.
    expect(session.issue({ type: 'template.edit', country: 'FRA', template: 'T0000001', name: 'Mine', ...lightInfantry }).ok).toBe(false);
    expect(session.issue({ type: 'training.add', country: 'FRA', template: 'T0000001', province: provinceOf('FRA'), count: 1 }).ok).toBe(false);
  });
});

describe('recruiting', () => {
  const train = (stock: Record<string, number>) => {
    const { session, state } = setup();
    const country = state.countries.DEU!;
    country.stockpile = { ...stock };
    const province = provinceOf('DEU');
    const before = country.manpower;
    ok(session, { type: 'training.add', country: 'DEU', template: 'infantry', province, count: 1 });
    return { session, state, country, province, before };
  };
  const full = () => ({ ...land.rules.formations.infantry!.equipment });

  it('takes the field on a subject\'s soil when it was ordered there, not back in the capital', () => {
    const { session, state } = setup();
    state.countries.XMC!.overlord = 'JPN';
    const there = provinceOf('XMC');
    ok(session, { type: 'training.add', country: 'JPN', template: 'infantry', province: there, count: 1 });
    const order = state.countries.JPN!.training[0]!;
    expect(deployProvince(state, land, 'JPN', order)).toBe(there);
    // Once the subject is its own master, the division forms up at home.
    state.countries.XMC!.overlord = '';
    expect(deployProvince(state, land, 'JPN', order)).toBe(state.countries.JPN!.capital);
  });

  it('takes the men at once and the equipment as it trains, then takes the field', () => {
    const { session, state, country, province, before } = train(full());
    const rule = land.rules.formations.infantry!;
    expect(country.manpower).toBe(before - rule.men);
    expect(country.training[0]!.daysLeft).toBe(rule.trainingDays);
    const units = Object.keys(state.units).length;
    session.advance(24);
    expect(country.stockpile.infantry_kit ?? 0).toBe(0);
    session.advance(24 * (rule.trainingDays - 2));
    expect(country.training.length).toBe(1);
    session.advance(24);
    expect(country.training.length).toBe(0);
    expect(Object.keys(state.units).length).toBe(units + 1);
    const fresh = Object.values(state.units).at(-1)!;
    expect(fresh).toMatchObject({ owner: 'DEU', formation: 'infantry', province, strengthMilli: MILLI });
  });

  it('waits for equipment once trained, and can be sent out early with what it has', () => {
    const half = Object.fromEntries(Object.entries(full()).map(([k, v]) => [k, v / 2]));
    const { session, state, country } = train(half);
    const rule = land.rules.formations.infantry!;
    session.advance(24 * (rule.trainingDays + 5));
    expect(country.training.length).toBe(1);
    expect(session.issue({ type: 'training.deploy', country: 'DEU', index: 0 }).ok).toBe(true);
    const fresh = Object.values(state.units).at(-1)!;
    expect(fresh.strengthMilli).toBe(500);
  });

  it('cannot send out a formation still in training, or one with nothing to fight with', () => {
    const { session, country } = train({});
    expect(session.issue({ type: 'training.deploy', country: 'DEU', index: 0 }).ok).toBe(false);
    session.advance(24 * (land.rules.formations.infantry!.trainingDays + 1));
    expect(session.issue({ type: 'training.deploy', country: 'DEU', index: 0 }).ok).toBe(false);
    expect(country.training.length).toBe(1);
  });

  it('cancelling hands back the men and the equipment', () => {
    const { session, country, before } = train(full());
    session.advance(24);
    ok(session, { type: 'training.cancel', country: 'DEU', index: 0 });
    expect(country.manpower).toBeGreaterThanOrEqual(before);
    expect(country.stockpile).toMatchObject(full());
  });

  it('needs manpower and the country\'s own soil', () => {
    const { session, state } = setup();
    state.countries.DEU!.manpower = 100;
    expect(session.issue({ type: 'training.add', country: 'DEU', template: 'infantry', province: provinceOf('DEU'), count: 1 }).ok).toBe(false);
    state.countries.DEU!.manpower = 10_000_000;
    expect(session.issue({ type: 'training.add', country: 'DEU', template: 'infantry', province: provinceOf('FRA'), count: 1 }).ok).toBe(false);
  });

  it('manpower grows on the first of each month', () => {
    const { session, state } = setup();
    const country = state.countries.DEU!;
    const start = country.manpower;
    session.advance(24 * 31);
    expect(country.manpower).toBe(start + Math.floor((country.recruitable * land.rules.manpower.growthYearlyMilli) / (12 * MILLI)));
  });

  it('at war the pool refills from the men not yet mobilised, never past the recruitable total', () => {
    const { session, state } = setup();
    const country = state.countries.DEU!;
    state.wars.push('DEU|FRA');
    country.manpower = 0;
    session.advance(24 * 31);
    const peace = Math.floor((country.recruitable * land.rules.manpower.growthYearlyMilli) / (12 * MILLI));
    expect(country.manpower).toBeGreaterThan(peace);
    expect(country.manpower).toBeLessThanOrEqual(country.recruitable);
  });

  it('one submarine sinks only a sliver of a convoy a day, so a big pool survives a month', () => {
    const { state } = setup();
    state.wars.push('FRA|GBR');
    const raid = new Map([['r|GBR|-5', land.rules.convoys.raidPerSubmarineMilli]]);
    const loss = routeLossMilli(state, raid, 'FRA', [-5], 100);
    expect(loss).toBeLessThanOrEqual(60);
  });

  it('raiders sink only so much in a zone each day, however many routes cross it', () => {
    const { state } = setup();
    state.wars.push('FRA|GBR');
    const raid = new Map([['r|GBR|-5', 1000], ['e|FRA|-5', 200]]);
    const first = routeLossMilli(state, raid, 'FRA', [-5, -6], 100);
    const second = routeLossMilli(state, raid, 'FRA', [-5], 100);
    expect(first).toBe(800);
    expect(second).toBe(0);
    // However strong the raiders, a route loses at most its share of the convoys sailing it in a zone.
    const swarm = new Map([['r|GBR|-5', 100000]]);
    expect(routeLossMilli(state, swarm, 'FRA', [-5], 30, 5)).toBe(150);
  });

  it('a glutted line gives up Arsenals to the kind that is short', () => {
    const needs = { rifles: 100, guns: 10 };
    const store = { rifles: 1000, guns: 10 };
    const plain = { rifles: 10, guns: 10 };
    leanToScarce(plain, store, needs, 20, 0);
    const targets = { rifles: 10, guns: 10 };
    leanToScarce(targets, { rifles: 1000, guns: 10 }, { rifles: 100, guns: 10 }, 20, 8000);
    // Rifles' store is worth 10 divisions, guns 1: the glut limit of 8 moves Arsenals to guns.
    expect(targets.rifles).toBeLessThan(10);
    expect(targets.guns).toBeGreaterThan(10);
    expect(plain.rifles).toBeLessThan(10);
    const calm = { rifles: 10, guns: 10 };
    leanToScarce(calm, { rifles: 700, guns: 60 }, needs, 20, 8000);
    expect(calm).toEqual({ rifles: 10, guns: 10 });
  });

  it('a line given extra Arsenals keeps them until its store catches up, so lines do not swing monthly', () => {
    const needs = { rifles: 100, guns: 10, kits: 10 };
    // Guns got 4 extra Arsenals last month and their store is still behind: they keep them.
    const held = { rifles: 10, guns: 5, kits: 5 };
    leanToScarce(held, { rifles: 1000, guns: 50, kits: 400 }, needs, 20, 0, { rifles: 6, guns: 9, kits: 5 });
    expect(held.guns).toBe(9);
    expect(held.rifles + held.guns + held.kits).toBe(20);
    // Caught up: the plain share comes back.
    const back = { rifles: 10, guns: 5, kits: 5 };
    leanToScarce(back, { rifles: 1000, guns: 900, kits: 1000 }, needs, 20, 0, { rifles: 6, guns: 9, kits: 5 });
    expect(back.guns).toBe(5);
  });

  it('the computer arms at peace once the world is uneasy, within what its industry, men and equipment allow', () => {
    const { state } = setup();
    const ai = land.rules.training.ai!;
    const infantry = formationRule(state, land, 'infantry')!;
    const add = (count: number) => [{ type: 'training.add', country: 'DEU', template: 'infantry', province: state.countries.DEU!.capital, count }];
    // No tanks or lorries in store, so only infantry.
    for (const kind of ['light_tank', 'medium_tank', 'heavy_tank', 'motor_transport']) state.countries.DEU!.stockpile[kind] = 0;
    // A quiet world: nobody arms.
    state.diplomacy.alarmMilli = 0;
    expect(planTrainingOrders(state, land, 'DEU', { factories: 60, army: 37 })).toEqual([]);
    state.diplomacy.alarmMilli = ai.peaceMinAlarmMilli.default!;
    expect(planTrainingOrders(state, land, 'DEU', { factories: 60, army: 37 })).toEqual(add(ai.queueAtPeace));
    // Three divisions for every two factories, and no more.
    expect(planTrainingOrders(state, land, 'DEU', { factories: 26, army: 37 })).toEqual(add(2));
    expect(planTrainingOrders(state, land, 'DEU', { factories: 20, army: 37 })).toEqual([]);
    // Never more than there is equipment for.
    state.countries.DEU!.stockpile.artillery = infantry.equipment.artillery! + 1;
    expect(planTrainingOrders(state, land, 'DEU', { factories: 60, army: 37 })).toEqual(add(1));
    state.countries.DEU!.stockpile.artillery = 0;
    expect(planTrainingOrders(state, land, 'DEU', { factories: 60, army: 37 })).toEqual([]);
  });

  it('at war the computer trains as fast as it can and sends out a trained division with half its equipment', () => {
    const { state } = setup();
    const own = state.countries.DEU!;
    const infantry = formationRule(state, land, 'infantry')!;
    state.wars = ['DEU|FRA'];
    for (const kind of ['light_tank', 'medium_tank', 'heavy_tank', 'motor_transport']) own.stockpile[kind] = 0;
    const affordable = Math.floor(own.stockpile.infantry_kit! / infantry.equipment.infantry_kit!) - 1;
    expect(planTrainingOrders(state, land, 'DEU')).toEqual([{ type: 'training.add', country: 'DEU', template: 'infantry', province: own.capital, count: Math.min(land.rules.training.ai!.queueAtWar, affordable) }]);
    const half: Record<string, number> = {};
    for (const kind in infantry.equipment) half[kind] = Math.ceil(infantry.equipment[kind]! / 2);
    own.training.push({ template: 'infantry', province: own.capital, daysLeft: 0, equipment: half });
    // It goes out, and new divisions take its place in the same month.
    const orders = planTrainingOrders(state, land, 'DEU');
    expect(orders[0]).toEqual({ type: 'training.deploy', country: 'DEU', index: 0 });
    expect(orders.slice(1).some((c) => c.type === 'training.add')).toBe(true);
  });
});

describe('linking formations to designs', () => {
  it('a formation moved to a new design hands back what it no longer needs', () => {
    const province = provinceOf('DEU');
    const { session, state, units } = setup([{ owner: 'DEU', formation: 'infantry', province }]);
    const country = state.countries.DEU!;
    country.stockpile = {};
    const men = country.manpower;
    ok(session, { type: 'template.create', country: 'DEU', name: 'Light Division', ...lightInfantry });
    ok(session, { type: 'unit.setTemplate', country: 'DEU', unit: units[0]!.id, template: 'T0000001' });
    const light = formationRule(state, land, 'T0000001')!;
    const infantry = land.rules.formations.infantry!;
    expect(units[0]!.formation).toBe('T0000001');
    expect(units[0]!.strengthMilli).toBe(MILLI);
    expect(country.stockpile.artillery).toBe(infantry.equipment.artillery);
    expect(country.stockpile.infantry_kit).toBe(infantry.equipment.infantry_kit! - light.equipment.infantry_kit!);
    expect(country.manpower).toBe(men + infantry.men - light.men);
    expect(units[0]!.organisationMilli).toBe(land.rules.designs.relinkOrganisationMilli);
  });

  it('editing a design refits every formation using it, short of what the stockpile lacks', () => {
    const province = provinceOf('DEU');
    const { session, state, units } = setup([{ owner: 'DEU', formation: 'infantry', province }, { owner: 'DEU', formation: 'infantry', province }]);
    state.countries.DEU!.stockpile = {};
    ok(session, { type: 'template.create', country: 'DEU', name: 'Light Division', ...lightInfantry });
    for (const u of units) ok(session, { type: 'unit.setTemplate', country: 'DEU', unit: u.id, template: 'T0000001' });
    // Add tanks nobody has: the formations drop to the share of tanks they can find, which is none.
    ok(session, { type: 'template.edit', country: 'DEU', template: 'T0000001', name: 'Tank Division', battalions: { infantry: 6, light_armour: 1 }, support: {} });
    expect(units.map((u) => u.strengthMilli)).toEqual([1, 1]);
    expect(session.issue({ type: 'template.delete', country: 'DEU', template: 'T0000001' }).ok).toBe(false);
    for (const u of units) ok(session, { type: 'unit.setTemplate', country: 'DEU', unit: u.id, template: 'infantry' });
    ok(session, { type: 'template.delete', country: 'DEU', template: 'T0000001' });
    expect(state.templates).toEqual({});
  });

  it('a design with more organisation loses it more slowly in battle', () => {
    const province = provinceOf('DEU');
    const { session, state, units } = setup([{ owner: 'DEU', formation: 'infantry', province }, { owner: 'DEU', formation: 'infantry', province }]);
    ok(session, { type: 'template.create', country: 'DEU', name: 'Guns', battalions: { artillery: 10 }, support: {} });
    state.countries.DEU!.stockpile = { artillery: 1000, infantry_kit: 1000 };
    ok(session, { type: 'unit.setTemplate', country: 'DEU', unit: units[1]!.id, template: 'T0000001' });
    expect(orgLossFor(state, land, units[1]!, 100)).toBeGreaterThan(orgLossFor(state, land, units[0]!, 100));
  });
});

describe('saves and replays', () => {
  it('designs and training survive a save, and old saves load', () => {
    const { session, state } = setup();
    ok(session, { type: 'template.create', country: 'DEU', name: 'Light Division', ...lightInfantry });
    ok(session, { type: 'training.add', country: 'DEU', template: 'T0000001', province: provinceOf('DEU'), count: 2 });
    const loaded = loadGame(saveGame(state));
    expect(loaded).toEqual(state);

    const old = JSON.parse(saveGame(state));
    old.version = 10;
    old.state.version = 10;
    delete old.state.templates;
    delete old.state.nextTemplateId;
    for (const c of Object.values(old.state.countries) as Record<string, unknown>[]) { delete c.training; delete c.manpower; delete c.recruitable; }
    const migrated = loadGame(JSON.stringify(old));
    expect(migrated.version).toBe(STATE_VERSION);
    expect(migrated.templates).toEqual({});
    expect(migrated.countries.DEU!.training).toEqual([]);
  });

  it('a game with recruiting replays to the same result', () => {
    const run = () => {
      const { session } = setup();
      session.aiCountries = ['DEU', 'FRA', 'POL'];
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
      session.advance(24 * 150);
      return session;
    };
    const first = run();
    expect(first.state.countries.DEU!.training.length + Object.values(first.state.units).filter((u) => u.owner === 'DEU').length).toBeGreaterThan(0);
    const replay = setup().session;
    for (const c of first.commandHistory()) replay.schedule(c);
    replay.advance(24 * 150);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  });
});

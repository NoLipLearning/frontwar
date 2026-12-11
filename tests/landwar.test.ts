import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MILLI,
  buildLandData,
  createInitialState,
  currentBattles,
  deriveFormation,
  designCost,
  formationRule,
  gainExperience,
  isNight,
  localHour,
  newArmy,
  newFleet,
  planDoctrineBoosts,
  poolMilli,
  runOperations,
  troopsByState,
  unreliableScaleMilli,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type ResearchRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const research = read('data/rules/research.json') as ResearchRules;
const rules = { ...(read('data/rules/economy.json') as EconomyRules), research };
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const landRules = read('data/rules/land.json') as LandRules;
const land = buildLandData(world, landRules, { ...read('data/rules/terrain.json'), weather: undefined } as TerrainRules, { ...(read('data/rules/navy.json') as NavyRules), weather: undefined }); // calm seas
// Open ground everywhere, so terrain does not cloud the numbers.
land.terrain = land.terrain.map((t) => (t === 'forest' || t === 'jungle' ? 'plains' : t));
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const combat = land.rules.combat;

/** Two neighbouring provinces of two countries, with no river between. `coast` asks for a defender on the coast. */
const front = (a: string, d: string, coast = false) => {
  for (const p of world.provinces) {
    if (ownerOf(p.id) !== a) continue;
    for (let i = 0; i < p.neighbours.length; i++) {
      const n = p.neighbours[i]!;
      if (ownerOf(n) === d && land.river[p.id]![i] === 0 && land.terrain[n] === 'plains' && (!coast || land.seaOf[n])) return { from: p.id, to: n };
    }
  }
  throw new Error(`no front ${a}-${d}`);
};

const unfortified = scenario.states.map(({ forts: _f, ...s }: { forts?: number }) => s);
const setup = (units: { owner: string; formation: string; province: number }[], hour = 12) => {
  const state = createInitialState({ seed: 4, countries: scenario.countries, states: unfortified, units, navalBases: scenario.navalBases, ports: scenario.ports });
  const session = new GameSession(state, rules, land);
  state.hour = hour;
  return { session, state, units: Object.values(state.units) as UnitState[] };
};
const war = (session: GameSession, a: string, d: string) => expect(session.issue({ type: 'diplomacy.declareWar', country: a, target: d }).ok).toBe(true);
const attack = (session: GameSession, unit: UnitState, to: number) => session.issue({ type: 'unit.move', country: unit.owner, unit: unit.id, path: [to] });

describe('new battalions and companies', () => {
  const design = (battalions: Record<string, number>, support: Record<string, number> = {}) => deriveFormation(landRules, { battalions, support });

  it('adds up breakthrough and averages reliability', () => {
    const infantry = design({ infantry: 9, artillery: 2 });
    expect(infantry.breakthrough).toBe(11);
    expect(infantry.reliabilityMilli).toBe(900);
    const tanks = design({ medium_armour: 4, motorised: 5, motorised_artillery: 1 }, { maintenance: 1 });
    expect(tanks.breakthrough).toBe(4 * 14 + 5 * 3 + 1);
    // Maintenance companies add reliability on top of the battalions' average.
    expect(tanks.reliabilityMilli).toBe(Math.floor((4 * 750 + 5 * 850 + 850) / 10) + 100);
  });

  it('gives rocket artillery, anti-air, armoured cars and mobile anti-air their strengths and their technology', () => {
    const b = landRules.battalions;
    expect(b.rocket_artillery!.attack).toBeGreaterThan(b.artillery!.attack);
    expect(b.rocket_artillery!.requires).toBe('rocket_artillery');
    expect(b.anti_air_guns!.effects?.antiAir).toBeGreaterThan(landRules.support.anti_air!.effects!.antiAir!);
    expect(b.sp_anti_air!.hardnessMilli).toBeGreaterThan(800);
    expect(b.sp_anti_air!.requires).toBe('mobile_anti_air');
    expect(b.armoured_cars!.speedKmPerDay).toBeGreaterThan(b.motorised!.speedKmPerDay - 50);
    for (const tech of ['rocket_artillery', 'mobile_anti_air', 'armoured_cars', 'winter_equipment', 'night_fighting']) expect(research.techs.some((t) => t.id === tech)).toBe(true);
  });

  it('lets a support anti-tank company raise a division\'s piercing', () => {
    const plain = design({ infantry: 9, artillery: 2 }, { engineers: 1 });
    const guns = design({ infantry: 9, artillery: 2 }, { engineers: 1, support_anti_tank: 1 });
    expect(guns.piercingMilli!).toBeGreaterThan(plain.piercingMilli! + 200);
    expect(guns.hardAttack!).toBeGreaterThan(plain.hardAttack!);
  });

  it('counts military police for more when holding down resistance', () => {
    const p = front('DEU', 'POL').to;
    const { state } = setup([{ owner: 'DEU', formation: 'infantry', province: p }, { owner: 'DEU', formation: 'infantry', province: p }]);
    const key = `${land.state[p]}|DEU`;
    expect(troopsByState(state, land).get(key)).toBe(2);
    state.templates.T0000001 = { id: 'T0000001', owner: 'DEU', name: 'Police', battalions: { infantry: 9 }, support: { military_police: 1 } };
    Object.values(state.units)[0]!.formation = 'T0000001';
    expect(troopsByState(state, land).get(key)).toBe(3);
  });
});

describe('breakthrough', () => {
  it('lets tanks keep up an attack that would wear infantry out', () => {
    const f = front('DEU', 'POL');
    const fight = (formation: string) => {
      const g = setup([{ owner: 'DEU', formation, province: f.from }, { owner: 'POL', formation: 'infantry', province: f.to }]);
      war(g.session, 'DEU', 'POL');
      attack(g.session, g.units[0]!, f.to);
      return currentBattles(g.state, land)[0]!;
    };
    const infantry = fight('infantry'), tanks = fight('armour');
    expect(infantry.attackers.breakthroughMilli).toBe(0);
    expect(tanks.attackers.breakthroughPerWidthMilli).toBeGreaterThan(3000);
    expect(tanks.attackers.breakthroughMilli).toBeGreaterThan(100);
    expect(tanks.attackers.breakthroughMilli).toBeLessThanOrEqual(combat.breakthrough!.maxCutMilli);
  });
});

describe('night', () => {
  it('follows the sun: an hour for every 15 degrees east', () => {
    const f = front('DEU', 'POL');
    const s = setup([], 0).state;
    const hour = localHour(s, land, land.state[f.to]!);
    expect(hour).toBeGreaterThanOrEqual(0);
    expect(hour).toBeLessThanOrEqual(2);
    expect(isNight(s, land, f.to)).toBe(true);
    s.hour = 12;
    expect(isNight(s, land, f.to)).toBe(false);
  });

  it('weakens attackers and thins out air support after dark, less so with night-fighting research', () => {
    const f = front('DEU', 'POL');
    const fight = (hour: number, trained = false) => {
      const g = setup([{ owner: 'DEU', formation: 'infantry', province: f.from }, { owner: 'POL', formation: 'infantry', province: f.to }], hour);
      if (trained) g.state.countries.DEU!.research.bonus['land.night'] = 500;
      war(g.session, 'DEU', 'POL');
      attack(g.session, g.units[0]!, f.to);
      return currentBattles(g.state, land)[0]!;
    };
    const day = fight(12), night = fight(0), trained = fight(0, true);
    expect(day.night).toBe(false);
    expect(night.night).toBe(true);
    expect(night.attackers.lines[0]!.nightMilli).toBe(combat.night!.attackMilli);
    expect(trained.attackers.lines[0]!.nightMilli).toBe(combat.night!.attackMilli / 2);
    expect(night.attackers.power).toBeLessThan(day.attackers.power);
    expect(night.defenders.power).toBe(day.defenders.power);
  });
});

describe('shore bombardment', () => {
  it('lets warships offshore cut the enemy\'s strength in a coastal battle, if they hold the sea', () => {
    const f = front('DEU', 'POL', true);
    const sea = land.seaOf[f.to]!;
    const g = setup([{ owner: 'DEU', formation: 'infantry', province: f.from }, { owner: 'POL', formation: 'infantry', province: f.to }]);
    war(g.session, 'DEU', 'POL');
    attack(g.session, g.units[0]!, f.to);
    const before = currentBattles(g.state, land)[0]!;
    expect(before.defenders.shoreMilli).toBe(0);
    g.state.fleets.F9 = { ...newFleet('F9', 'DEU', f.from, { battleship: 2, destroyer: 4 }), sea };
    const after = currentBattles(g.state, land)[0]!;
    const shore = combat.shoreBombardment!;
    const points = 2 * shore.byClass.battleship! + 4 * shore.byClass.destroyer!;
    expect(after.attackers.shorePoints).toBe(points);
    expect(after.defenders.shoreMilli).toBe(points * shore.perPointMilli);
    expect(after.defenders.power).toBeLessThan(before.defenders.power);
    // A stronger enemy fleet there silences the guns.
    g.state.fleets.F8 = { ...newFleet('F8', 'POL', f.to, { battleship: 4 }), sea };
    const contested = currentBattles(g.state, land)[0]!;
    expect(contested.defenders.shoreMilli).toBe(0);
    expect(contested.attackers.shoreMilli).toBeGreaterThan(0);
  });
});

describe('winter, mud and reliability', () => {
  it('makes unreliable equipment wear down faster', () => {
    const rule = (reliabilityMilli: number) => ({ unitType: 'armour', speedKmPerDay: 0, men: 0, attack: 0, defence: 0, width: 0, equipment: {}, organisation: 0, supplyMilli: 0, trainingDays: 0, reliabilityMilli });
    expect(unreliableScaleMilli(combat, rule(900))).toBe(MILLI);
    expect(unreliableScaleMilli(combat, rule(750))).toBe(1300);
  });

  it('wears down formations campaigning abroad in the snow, less with winter equipment', () => {
    const weatherLand = buildLandData(world, landRules, read('data/rules/terrain.json') as TerrainRules);
    const f = front('DEU', 'POL');
    const winter = (gear: boolean, rulesOn = true) => {
      const state = createInitialState({ seed: 4, countries: scenario.countries, states: unfortified, units: [{ owner: 'DEU', formation: 'infantry', province: f.to }] });
      const l = rulesOn ? weatherLand : { ...weatherLand, rules: { ...weatherLand.rules, supply: { ...weatherLand.rules.supply, weatherAttrition: undefined } } };
      const session = new GameSession(state, rules, l);
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
      if (gear) state.countries.DEU!.research.bonus['land.winter'] = 500;
      session.advance(24 * 5);
      return Object.values(state.units)[0]!.strengthMilli;
    };
    const cold = winter(false), equipped = winter(true), none = winter(false, false);
    const daily = landRules.supply.weatherAttrition!.snowDailyMilli;
    expect(none - cold).toBe(5 * daily);
    expect(none - equipped).toBe(5 * Math.floor(daily / 2));
  });
});

describe('fallback lines', () => {
  it('sends worn formations back to rest and brings rested ones forward', () => {
    const f = front('DEU', 'POL');
    const behind = land.neighbours[f.from]!.find((n) => ownerOf(n) === 'DEU' && n !== f.to)!;
    const g = setup([{ owner: 'DEU', formation: 'infantry', province: f.from }, { owner: 'DEU', formation: 'infantry', province: behind }]);
    const [worn, rested] = g.units;
    worn!.organisationMilli = 200;
    rested!.organisationMilli = 900;
    g.state.armies.A1 = { ...newArmy('A1', 'DEU', 1, { name: '', skill: 1 }), units: [worn!.id, rested!.id].sort(), plan: 'line', line: [f.from], fallback: [behind] };
    expect(g.session.issue({ type: 'army.fallback', country: 'DEU', army: 'A1', provinces: [behind] }).ok).toBe(true);
    runOperations(g.state, land);
    expect(worn!.path[worn!.path.length - 1]).toBe(behind);
    // The rested formation is not held on the fallback line: the line wants it at the front.
    expect(rested!.path[rested!.path.length - 1]).toBe(f.from);
    expect(g.session.issue({ type: 'army.fallback', country: 'DEU', army: 'A1', provinces: [f.to] }).ok).toBe(false);
  });
});

describe('an army landing from the sea', () => {
  /** A British port and a French coast province within reach. */
  const crossing = () => {
    const ports: number[] = [...new Set<number>(scenario.ports.map((p: { province: number }) => p.province))];
    const british = ports.filter((p) => ownerOf(p) === 'GBR').sort((a, b) => a - b);
    for (const p of world.provinces) {
      if (ownerOf(p.id) !== 'FRA' || !land.seaOf[p.id]) continue;
      if (british[0]) return { from: british[0], target: p.id };
    }
    throw new Error('no crossing');
  };

  it('gathers in port, sails together and fights on with a front', () => {
    const { from, target } = crossing();
    const g = setup([{ owner: 'GBR', formation: 'infantry', province: from }, { owner: 'GBR', formation: 'infantry', province: from }], 0);
    war(g.session, 'GBR', 'FRA');
    g.state.armies.A1 = { ...newArmy('A1', 'GBR', 1, { name: '', skill: 1 }), units: g.units.map((u) => u.id).sort() };
    expect(g.session.issue({ type: 'army.invade', country: 'GBR', army: 'A1', target: from }).ok).toBe(false);
    expect(g.session.issue({ type: 'army.invade', country: 'GBR', army: 'A1', target }).ok).toBe(true);
    g.session.advance(24);
    expect(g.state.landings).toHaveLength(2);
    expect(new Set(g.state.landings!.map((l) => l.readyHour)).size).toBe(1);
    g.session.advance(24 * land.rules.landings!.seaPrepDays + 24);
    expect(g.units.every((u) => ownerOf(u.province) === 'FRA')).toBe(true);
    expect(g.state.armies.A1!.invasion).toBeUndefined();
    expect(g.state.armies.A1!.plan).toBe('front');
    expect(g.state.armies.A1!.enemy).toBe('FRA');
  });
});

describe('army, navy and air experience', () => {
  const pools = landRules.experiencePools!;

  it('starts every country with some, grows it a little each day and much more in battle, up to a cap', () => {
    const f = front('DEU', 'POL');
    const g = setup([{ owner: 'DEU', formation: 'infantry', province: f.from }, { owner: 'POL', formation: 'infantry', province: f.to }]);
    expect(poolMilli(g.state, pools, 'FRA', 'army')).toBe(pools.start.army * MILLI);
    g.session.advance(24);
    expect(poolMilli(g.state, pools, 'FRA', 'navy')).toBe(pools.start.navy * MILLI + pools.peaceDailyMilli.navy);
    war(g.session, 'DEU', 'POL');
    attack(g.session, g.units[0]!, f.to);
    const before = poolMilli(g.state, pools, 'DEU', 'army');
    g.session.advance(5);
    expect(poolMilli(g.state, pools, 'DEU', 'army')).toBe(before + 5 * pools.perFormationHourMilli);
    gainExperience(g.state, pools, 'DEU', 'air', 10_000 * MILLI);
    expect(poolMilli(g.state, pools, 'DEU', 'air')).toBe(pools.max * MILLI);
  });

  it('pays for Formation designs in army experience', () => {
    const g = setup([]);
    expect(designCost(pools, undefined, { battalions: { infantry: 9 }, support: {} })).toBe(pools.designCreate);
    expect(designCost(pools, { battalions: { infantry: 9 }, support: {} }, { battalions: { infantry: 7, artillery: 2 }, support: {} })).toBe(4 * pools.designPerPart);
    expect(designCost(pools, { battalions: { infantry: 9 }, support: {} }, { battalions: { infantry: 9 }, support: { engineers: 1 } })).toBe(pools.designMinEdit);
    const make = () => g.session.issue({ type: 'template.create', country: 'ITA', name: 'Binary', battalions: { infantry: 6, artillery: 1 }, support: {} });
    expect(make().ok).toBe(true);
    expect(poolMilli(g.state, pools, 'ITA', 'army')).toBe((pools.start.army - pools.designCreate) * MILLI);
    g.state.countries.ITA!.experience!.army = 0;
    expect(make()).toEqual({ ok: false, reason: `Needs ${pools.designCreate} army experience` });
  });

  it('speeds up a doctrine being researched, from the pool the doctrine belongs to', () => {
    const g = setup([]);
    const naval = research.techs.find((t) => t.path?.group === 'naval_doctrine' && t.requires.length === 0)!;
    const spend = () => g.session.issue({ type: 'experience.doctrine', country: 'GBR', tech: naval.id });
    expect(spend().ok).toBe(false);
    expect(g.session.issue({ type: 'research.start', country: 'GBR', tech: naval.id }).ok).toBe(true);
    g.state.countries.GBR!.experience = { army: 0, navy: 100 * MILLI, air: 0 };
    const project = g.state.countries.GBR!.research.active.find((p) => p.tech === naval.id)!;
    const progress = project.progressMilli;
    expect(spend().ok).toBe(true);
    expect(project.progressMilli - progress).toBe(Math.floor(naval.days * pools.doctrine.shareMilli));
    expect(g.state.countries.GBR!.experience!.navy).toBe((100 - pools.doctrine.cost) * MILLI);
    expect(g.session.issue({ type: 'experience.doctrine', country: 'GBR', tech: 'infantry_kit_2' }).ok).toBe(false);
    // The computer spends what it holds beyond its keep.
    expect(planDoctrineBoosts(g.state, pools, research, 'GBR')).toEqual([{ type: 'experience.doctrine', country: 'GBR', tech: naval.id }]);
    g.state.countries.GBR!.experience!.navy = 10 * MILLI;
    expect(planDoctrineBoosts(g.state, pools, research, 'GBR')).toEqual([]);
    expect(formationRule(g.state, land, 'infantry')).toBeDefined();
  });
});

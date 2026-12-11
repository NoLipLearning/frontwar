import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MILLI,
  buildLandData,
  createInitialState,
  currentBattles,
  deriveFormation,
  formationRule,
  hardAttackMilli,
  hourlyCombat,
  loadGame,
  productionTargets,
  validateCommand,
  type EconomyRules,
  type LandRules,
  type Strategy,
  type TerrainRules,
  type UnitState,
  type WorldMap,
} from '../src/sim';
import { STRATEGIES } from '../src/game/strategyBook';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const landRules = read('data/rules/land.json') as LandRules;
const terrainRules = { ...read('data/rules/terrain.json'), weather: undefined } as TerrainRules;
const land = buildLandData(world, landRules, terrainRules);
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const rule = (id: string) => land.rules.formations[id]!;

/** Two neighbouring provinces of different countries on open plains, no river between. */
const front = () => {
  for (const p of world.provinces) {
    for (let i = 0; i < p.neighbours.length; i++) {
      const n = p.neighbours[i]!;
      if (ownerOf(n) !== ownerOf(p.id) && land.terrain[n] === 'plains' && land.terrain[p.id] === 'plains' && land.river[p.id]![i] === 0) return { from: p.id, to: n, a: ownerOf(p.id), d: ownerOf(n) };
    }
  }
  throw new Error('no front');
};
const unfortified = scenario.states.map(({ forts: _forts, ...s }: { forts?: number }) => s);
/** One attacker against one defender across an open border, at war, the attacker on the move. */
const battle = (attacker: string, defender: string) => {
  const f = front();
  const state = createInitialState({ seed: 3, countries: scenario.countries, states: unfortified, units: [{ owner: f.a, formation: attacker, province: f.from }, { owner: f.d, formation: defender, province: f.to }] });
  const session = new GameSession(state, rules, land);
  const [a] = Object.values(state.units).filter((u) => u.owner === f.a) as UnitState[];
  session.issue({ type: 'diplomacy.declareWar', country: f.a, target: f.d });
  session.issue({ type: 'unit.move', country: f.a, unit: a!.id, path: [f.to] });
  return { state, session, f, battle: currentBattles(state, land)[0]! };
};

describe('kinds of tank', () => {
  it('has light, medium and heavy tanks, tank destroyers and self-propelled guns as battalions', () => {
    const b = land.rules.battalions;
    for (const id of ['light_armour', 'medium_armour', 'heavy_armour', 'tank_destroyer', 'self_propelled_artillery']) expect(b[id], id).toBeDefined();
    expect(b.medium_armour!.equipment.medium_tank).toBeGreaterThan(0);
    expect(b.heavy_armour!.equipment.heavy_tank).toBeGreaterThan(0);
    // Heavier tanks: harder hitting against armour, slower, thirstier.
    expect(b.medium_armour!.hardAttack!).toBeGreaterThan(b.light_armour!.hardAttack!);
    expect(b.heavy_armour!.hardAttack!).toBeGreaterThan(b.medium_armour!.hardAttack!);
    expect(b.heavy_armour!.speedKmPerDay).toBeLessThan(b.medium_armour!.speedKmPerDay);
    expect(b.medium_armour!.speedKmPerDay).toBeLessThan(b.light_armour!.speedKmPerDay);
    expect(b.heavy_armour!.fuelDailyTonnes!).toBeGreaterThan(b.light_armour!.fuelDailyTonnes!);
    // A tank destroyer is all hard attack; self-propelled guns all soft.
    expect(b.tank_destroyer!.hardAttack!).toBeGreaterThan(b.tank_destroyer!.attack * 3);
    expect(b.self_propelled_artillery!.attack).toBeGreaterThan(b.self_propelled_artillery!.hardAttack! * 3);
  });

  it('builds medium and heavy tanks only after research', () => {
    expect(rules.equipment.medium_tank!.requires).toBe('medium_tank_1');
    expect(rules.equipment.heavy_tank!.requires).toBe('heavy_tank_1');
    expect(rules.equipment.heavy_tank!.costMilli).toBeGreaterThan(rules.equipment.medium_tank!.costMilli);
    expect(rules.equipment.medium_tank!.costMilli).toBeGreaterThan(rules.equipment.light_tank!.costMilli);
    const state = createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states });
    state.countries.DEU!.research.done = state.countries.DEU!.research.done.filter((t) => t !== 'medium_tank_1');
    expect(validateCommand(state, { type: 'production.addLine', country: 'DEU', equipment: 'medium_tank' }, rules, land).ok).toBe(false);
    state.countries.DEU!.research.done.push('medium_tank_1');
    expect(validateCommand(state, { type: 'production.addLine', country: 'DEU', equipment: 'medium_tank' }, rules, land).ok).toBe(true);
  });

  it('trains a design with tank destroyers only once the technology is known', () => {
    const f = front();
    const state = createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states });
    const session = new GameSession(state, rules, land);
    const country = f.a;
    expect(session.issue({ type: 'template.create', country, name: 'Hunters', battalions: { infantry: 6, tank_destroyer: 2 }, support: {} }).ok).toBe(true);
    const id = Object.keys(state.templates).find((t) => state.templates[t]!.owner === country)!;
    const train = { type: 'training.add', country, template: id, province: f.from, count: 1 } as const;
    expect(validateCommand(state, train, rules, land)).toMatchObject({ ok: false, reason: expect.stringContaining('tank_destroyers') });
    state.countries[country]!.research.done.push('tank_destroyers');
    expect(validateCommand(state, train, rules, land).ok).toBe(true);
  });
});

describe('soft and hard attack', () => {
  it('adds up hard attack and support effects into the design', () => {
    const d = deriveFormation(land.rules, { battalions: { infantry: 2, anti_tank: 1 }, support: { maintenance: 1, field_hospital: 1 } });
    expect(d.attack).toBe(2 * 4 + 3);
    expect(d.hardAttack).toBe(2 * 2 + 30);
    expect(d.effects).toEqual({ reliability: 100, capture: 100, attritionCut: 300, casualtyCut: 250 });
  });

  it('keeps all of a formation\'s strength against men and only its hard attack\'s share against armour', () => {
    const infantry = rule('infantry'), withGuns = rule('infantry_at');
    expect(hardAttackMilli(infantry, 0)).toBe(MILLI);
    const armour = rule('armour').hardnessMilli!;
    expect(armour).toBeGreaterThan(250);
    const bare = hardAttackMilli(infantry, armour), guns = hardAttackMilli(withGuns, armour);
    expect(bare).toBeLessThan(850);
    expect(guns).toBeGreaterThan(bare);
    // Medium tanks hurt armour far more than light ones.
    expect(hardAttackMilli(rule('medium_armour'), MILLI)).toBeGreaterThan(hardAttackMilli(rule('armour'), MILLI) + 100);
    // Never more than all of it.
    expect(hardAttackMilli(rule('heavy_armour'), MILLI)).toBeLessThanOrEqual(MILLI);
  });

  it('weakens infantry fighting tanks, and shows why in the battle', () => {
    const vsInfantry = battle('infantry', 'infantry').battle;
    const vsTanks = battle('armour', 'infantry').battle;
    const line = vsTanks.defenders.lines[0]!;
    expect(line.hardMilli).toBeLessThan(0);
    expect(vsInfantry.defenders.lines[0]!.hardMilli).toBe(0);
    // Same defenders, but against tanks they fight with less of their strength.
    expect(vsTanks.defenders.power).toBeLessThan(vsInfantry.defenders.power);
    // Tanks are not weakened by soft infantry.
    expect(vsTanks.attackers.lines[0]!.hardMilli).toBe(0);
    // Anti-tank guns hold up better.
    const guns = battle('armour', 'infantry_at').battle;
    expect(guns.defenders.lines[0]!.hardMilli).toBeGreaterThan(line.hardMilli);
  });
});

describe('equipment capture and support companies', () => {
  it('lets the winners take a share of the equipment the losers lose', () => {
    const g = battle('medium_armour', 'infantry');
    const before = g.state.countries[g.f.a]!.stockpile.infantry_kit ?? 0;
    for (let h = 0; h < 96 && currentBattles(g.state, land).length > 0; h++) {
      hourlyCombat(g.state, land);
      g.state.hour++;
    }
    expect(g.state.countries[g.f.a]!.stockpile.infantry_kit ?? 0).toBeGreaterThan(before);
  });

  it('saves men with a field hospital', () => {
    const run = (support: Record<string, number>) => {
      const f = front();
      const state = createInitialState({ seed: 3, countries: scenario.countries, states: unfortified, units: [{ owner: f.a, formation: 'infantry', province: f.from }, { owner: f.d, formation: 'infantry', province: f.to }] });
      const session = new GameSession(state, rules, land);
      session.issue({ type: 'template.create', country: f.d, name: 'Medics', battalions: { infantry: 9, artillery: 2 }, support: { engineers: 1, recon: 1, ...support } });
      const d = Object.values(state.units).find((u) => u.owner === f.d)!;
      d.formation = Object.keys(state.templates)[0]!;
      const a = Object.values(state.units).find((u) => u.owner === f.a)!;
      session.issue({ type: 'diplomacy.declareWar', country: f.a, target: f.d });
      session.issue({ type: 'unit.move', country: f.a, unit: a.id, path: [f.to] });
      for (let h = 0; h < 24; h++) { hourlyCombat(state, land); state.hour++; }
      return d.strengthMilli;
    };
    expect(run({ field_hospital: 1 })).toBeGreaterThan(run({}));
  });

  it('lands marines in better order than other troops', () => {
    expect(land.rules.landings!.marineArriveOrgMilli!).toBeGreaterThan(land.rules.landings!.arriveOrgMilli);
    expect(formationRule(createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states }), land, 'marines')!.unitType).toBe('marine');
  });
});

describe('the computer and old saves', () => {
  it('builds light tanks with the medium tank share until it has medium tanks', () => {
    const strategy = { ...STRATEGIES.default, ...STRATEGIES.countries.DEU } as Strategy;
    const without = productionTargets(strategy, 'war', 100, (k) => k !== 'medium_tank' && k !== 'heavy_tank');
    const withMedium = productionTargets(strategy, 'war', 100, (k) => k !== 'heavy_tank');
    expect(without.medium_tank).toBeUndefined();
    expect(withMedium.medium_tank).toBeGreaterThan(0);
    expect(without.light_tank).toBeGreaterThan(withMedium.light_tank!);
    // The tanks' share stays with tanks.
    expect(without.light_tank).toBe(withMedium.light_tank! + withMedium.medium_tank! + (withMedium.heavy_tank ?? 0));
  });

  it('gives old saves the first medium tank where countries had them', () => {
    const old = gunzipSync(readFileSync('tests/saves/v21-1936-start.json.gz')).toString('utf8');
    const state = loadGame(old);
    expect(state.countries.FRA!.research.done).toContain('medium_tank_1');
    expect(state.countries.SUN!.research.done).toContain('heavy_tank_1');
    expect(state.countries.DEU!.research.done).not.toContain('medium_tank_1');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  TERRAINS,
  buildLandData,
  createInitialState,
  currentBattles,
  formationRule,
  stackingMilli,
  type EconomyRules,
  type LandRules,
  type ResearchRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const landRules = read('data/rules/land.json') as LandRules;
const terrainRules = { ...read('data/rules/terrain.json'), weather: undefined } as TerrainRules;
const land = buildLandData(world, landRules, terrainRules);
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;

/** Two neighbouring provinces of different countries, with the defender's of the given terrain and no river between. */
const front = (terrain: string, taken: number[] = []) => {
  for (const p of world.provinces) {
    if (taken.includes(p.id)) continue;
    for (let i = 0; i < p.neighbours.length; i++) {
      const n = p.neighbours[i]!;
      if (ownerOf(n) !== ownerOf(p.id) && land.terrain[n] === terrain && land.river[p.id]![i] === 0 && !taken.includes(n)) return { from: p.id, to: n, a: ownerOf(p.id), d: ownerOf(n) };
    }
  }
  throw new Error(`no front onto ${terrain}`);
};

const unfortified = scenario.states.map(({ forts: _forts, ...s }: { forts?: number }) => s);
const setup = (units: { owner: string; formation: string; province: number }[]) => {
  const state = createInitialState({ seed: 9, countries: scenario.countries, states: unfortified, units });
  const session = new GameSession(state, rules, land);
  return { session, state, units: Object.values(state.units) as UnitState[] };
};
const march = (session: GameSession, unit: UnitState, target: number) => session.issue({ type: 'unit.move', country: unit.owner, unit: unit.id, path: [target] });
const war = (session: GameSession, a: string, d: string) => session.issue({ type: 'diplomacy.declareWar', country: a, target: d });

describe('forest and jungle', () => {
  it('are on the map, slow the march and weaken the attack', () => {
    expect(TERRAINS).toContain('forest');
    expect(TERRAINS).toContain('jungle');
    const kinds = new Set(world.provinces.map((p) => p.terrain));
    expect(kinds.has('forest')).toBe(true);
    expect(kinds.has('jungle')).toBe(true);
    const t = terrainRules.terrain;
    expect(t.forest.movementCostMilli).toBe(1400);
    expect(t.forest.attackMilli).toBe(-150);
    expect(t.jungle.movementCostMilli).toBe(1600);
    expect(t.jungle.attackMilli).toBe(-300);
    expect(t.jungle.defenceMilli).toBeGreaterThan(t.forest.defenceMilli);
  });

  it('puts the great woods and rainforests where they belong', () => {
    const at = (country: string, terrain: string) => world.provinces.filter((p) => world.states.find((s) => s.id === p.state)!.country === country && p.terrain === terrain).length;
    expect(at('FIN', 'forest')).toBeGreaterThan(20);
    expect(at('SWE', 'forest')).toBeGreaterThan(20);
    expect(at('BRA', 'jungle')).toBeGreaterThan(0);
    expect(at('IDN', 'jungle') + at('PNG', 'jungle') + at('MYS', 'jungle') + at('THA', 'jungle')).toBeGreaterThan(0);
  });

  it('weaken an attack into them and make the defender stronger', () => {
    const pick = (terrain: string) => {
      const f = front(terrain);
      const g = setup([{ owner: f.a, formation: 'infantry', province: f.from }, { owner: f.d, formation: 'infantry', province: f.to }]);
      war(g.session, f.a, f.d);
      march(g.session, g.units[0]!, f.to);
      return currentBattles(g.state, land)[0]!;
    };
    const plains = pick('plains'), forest = pick('forest'), jungle = pick('jungle');
    expect(forest.attackers.lines[0]!.terrainMilli).toBe(-150);
    expect(jungle.attackers.lines[0]!.terrainMilli).toBe(-300);
    expect(forest.attackers.power).toBeLessThan(plains.attackers.power);
    expect(jungle.attackers.power).toBeLessThan(forest.attackers.power);
    expect(forest.defenders.power).toBeGreaterThan(plains.defenders.power);
    expect(forest.width).toBe(85);
    expect(jungle.width).toBe(70);
  });
});

describe('mud', () => {
  it('weakens an attack by 30%', () => {
    expect(read('data/rules/terrain.json').weather.effects.mud.attackMilli).toBe(-300);
  });
});

describe('anti-tank', () => {
  it('is a narrow battalion that pierces armour, and a division with one pierces far more', () => {
    const at = landRules.battalions.anti_tank!;
    expect(at.attack).toBe(3);
    expect(at.defence).toBe(6);
    expect(at.piercingMilli).toBe(900);
    expect(at.width).toBe(1);
    const state = createInitialState({ seed: 1, countries: scenario.countries, states: unfortified });
    const plain = formationRule(state, land, 'infantry')!, withAt = formationRule(state, land, 'infantry_at')!;
    expect(withAt.piercingMilli!).toBeGreaterThan(plain.piercingMilli!);
    expect(withAt.width).toBe(plain.width - 2 + 1);
  });

  it('cuts the losses of the armour it faces, more so after research', () => {
    const f = front('plains');
    const armourLoss = (defender: string, researched = false) => {
      const g = setup([{ owner: f.a, formation: 'armour', province: f.from }, { owner: f.d, formation: defender, province: f.to }]);
      war(g.session, f.a, f.d);
      if (researched) g.state.countries[f.d]!.research.bonus['land.piercing'] = 500;
      march(g.session, g.units[0]!, f.to);
      return currentBattles(g.state, land)[0]!.attackers.armourMilli;
    };
    const bare = armourLoss('infantry'), guns = armourLoss('infantry_at'), better = armourLoss('infantry_at', true);
    expect(bare).toBeGreaterThan(0);
    expect(guns).toBeLessThan(bare);
    expect(better).toBeLessThan(guns);
  });

  it('has research that raises piercing', () => {
    const research = read('data/rules/research.json') as ResearchRules;
    const gain = research.techs.filter((t) => t.effects['land.piercing']).map((t) => t.id);
    expect(gain).toEqual(expect.arrayContaining(['anti_tank_guns', 'heavy_anti_tank_guns', 'shaped_charge_weapons', 'high_velocity_guns']));
  });
});

describe('digging in', () => {
  it('adds 2% defence a day up to 10% for a formation that stands still, and starts again when it moves', () => {
    const f = front('plains');
    const g = setup([{ owner: f.a, formation: 'infantry', province: f.from }, { owner: f.d, formation: 'infantry', province: f.to }]);
    const [attacker, defender] = g.units as [UnitState, UnitState];
    war(g.session, f.a, f.d);
    g.session.advance(24 * 3);
    expect(defender.dugInMilli).toBe(60);
    g.session.advance(24 * 20);
    expect(defender.dugInMilli).toBe(100);
    march(g.session, attacker, f.to);
    const dug = currentBattles(g.state, land)[0]!;
    expect(dug.defenders.lines[0]!.digMilli).toBe(100);
    expect(dug.attackers.lines[0]!.digMilli).toBe(0);
    const fresh = setup([{ owner: f.a, formation: 'infantry', province: f.from }, { owner: f.d, formation: 'infantry', province: f.to }]);
    war(fresh.session, f.a, f.d);
    march(fresh.session, fresh.units[0]!, f.to);
    expect(dug.defenders.power).toBeGreaterThan(currentBattles(fresh.state, land)[0]!.defenders.power);
    // A formation ordered to march starts again.
    march(g.session, defender, f.from);
    g.session.advance(24);
    expect(defender.dugInMilli).toBeUndefined();
  });
});

describe('stacking', () => {
  it('cuts every formation by 2% for each beyond six', () => {
    expect(stackingMilli(landRules.combat, 6)).toBe(0);
    expect(stackingMilli(landRules.combat, 8)).toBe(-40);
    expect(stackingMilli(landRules.combat, 100)).toBe(-300);
    const f = front('plains');
    const crowd = (n: number) => {
      const g = setup(Array.from({ length: n }, () => ({ owner: f.a, formation: 'infantry', province: f.from })).concat([{ owner: f.d, formation: 'infantry', province: f.to }]));
      war(g.session, f.a, f.d);
      for (const u of g.units.slice(0, n)) march(g.session, u, f.to);
      return currentBattles(g.state, land)[0]!;
    };
    expect(crowd(6).attackers.lines[0]!.stackMilli).toBe(0);
    expect(crowd(8).attackers.lines[0]!.stackMilli).toBe(-40);
  });
});

describe('flanking', () => {
  it('widens the front by half for every extra province the attackers come from', () => {
    // A defended province with two neighbours held by the same enemy.
    let found: { to: number; a: number; b: number; ca: string; cd: string } | undefined;
    for (const p of world.provinces) {
      if (land.terrain[p.id] !== 'plains') continue;
      const foes = p.neighbours.filter((n, i) => ownerOf(n) !== ownerOf(p.id) && land.river[p.id]![i] === 0);
      const byOwner = new Map<string, number[]>();
      for (const n of foes) byOwner.set(ownerOf(n), [...(byOwner.get(ownerOf(n)) ?? []), n]);
      for (const [owner, list] of byOwner) if (list.length >= 2) { found = { to: p.id, a: list[0]!, b: list[1]!, ca: owner, cd: ownerOf(p.id) }; break; }
      if (found) break;
    }
    expect(found).toBeDefined();
    const { to, a, b, ca, cd } = found!;
    const g = setup([
      { owner: ca, formation: 'infantry', province: a }, { owner: ca, formation: 'infantry', province: b },
      { owner: cd, formation: 'infantry', province: to },
    ]);
    war(g.session, ca, cd);
    march(g.session, g.units[0]!, to);
    const single = currentBattles(g.state, land)[0]!;
    expect(single.flankProvinces).toBe(0);
    expect(single.attackWidth).toBe(single.width);
    march(g.session, g.units[1]!, to);
    const both = currentBattles(g.state, land)[0]!;
    expect(both.flankProvinces).toBe(1);
    expect(both.attackWidth).toBe(single.width + single.width / 2);
    expect(both.width).toBe(single.width);
  });
});

describe('reserves', () => {
  it('join the front strongest first', () => {
    const f = front('plains');
    const g = setup(Array.from({ length: 7 }, () => ({ owner: f.a, formation: 'infantry', province: f.from })).concat([{ owner: f.d, formation: 'infantry', province: f.to }]));
    war(g.session, f.a, f.d);
    const crowd = g.units.slice(0, 7);
    // The first by ID is the weakest.
    crowd[0]!.strengthMilli = 300;
    for (const u of crowd) march(g.session, u, f.to);
    const battle = currentBattles(g.state, land)[0]!;
    expect(battle.attackers.engaged).not.toContain(crowd[0]!.id);
    expect(battle.attackers.reserve).toContain(crowd[0]!.id);
    const powers = battle.attackers.lines.map((l) => l.power);
    expect([...powers].sort((x, y) => y - x)).toEqual(powers);
  });
});

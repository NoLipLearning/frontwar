import { formationRule } from '../src/sim/formations';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  atWar,
  buildLandData,
  controllerOf,
  createInitialState,
  currentBattles,
  findPath,
  loadGame,
  saveGame,
  type EconomyRules,
  type GameState,
  type LandRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
  MAX_BATTLE_HOURS,
  armyBonusMilli,
  experienceBonusMilli,
  generalLearns,
  newArmy,
  type General,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, { ...read('data/rules/terrain.json'), weather: undefined } as TerrainRules);
// These tests were written for open ground on the French-German border; woods (tests/cover.test.ts) are covered elsewhere.
land.terrain = land.terrain.map((t) => (t === 'forest' || t === 'jungle' ? 'plains' : t));
// The game starts at midnight: night fighting is switched off so these numbers hold at any hour (tests/landwar.test.ts covers it).
delete land.rules.combat.night;
// Seasons are switched off here so marches and battles take the same time in every month; tests/terrain.test.ts covers them.
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;

/** A German province next to a French one, with no river between and the French side of the given terrain. */
const border = (terrain: string, river = 0) => {
  for (const p of world.provinces) {
    if (ownerOf(p.id) !== 'DEU') continue;
    for (let i = 0; i < p.neighbours.length; i++) {
      const n = p.neighbours[i]!;
      if (ownerOf(n) === 'FRA' && land.terrain[n] === terrain && land.river[p.id]![i] === river) return { german: p.id, french: n };
    }
  }
  throw new Error(`No German-French border onto ${terrain} with river ${river}`);
};

/** A game with only the formations the test places, and no forts (tests/forts.test.ts covers those). */
const unfortified = scenario.states.map(({ forts: _forts, ...s }: { forts?: number }) => s);
const setup = (units: { owner: string; formation: string; province: number }[]) => {
  const state = createInitialState({ seed: 9, countries: scenario.countries, states: unfortified, units });
  const session = new GameSession(state, rules, land);
  return { session, state, units: Object.values(state.units) as UnitState[] };
};
const attack = (session: GameSession, unit: UnitState, target: number) =>
  session.issue({ type: 'unit.move', country: unit.owner, unit: unit.id, path: [target] });

describe('war', () => {
  it('opens enemy ground to marching and peace closes it again', () => {
    const { german, french } = border('plains');
    const { session, state, units } = setup([{ owner: 'DEU', formation: 'infantry', province: german }]);
    expect(attack(session, units[0]!, french).ok).toBe(false);
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' }).ok).toBe(true);
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'FRA', target: 'DEU' }).ok).toBe(false);
    expect(atWar(state, 'FRA', 'DEU')).toBe(true);
    expect(attack(session, units[0]!, french).ok).toBe(true);
    expect(session.issue({ type: 'diplomacy.makePeace', country: 'FRA', target: 'DEU' }).ok).toBe(true);
    session.advance(2);
    expect(units[0]!.path).toEqual([]);
    expect(units[0]!.province).toBe(german);
  });

  it('occupies undefended ground; the state stays its owner\'s until a peace says otherwise', () => {
    const { german, french } = border('plains');
    const { session, state, units } = setup([{ owner: 'DEU', formation: 'armour', province: german }]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    const stateId = land.state[french]!;
    const rest = land.provincesOfState[stateId]!;
    const unit = units[0]!;
    let guard = 0;
    for (const target of [french, ...rest.filter((p) => p !== french)]) {
      const path = findPath(state, land, 'DEU', 'armour', unit.province, target)!;
      if (path.length > 0) session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path });
      while (unit.path.length > 0 && guard++ < 5000) session.advance(1);
      if (target === french && rest.length > 1) expect(controllerOf(state, land, french)).toBe('DEU');
    }
    expect(state.states[stateId]!.owner).toBe('FRA');
    expect(rest.every((p) => state.control[p] === 'DEU')).toBe(true);
  });

  it('hands ground won back for an ally that still fights to that ally, not to the liberator', () => {
    const { french } = border('plains');
    const behind = world.provinces.find((p) => p.id === french)!.neighbours.find((n) => ownerOf(n) === 'FRA' && land.state[n] !== undefined)!;
    const { session, state, units } = setup([{ owner: 'GBR', formation: 'armour', province: behind }]);
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' }).ok).toBe(true);
    if (!atWar(state, 'GBR', 'DEU')) expect(session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' }).ok).toBe(true);
    state.control[french] = 'DEU';
    const unit = units[0]!;
    expect(session.issue({ type: 'unit.move', country: 'GBR', unit: unit.id, path: [french] }).ok).toBe(true);
    let guard = 0;
    while (unit.path.length > 0 && guard++ < 5000) session.advance(1);
    expect(unit.province).toBe(french);
    expect(state.control[french]).toBeUndefined();
    expect(controllerOf(state, land, french)).toBe('FRA');
  });
});

describe('battles', () => {
  it('two attackers break one defender on open ground, who then falls back', () => {
    const { german, french } = border('plains');
    const { session, state, units } = setup([
      { owner: 'DEU', formation: 'infantry', province: german },
      { owner: 'DEU', formation: 'infantry', province: german },
      { owner: 'FRA', formation: 'infantry', province: french },
    ]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    attack(session, units[0]!, french);
    attack(session, units[1]!, french);
    const [battle] = currentBattles(state, land);
    expect(battle!.attackers.power).toBe(120);
    expect(battle!.defenders.power).toBe(100);
    // 12 an hour at even strength, times the square root of 120 to 100 (or 100 to 120).
    expect(battle!.defenders.orgLossMilli).toBe(13);
    expect(battle!.attackers.orgLossMilli).toBe(10);
    session.advance(24 * 10);
    const defender = units[2]!;
    expect(state.units[defender.id]).toBeDefined();
    expect(defender.province).not.toBe(french);
    expect(ownerOf(defender.province)).toBe('FRA');
    expect(defender.strengthMilli).toBeLessThan(1000);
    expect(units[0]!.province).toBe(french);
    expect(controllerOf(state, land, french)).toBe('DEU');
    // The men both sides lost are counted as fallen: they will not come forward to serve again.
    const men = formationRule(state, land, 'infantry')!.men;
    expect(state.countries.FRA!.fallen).toBeGreaterThanOrEqual(Math.floor((men * (1000 - defender.strengthMilli)) / 1000) - 1);
    expect(state.countries.DEU!.fallen ?? 0).toBeGreaterThan(0);
  });

  it('a British formation broken on French ground falls back over it instead of surrendering', () => {
    const { german, french } = border('plains');
    const { session, state, units } = setup([
      { owner: 'DEU', formation: 'infantry', province: german },
      { owner: 'DEU', formation: 'infantry', province: german },
      { owner: 'GBR', formation: 'infantry', province: french },
    ]);
    state.diplomacy.accessGrants = ['GBR>FRA'];
    state.diplomacy.access = { 'GBR>FRA': 1 };
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
    attack(session, units[0]!, french);
    attack(session, units[1]!, french);
    session.advance(24 * 10);
    const briton = units[2]!;
    expect(state.units[briton.id]).toBeDefined();
    expect(briton.province).not.toBe(french);
    expect(ownerOf(briton.province)).toBe('FRA');
  });

  it('a broken defender chased and broken again before it can rally is routed; without the rule it only falls back', () => {
    const chase = (rout: { hours: number } | undefined) => {
      const kept = land.rules.combat.rout;
      // The harder retreat (overrun, short falls back) also destroys chased formations; this test is about the rout rule alone.
      const keptRetreat = land.rules.combat.retreat;
      delete land.rules.combat.retreat;
      land.rules.combat.rout = rout;
      try {
        const { german, french } = border('plains');
        const { session, state, units } = setup([
          { owner: 'DEU', formation: 'armour', province: german },
          { owner: 'DEU', formation: 'armour', province: german },
          { owner: 'DEU', formation: 'armour', province: german },
          { owner: 'FRA', formation: 'infantry', province: french },
        ]);
        session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
        for (const u of units.slice(0, 3)) attack(session, u, french);
        const defender = units[3]!;
        let guard = 0;
        while (defender.province === french && guard++ < 24 * 10) session.advance(1);
        const refuge = defender.province;
        expect(refuge).not.toBe(french);
        expect(defender.brokenHour).toBe(rout ? state.hour - 1 : undefined);
        // The armour follows at once, from wherever each one stands.
        for (const u of units.slice(0, 3)) {
          const path = findPath(state, land, 'DEU', 'armour', u.province, refuge);
          if (path && path.length > 0) session.issue({ type: 'unit.move', country: 'DEU', unit: u.id, path });
        }
        guard = 0;
        while (state.units[defender.id] && defender.province === refuge && guard++ < 24 * 4) session.advance(1);
        return state.units[defender.id] !== undefined;
      } finally {
        land.rules.combat.rout = kept;
        land.rules.combat.retreat = keptRetreat;
      }
    };
    expect(chase({ hours: 24 * 4 })).toBe(false);
    expect(chase(undefined)).toBe(true);
  });

  it('a defender broken by armour loses more falling back than one broken by infantry, and nothing without the rule', () => {
    const fallBack = (formation: string, retreat: boolean) => {
      const kept = land.rules.combat.retreat;
      if (!retreat) land.rules.combat.retreat = undefined;
      try {
        const { german, french } = border('plains');
        const { session, units } = setup([
          { owner: 'DEU', formation, province: german },
          { owner: 'DEU', formation, province: german },
          { owner: 'DEU', formation, province: german },
          { owner: 'FRA', formation: 'infantry', province: french },
        ]);
        session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
        for (const u of units.slice(0, 3)) attack(session, u, french);
        const defender = units[3]!;
        let guard = 0, before = defender.strengthMilli;
        while (defender.province === french && guard++ < 24 * 10) { before = defender.strengthMilli; session.advance(1); }
        expect(defender.province).not.toBe(french);
        return before - defender.strengthMilli;
      } finally {
        land.rules.combat.retreat = kept;
      }
    };
    const rule = land.rules.combat.retreat!;
    expect(rule).toBeDefined();
    const byArmour = fallBack('armour', true), byInfantry = fallBack('infantry', true);
    expect(byArmour).toBeGreaterThan(byInfantry);
    expect(byInfantry).toBeGreaterThan(0);
    expect(fallBack('armour', false)).toBeLessThan(byInfantry);
  });

  it('a single attacker breaks first against an equal defender, and recovers after a quiet day', () => {
    const { german, french } = border('plains');
    const { session, state, units } = setup([
      { owner: 'DEU', formation: 'infantry', province: german },
      { owner: 'FRA', formation: 'infantry', province: french },
    ]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    attack(session, units[0]!, french);
    session.advance(24 * 6);
    expect(units[0]!.province).toBe(german);
    expect(units[0]!.path).toEqual([]);
    expect(state.marching).toEqual([]);
    expect(units[1]!.province).toBe(french);
    const low = units[0]!.organisationMilli;
    session.advance(24 * 3);
    expect(units[0]!.organisationMilli).toBeGreaterThan(low);
  });

  it('mountains and rivers weaken the attacker, and narrow ground limits how many fight', () => {
    const plains = border('plains');
    const open = setup([{ owner: 'DEU', formation: 'infantry', province: plains.german }, { owner: 'FRA', formation: 'infantry', province: plains.french }]);
    open.session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    attack(open.session, open.units[0]!, plains.french);
    const base = currentBattles(open.state, land)[0]!.attackers.power;

    const crossing = world.provinces.flatMap((p) => p.rivers.map(([n]) => ({ from: p.id, to: n }))).find((c) => ownerOf(c.from) !== ownerOf(c.to) && land.terrain[c.to] === 'plains')!;
    const a = ownerOf(crossing.from), b = ownerOf(crossing.to);
    const wet = setup([{ owner: a, formation: 'infantry', province: crossing.from }, { owner: b, formation: 'infantry', province: crossing.to }]);
    wet.session.issue({ type: 'diplomacy.declareWar', country: a, target: b });
    attack(wet.session, wet.units[0]!, crossing.to);
    const river = currentBattles(wet.state, land)[0]!;
    expect(river.attackers.lines[0]!.riverMilli).toBeLessThan(0);
    expect(river.attackers.power).toBeLessThan(base);

    const pass = world.provinces.flatMap((p) => p.neighbours.map((n) => ({ from: p.id, to: n }))).find((c) => ownerOf(c.from) !== ownerOf(c.to) && land.terrain[c.to] === 'mountain')!;
    const c = ownerOf(pass.from), d = ownerOf(pass.to);
    const high = setup([...Array.from({ length: 5 }, () => ({ owner: c, formation: 'infantry', province: pass.from })), { owner: d, formation: 'infantry', province: pass.to }]);
    high.session.issue({ type: 'diplomacy.declareWar', country: c, target: d });
    for (const unit of high.units.slice(0, 5)) attack(high.session, unit, pass.to);
    const mountain = currentBattles(high.state, land)[0]!;
    expect(mountain.width).toBe(60);
    expect(mountain.attackers.engaged.length).toBe(3);
    expect(mountain.attackers.reserve.length).toBe(2);
    expect(mountain.attackers.lines[0]!.terrainMilli).toBeLessThan(0);
    expect(mountain.defenders.lines[0]!.terrainMilli).toBeGreaterThan(0);
  });

  it('replays to the same result, survives saving, and upgrades older saves', () => {
    const { german, french } = border('plains');
    const play = () => {
      const game = setup([
        { owner: 'DEU', formation: 'armour', province: german },
        { owner: 'DEU', formation: 'infantry', province: german },
        { owner: 'FRA', formation: 'infantry', province: french },
      ]);
      game.session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
      attack(game.session, game.units[0]!, french);
      game.session.advance(7);
      attack(game.session, game.units[1]!, french);
      game.session.advance(24 * 4);
      return game;
    };
    const first = play();
    const again = setup([
      { owner: 'DEU', formation: 'armour', province: german },
      { owner: 'DEU', formation: 'infantry', province: german },
      { owner: 'FRA', formation: 'infantry', province: french },
    ]);
    for (const command of first.session.commandHistory()) again.session.schedule(command);
    again.session.advance(first.state.hour);
    expect(again.session.fingerprint()).toBe(first.session.fingerprint());

    const restored = new GameSession(loadGame(saveGame(first.state)), rules, land);
    first.session.advance(200);
    restored.advance(200);
    expect(restored.fingerprint()).toBe(first.session.fingerprint());

    const old = JSON.parse(saveGame(setup([{ owner: 'DEU', formation: 'infantry', province: german }]).state));
    old.version = old.state.version = 5;
    delete old.state.wars;
    delete old.state.control;
    for (const u of Object.values(old.state.units) as Record<string, unknown>[]) { delete u.organisationMilli; delete u.lastCombatHour; }
    const upgraded: GameState = loadGame(JSON.stringify(old));
    expect(upgraded.wars).toEqual([]);
    expect(Object.values(upgraded.units)[0]!.organisationMilli).toBe(1000);
  });
});

describe('experience', () => {
  const ops = land.rules.operations!;
  const combat = land.rules.combat;

  it('a formation gains experience each hour it fights, fights better for it, and replacements thin it out', () => {
    const { german, french } = border('plains');
    const { session, state, units } = setup([
      { owner: 'DEU', formation: 'infantry', province: german },
      { owner: 'FRA', formation: 'infantry', province: french },
    ]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    attack(session, units[0]!, french);
    session.advance(10);
    const fought = currentBattles(state, land).length > 0 ? 9 : 10;
    expect(units[0]!.experienceMilli).toBeGreaterThanOrEqual(fought * combat.experience!.gainHourlyMilli);
    expect(units[1]!.experienceMilli).toBe(units[0]!.experienceMilli);
    // A veteran side loses less each hour than a green one against the same enemy.
    units[0]!.experienceMilli = 0;
    units[1]!.experienceMilli = 0;
    const green = currentBattles(state, land)[0]!.attackers.orgLossMilli;
    units[0]!.experienceMilli = 1000;
    expect(currentBattles(state, land)[0]!.attackers.orgLossMilli).toBeLessThan(green);
    expect(experienceBonusMilli(combat, units[0]!)).toBe(combat.experience!.maxBonusMilli);
    // Rebuilding half its strength halves a veteran's experience.
    state.wars = [];
    const veteran = units[0]!;
    veteran.strengthMilli = 500;
    veteran.organisationMilli = 1000;
    veteran.lastCombatHour = -1000;
    veteran.path = [];
    session.advance(24 * 60);
    expect(veteran.strengthMilli).toBe(1000);
    expect(veteran.experienceMilli).toBeGreaterThan(450);
    expect(veteran.experienceMilli).toBeLessThanOrEqual(500);
  });

  it('a general gains skill and traits from hours of battle', () => {
    const general: General = { name: 'Test', skill: 1 };
    generalLearns(ops, general, ops.skillHours![0]! - 1, 0);
    expect(general).toMatchObject({ skill: 1, attackHours: ops.skillHours![0]! - 1 });
    generalLearns(ops, general, 1, 0);
    expect(general.skill).toBe(2);
    expect(general.traits ?? []).toEqual([]);
    generalLearns(ops, general, ops.traits!.attacker!.hours, 0);
    expect(general.traits).toEqual(['attacker']);
    // The trait adds to the army's attack, not its defence.
    const army = { ...newArmy('A0000001', 'DEU', 1, general), planningMilli: 0 };
    const plain = { ...army, general: { name: 'Plain', skill: general.skill } };
    expect(armyBonusMilli(ops, army, true) - armyBonusMilli(ops, plain, true)).toBe(ops.traits!.attacker!.attackMilli);
    expect(armyBonusMilli(ops, army, false)).toBe(armyBonusMilli(ops, plain, false));
    // Skill stops at five and the hours at their cap.
    generalLearns(ops, general, 5_000_000, 5_000_000);
    expect(general.skill).toBe(5);
    expect(general.attackHours).toBe(MAX_BATTLE_HOURS);
    // Traits for a kind of ground or of formation need hours of that kind, which this fighting did not say.
    expect(general.traits).toEqual(Object.keys(ops.traits!).filter((id) => !ops.traits![id]!.ground && !ops.traits![id]!.unitTypes).sort());
  });
});

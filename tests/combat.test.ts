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
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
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
    expect(battle!.defenders.orgLossMilli).toBe(9);
    expect(battle!.attackers.orgLossMilli).toBe(6);
    session.advance(24 * 10);
    const defender = units[2]!;
    expect(state.units[defender.id]).toBeDefined();
    expect(defender.province).not.toBe(french);
    expect(ownerOf(defender.province)).toBe('FRA');
    expect(defender.strengthMilli).toBeLessThan(1000);
    expect(units[0]!.province).toBe(french);
    expect(controllerOf(state, land, french)).toBe('DEU');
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

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyCommand, holders, loadGame, openWar, sortedIds, validateCommand, type ArmyState, type Command, type GameState, type LandData, type WorldMap } from '../src/sim';
import { newArmy } from '../src/sim/operations';
import { planPincers } from '../src/sim/pincer-ai';
import { bestRings, type RingRules } from '../src/sim/pockets';
import { foesOf, inAnyWar } from '../src/sim/warlist';
import { buildLand, RULES, type Scenario } from '../src/game/setup';
import { STRATEGIES } from '../src/game/strategyBook';

// Rings on an open front: finding them, and the computer sending two armies to close one.
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

describe('the search for rings', () => {
  // A field nine wide and seven deep, each province with six neighbours: rows 0 to 2 are ours, the rest is the enemy's.
  const W = 9, H = 7, at = (x: number, y: number) => y * W + x + 1;
  const neighbours: number[][] = [[]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) neighbours.push([[x - 1, y - 1], [x, y - 1], [x - 1, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].filter(([a, b]) => a! >= 0 && a! < W && b! >= 0 && b! < H).map(([a, b]) => at(a!, b!)));
  const field = { neighbours } as unknown as LandData;
  const rules: RingRules = { maxProvinces: 4, minCaught: 5, maxRadius: 1 };
  /** The enemy also holds the bulge at (4,1) and (4,2). */
  const foe = () => { const f = new Uint8Array(W * H + 1); for (let y = 3; y < H; y++) for (let x = 0; x < W; x++) f[at(x, y)] = 1; f[at(4, 1)] = f[at(4, 2)] = 1; return f; };
  const search = (armies: [number, number][], keep: number[] = []) => { const f = foe(); return bestRings(field, f, new Map(armies), (p) => f[p] === 0, new Set(keep), rules); };

  it('cuts off a bulge at its neck', () => {
    const [best] = search([[at(4, 1), 6], [at(4, 2), 2]]);
    expect(best!.ring).toEqual([at(4, 3), at(5, 3)]);
    expect(best!.inside.sort((a, b) => a - b)).toEqual([at(4, 1), at(4, 2)]);
    expect(best).toMatchObject({ caught: 8, guards: 0, meet: at(4, 3) });
  });
  it('finds two drives that meet behind an army on a straight front', () => {
    const [best] = search([[at(1, 3), 6]]);
    expect(best!.ring).toEqual([at(0, 3), at(2, 3), at(1, 4), at(2, 4)]);
    expect(best!.meet).toBe(at(1, 4));
  });
  it('leaves alone what is too small to be worth it, and never closes a ring round a capital', () => {
    expect(search([[at(1, 3), 4]])).toEqual([]);
    expect(search([[at(1, 3), 6]], [at(1, 3)]).some((r) => r.inside.includes(at(1, 3)))).toBe(false);
  });
});

describe('the computer and its pincers', () => {
  const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);
  const save = (read('public/scenario/1939.json') as { save: string }).save;
  const habit = { ...STRATEGIES.default.offensive!.pincers!, most: 1 };
  const put = (state: GameState, id: string, at: number, units: string[]): ArmyState => {
    const a = newArmy(id, 'DEU', Number(id.slice(1)), { name: '', skill: 1 });
    Object.assign(a, { plan: 'front', enemy: 'POL', units });
    for (const u of units) Object.assign(state.units[u]!, { province: at, path: [], organisationMilli: 1000, strengthMilli: 1000 });
    state.armies[id] = a;
    return a;
  };
  /** Germany at war with Poland: the whole Polish army in one province by the border, a German army at each end of the ring round it. */
  const scene = () => {
    const state = loadGame(save);
    openWar(state, 'DEU', 'POL');
    state.armies = {};
    state.marching = [];
    const held = holders(state, land);
    const foe = new Uint8Array(held.map((h) => (h === 'POL' ? 1 : 0)));
    const capital = state.countries.POL!.capital;
    const poles = sortedIds(state.units).filter((u) => state.units[u]!.owner === 'POL');
    const germans = sortedIds(state.units).filter((u) => state.units[u]!.owner === 'DEU');
    // The first border province with a ring that has two shoulders on German ground.
    for (let p = 1; p < held.length; p++) {
      if (foe[p] !== 1 || p === capital || !land.neighbours[p]!.some((n) => held[n] === 'DEU')) continue;
      const ring = bestRings(land, foe, new Map([[p, poles.length]]), (q) => held[q] === 'DEU', new Set([capital]), habit)[0];
      const ends = ring?.ring.filter((q) => land.neighbours[q]!.some((n) => held[n] === 'DEU')) ?? [];
      if (!ring || ends.length < 2) continue;
      for (const u of poles) Object.assign(state.units[u]!, { province: p, path: [] });
      const from = (q: number) => land.neighbours[q]!.find((n) => held[n] === 'DEU')!;
      const a = put(state, 'A0000001', from(ends[0]!), germans.slice(0, 12)), b = put(state, 'A0000002', from(ends[ends.length - 1]!), germans.slice(12, 24));
      return { state, a, b, ring };
    }
    throw new Error('no ring on the Polish border');
  };
  const plan = (state: GameState, armies: ArmyState[], h = habit) => {
    const commands: Command[] = [];
    const busy = planPincers(state, land, 'DEU', armies, ['POL'], 'POL', holders(state, land), h, commands);
    return { commands, busy };
  };
  const carryOut = (state: GameState, commands: Command[]) => {
    for (const c of commands) {
      expect(validateCommand(state, c, RULES, land)).toEqual({ ok: true });
      applyCommand(state, c, RULES, land);
    }
  };

  it('sends two armies at one meeting point behind the enemy', () => {
    const { state, a, b, ring } = scene();
    const { commands, busy } = plan(state, [a, b]);
    expect([...busy].sort()).toEqual([a.id, b.id]);
    carryOut(state, commands);
    expect(a).toMatchObject({ pincer: b.id, executing: true, target: ring.meet, pincerHour: state.hour });
    expect(b).toMatchObject({ pincer: a.id, executing: true, target: ring.meet });
  });
  it('keeps the pair on its way, and gives it back after its days are up', () => {
    const { state, a, b } = scene();
    carryOut(state, plan(state, [a, b]).commands);
    const later = plan(state, [a, b]);
    expect(later.busy.size).toBe(2);
    expect(later.commands).toEqual([]);
    a.pincerHour = b.pincerHour = state.hour - habit.days * 24;
    carryOut(state, plan(state, [a, b]).commands);
    expect(a.pincer).toBeUndefined();
    expect(b.pincer).toBeUndefined();
    expect(b.pincerHour).toBeUndefined();
  });
  it('sends nobody where the plan asks for none', () => {
    const { state, a, b } = scene();
    expect(plan(state, [a, b], { ...habit, most: 0 })).toEqual({ commands: [], busy: new Set() });
  });
  it('is used against the Soviet Union, and not in the west', () => {
    const of = (id: string) => STRATEGIES.campaigns!.countries.DEU!.find((c) => c.id === id)!.pincers;
    expect(of('barbarossa')).toBe(2);
    expect(of('west')).toBeUndefined();
    expect(STRATEGIES.default.offensive!.pincers!.most).toBe(0);
  });
});

describe('the list of who fights whom', () => {
  it('follows the wars as they come and go', () => {
    const state = { wars: ['DEU|POL', 'FRA|DEU'] } as unknown as GameState;
    expect([...foesOf(state, 'DEU')]).toEqual(['POL', 'FRA']);
    expect(inAnyWar(state, 'ITA')).toBe(false);
    state.wars.push('DEU|ITA');
    expect(inAnyWar(state, 'ITA')).toBe(true);
    state.wars = ['DEU|POL'];
    expect(inAnyWar(state, 'FRA')).toBe(false);
  });
});

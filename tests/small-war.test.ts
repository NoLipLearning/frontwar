import { describe, expect, it } from 'vitest';
import { alongBorder, cutBorder, keepSectors, mendSectors, shareSectors, planHomecoming } from '../src/sim/ai';
import { atWar, findPath, newArmy, setMarching, type GameSession, type LandData, type UnitState } from '../src/sim';
import { leaveAllWars } from '../src/sim/wars';
import { fillNearest, runOperations } from '../src/sim/operations';
import { strategyOf } from '../src/sim/strategy';
import { RULES } from '../src/game/setup';
import { EAST, WEST, twinWar, watchWar } from '../tools/lib/twin-war';
import { loadWorld } from '../tools/lib/world';

// Two equal, made-up countries with no history and no special events (tools/lib/twin-war.ts): what
// goes wrong here is the rules of movement and battle, not a country's plan.
const world = loadWorld();
const small = (seed = 1) => twinWar(world, { seed });
const at = (c: number, r: number) => r * 24 + c + 1;

describe('a small war between two equal countries', () => {
  it('is fought at the front, not on the march, in battles of days and not weeks', () => {
    const { session, land } = small();
    const { figures } = watchWar(session, land, [WEST, EAST], 45);
    // Before: 65 to 70% marching at any moment, 16 to 21% attacking, a third nowhere near the front.
    expect(figures.marching).toBeLessThan(0.6);
    expect(figures.attacking).toBeGreaterThan(0.2);
    expect(figures.atFront).toBeGreaterThan(0.7);
    expect(figures.battles).toBeGreaterThan(30);
    expect(figures.battleHours.mean).toBeLessThan(72);
  });
});

describe('sectors that stay put', () => {
  it('orders the border by walking along it, also round a bulge', () => {
    const { land } = small();
    const contacts: { own: number; foe: number }[] = [];
    // The west holds its half and a bulge eight provinces deep and four high into the east.
    const mine = (p: number) => { const c = (p - 1) % 24, r = Math.floor((p - 1) / 24); return c < 12 || (c < 20 && r >= 6 && r < 10); };
    for (let p = 1; p <= 24 * 16; p++) if (mine(p)) for (const n of land.neighbours[p]!) if (!mine(n)) contacts.push({ own: p, foe: n });
    const states = alongBorder(land, contacts).map((b) => b.state);
    expect(new Set(states).size).toBe(states.length);
    // Each state on the way touches the one before it or, at the bulge, one of the few before that.
    const beside = (a: string, b: string) => land.provincesOfState[a]!.some((p) => land.neighbours[p]!.some((n) => land.state[n] === b));
    const breaks = states.filter((s, i) => i > 0 && !beside(states[i - 1]!, s)).length;
    expect(breaks).toBeLessThanOrEqual(1);
  });

  it('cuts a border into one stretch an army, about as long as each other', () => {
    const border = ['a', 'b', 'c', 'd', 'e', 'f'].map((state) => ({ state, length: 2 }));
    expect(cutBorder(border, 3)).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f']]);
  });

  it('keeps the stretches armies have, hands out only what is new, and cuts afresh when one is far too long', () => {
    const border = ['a', 'b', 'c', 'd', 'e', 'f'].map((state) => ({ state, length: 2 }));
    expect(keepSectors(border, [['a', 'b'], ['c', 'd'], ['e', 'f']], 400, 1800)).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f']]);
    // A state newly on the border goes to an army beside it; nobody else moves.
    const grown = keepSectors(border, [['a', 'b'], ['d'], ['e', 'f']], 400, 1800)!;
    expect(grown.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(grown[2]).toEqual(['e', 'f']);
    // One army with nearly everything: no keeping that.
    expect(keepSectors(border, [['a'], ['b', 'c', 'd', 'e', 'f'], []], 400, 1800)).toBeNull();
  });
});

describe('stretches that broke up', () => {
  const border = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((state) => ({ state, length: 2 }));
  it('are mended by moving only what has to move', () => {
    // The first army also holds one state at the far end: only that one changes hands.
    const sectors = [['a', 'b', 'h'], ['c', 'd', 'e'], ['f', 'g']];
    expect(keepSectors(border, sectors, 400, 1800)).toBeNull();
    expect(mendSectors(border, sectors, [0, 0, 0], 400, 1800)).toEqual([['a', 'b'], ['c', 'd', 'e'], ['f', 'g', 'h']]);
  });
  it('gives an army with nothing left the stretch where it stands, whatever its place in the list', () => {
    const mended = mendSectors(border, [['e', 'f', 'g', 'h'], [], ['a', 'b', 'c', 'd']], [0, 7, 0], 400, 1800)!;
    expect(mended[2]!.slice(0, 2)).toEqual(['a', 'b']);
    expect(mended[1]!.at(-1)).toBe('h');
    expect(mended.flat().sort()).toEqual(border.map((b) => b.state));
  });
  it('cannot be mended when there are more armies than states', () => {
    expect(mendSectors(border.slice(0, 1), [['a'], []], [0, 0], 400, 1800)).toBeNull();
  });
});

describe('filling the line', () => {
  it('sends the nearest formation to a gap, and leaves those in place alone', () => {
    const { session, land } = small();
    const held = land.neighbours.map(() => WEST);
    const [far, near, settled] = Object.values(session.state.units).filter((u) => u.owner === WEST) as UnitState[];
    // Raised first but far off; raised second and next to the gap; standing in its place on the line.
    far!.province = at(0, 5); near!.province = at(9, 5); settled!.province = at(11, 8);
    const marks = { mark: new Int32Array(land.neighbours.length), round: 0 };
    const fill = (open: [number, number][]) => [...fillNearest(land, held, new Set([WEST]), [far!, near!], [settled!], new Map(open), new Set([at(11, 8)]), marks)].sort();
    expect(fill([[at(11, 5), 1]])).toEqual([[near!.id, at(11, 5)]]);
    expect(fill([[at(11, 5), 1], [at(2, 5), 1]])).toEqual([[far!.id, at(2, 5)], [near!.id, at(11, 5)]].sort());
  });

  it('keeps the place of a formation that is attacking', () => {
    const behind = (attackersHold: boolean) => {
      const { session, land } = small();
      const { state } = session;
      session.aiCountries = [];
      const [a, b] = Object.values(state.units).filter((u) => u.owner === WEST) as UnitState[];
      const foe = Object.values(state.units).find((u) => u.owner === EAST)!;
      state.units = { [a!.id]: a!, [b!.id]: b!, [foe.id]: foe };
      a!.province = at(11, 8); b!.province = at(10, 8); foe.province = at(12, 8);
      a!.path = [at(12, 8)];
      state.marching = [a!.id];
      const army = newArmy('A9000001', WEST, 1, { name: 'Test', skill: 1 } as never);
      army.units = [a!.id, b!.id];
      Object.assign(army, { plan: 'front', enemy: EAST });
      state.armies = { [army.id]: army };
      land.rules = { ...land.rules, operations: { ...land.rules.operations!, attackersHold } };
      runOperations(state, land);
      return b!.path[b!.path.length - 1];
    };
    expect(behind(false)).toBe(at(11, 8));
    expect(behind(true)).not.toBe(at(11, 8));
  });
});

describe('more armies than states on a border', () => {
  const border = ['A', 'B', 'C'].map((state, k) => ({ state, length: k === 1 ? 6 : 3 }));
  it('share them, the longest having the most, and nobody is left without', () => {
    const cut = shareSectors(border, [[], [], [], [], []], [0, 0, 0, 0, 0], ['a', 'b', 'c', 'd', 'e']);
    const on = (id: string) => cut.filter((s) => s[0] === id).length;
    expect(cut.every((s) => s.length === 1)).toBe(true);
    for (const b of border) expect(on(b.state)).toBeGreaterThan(0);
  });
  it('stay where they are from day to day, whatever order they are asked in', () => {
    const now = [['A'], ['B'], ['B'], ['B'], ['C']], ids = ['a', 'b', 'c', 'd', 'e'];
    expect(shareSectors(border, now, [2, 2, 2, 2, 2], ids)).toEqual(now);
    expect(shareSectors(border, [...now].reverse(), [0, 0, 0, 0, 0], [...ids].reverse())).toEqual([...now].reverse());
  });
  it('move only the nearest army when a state stands empty', () => {
    expect(shareSectors(border, [['A'], ['A'], ['B'], ['B'], ['B']], [0, 0, 0, 0, 0], ['a', 'b', 'c', 'd', 'e'])).toEqual([['A'], ['A'], ['C'], ['B'], ['B']]);
  });
});

describe('how often armies get their orders', () => {
  /** The hours of two days at which an army with an idle formation behind the line is sent to it. */
  const answered = (players: string[], hour: number) => {
    const { session, land } = small();
    const { state } = session;
    const mine = Object.values(state.units).filter((u) => u.owner === WEST) as UnitState[];
    mine[0]!.province = at(5, 8);
    const army = newArmy('A9000001', WEST, 1, { name: 'Test', skill: 1 } as never);
    army.units = [mine[0]!.id];
    Object.assign(army, { plan: 'front', enemy: EAST });
    state.armies = { [army.id]: army };
    if (players.length > 0) state.players = players;
    state.hour = hour;
    runOperations(state, land);
    return mine[0]!.path.length > 0;
  };
  it('is twice a day for the computer and every six hours for a person', () => {
    expect([12, 18, 24].map((h) => answered([], h))).toEqual([true, false, true]);
    expect([12, 18, 24].map((h) => answered([WEST], h))).toEqual([true, true, true]);
  });
});

describe('what formations fight on', () => {
  it('is what they were fed at midnight, noted only when it fell short', () => {
    const { session, land } = small();
    const { state } = session;
    session.aiCountries = [];
    const mine = Object.values(state.units).filter((u) => u.owner === WEST) as UnitState[];
    // Far more in one province than its state can feed; one alone at home.
    for (const u of mine.slice(1)) { u.province = at(9, 8); u.path = []; }
    mine[0]!.province = at(1, 1);
    session.advance(24 - (state.hour % 24));
    expect(mine[5]!.fedMilli).toBeLessThan(1000);
    expect(mine[0]!.fedMilli).toBeUndefined();
    // Spread out again, they are fed in full the next midnight and nothing is kept.
    mine.forEach((u, i) => { u.province = at(i % 10, i % 16); u.path = []; });
    session.advance(24);
    expect(mine.filter((u) => u.fedMilli !== undefined).length).toBeLessThan(mine.length / 4);
    expect(land.rules.supply.carriedDaily).toBe(true);
  });
});

describe('trains', () => {
  /** A formation of the west in the far corner, told by its army to march across the country past an enemy beside its first step. */
  const march = (board: boolean) => {
    const { session, land } = small();
    const { state } = session;
    session.aiCountries = [];
    const [unit] = Object.values(state.units).filter((u) => u.owner === WEST) as UnitState[];
    const enemy = Object.values(state.units).find((u) => u.owner === EAST)!;
    state.units = { [unit!.id]: unit!, [enemy.id]: enemy };
    state.armies = {};
    unit!.province = at(0, 0);
    // Beside the second province of the way.
    enemy.province = at(1, 1);
    unit!.path = findPath(state, land, WEST, unit!.formation, unit!.province, at(9, 0), 'friendly')!;
    unit!.planned = true;
    setMarching(state, unit!.id, true);
    land.rules = { ...land.rules, redeploy: { ...land.rules.redeploy!, boardOnTheWay: board } };
    return { session, land, unit: unit!, enemy };
  };
  const hours = (m: { session: GameSession; land: LandData; unit: UnitState }) => { let h = 0; while (m.unit.path.length > 0 && h < 2000) { m.session.advance(1); h++; } return h; };

  it('takes a planned march on board once it is clear of the enemy', () => {
    const walks = march(false), rides = march(true);
    expect(rides.unit.railSteps).toBeUndefined();
    const onFoot = hours(walks), byTrain = hours(rides);
    expect(walks.unit.province).toBe(rides.unit.province);
    expect(byTrain * 2).toBeLessThan(onFoot);
  });
});

describe('after the war', () => {
  it('sends the armies home and gives up their front', () => {
    const { session, land } = small();
    const { state } = session;
    session.advance(24 * 10);
    const west = Object.values(state.armies).filter((a) => a.owner === WEST);
    expect(west.some((a) => a.plan === 'front' && a.enemy === EAST)).toBe(true);
    // Every army of the west stands deep in the east when peace comes.
    for (const a of west) for (const u of a.units) { state.units[u]!.province = at(20, 8); state.units[u]!.path = []; }
    for (const s in state.states) state.states[s]!.owner = WEST;
    state.control = {};
    for (const id in state.units) if (state.units[id]!.owner === EAST) delete state.units[id];
    leaveAllWars(state, EAST);
    expect(atWar(state, WEST, EAST)).toBe(false);
    session.advance(24 * 40);
    for (const a of Object.values(state.armies).filter((x) => x.owner === WEST)) expect([a.plan, a.enemy]).toEqual(['none', '']);
    const abroad = Object.values(state.units).filter((u) => u.owner === WEST && state.states[land.state[u.province]!]!.core !== WEST);
    expect(abroad).toEqual([]);
  });

  it('leaves alone an army facing a country it is about to fight', () => {
    const { session, land } = small();
    const { state } = session;
    session.aiCountries = [];
    leaveAllWars(state, EAST);
    const army = newArmy('A9000001', WEST, 1, { name: 'Test', skill: 1 } as never);
    army.units = Object.keys(state.units).filter((id) => state.units[id]!.owner === WEST).slice(0, 5);
    Object.assign(army, { plan: 'front', enemy: EAST });
    state.armies = { [army.id]: army };
    const strategy = strategyOf(RULES.strategy!, WEST);
    expect(planHomecoming(state, land, WEST, undefined, strategy).map((c) => c.type)).toContain('army.clearPlan');
    state.politics[WEST]!.justifying = [{ target: EAST } as never];
    expect(planHomecoming(state, land, WEST, undefined, strategy)).toEqual([]);
  });
});

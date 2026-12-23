import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  atWar,
  buildLandData,
  checkLanding,
  controllerOf,
  createInitialState,
  planInvasionOrders,
  planLandingOrders,
  planOperations,
  withinKm,
  type AirRules,
  type ArmyState,
  type Command,
  type EconomyRules,
  type GameState,
  type LandRules,
  type NavyRules,
  type Strategy,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
const strategy = read('data/ai/default.json') as Strategy;
const force = land.rules.landings!.ai!.force!;
const PREP = land.rules.landings!.seaPrepDays;
const ownerOf = (p: number) => scenario.states.find((x: { id: string }) => x.id === land.state[p]).owner as string;
const londonPort = [...scenario.ports.map((p: { province: number }) => p.province)].filter((p: number) => ownerOf(p) === 'GBR').sort((a: number, b: number) => a - b)[0] as number;

/** Britain at war with France, with `n` British formations in one army in a home port, and whoever else is given. */
const britain = (n: number, others: { owner: string; province: number }[] = [], province = londonPort) => {
  const state = createInitialState({
    seed: 3,
    countries: scenario.countries,
    states: scenario.states.map((s: { forts?: number }) => ({ ...s, forts: 0 })),
    units: [
      ...Array.from({ length: n }, () => ({ owner: 'GBR', formation: 'infantry', province })),
      ...others.map((o) => ({ ...o, formation: 'infantry' })),
    ],
    navalBases: scenario.navalBases,
    ports: scenario.ports,
  });
  const session = new GameSession(state, rules, land);
  expect(session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'FRA' }).ok).toBe(true);
  const units = Object.values(state.units).filter((u) => u.owner === 'GBR').map((u) => u.id);
  expect(session.issue({ type: 'army.create', country: 'GBR', units }).ok).toBe(true);
  return { state, session, army: Object.values(state.armies)[0]! };
};
const invade = (orders: Command[]) => orders.find((c) => c.type === 'army.invade') as { army: string; target: number } | undefined;
const ashore = (state: GameState, army: ArmyState) => army.units.filter((u) => state.units[u] && ownerOf(state.units[u]!.province) !== 'GBR');

describe('the computer sends a landing force', () => {
  it('gives a whole army with no enemy it can march to one landing, on a coast with room beside it', () => {
    const { state, army } = britain(force.minUnits + 2);
    const order = invade(planInvasionOrders(state, land, 'GBR', undefined, strategy))!;
    expect(order).toMatchObject({ type: 'army.invade', country: 'GBR', army: army.id });
    const holder = controllerOf(state, land, order.target)!;
    expect(atWar(state, 'GBR', holder)).toBe(true);
    const beaches = [order.target, ...land.neighbours[order.target]!.filter((n) => land.seaOf[n] === land.seaOf[order.target] && controllerOf(state, land, n) === holder)];
    expect(beaches.length).toBeGreaterThanOrEqual(force.minBeaches);
  });

  it('puts most of it ashore on the same day, and it fights on inland', () => {
    const { state, session, army } = britain(force.minUnits + 2);
    session.aiCountries = ['GBR'];
    let first = 0, most = 0;
    for (let day = 1; day <= PREP + 25; day++) {
      session.advance(24);
      const n = ashore(state, army).length;
      if (n > 0 && first === 0) { first = day; most = n; }
    }
    expect(first).toBeGreaterThan(0);
    expect(most).toBeGreaterThanOrEqual(force.minUnits - 1);
    expect(army.invasion).toBeUndefined();
    expect(army.plan).toBe('front');
    let taken = 0;
    for (let p = 1; p < land.neighbours.length; p++) if (land.state[p] && controllerOf(state, land, p) === 'GBR' && ownerOf(p) !== 'GBR' && scenario.countries.find((c: { id: string; overlord?: string }) => c.id === ownerOf(p))?.overlord !== 'GBR') taken++;
    expect(taken).toBeGreaterThan(force.minBeaches);
  });

  it('does not send too few, nor without the transports for them, nor an army that can march to the enemy', () => {
    expect(planInvasionOrders(britain(force.minUnits - 1).state, land, 'GBR', undefined, strategy)).toEqual([]);
    const poor = britain(force.minUnits + 2).state;
    poor.countries.GBR!.convoys = force.minUnits * land.rules.landings!.convoysPerLanding - 1;
    expect(planInvasionOrders(poor, land, 'GBR', undefined, strategy)).toEqual([]);
    // Italy against France: they share a border, so its armies march.
    const italian = world.provinces.find((p) => ownerOf(p.id) === 'ITA' && land.neighbours[p.id]!.some((n) => ownerOf(n) === 'FRA'))!.id;
    const { state } = britain(0 + 1, Array.from({ length: force.minUnits + 2 }, () => ({ owner: 'ITA', province: italian })));
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'diplomacy.declareWar', country: 'ITA', target: 'FRA' });
    session.issue({ type: 'army.create', country: 'ITA', units: Object.values(state.units).filter((u) => u.owner === 'ITA').map((u) => u.id) });
    expect(planInvasionOrders(state, land, 'ITA', undefined, strategy)).toEqual([]);
  });

  it('waits for the day its strategy sets, and prepares one landing at a time', () => {
    const { state, session } = britain(force.minUnits + 2);
    expect(planInvasionOrders(state, land, 'GBR', undefined, { ...strategy, holdUntil: { FRA: '1943-07-01' } }).some((c) => c.type === 'army.invade' && controllerOf(state, land, c.target) === 'FRA')).toBe(false);
    for (const c of planInvasionOrders(state, land, 'GBR', undefined, strategy)) expect(session.issue(c)).toEqual({ ok: true });
    expect(planInvasionOrders(state, land, 'GBR', undefined, strategy)).toEqual([]);
  });

  it('sends no force before the year its landing craft were there, in historical play only', () => {
    const { state } = britain(force.minUnits + 2);
    const waits = { ...strategy, forcesFrom: { FRA: '1944-06-06' } };
    const onFrance = () => planInvasionOrders(state, land, 'GBR', undefined, waits).some((c) => c.type === 'army.invade' && controllerOf(state, land, c.target) === 'FRA');
    expect(onFrance()).toBe(false);
    // The landings of single formations go on.
    expect(planLandingOrders(state, land, 'GBR', undefined, waits).length).toBeGreaterThan(0);
    state.options = { ...state.options, computer: 'free' } as GameState['options'];
    expect(onFrance()).toBe(true);
  });

  it('lands beside a guarded beach, not on it', () => {
    const plain = britain(force.minUnits + 2);
    const first = invade(planInvasionOrders(plain.state, land, 'GBR', undefined, strategy))!.target;
    const { state } = britain(force.minUnits + 2, [{ owner: 'FRA', province: first }]);
    expect(invade(planInvasionOrders(state, land, 'GBR', undefined, strategy))!.target).not.toBe(first);
  });

  it('stays away from a coast with more enemies close by than it brings', () => {
    const n = force.minUnits + 2;
    const plain = britain(n);
    const first = invade(planInvasionOrders(plain.state, land, 'GBR', undefined, strategy))!.target;
    // One more French formation than the force, in a province two hops inland of the beach: the beaches themselves stay open.
    const coast = new Set([first, ...land.neighbours[first]!]);
    const behind = [...coast].flatMap((p) => land.neighbours[p]!).filter((p) => !coast.has(p) && ownerOf(p) === ownerOf(first)).sort((a, b) => a - b)[0]!;
    const { state } = britain(n, Array.from({ length: Math.floor(n * force.maxNearFoesMilli / 1000) + 1 }, () => ({ owner: ownerOf(first), province: behind })));
    // Even when that coast would score best of all.
    const saved = force.nearFoePoints;
    force.nearFoePoints = 0;
    try {
      expect(invade(planInvasionOrders(state, land, 'GBR', undefined, strategy))?.target).not.toBe(first);
    } finally {
      force.nearFoePoints = saved;
    }
  });

  it('stays home when no coast is worth the voyage', () => {
    const saved = force.minPoints;
    force.minPoints = 1_000_000;
    try {
      expect(planInvasionOrders(britain(force.minUnits + 2).state, land, 'GBR', undefined, strategy)).toEqual([]);
    } finally {
      force.minPoints = saved;
    }
  });

  it('leaves the landing army out of the front plans and the single landings', () => {
    const { state, session, army } = britain(force.minUnits + 2);
    for (const c of planInvasionOrders(state, land, 'GBR', undefined, strategy)) expect(session.issue(c)).toEqual({ ok: true });
    const names = (c: Command) => JSON.stringify(c).includes(`"${army.id}"`) || ('unit' in c && army.units.includes(c.unit as string));
    expect(planOperations(state, land, 'GBR', undefined, strategy).some(names)).toBe(false);
    expect(planLandingOrders(state, land, 'GBR', undefined, strategy).some(names)).toBe(false);
  });
});

describe('an army\'s landing plan', () => {
  const target = world.provinces.find((p) => ownerOf(p.id) === 'FRA' && land.seaOf[p.id] && withinKm(land, land.state[londonPort]!, land.state[p.id]!, 600) && land.neighbours[p.id]!.filter((n) => ownerOf(n) === 'FRA' && land.seaOf[n] === land.seaOf[p.id]).length >= 2)!.id;

  it('sends nobody onto a guarded beach while another beside it is open, and those ashore fight on', () => {
    const beside = land.neighbours[target]!.filter((n) => ownerOf(n) === 'FRA' && land.seaOf[n] === land.seaOf[target]).sort((a, b) => a - b);
    const { state, session, army } = britain(4, [{ owner: 'FRA', province: target }]);
    expect(session.issue({ type: 'army.invade', country: 'GBR', army: army.id, target }).ok).toBe(true);
    session.advance(24 * 2);
    expect(state.landings!.length).toBe(4);
    for (const l of state.landings!) expect(beside).toContain(l.target);
    session.advance(24 * PREP);
    expect(ashore(state, army).length).toBe(4);
    // The beach it was drawn on is still French: the plan is over all the same, and the army has a front.
    expect(controllerOf(state, land, target)).toBe('FRA');
    expect(army.invasion).toBeUndefined();
    expect(army).toMatchObject({ plan: 'front', enemy: 'FRA' });
  });

  it('may start from a port of its own side', () => {
    const { state, session } = britain(1);
    // America stands in the British port as Britain's guest, at war with France beside it.
    state.units.GI = { ...Object.values(state.units)[0]!, id: 'GI', owner: 'USA' };
    session.issue({ type: 'diplomacy.declareWar', country: 'USA', target: 'FRA' });
    expect(checkLanding(state, land, 'USA', 'GI', target, 'sea')).toBe("Sea landings start from a port of your own or your side's");
    ((state.diplomacy ??= {} as NonNullable<GameState['diplomacy']>).access ??= {})['USA>GBR'] = 1;
    expect(checkLanding(state, land, 'USA', 'GI', target, 'sea')).toBeNull();
  });

  it('keeps the army that got ashore on its beachhead, though only another enemy far away has troops to count', () => {
    // Formations ashore in Brittany with no French formation about, and eight Italian ones round a corner of Italy that Britain holds.
    const beach = world.provinces.find((p) => land.state[p.id] === 'FRA-013' && land.seaOf[p.id])!.id;
    const inland = world.provinces.find((p) => land.state[p.id]?.startsWith('ITA') && land.neighbours[p.id]!.some((n) => land.state[n]?.startsWith('ITA')))!.id;
    const corner = land.neighbours[inland]!.find((n) => land.state[n]?.startsWith('ITA'))!;
    const { state, session, army } = britain(force.minUnits + 2, Array.from({ length: 8 }, () => ({ owner: 'ITA', province: inland })), beach);
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'ITA' });
    expect(atWar(state, 'GBR', 'ITA')).toBe(true);
    state.control = { ...state.control, [beach]: 'GBR', [corner]: 'GBR' };
    army.enemy = 'FRA';
    army.plan = 'front';
    const campaigns = { leadMilli: 1000, list: [{ id: 'west', enemies: ['FRA'] }] } as unknown as Parameters<typeof planOperations>[6];
    const orders = planOperations(state, land, 'GBR', undefined, strategy, undefined, campaigns);
    expect(orders.find((c) => c.type === 'ai.main')).toMatchObject({ theatre: 'FRA' });
    const arrow = orders.find((c) => c.type === 'army.arrow' && c.army === army.id) as { target: number } | undefined;
    expect(ownerOf(arrow!.target)).toBe('FRA');
  });
});

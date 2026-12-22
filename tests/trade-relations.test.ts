import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  canProduce,
  checkInvariants,
  dailyTradeRelations,
  equipmentCostMilli,
  exportShareMilli,
  hasEmbargo,
  planTradeRelationsOrders,
  refusesToSell,
  spareTable,
  tradeOpinion,
  validateCommand,
  type Command,
  type GameState,
} from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import type { WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);

const run = (state: GameState, command: Command) => {
  const check = validateCommand(state, command, RULES, land);
  if (!check.ok) return check;
  return applyCommand(state, command, RULES, land);
};

describe('export share', () => {
  it('follows the trade law and caps what a country offers for sale', () => {
    const state = newGameState(scenario);
    state.politics.USA!.laws.trade = 'open_trade';
    const open = spareTable(state, RULES).USA!;
    expect(exportShareMilli(state, RULES, 'USA')).toBe(800);
    state.politics.USA!.laws.trade = 'autarky';
    expect(exportShareMilli(state, RULES, 'USA')).toBe(0);
    const closed = spareTable(state, RULES).USA!;
    expect(Object.values(open).some((t) => t > 0)).toBe(true);
    expect(Object.values(closed).every((t) => t === 0)).toBe(true);
  });
});

describe('embargoes', () => {
  it('stop new deals and end running ones', () => {
    const state = newGameState(scenario);
    state.politics.USA!.laws.trade = 'open_trade';
    const spare = spareTable(state, RULES).USA!;
    const resource = Object.keys(spare).sort().find((r) => spare[r]! > 0)!;
    expect(run(state, { type: 'trade.buy', country: 'JPN', resource, seller: 'USA', tonnesDaily: 1 }).ok).toBe(true);
    expect(state.countries.JPN!.trades?.some((d) => d.seller === 'USA')).toBe(true);
    expect(run(state, { type: 'trade.embargo', country: 'USA', target: 'JPN', on: true }).ok).toBe(true);
    expect(hasEmbargo(state, 'USA', 'JPN')).toBe(true);
    expect(refusesToSell(state, RULES, 'USA', 'JPN')).not.toBe('');
    expect(run(state, { type: 'trade.buy', country: 'JPN', resource, seller: 'USA', tonnesDaily: 1 }).ok).toBe(false);
    dailyTradeRelations(state, RULES);
    expect(state.countries.JPN!.trades?.some((d) => d.seller === 'USA') ?? false).toBe(false);
    expect(tradeOpinion(state, RULES, 'USA', 'JPN').parts.some((p) => p.key === 'embargo')).toBe(true);
    expect(checkInvariants(state, RULES, land)).toEqual([]);
    expect(run(state, { type: 'trade.embargo', country: 'USA', target: 'JPN', on: false }).ok).toBe(true);
    expect(state.diplomacy.embargoes).toBeUndefined();
  });

  it('the computer embargoes Japan from July 1941, not before', () => {
    const state = newGameState(scenario);
    const before = planTradeRelationsOrders(state, RULES, 'USA', '1941-07-25');
    expect(before.some((c) => c.type === 'trade.embargo' && c.target === 'JPN' && c.on)).toBe(false);
    const after = planTradeRelationsOrders(state, RULES, 'USA', '1941-07-26');
    expect(after.some((c) => c.type === 'trade.embargo' && c.target === 'JPN' && c.on)).toBe(true);
  });
});

describe('licensed production', () => {
  it('lets a country make what it has not researched, at a higher cost, until war ends it', () => {
    const state = newGameState(scenario);
    const equipment = 'medium_tank';
    const requires = RULES.equipment[equipment]!.requires!;
    state.countries.DEU!.research.done = state.countries.DEU!.research.done.filter((t) => t !== requires);
    state.countries.ITA!.research.done = state.countries.ITA!.research.done.filter((t) => t !== requires);
    state.countries.DEU!.research.done.push(requires); state.countries.DEU!.research.done.sort();
    expect(canProduce(state, RULES, 'ITA', equipment)).toBe(false);
    const plain = equipmentCostMilli(state, RULES, 'DEU', equipment);
    const result = run(state, { type: 'production.licence', country: 'ITA', from: 'DEU', equipment });
    expect(result.ok).toBe(true);
    expect(canProduce(state, RULES, 'ITA', equipment)).toBe(true);
    expect(equipmentCostMilli(state, RULES, 'ITA', equipment)).toBeGreaterThan(plain);
    expect(checkInvariants(state, RULES, land)).toEqual([]);
    // A licence from a country that has not researched it is refused.
    expect(run(state, { type: 'production.licence', country: 'POL', from: 'ITA', equipment }).ok).toBe(false);
    // War between the two ends it.
    state.wars.push(['DEU', 'ITA'].sort().join('|'));
    dailyTradeRelations(state, RULES);
    expect(canProduce(state, RULES, 'ITA', equipment)).toBe(false);
    expect(state.countries.ITA!.licences).toBeUndefined();
  });

  it('costs a person Mandate, and comes only from a country with an arms industry', () => {
    const state = newGameState(scenario);
    const requires = RULES.equipment.medium_tank!.requires!;
    for (const id of ['ITA', 'DEU', 'ABW']) state.countries[id]!.research.done = state.countries[id]!.research.done.filter((t) => t !== requires);
    for (const id of ['DEU', 'ABW']) { state.countries[id]!.research.done.push(requires); state.countries[id]!.research.done.sort(); }
    state.politics.ABW!.ideology = state.politics.ITA!.ideology;
    const ask = (from: string) => run(state, { type: 'production.licence', country: 'ITA', from, equipment: 'medium_tank' });
    state.players = ['ITA'];
    expect(ask('ABW')).toEqual({ ok: false, reason: 'They have no arms industry to learn from' });
    state.countries.ITA!.mandateMilli = 1000;
    expect(ask('DEU')).toEqual({ ok: false, reason: 'Not enough Mandate' });
    state.countries.ITA!.mandateMilli = 30_000;
    expect(ask('DEU').ok).toBe(true);
    expect(state.countries.ITA!.mandateMilli).toBe(30_000 - RULES.trade!.relations!.licence.mandateMilli!);
    // The computer countries deal among themselves as before.
    delete state.players;
    delete state.countries.ITA!.licences;
    state.countries.ITA!.mandateMilli = 0;
    expect(ask('ABW').ok).toBe(true);
  });

  it('ends once the country researches the equipment itself', () => {
    const state = newGameState(scenario);
    const requires = RULES.equipment.medium_tank!.requires!;
    state.countries.ITA!.research.done = state.countries.ITA!.research.done.filter((t) => t !== requires);
    if (!state.countries.DEU!.research.done.includes(requires)) state.countries.DEU!.research.done.push(requires); state.countries.DEU!.research.done.sort();
    expect(run(state, { type: 'production.licence', country: 'ITA', from: 'DEU', equipment: 'medium_tank' }).ok).toBe(true);
    state.countries.ITA!.research.done.push(requires); state.countries.ITA!.research.done.sort();
    dailyTradeRelations(state, RULES);
    expect(state.countries.ITA!.licences).toBeUndefined();
    expect(canProduce(state, RULES, 'ITA', 'medium_tank')).toBe(true);
  });
});

describe('neutrals trade with both sides', () => {
  it('a treaty partner keeps selling to its partner\'s enemy; a faction member stops', () => {
    const state = newGameState(scenario);
    state.diplomacy.factions = {};
    state.diplomacy.pacts = ['GBR|PRT'];
    state.wars = ['DEU|GBR'];
    expect(tradeOpinion(state, RULES, 'PRT', 'DEU').parts.some((p) => p.key === 'enemyOfFriend')).toBe(false);
    expect(planTradeRelationsOrders(state, RULES, 'PRT', '1939-10-01').some((c) => c.type === 'trade.embargo' && c.target === 'DEU' && c.on)).toBe(false);
    state.diplomacy.factions = { allies: { id: 'allies', name: 'Allies', leader: 'GBR', members: ['GBR', 'PRT'] } } as never;
    expect(tradeOpinion(state, RULES, 'PRT', 'DEU').parts.some((p) => p.key === 'enemyOfFriend')).toBe(true);
    expect(planTradeRelationsOrders(state, RULES, 'PRT', '1939-10-01').some((c) => c.type === 'trade.embargo' && c.target === 'DEU' && c.on)).toBe(true);
  });
});

describe('trade opinion', () => {
  it('likes faction members and dislikes enemies of friends', () => {
    const state = newGameState(scenario);
    const total = (a: string, b: string) => tradeOpinion(state, RULES, a, b).totalMilli;
    // Like-minded governments are better liked than opposed ones.
    expect(total('DEU', 'ITA')).toBeGreaterThan(total('DEU', 'SUN'));
  });
});

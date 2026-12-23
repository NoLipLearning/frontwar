import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  conversionCostMilli,
  convertible,
  createInitialState,
  economyLedger,
  freeSlots,
  planConstructionOrders,
  strategyOf,
  workshopTotals,
  type Command,
  type EconomyRules,
  type GameState,
} from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { STRATEGIES } from '../src/game/strategyBook';

// Conversion alone, without a country's peacetime slowdown or its laws.
const rules = { ...(JSON.parse(readFileSync('data/rules/economy.json', 'utf8')) as EconomyRules), peaceSlowdown: {} };

const newState = (): GameState =>
  createInitialState({
    seed: 7,
    countries: [{ id: 'DEU', name: 'Germany' }],
    states: [{ id: 'DEU-001', owner: 'DEU', workshops: 20, arsenals: 2, infrastructure: 4, slots: 22 }],
  });

const toArsenal: Command = { type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'arsenal', convert: true };
const toWorkshop: Command = { type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'workshop', convert: true };

describe('converting factories', () => {
  it('needs no free building slot and takes none', () => {
    const session = new GameSession(newState(), rules);
    expect(freeSlots(session.state, 'DEU-001')).toBe(0);
    expect(session.issue(toArsenal).ok).toBe(true);
    session.advance(1);
    expect(freeSlots(session.state, 'DEU-001')).toBe(0);
  });

  it('costs less than a new Arsenal, and the Workshop works on until the change is done', () => {
    expect(rules.conversions!.arsenal!.costMilli).toBeLessThan(rules.buildings.arsenal.costMilli);
    const session = new GameSession(newState(), rules);
    session.issue(toArsenal);
    session.advance(1);
    const site = economyLedger(session.state, rules, 'DEU').projects[0]!;
    expect(site.costMilli).toBe(rules.conversions!.arsenal!.costMilli);
    session.advance((site.daysLeft - 1) * 24);
    expect(session.state.states['DEU-001']).toMatchObject({ workshops: 20, arsenals: 2 });
    session.advance(24);
    expect(session.state.states['DEU-001']).toMatchObject({ workshops: 19, arsenals: 3 });
    expect(session.state.countries.DEU!.construction).toEqual([]);
  });

  it('turns an Arsenal back into a Workshop at a higher cost', () => {
    const session = new GameSession(newState(), rules);
    session.issue(toWorkshop);
    session.advance(1);
    const site = economyLedger(session.state, rules, 'DEU').projects[0]!;
    expect(site.costMilli).toBeGreaterThan(rules.conversions!.arsenal!.costMilli);
    session.advance(site.daysLeft * 24);
    expect(session.state.states['DEU-001']).toMatchObject({ workshops: 21, arsenals: 1 });
  });

  it('never queues more changes than there are factories to change', () => {
    const session = new GameSession(newState(), rules);
    for (let i = 0; i < 2; i++) {
      expect(session.issue(toWorkshop).ok).toBe(true);
      session.advance(1);
    }
    expect(convertible(session.state, rules, 'DEU-001', 'workshop')).toBe(0);
    expect(session.issue(toWorkshop)).toEqual({ ok: false, reason: 'No factory left to convert in that state' });
  });

  it('refuses to convert into something that is not a factory', () => {
    const session = new GameSession(newState(), rules);
    expect(session.issue({ ...toArsenal, building: 'fort' } as Command).ok).toBe(false);
  });

  it('drops a change whose factory is gone, and makes nothing from nothing', () => {
    const state = newState();
    const session = new GameSession(state, rules);
    session.issue(toWorkshop);
    session.advance(1);
    session.state.states['DEU-001']!.arsenals = 0;
    session.advance(24 * 400);
    expect(session.state.states['DEU-001']).toMatchObject({ workshops: 20, arsenals: 0 });
    expect(session.state.countries.DEU!.construction).toEqual([]);
  });
});

describe('converting factories in the whole game', () => {
  const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8')) as Scenario;
  const land = buildLand(JSON.parse(readFileSync('public/map/world.json', 'utf8')), scenario);

  it('gets cheaper as the economy goes over to war', () => {
    const state = newGameState(scenario, 3);
    const costs = ['civilian', 'partial_mobilisation', 'war_economy', 'total_war'].map((law) => {
      state.politics.GBR!.laws.economy = law;
      return conversionCostMilli(state, RULES, 'GBR', 'arsenal');
    });
    expect(costs[0]).toBeGreaterThan(costs[1]!);
    expect(costs[1]).toBeGreaterThan(costs[2]!);
    expect(costs[2]).toBeGreaterThan(costs[3]!);
  });

  /** Britain with Workshops to spare and no room left for a new factory. */
  const fullBritain = () => {
    const state = newGameState(scenario, 3);
    for (const s of Object.values(state.states)) if (s.owner === 'GBR') { s.workshops += 5; s.slots = s.workshops + s.arsenals + (s.shipyards ?? 0); s.infrastructure = 5; }
    return state;
  };
  const orders = (state: GameState, posture: 'build' | 'war') =>
    planConstructionOrders(state, RULES, 'GBR', workshopTotals(state), { land, plan: { strategy: strategyOf(STRATEGIES, 'GBR'), posture } })
      .filter((c) => c.type === 'construction.add' && c.convert);

  it('the computer at war converts idle Workshops when it has no room for new factories', () => {
    expect(orders(fullBritain(), 'war').length).toBeGreaterThan(0);
  });

  it('the computer leaves its Workshops alone in peacetime, or when its Arsenals already want for coal and steel', () => {
    expect(orders(fullBritain(), 'build')).toEqual([]);
    const short = fullBritain();
    short.countries.GBR!.industryMilli = 500;
    expect(orders(short, 'war')).toEqual([]);
  });

  it('the computer keeps one crew of Workshops for other building', () => {
    const state = fullBritain();
    for (const s of Object.values(state.states)) if (s.owner === 'GBR') s.workshops = 0;
    const home = Object.keys(state.states).filter((id) => state.states[id]!.owner === 'GBR').sort()[0]!;
    state.states[home]!.workshops = 20;
    const idle = economyLedger(state, RULES, 'GBR').idle;
    expect(idle).toBeGreaterThan(0);
    expect(idle).toBeLessThanOrEqual(RULES.maxWorkshopsPerProject);
    expect(orders(state, 'war')).toEqual([]);
  });
});

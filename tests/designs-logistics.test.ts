import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MILLI,
  buildLandData,
  createInitialState,
  designFor,
  generalLearnsLogistics,
  lackingTechnology,
  logisticsOf,
  newArmy,
  planDesignOrders,
  supplyTable,
  supplyKey,
  type EconomyRules,
  type General,
  type LandRules,
  type TerrainRules,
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
const designs = STRATEGIES.default.designs!;

const fresh = () => createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states, units: scenario.units });

describe('the computer draws up its own designs', () => {
  it('waits for the research its companies need', () => {
    const state = fresh();
    state.countries.DEU!.research.done = state.countries.DEU!.research.done.filter((t) => t !== 'field_radio' && t !== 'field_hospitals');
    expect(lackingTechnology(state, land, 'DEU', { battalions: { infantry: 9 }, support: { signals: 1 } })).toBe('field_radio');
    expect(planDesignOrders(state, land, 'DEU', designs).filter((c) => c.type === 'template.create' && c.name === 'Infantry Division')).toHaveLength(0);
    expect(designFor(state, land, 'DEU', 'infantry', designs)).toBe('infantry');
  });

  it('draws up a design once, then trains it in place of the standard one', () => {
    const state = fresh();
    const done = new Set([...state.countries.DEU!.research.done, 'field_radio', 'field_hospitals']);
    state.countries.DEU!.research.done = [...done].sort();
    const session = new GameSession(state, rules, land);
    const orders = planDesignOrders(state, land, 'DEU', designs);
    const infantry = orders.find((c) => c.type === 'template.create' && c.name === 'Infantry Division');
    expect(infantry).toBeDefined();
    expect(session.issue(infantry!)).toEqual({ ok: true });
    expect(planDesignOrders(state, land, 'DEU', designs).some((c) => c.type === 'template.create' && c.name === 'Infantry Division')).toBe(false);
    const id = designFor(state, land, 'DEU', 'infantry', designs);
    expect(id).not.toBe('infantry');
    expect(state.templates[id]!.support.signals).toBe(1);
    // Someone else's design of the same name is not Germany's.
    expect(designFor(state, land, 'FRA', 'infantry', designs)).toBe('infantry');
  });
});

describe('a general\'s logistics', () => {
  it('starts at 1 and rises with days short of supply', () => {
    const general: General = { name: 'Test', skill: 1 };
    expect(logisticsOf(general)).toBe(1);
    const steps = land.rules.operations!.logisticsDays!;
    generalLearnsLogistics(general, steps[0]! - 1, land.rules.operations);
    expect(logisticsOf(general)).toBe(1);
    generalLearnsLogistics(general, 1, land.rules.operations);
    expect(logisticsOf(general)).toBe(2);
    generalLearnsLogistics(general, 10_000_000, land.rules.operations);
    expect(logisticsOf(general)).toBe(5);
  });

  it('cuts what the army needs from the supply line', () => {
    const demand = (logistics?: number) => {
      const state = fresh();
      const ids = Object.keys(state.units).filter((id) => state.units[id]!.owner === 'DEU').sort();
      const army = newArmy('A0000001', 'DEU', 1, { name: '', skill: 1, ...(logistics ? { logistics } : {}) });
      army.units = ids;
      state.armies[army.id] = army;
      const first = state.units[ids[0]!]!;
      return supplyTable(state, land).get(supplyKey('DEU', land.state[first.province]!))!.demandMilli;
    };
    const plain = demand(), good = demand(5);
    expect(good).toBeLessThan(plain);
    expect(good).toBeGreaterThanOrEqual(Math.floor((plain * (MILLI - 4 * land.rules.operations!.logisticsCutMilli!)) / MILLI) - 20);
  });
});

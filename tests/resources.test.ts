import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MATERIALS_1936, MATERIAL_STOCKS_1936 } from '../src/sim/materials-1936';
import { GameSession, createInitialState, loadGame, resourceLedger, type EconomyRules } from '../src/sim';

const rules = JSON.parse(readFileSync('data/rules/economy.json', 'utf8')) as EconomyRules;
const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8'));

const small = () =>
  createInitialState({
    seed: 1,
    countries: [{ id: 'DEU', name: 'Germany' }, { id: 'ITA', name: 'Italy' }],
    states: [
      { id: 'DEU-001', owner: 'DEU', workshops: 8, arsenals: 2, infrastructure: 3, slots: 20, resources: { coal: 36500, steel: 1000 } },
      { id: 'ITA-001', owner: 'ITA', workshops: 5, arsenals: 0, infrastructure: 3, slots: 20 },
    ],
  });
const row = (state: ReturnType<typeof small>, country: string, resource: string) =>
  resourceLedger(state, rules, country).find((r) => r.resource === resource)!;

describe('resources', () => {
  it('shows output, use and balance per day', () => {
    const coal = row(small(), 'DEU', 'coal');
    // Only Arsenals (and Shipyards) burn coal and steel: 2 of them at 5,000 and 500 tonnes a day.
    expect(coal).toMatchObject({ outputDaily: 100000, needDaily: 10000, balanceDaily: 90000, factories: 2 });
    expect(row(small(), 'DEU', 'steel').balanceDaily).toBe(2739 - 1000);
  });

  it('adds up to exactly the yearly figure over 365 days', () => {
    const state = small();
    state.states['DEU-001']!.workshops = 0;
    state.states['DEU-001']!.arsenals = 0;
    const session = new GameSession(state, rules);
    session.advance(365 * 24);
    expect(session.state.countries.DEU!.resourceStock).toMatchObject({ coal: 36500000, steel: 1000000 });
  });

  it('builds a store from a surplus and never goes below zero in a shortfall', () => {
    const state = small();
    // Six Arsenals need 3,000 tonnes of steel a day, more than the 2,739 mined.
    state.states['DEU-001']!.arsenals = 6;
    const session = new GameSession(state, rules);
    session.advance(10 * 24);
    expect(session.state.countries.DEU!.resourceStock.coal).toBe(700000);
    expect(session.state.countries.DEU!.resourceStock.steel ?? 0).toBe(0);
    expect(session.state.countries.ITA!.resourceStock.coal ?? 0).toBe(0);
  });

  it('moves with the state when it changes hands', () => {
    const state = small();
    state.states['DEU-001']!.owner = 'ITA';
    expect(row(state, 'ITA', 'coal').outputDaily).toBe(100000);
    expect(row(state, 'DEU', 'coal').outputDaily).toBe(0);
  });

  it('gives the 1936 powers their historical output', () => {
    const state = createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states });
    const yearly = (country: string, resource: string) => Math.round((row(state, country, resource).outputDaily * 365) / 1000);
    expect(Math.abs(yearly('USA', 'oil') - 148868)).toBeLessThan(5);
    expect(Math.abs(yearly('GBR', 'coal') - 232114)).toBeLessThan(5);
    expect(Math.abs(yearly('SUN', 'steel') - 16341)).toBeLessThan(5);
    expect(yearly('ROU', 'oil')).toBeGreaterThan(yearly('DEU', 'oil'));
  });

  it('upgrades a save from before resources existed', () => {
    const old = JSON.stringify({
      format: 'frontwar-save', version: 3,
      state: { version: 3, hour: 0, rngState: 1,
        countries: { DEU: { id: 'DEU', name: 'Germany', mandateMilli: 0, construction: [], production: [], stockpile: {} } },
        states: { 'DEU-001': { id: 'DEU-001', owner: 'DEU', workshops: 3, arsenals: 1, infrastructure: 2, slots: 8 } } },
    });
    const state = loadGame(old);
    // The later step that brought aluminium, chromium, rubber and tungsten gives the 1936 deposits and stores.
    expect(state.countries.DEU!.resourceStock).toEqual(MATERIAL_STOCKS_1936.DEU);
    expect(state.states['DEU-001']!.resources).toEqual(MATERIALS_1936['DEU-001'] ?? {});
  });
});

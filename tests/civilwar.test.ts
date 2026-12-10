import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession, atWar, buildLandData, checkInvariants, civilWarOf, createInitialState, dayFromText, endCivilWar, fingerprint, isAlive, loadGame, rebelId, rebelStates, saveGame, startCivilWar, statesOf,
  type AirRules, type EconomyRules, type LandRules, type NavyRules, type PeaceRules, type PoliticsRules, type TerrainRules, type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const peace = read('data/rules/peace.json') as PeaceRules;
const politics = read('data/rules/politics.json') as PoliticsRules;
const rules = { ...read('data/rules/economy.json'), politics } as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules, { peace });
const start = () => createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units, airfields: scenario.airfields, wings: scenario.wings, politics: scenario.politics });
const civil = peace.civilWar!;

describe('civil wars', () => {
  it('split a country into a joined-up rebel part away from the capital, with the troops standing there', () => {
    const state = start();
    const before = statesOf(state, 'ESP');
    const units = Object.values(state.units).filter((u) => u.owner === 'ESP').length;
    const stock = { ...state.countries.ESP!.stockpile };
    const taken = rebelStates(state, land, 'ESP', 450);
    expect(taken.length).toBe(Math.floor((before.length * 450) / 1000));
    expect(taken).not.toContain(land.state[state.countries.ESP!.capital]);
    // Every rebel state touches another one: the rising holds one piece of the country.
    if (taken.length > 1) for (const id of taken) expect(land.stateNeighbours[land.stateIndex[id]!]!.some((n) => taken.includes(land.stateIds[n]!))).toBe(true);

    expect(startCivilWar(state, land, civil, 'ESP', 'fascist', 450)).toBe(true);
    const rebel = rebelId('ESP');
    expect(statesOf(state, rebel)).toEqual(taken);
    expect(statesOf(state, 'ESP').length).toBe(before.length - taken.length);
    expect(atWar(state, 'ESP', rebel)).toBe(true);
    expect(state.politics[rebel]!.ideology).toBe('fascist');
    expect(state.countries[rebel]!.name).toBe('Fascist Spain');
    expect(state.countries[rebel]!.capital).toBeGreaterThan(0);
    expect(Object.values(state.politics.ESP!.popularity).reduce((a, b) => a + b, 0)).toBe(1000);
    const mine = Object.values(state.units).filter((u) => u.owner === 'ESP'), theirs = Object.values(state.units).filter((u) => u.owner === rebel);
    expect(mine.length + theirs.length).toBe(units);
    for (const u of theirs) expect(taken).toContain(land.state[u.province]);
    for (const u of mine) expect(taken).not.toContain(land.state[u.province]);
    for (const kind of Object.keys(stock)) expect((state.countries.ESP!.stockpile[kind] ?? 0) + (state.countries[rebel]!.stockpile[kind] ?? 0)).toBe(stock[kind]);
    // One at a time, and never for the ideology already in power.
    expect(startCivilWar(state, land, civil, 'ESP', 'communist', 450)).toBe(false);
    expect(startCivilWar(state, land, civil, 'DEU', 'fascist', 450)).toBe(false);
    expect(checkInvariants(state, rules, land)).toEqual([]);
    expect(fingerprint(loadGame(saveGame(state)))).toBe(fingerprint(state));
  });

  it('end with the country whole again, under the rebels\' ideology if they won', () => {
    for (const rebelsWon of [false, true]) {
      const state = start();
      const all = statesOf(state, 'ESP');
      const units = Object.values(state.units).filter((u) => u.owner === 'ESP').length;
      const stock = { ...state.countries.ESP!.stockpile };
      const was = state.politics.ESP!.ideology;
      startCivilWar(state, land, civil, 'ESP', 'fascist', 450);
      endCivilWar(state, land, civil, civilWarOf(state, 'ESP')!, rebelsWon);
      expect(statesOf(state, 'ESP')).toEqual(all);
      expect(isAlive(state, rebelId('ESP'))).toBe(false);
      expect(state.wars.some((w) => w.includes(rebelId('ESP')))).toBe(false);
      expect(state.civilWars).toBeUndefined();
      expect(state.politics.ESP!.ideology).toBe(rebelsWon ? 'fascist' : was);
      expect(Object.values(state.politics.ESP!.popularity).reduce((a, b) => a + b, 0)).toBe(1000);
      expect(state.politics.ESP!.stabilityBaseMilli).toBeGreaterThanOrEqual(civil.stabilityAfterMilli);
      expect(Object.values(state.units).filter((u) => u.owner === 'ESP').length).toBe(units);
      expect(state.countries.ESP!.stockpile).toEqual(stock);
      expect(checkInvariants(state, rules, land)).toEqual([]);
    }
  });

  it('break out in Spain on 17 July 1936, are fought by the computer, and replay identically', () => {
    const play = () => {
      const session = new GameSession(start(), rules, land);
      session.aiCountries = Object.keys(session.state.countries).sort();
      session.advance((dayFromText('1936-07-17') + 2) * 24);
      return session;
    };
    const session = play();
    const record = civilWarOf(session.state, 'ESP')!;
    expect(record.rebel).toBe(rebelId('ESP'));
    expect(session.aiCountries).toContain(record.rebel);
    expect(session.state.diplomacy.events.some((e) => e.kind === 'civilWar' && e.a === 'ESP')).toBe(true);
    expect(checkInvariants(session.state, rules, land)).toEqual([]);
    expect(play().fingerprint()).toBe(session.fingerprint());
    // An unstable country with a strong rival splits at the monthly look, too.
    const state = session.state;
    state.politics.POL!.stabilityBaseMilli = civil.maxStabilityMilli;
    state.politics.POL!.popularity = { authoritarian: 400, communist: 400, democratic: 100, fascist: 100 };
    const rival = state.politics.POL!.ideology === 'communist' ? 'authoritarian' : 'communist';
    session.advance(31 * 24);
    expect(civilWarOf(state, 'POL')?.ideology).toBe(rival);
  }, 60_000);
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { GameSession, checkInvariants, sortedIds, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(read('public/map/world.json') as WorldMap, scenario);

describe('sanity alarms', () => {
  it('finds nothing wrong with the 1936 start', () => {
    expect(checkInvariants(newGameState(scenario), RULES, land)).toEqual([]);
  });

  it('finds nothing wrong after a year of every country played by the computer, all rules on', () => {
    const session = new GameSession(newGameState(scenario, 3), RULES, land);
    session.aiCountries = sortedIds(session.state.countries);
    session.advance(365 * 24);
    expect(checkInvariants(session.state, RULES, land)).toEqual([]);
  }, 60_000);

  it('raises an alarm for each kind of nonsense', () => {
    const state = newGameState(scenario);
    const unit = Object.keys(state.units)[0]!;
    state.countries.DEU!.stockpile.infantry_kit = -5;
    state.countries.FRA!.mandateMilli = 0.5;
    state.states['POL-001']!.owner = 'NOWHERE';
    state.units[unit]!.strengthMilli = 1500;
    state.units[unit]!.province = 0;
    state.wars.push('DEU|DEU');
    const codes = new Set(checkInvariants(state, RULES, land).map((a) => a.code));
    for (const code of ['negative-stockpile', 'fraction', 'unknown-country', 'strength-out-of-range', 'off-the-map', 'bad-war']) expect(codes).toContain(code);
  });

  it('lists a fault that repeats only a few times', () => {
    const state = newGameState(scenario);
    for (const id of Object.keys(state.countries)) state.countries[id]!.convoys = -1;
    const alarms = checkInvariants(state, RULES, land).filter((a) => a.code === 'negative-convoys');
    expect(alarms.length).toBe(6);
    expect(alarms[5]!.detail).toMatch(/more of this kind/);
  });
});

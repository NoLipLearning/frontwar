import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, buildLandData, createInitialState, type EconomyRules, type LandRules, type TerrainRules, type WorldMap } from '../src/sim';
import { parseConsole, type ConsoleContext } from '../src/ui/console';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const session = () => new GameSession(createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states, units: scenario.units }), rules, land);
const ctx = (s: GameSession, selectedProvince = 0): ConsoleContext => ({
  state: s.state, land, rules, player: 'DEU', selectedProvince,
  stateNames: Object.fromEntries(world.states.map((x) => [x.id, x.name])),
});
const run = (s: GameSession, line: string, province = 0) => {
  const action = parseConsole(line, ctx(s, province));
  return { action, results: action.commands.map((c) => s.issue(c)) };
};

describe('test console', () => {
  it('gives the player equipment, or another country when named', () => {
    const s = session();
    const had = s.state.countries.DEU!.stockpile.artillery ?? 0;
    expect(run(s, 'equipment artillery 500').results).toEqual([{ ok: true }]);
    expect(s.state.countries.DEU!.stockpile.artillery).toBe(had + 500);
    const french = s.state.countries.FRA!.stockpile.infantry_kit ?? 0;
    run(s, 'equipment infantry_kit 100 france');
    expect(s.state.countries.FRA!.stockpile.infantry_kit).toBe(french + 100);
  });

  it('declares war for the player or between two others', () => {
    const s = session();
    run(s, 'war POL');
    run(s, 'war ITA FRA');
    expect(s.state.wars).toEqual(['DEU|POL', 'FRA|ITA']);
    run(s, 'peace POL');
    expect(s.state.wars).toEqual(['FRA|ITA']);
  });

  it('gives the clicked state, or one by ID, and annexes whole countries', () => {
    const s = session();
    const polish = Object.values(s.state.states).find((x) => x.owner === 'POL')!;
    const province = land.provincesOfState[polish.id]![0]!;
    run(s, 'give', province);
    expect(s.state.states[polish.id]!.owner).toBe('DEU');
    run(s, 'annex CSK to SUN');
    expect(Object.values(s.state.states).filter((x) => x.owner === 'CSK')).toHaveLength(0);
  });

  it('runs the clock forward and goes to a date', () => {
    const s = session();
    expect(parseConsole('run 30', ctx(s)).runHours).toBe(720);
    expect(parseConsole('date 1936-02-01', ctx(s)).runHours).toBe(31 * 24);
    expect(parseConsole('date 1935-01-01', ctx(s)).runHours).toBeUndefined();
  });

  it('explains mistakes instead of guessing', () => {
    const s = session();
    expect(parseConsole('equipment artillery lots', ctx(s)).lines[0]).toContain('not a whole number');
    expect(parseConsole('war Atlantis', ctx(s)).commands).toHaveLength(0);
    expect(parseConsole('frobnicate', ctx(s)).lines[0]).toContain('Unknown command');
    expect(run(s, 'equipment death_ray 5').results[0]!.ok).toBe(false);
  });
});

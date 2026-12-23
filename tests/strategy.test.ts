import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, checkInvariants, formationCounts, mixOrders, planStrategy, productionTargets, strategyOf, underTreaty, type WorldMap } from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { STRATEGIES } from '../src/game/strategyBook';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);
const DAY = 24;

describe('strategy files', () => {
  it('give every major power its own wishes over the default, with sane numbers', () => {
    for (const id of ['DEU', 'ITA', 'JPN', 'SUN', 'GBR', 'FRA', 'USA', 'CHN', 'POL', 'FIN', 'ROU', 'HUN', 'BGR', 'GRC', 'YUG', 'NLD', 'BEL']) {
      const s = strategyOf(STRATEGIES, id);
      expect(STRATEGIES.countries[id], id).toBeDefined();
      for (const mix of [s.production.peace, s.production.war]) for (const [kind, weight] of Object.entries(mix)) {
        expect(RULES.equipment[kind], `${id} ${kind}`).toBeDefined();
        expect(Number.isInteger(weight) && weight >= 0, `${id} ${kind}`).toBe(true);
      }
      for (const kind of Object.keys(s.ships)) expect(RULES.trade!.ships[kind], `${id} ${kind}`).toBeDefined();
      for (const other of [...Object.keys(s.attitudes), ...s.treaties.map((t) => t.with)]) expect(scenario.countries.some((c) => c.id === other), `${id} ${other}`).toBe(true);
      for (const p of ['build', 'prepare', 'war', 'defend'] as const) expect(s.arsenalShareMilli[p]).toBeLessThanOrEqual(1000);
    }
    expect(strategyOf(STRATEGIES, 'SWE')).toBe(STRATEGIES.default);
  });

  it('share Arsenals out by weight, with every Arsenal given', () => {
    const s = strategyOf(STRATEGIES, 'DEU');
    const targets = productionTargets(s, 'war', 97, () => true);
    expect(Object.values(targets).reduce((n, v) => n + v, 0)).toBe(97);
    expect(targets['infantry_kit']).toBeGreaterThan(targets['light_tank']!);
    expect(productionTargets(s, 'war', 97, (k) => k !== 'light_tank')['light_tank']).toBeUndefined();
  });

  it('move lines toward the share a little at a time', () => {
    const state = newGameState(scenario);
    const own = state.countries['DEU']!;
    own.production = [{ equipment: 'infantry_kit', arsenals: 50 } as never];
    const commands = mixOrders(state, 'DEU', { infantry_kit: 30, light_tank: 20 }, 50, 20);
    expect(commands[0]).toMatchObject({ type: 'production.setArsenals', index: 0, arsenals: 45 });
    expect(commands[1]).toMatchObject({ type: 'production.addLine', equipment: 'light_tank' });
    expect(commands[2]).toMatchObject({ type: 'production.setArsenals', index: 1, arsenals: 5 });
  });
});

describe('the monthly strategic plan', () => {
  it('builds in peace, prepares when the world is alarmed or a war goal is held on it, and defends when outnumbered', () => {
    const state = newGameState(scenario);
    const strength = formationCounts(state);
    const calm = planStrategy(state, STRATEGIES, 'FRA', strength, RULES.politics);
    expect(calm.posture).toBe('build');
    expect(calm.rival).toBe('DEU');
    state.diplomacy.alarmMilli = 600;
    expect(planStrategy(state, STRATEGIES, 'FRA', strength, RULES.politics).posture).toBe('prepare');
    state.diplomacy.alarmMilli = 100;
    state.politics['ITA']!.warGoals.push({ target: 'GRC', untilDay: 9999 });
    expect(planStrategy(state, STRATEGIES, 'GRC', strength, RULES.politics)).toMatchObject({ posture: 'prepare', rival: 'ITA' });
    state.wars = ['DEU|LUX'];
    expect(planStrategy(state, STRATEGIES, 'LUX', strength, RULES.politics)).toMatchObject({ posture: 'defend', rival: 'DEU' });
    expect(planStrategy(state, STRATEGIES, 'DEU', strength, RULES.politics)).toMatchObject({ posture: 'war', rival: 'LUX' });
  });

  it('a year of computer play: plans stored, factories shared by posture, tanks and aircraft built, treaties sought, decisions taken', () => {
    const session = new GameSession(newGameState(scenario), RULES, land);
    session.aiCountries = ['DEU', 'POL', 'SUN', 'GBR', 'FIN', 'EST', 'LVA', 'LTU'];
    session.advance(DAY * 365);
    const state = session.state;
    expect(state.strategy?.['DEU']?.posture).toBeDefined();
    expect(state.strategy?.['GBR']).toBeDefined();
    const lines = state.countries['DEU']!.production.map((l) => l.equipment);
    expect(lines.some((e) => e === 'light_tank' || e === 'medium_tank')).toBe(true);
    expect(lines).toContain('fighter');
    expect(state.countries['DEU']!.construction.some((p) => p.building === 'arsenal')).toBe(true);
    // The treaties of 1932 and 1934, sought again by Poland, Germany and the Soviet Union.
    expect(underTreaty(state, 'DEU', 'POL')).toBe(true);
    expect(underTreaty(state, 'POL', 'SUN')).toBe(true);
    expect(['FIN', 'EST', 'LVA', 'LTU'].filter((id) => underTreaty(state, 'SUN', id)).length).toBeGreaterThanOrEqual(2);
    const taken = Object.keys(state.events?.decisions ?? {});
    expect(taken.length).toBeGreaterThan(0);
    expect(checkInvariants(state, RULES, land)).toEqual([]);
  }, 120000);

  it('is the same game every time', () => {
    const play = () => {
      const session = new GameSession(newGameState(scenario), RULES, land);
      session.aiCountries = ['DEU', 'FRA', 'ITA', 'GBR'];
      session.advance(DAY * 120);
      return session.fingerprint();
    };
    expect(play()).toBe(play());
  }, 120000);
});

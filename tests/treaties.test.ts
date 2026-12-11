import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, agendaOf, applyWorldEffect, demandEventId, fingerprint, hourOfDate, underTreaty, type WorldMap } from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);
const start = () => new GameSession(newGameState(scenario), RULES, land);

describe('non-aggression treaties', () => {
  it('are offered, signed, block war until broken, and breaking costs the breaker', () => {
    const session = start();
    const s = session.state;
    s.countries.DEU!.mandateMilli = 500_000;
    expect(session.issue({ type: 'treaty.offer', country: 'DEU', target: 'POL' })).toEqual({ ok: true });
    expect(session.issue({ type: 'treaty.offer', country: 'DEU', target: 'POL' }).ok).toBe(false);
    expect(session.issue({ type: 'treaty.answer', country: 'POL', from: 'DEU', accept: true })).toEqual({ ok: true });
    expect(underTreaty(s, 'POL', 'DEU')).toBe(true);
    s.politics.DEU!.warGoals.push({ target: 'POL', untilDay: 9999 });
    const refused = session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    expect(refused.ok).toBe(false);
    // A treaty cannot be torn up in its first year.
    expect(session.issue({ type: 'treaty.break', country: 'DEU', target: 'POL' }).ok).toBe(false);
    session.advance(24 * 366);
    s.countries.DEU!.mandateMilli = 500_000;
    const stability = s.politics.DEU!.stabilityBaseMilli;
    const alarm = s.diplomacy.alarmMilli;
    expect(session.issue({ type: 'treaty.break', country: 'DEU', target: 'POL' })).toEqual({ ok: true });
    expect(underTreaty(s, 'POL', 'DEU')).toBe(false);
    expect(s.politics.DEU!.stabilityBaseMilli).toBeLessThan(stability);
    expect(s.diplomacy.alarmMilli).toBeGreaterThan(alarm);
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' })).toEqual({ ok: true });
  });

  it('run out after their term, and offers lapse', () => {
    const session = start();
    const s = session.state;
    applyWorldEffect(s, { land, rules: RULES }, 'JPN', { type: 'treaty', a: '@', b: 'SUN', days: 3 });
    expect(underTreaty(s, 'JPN', 'SUN')).toBe(true);
    s.countries.FRA!.mandateMilli = 500_000;
    session.issue({ type: 'treaty.offer', country: 'FRA', target: 'ITA' });
    session.advance(24 * 40);
    expect(underTreaty(s, 'JPN', 'SUN')).toBe(false);
    expect(s.diplomacy.treaties).toBeUndefined();
    expect(s.diplomacy.treatyOffers).toBeUndefined();
  });

  it('the computer answers offers, and refuses a country it means to attack', () => {
    const session = start();
    session.aiCountries = ['POL', 'CSK'];
    const s = session.state;
    s.countries.DEU!.mandateMilli = 500_000;
    s.politics.CSK!.justifying.push({ target: 'DEU', daysLeft: 50, totalDays: 50 });
    session.issue({ type: 'treaty.offer', country: 'DEU', target: 'POL' });
    session.issue({ type: 'treaty.offer', country: 'DEU', target: 'CSK' });
    session.advance(48);
    expect(underTreaty(s, 'DEU', 'POL')).toBe(true);
    expect(underTreaty(s, 'DEU', 'CSK')).toBe(false);
    expect(s.diplomacy.treatyOffers).toBeUndefined();
  });
});

describe('territorial demands', () => {
  it('put the demand to the owner, who hands the land over or gives the demander a war goal', () => {
    const session = start();
    const s = session.state;
    applyWorldEffect(s, { land, rules: RULES }, 'HUN', { type: 'demand', from: '@', states: ['ROU-001'] });
    expect(s.events!.pending).toEqual([{ event: demandEventId('HUN'), country: 'ROU', hour: s.hour, from: 'HUN', states: ['ROU-001'] }]);
    expect(session.issue({ type: 'event.answer', country: 'ROU', event: 'demand.HUN', option: 1 })).toEqual({ ok: true });
    expect(s.politics.HUN!.warGoals.some((g) => g.target === 'ROU')).toBe(true);
    expect(s.states['ROU-001']!.owner).toBe('ROU');

    applyWorldEffect(s, { land, rules: RULES }, 'HUN', { type: 'demand', from: '@', states: ['ROU-001'] });
    expect(session.issue({ type: 'event.answer', country: 'ROU', event: 'demand.HUN', option: 0 })).toEqual({ ok: true });
    expect(s.states['ROU-001']!.owner).toBe('HUN');
    expect(s.diplomacy.events.some((e) => e.kind === 'demandMet' && e.a === 'ROU')).toBe(true);
  });

  it('the computer gives in only to a much stronger demander', () => {
    const session = start();
    session.aiCountries = ['LTU', 'SUN'];
    const s = session.state;
    applyWorldEffect(s, { land, rules: RULES }, 'SUN', { type: 'demand', from: '@', states: ['LTU-001'] });
    applyWorldEffect(s, { land, rules: RULES }, 'LTU', { type: 'demand', from: '@', states: ['SUN-001'] });
    session.advance(24);
    expect(s.states['LTU-001']!.owner).toBe('SUN');
    expect(s.politics.LTU!.warGoals.some((g) => g.target === 'SUN')).toBe(true);
  });
});

describe('effects shared by events, decisions and goals', () => {
  it('peace, gifts, popularity of the government and conditions on others', () => {
    const session = start();
    const s = session.state;
    const ctx = { land, rules: RULES, conditions: land.events?.conditions };
    applyWorldEffect(s, ctx, 'DEU', { type: 'war', attacker: '@', target: 'POL', limited: true });
    expect(s.wars).toContain('DEU|POL');
    expect(s.wars).not.toContain('FRA|DEU');
    applyWorldEffect(s, ctx, 'POL', { type: 'peace', a: '@' });
    expect(s.wars).not.toContain('DEU|POL');
    const kit = s.countries.GBR!.stockpile.infantry_kit ?? 0;
    applyWorldEffect(s, ctx, 'GBR', { type: 'give', to: 'CHN', equipment: 'infantry_kit', amount: 100 });
    expect(s.countries.GBR!.stockpile.infantry_kit).toBe(kit - Math.min(100, kit));
    const before = s.politics.ITA!.popularity.fascist!;
    applyWorldEffect(s, ctx, 'ITA', { type: 'popularity', ideology: '@', milli: 50 });
    expect(s.politics.ITA!.popularity.fascist!).toBeGreaterThan(before);
    applyWorldEffect(s, ctx, 'USA', { type: 'condition', condition: 'jpn_embargo', days: 0, country: 'JPN' });
    expect(s.agendas.JPN!.conditions.some((c) => c.id === 'jpn_embargo')).toBe(true);
  });

  it('decisions open only to some countries say so', () => {
    const session = start();
    const s = session.state;
    s.countries.FRA!.mandateMilli = 500_000;
    s.countries.GBR!.mandateMilli = 500_000;
    expect(session.issue({ type: 'decision.take', country: 'FRA', decision: 'shadow_factories' }).ok).toBe(false);
    expect(session.issue({ type: 'decision.take', country: 'GBR', decision: 'shadow_factories' })).toEqual({ ok: true });
    expect(session.issue({ type: 'decision.take', country: 'GBR', decision: 'shadow_factories' }).ok).toBe(false);
  });

  it('a computer-only run to mid 1941 fires many events and stays the same on replay', () => {
    const run = () => {
      const session = start();
      session.checkpointEveryDays = 0;
      session.aiCountries = Object.keys(session.state.countries).sort();
      session.advance(hourOfDate('1937-01-02'));
      return session;
    };
    const a = run();
    expect(a.state.events!.done.length).toBeGreaterThanOrEqual(12);
    expect(a.state.events!.done).toEqual(expect.arrayContaining(['february_26:crush', 'popular_front:reforms', 'xian_incident:front']));
    expect(fingerprint(run().state)).toBe(fingerprint(a.state));
  }, 60_000);

  describe('the Spanish tree', () => {
  it('both sides of the Spanish civil war use the Spanish tree, each its own branch', () => {
    const session = start();
    session.aiCountries = ['ESP'];
    session.advance(24 * 300);
    expect(session.state.countries['ESP_R'], 'the rising happened').toBeDefined();
    expect(agendaOf(session.state, 'ESP').done).toContain('esp_defend_madrid');
    expect(agendaOf(session.state, 'ESP_R').done).toContain('esp_unified_command_goal');
    expect(agendaOf(session.state, 'ESP_R').done).not.toContain('esp_defend_madrid');
  }, 60000);
  });
});

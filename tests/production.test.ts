import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, createInitialState, loadGame, productionLedger, saveGame, type EconomyRules, type GameState } from '../src/sim';

// Without peacetime slowdowns (Germany has one from 1936): these tests use DEU as any country.
const rules = { ...(JSON.parse(readFileSync('data/rules/economy.json', 'utf8')) as EconomyRules), peaceSlowdown: {} };

const newState = (): GameState =>
  createInitialState({
    seed: 3,
    countries: [{ id: 'DEU', name: 'Germany' }],
    states: [
      { id: 'DEU-001', owner: 'DEU', workshops: 10, arsenals: 6, infrastructure: 3, slots: 20 },
      { id: 'DEU-002', owner: 'DEU', workshops: 0, arsenals: 4, infrastructure: 3, slots: 6 },
    ],
  });

const days = (session: GameSession, n: number) => session.advance(n * 24);
const line = (session: GameSession, i = 0) => session.state.countries.DEU!.production[i]!;

describe('production lines', () => {
  it('starts a line empty and refuses more Arsenals than the country has', () => {
    const session = new GameSession(newState(), rules);
    expect(session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'infantry_kit' }).ok).toBe(true);
    expect(productionLedger(session.state, rules, 'DEU')).toMatchObject({ arsenals: 10, assigned: 0, idle: 10 });
    expect(session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 11 }).ok).toBe(false);
    expect(session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 10 }).ok).toBe(true);
    expect(session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'nonsense' }).ok).toBe(false);
  });

  it('turns out equipment at the rate the ledger shows', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'infantry_kit' });
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 5 });
    const ledger = productionLedger(session.state, rules, 'DEU');
    // 5 Arsenals x 3 a day x 10% efficiency = 1.5 work a day; a kit takes 0.4.
    expect(ledger.lines[0]).toMatchObject({ dailyMilli: 1500, itemsDailyMilli: 3750 });
    days(session, 1);
    expect(session.state.countries.DEU!.stockpile.infantry_kit).toBe(3);
    expect(line(session).progressMilli).toBe(300);
  });

  it('gets more efficient with time, up to the cap and never past it', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'artillery' });
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 5 });
    days(session, 30);
    const early = line(session).efficiencyMilli;
    expect(early).toBeGreaterThan(rules.lineEfficiencyStartMilli);
    days(session, 3000);
    expect(line(session).efficiencyMilli).toBe(rules.lineEfficiencyCapMilli);
  });

  it('loses some efficiency when Arsenals are added, and none when they are removed', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'artillery' });
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 5 });
    days(session, 400);
    const trained = line(session).efficiencyMilli;
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 3 });
    expect(line(session).efficiencyMilli).toBe(trained);
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 6 });
    expect(line(session).efficiencyMilli).toBe(Math.floor((trained * 3 + rules.lineEfficiencyStartMilli * 3) / 6));
  });

  it('takes Arsenals off the last lines when a state is lost', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'infantry_kit' });
    session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'artillery' });
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 5 });
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 1, arsenals: 5 });
    session.state.states['DEU-002']!.arsenals = 0;
    days(session, 1);
    expect(session.state.countries.DEU!.production.map((l) => l.arsenals)).toEqual([5, 1]);
  });

  it('builds an Arsenal through the construction queue, sharing slots with Workshops', () => {
    const session = new GameSession(newState(), rules);
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-002', building: 'arsenal' }).ok).toBe(true);
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-002', building: 'workshop' }).ok).toBe(true);
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-002', building: 'arsenal' }).ok).toBe(false);
    days(session, 500);
    expect(session.state.states['DEU-002']).toMatchObject({ arsenals: 5, workshops: 1 });
  });

  it('caps the number of lines and survives save and load', () => {
    const session = new GameSession(newState(), rules);
    for (let i = 0; i < rules.maxProductionLines + 3; i++) session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'light_tank' });
    expect(session.state.countries.DEU!.production.length).toBe(rules.maxProductionLines);
    session.issue({ type: 'production.setArsenals', country: 'DEU', index: 0, arsenals: 4 });
    session.issue({ type: 'production.removeLine', country: 'DEU', index: 1 });
    days(session, 50);
    const copy = new GameSession(loadGame(saveGame(session.state)), rules);
    days(session, 100);
    days(copy, 100);
    expect(copy.fingerprint()).toBe(session.fingerprint());
  });

  it('upgrades a save from before production existed', () => {
    const old = JSON.stringify({
      format: 'frontwar-save', version: 2,
      state: { version: 2, hour: 0, rngState: 1, countries: { DEU: { id: 'DEU', name: 'Germany', mandateMilli: 0, construction: [] } },
        states: { 'DEU-001': { id: 'DEU-001', owner: 'DEU', workshops: 3, infrastructure: 2, slots: 8 } } },
    });
    const state = loadGame(old);
    expect(state.states['DEU-001']!.arsenals).toBe(0);
    expect(state.countries.DEU!.production).toEqual([]);
  });
});

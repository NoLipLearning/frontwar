import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DAILY_MANDATE_MILLI,
  GameSession,
  createInitialState,
  dateFromHour,
  fingerprint,
  formatDate,
  loadGame,
  randomInt,
  saveGame,
  type EconomyRules,
  type GameState,
} from '../src/sim';

const rules = JSON.parse(readFileSync('data/rules/economy.json', 'utf8')) as EconomyRules;

const newState = (seed = 1936): GameState =>
  createInitialState({
    seed,
    countries: [
      { id: 'DEU', name: 'Germany' },
      { id: 'FRA', name: 'France' },
      { id: 'POL', name: 'Poland' },
      { id: 'SUN', name: 'Soviet Union' },
    ],
  });

describe('calendar', () => {
  it('starts at midnight on 1 January 1936', () => {
    expect(formatDate(dateFromHour(0))).toBe('00:00, 1 January 1936');
  });
  it('handles the 1936 leap day', () => {
    expect(dateFromHour(59 * 24)).toMatchObject({ year: 1936, month: 2, day: 29 });
    expect(dateFromHour(60 * 24)).toMatchObject({ year: 1936, month: 3, day: 1 });
  });
  it('reaches known dates far in the future', () => {
    // 1 September 1939 is 1339 days after 1 January 1936.
    expect(dateFromHour(1339 * 24)).toMatchObject({ year: 1939, month: 9, day: 1 });
    // 1 January 2100 is 59901 days after 1 January 1936.
    expect(dateFromHour(59901 * 24 + 13)).toEqual({ year: 2100, month: 1, day: 1, hour: 13 });
  });
});

describe('clock and daily rules', () => {
  it('pays mandate once per day', () => {
    const session = new GameSession(newState(), rules);
    session.advance(23);
    expect(session.state.countries.DEU!.mandateMilli).toBe(0);
    session.advance(1);
    expect(session.state.countries.DEU!.mandateMilli).toBe(DAILY_MANDATE_MILLI);
    session.advance(24 * 9);
    expect(session.state.countries.DEU!.mandateMilli).toBe(10 * DAILY_MANDATE_MILLI);
  });
});

describe('commands', () => {
  it('rejects spending more mandate than a country has', () => {
    const session = new GameSession(newState(), rules);
    const result = session.issue({ type: 'country.spendMandate', country: 'DEU', amountMilli: 5000, reason: 'test' });
    expect(result.ok).toBe(false);
  });
  it('applies a valid command at once and records it for replays', () => {
    const session = new GameSession(newState(), rules);
    session.advance(24 * 5);
    expect(session.issue({ type: 'country.spendMandate', country: 'DEU', amountMilli: 4000, reason: 'law' }).ok).toBe(true);
    expect(session.state.countries.DEU!.mandateMilli).toBe(6000);
    expect(session.commandHistory()).toEqual([
      { hour: 120, seq: 0, command: { type: 'country.spendMandate', country: 'DEU', amountMilli: 4000, reason: 'law' } },
    ]);
  });
});

describe('determinism', () => {
  it('gives the same random sequence for the same seed', () => {
    const a = newState(42);
    const b = newState(42);
    const rollsA = Array.from({ length: 50 }, () => randomInt(a, 100));
    const rollsB = Array.from({ length: 50 }, () => randomInt(b, 100));
    expect(rollsA).toEqual(rollsB);
    expect(new Set(rollsA).size).toBeGreaterThan(10);
  });

  it('replays a recorded game to an identical fingerprint', () => {
    const original = new GameSession(newState(), rules);
    original.advance(24 * 30);
    original.issue({ type: 'country.spendMandate', country: 'FRA', amountMilli: 25000, reason: 'law' });
    original.advance(24 * 10 + 7);
    original.issue({ type: 'country.rename', country: 'POL', name: 'Second Polish Republic' });
    original.advance(24 * 365);

    // The year-long game passed a checkpoint, so the record starts there, not at hour 0.
    expect(original.checkpoint.hour).toBe(24 * 365);
    const replay = new GameSession(loadGame(original.checkpoint.save), rules);
    for (const scheduled of original.commandHistory()) replay.schedule(scheduled);
    replay.advance(original.state.hour - replay.state.hour);

    expect(replay.fingerprint()).toBe(original.fingerprint());
    expect(replay.state).toEqual(original.state);
  });

  it('gives different fingerprints for different games', () => {
    const a = new GameSession(newState(), rules);
    const b = new GameSession(newState(), rules);
    a.advance(24);
    b.advance(48);
    expect(a.fingerprint()).not.toBe(b.fingerprint());
  });
});

describe('saves', () => {
  it('loads a save to an identical fingerprint', () => {
    const session = new GameSession(newState(), rules);
    session.advance(24 * 400 + 5);
    const loaded = loadGame(saveGame(session.state));
    expect(fingerprint(loaded)).toBe(session.fingerprint());
  });
  it('refuses files that are not saves and saves from the future', () => {
    expect(() => loadGame('{"hello":1}')).toThrow();
    expect(() => loadGame(JSON.stringify({ format: 'frontwar-save', version: 999, state: {} }))).toThrow(/newer version/);
  });
});

describe('long games', () => {
  it('runs from 1936 to 2100 quickly', () => {
    const session = new GameSession(newState(), rules);
    const hoursTo2100 = 59901 * 24;
    const started = performance.now();
    session.advance(hoursTo2100);
    const elapsedMs = performance.now() - started;
    expect(dateFromHour(session.state.hour).year).toBe(2100);
    expect(elapsedMs).toBeLessThan(5000);
  });
});

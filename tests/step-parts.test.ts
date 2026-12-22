import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, loadGame, saveGame, type WorldMap } from '../src/sim';
import { RULES, buildLand, type Scenario } from '../src/game/setup';

const read = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;

/** The 1939 start with the computer playing everyone: the world war begins at once, so every kind of order is given. */
function war(): GameSession {
  const land = buildLand(read<WorldMap>('public/map/world.json'), read<Scenario>('public/scenario/1936.json'));
  const session = new GameSession(loadGame(read<{ save: string }>('public/scenario/1939.json').save), RULES, land);
  session.aiCountries = Object.keys(session.state.countries);
  return session;
}

describe('an hour played in parts', () => {
  it('gives the same game as one played in one go, wherever it is interrupted', () => {
    const whole = war(), parts = war();
    const hours = 24 * 35;
    let most = 0;
    for (let h = 0; h < hours; h++) {
      whole.advance(1);
      let n = 0;
      do n++; while (!parts.stepPart());
      most = Math.max(most, n);
      // Now and then something asks for the state in the middle of an hour: it is finished first.
      if (h % 50 === 49) {
        parts.stepPart();
        parts.stepPart();
        expect(parts.midHour).toBe(true);
        expect(parts.fingerprint()).toBe((whole.advance(1), whole.fingerprint()));
        expect(parts.midHour).toBe(false);
        h++;
      }
    }
    expect(parts.state.hour).toBe(whole.state.hour);
    expect(parts.fingerprint()).toBe(whole.fingerprint());
    // The day's end really is in many pieces.
    expect(most).toBeGreaterThan(50);
  }, 120_000);

  it('finishes the hour before a command is applied', () => {
    const a = war(), b = war();
    a.advance(24);
    b.advance(23);
    b.stepPart();
    b.stepPart();
    const order = { type: 'game.setDifficulty', country: 'DEU', level: 'easy' } as const;
    expect(b.issue(order).ok).toBe(a.issue(order).ok);
    expect(b.state.hour).toBe(a.state.hour);
    a.advance(24);
    b.advance(24);
    expect(b.fingerprint()).toBe(a.fingerprint());
  }, 60_000);

  it('saves safely when asked in the middle of a day\'s end', () => {
    const whole = war(), parts = war();
    let text = '';
    for (const stop of [3, 20, 60, 150]) {
      parts.advance(23 - (parts.state.hour % 24));
      for (let i = 0; i < stop; i++) parts.stepPart();
      if (!parts.midHour) parts.stepPart();
      expect(parts.midHour).toBe(true);
      // What the interface's save, save file and crash rescue do: finish the hour, then write the state.
      parts.settle();
      whole.advance(parts.state.hour - whole.state.hour);
      text = saveGame(parts.state);
      expect(text === saveGame(whole.state)).toBe(true);
    }
    const loaded = new GameSession(loadGame(text), RULES, parts.land);
    loaded.aiCountries = Object.keys(loaded.state.countries);
    loaded.advance(24 * 5);
    whole.advance(24 * 5);
    expect(loaded.fingerprint()).toBe(whole.fingerprint());
  }, 60_000);
});

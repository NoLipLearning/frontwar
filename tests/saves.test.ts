import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, type Scenario } from '../src/game/setup';
import { SAVE_STAMP } from '../src/game/version';
import { GameSession, HOURS_PER_DAY, checkInvariants, loadGame, readSaveStamp, readSaveVersion, saveGame, sortedIds, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);
const library = readdirSync('tests/saves').filter((f) => f.endsWith('.json.gz')).sort();

/**
 * The save library (tests/saves, written by `npm run save-library`): saves from every save format
 * that shipped. A player's 40-hour campaign must survive every update, so each one has to load in
 * this version and play on without a sanity alarm.
 */
describe('saves from earlier versions', () => {
  it('has saves to check', () => {
    expect(library.length).toBeGreaterThanOrEqual(3);
  });

  for (const file of library) {
    it(`${file} loads and plays on for ten days`, () => {
      const text = gunzipSync(readFileSync(`tests/saves/${file}`)).toString('utf8');
      expect(readSaveVersion(text)).toBeGreaterThan(0);
      const session = new GameSession(loadGame(text), RULES, land);
      expect(checkInvariants(session.state, RULES, land)).toEqual([]);
      session.aiCountries = sortedIds(session.state.countries);
      session.advance(10 * HOURS_PER_DAY);
      expect(checkInvariants(session.state, RULES, land)).toEqual([]);
    }, 60_000);
  }
});

describe('save stamps', () => {
  it('say which version and rules made a save, without changing the game', () => {
    const state = loadGame(gunzipSync(readFileSync(`tests/saves/${library[0]}`)).toString('utf8'));
    const stamped = saveGame(state, SAVE_STAMP);
    expect(readSaveStamp(stamped)).toEqual(SAVE_STAMP);
    expect(readSaveStamp(saveGame(state))).toBeNull();
    expect(loadGame(stamped)).toEqual(loadGame(saveGame(state)));
  });
});

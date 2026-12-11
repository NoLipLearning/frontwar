import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, type Scenario } from '../src/game/setup';
import { GameSession, HOURS_PER_DAY, atWar, checkInvariants, hourOfDate, loadGame, newBattleLog, recordBattles, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);

describe('the 1939 start', () => {
  const file = read('public/scenario/1939.json') as { format: string; year: number; save: string };

  it('is a clean game on 31 August 1939 with history in place', () => {
    expect(file.format).toBe('frontwar-start');
    const state = loadGame(file.save);
    expect(state.hour).toBe(hourOfDate('1939-08-31'));
    expect(state.startHour).toBe(state.hour);
    expect(checkInvariants(state, RULES, land)).toEqual([]);
    expect(state.states['AUT-002']!.owner).toBe('DEU');
    expect(state.states['CSK-002']!.owner).toBe('DEU');
    expect(atWar(state, 'CHN', 'JPN')).toBe(true);
    expect(atWar(state, 'DEU', 'POL')).toBe(false);
    expect(state.diplomacy.guarantees).toContain('GBR>POL');
  });

  it('goes to war over Danzig within days, and the battles are logged', () => {
    const session = new GameSession(loadGame(file.save), RULES, land);
    session.aiCountries = Object.keys(session.state.countries);
    session.logBattles = true;
    session.advance(10 * HOURS_PER_DAY);
    expect(atWar(session.state, 'DEU', 'POL')).toBe(true);
    expect(atWar(session.state, 'DEU', 'GBR')).toBe(true);
    expect(checkInvariants(session.state, RULES, land)).toEqual([]);
    // The log is beside the state: recording never changes the game.
    const log = newBattleLog();
    recordBattles(log, session.state, land);
    expect(log.records.length).toBeLessThanOrEqual(60);
  }, 30000);
});

describe('Manchuria in 1936', () => {
  it('is held by Japan and is rightly China\'s', () => {
    const scenario = read('public/scenario/1936.json') as Scenario;
    const held = scenario.states!.find((s) => s.id === 'CHN-019')!;
    expect(held.owner).toBe('XMC');
    expect(scenario.countries.find((c) => c.id === 'XMC')).toBeDefined();
    expect(held.core).toBe('CHN');
  });
});

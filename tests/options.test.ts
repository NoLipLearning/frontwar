import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  REPLAY_CAP,
  assembleAgendaBook,
  buildLandData,
  checkInvariants,
  createInitialState,
  dateFromHour,
  fingerprint,
  isReplayHistory,
  loadGame,
  newReplayHistory,
  optionsOf,
  planAgendaPick,
  recordReplay,
  replayAt,
  replayDue,
  replayHour,
  replayLength,
  saveGame,
  type AgendaBook,
  type AgendaTree,
  type EconomyRules,
  type LandRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const book: AgendaBook = assembleAgendaBook(
  read('data/agendas/index.json'),
  ['DEU', 'FRA', 'POL', 'SUN', 'GBR', 'USA', 'JPN', 'CHN', 'ITA', 'ESP', 'TUR', 'YUG', 'ROU', 'BGR', 'GRC', 'HUN', 'dominion', 'generic'].map((id) => read(`data/agendas/${id}.json`) as AgendaTree),
  { fort: 5, coastalFort: 5, antiAir: 5, radar: 5, refinery: 3 },
);
const rules: EconomyRules = { ...(read('data/rules/economy.json') as EconomyRules), agendas: book };
const scenario = read('public/scenario/1936.json');
const world = read('public/map/world.json') as WorldMap;
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const start = (seed = 11) => createInitialState({ seed, countries: scenario.countries, states: scenario.states, units: scenario.units });

describe('game rules chosen at set-up', () => {
  it('a standard game carries no options and ends in 2100', () => {
    const state = start();
    expect(state.options).toBeUndefined();
    expect(optionsOf(state)).toEqual({ ironman: false, agendas: 'historical', computer: 'historical', endYear: 2100 });
  });

  it('are set before the first hour, travel with the save and change the fingerprint', () => {
    const session = new GameSession(start(), rules, land);
    const plain = fingerprint(session.state);
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: true, agendas: 'free', endYear: 1950 }).ok).toBe(true);
    expect(optionsOf(session.state)).toEqual({ ironman: true, agendas: 'free', computer: 'historical', endYear: 1950 });
    expect(dateFromHour(session.state.endHour)).toMatchObject({ year: 1950, month: 1, day: 1 });
    expect(fingerprint(session.state)).not.toBe(plain);
    expect(optionsOf(loadGame(saveGame(session.state)))).toEqual({ ironman: true, agendas: 'free', computer: 'historical', endYear: 1950 });
    expect(checkInvariants(session.state, rules, land)).toEqual([]);
    // Setting everything back to the standard leaves no trace.
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: false, agendas: 'historical', computer: 'historical', endYear: 2100 }).ok).toBe(true);
    expect(session.state.options).toBeUndefined();
    expect(fingerprint(session.state)).toBe(plain);
  });

  it('cannot be changed once the game is under way, and refuse a last year that makes no sense', () => {
    const session = new GameSession(start(), rules, land);
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: false, agendas: 'historical', endYear: 1936 }).ok).toBe(false);
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: false, agendas: 'historical', endYear: 2101 }).ok).toBe(false);
    session.advance(24);
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: true, agendas: 'free', endYear: 1950 }).ok).toBe(false);
  });

  it('ironman refuses every cheat, in the rules themselves', () => {
    const session = new GameSession(start(), rules, land);
    expect(session.issue({ type: 'cheat.mandate', country: 'DEU', amount: 5 }).ok).toBe(true);
    session.issue({ type: 'game.setOptions', country: 'DEU', ironman: true, agendas: 'historical', computer: 'historical', endYear: 2100 });
    const refused = session.issue({ type: 'cheat.mandate', country: 'DEU', amount: 5 });
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.reason).toMatch(/ironman/);
  });

  it('free Agendas let the computer leave the historical path, the same way on every machine', () => {
    const historical = new Set<string>();
    const free = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const a = start(seed);
      historical.add(planAgendaPick(a, book, 'DEU'));
      const b = start(seed);
      b.options = { agendas: 'free' };
      const pick = planAgendaPick(b, book, 'DEU');
      expect(pick).not.toBe('');
      // The same game gives the same pick.
      expect(planAgendaPick(b, book, 'DEU')).toBe(pick);
      free.add(pick);
    }
    expect(historical.size).toBe(1);
    expect(free.size).toBeGreaterThan(1);
  });
});

describe('the replay history', () => {
  it('records the whole map once and then only what changed hands', () => {
    const state = start();
    const history = newReplayHistory();
    expect(replayDue(history, state.hour)).toBe(true);
    recordReplay(history, state, land);
    expect(replayLength(history)).toBe(1);
    expect(replayDue(history, state.hour + 24)).toBe(false);
    const sid = Object.keys(state.states).sort().find((id) => state.states[id]!.owner === 'POL')!;
    const province = land.provincesOfState[sid]![0]!;
    expect(replayAt(history, 0)[province]).toBe('POL');
    state.control[province] = 'DEU';
    state.hour += 7 * 24;
    expect(replayDue(history, state.hour)).toBe(true);
    recordReplay(history, state, land);
    expect(history.frames[0]!.changes).toEqual([province, history.countries.indexOf('DEU')]);
    expect(replayAt(history, 0)[province]).toBe('POL');
    expect(replayAt(history, 1)[province]).toBe('DEU');
    expect(replayHour(history, 1)).toBe(7 * 24);
    expect(isReplayHistory(JSON.parse(JSON.stringify(history)))).toBe(true);
    expect(isReplayHistory({})).toBe(false);
  });

  it('stays bounded to 2100 by joining neighbouring samples', () => {
    const state = start();
    const history = newReplayHistory();
    recordReplay(history, state, land);
    const sid = Object.keys(state.states).sort().find((id) => state.states[id]!.owner === 'POL')!;
    const province = land.provincesOfState[sid]![0]!;
    const end = (2100 - 1936) * 365 * 24;
    let flips = 0;
    while (state.hour < end) {
      state.hour += history.gapDays * 24;
      if (flips++ % 3 === 0) {
        if (state.control[province]) delete state.control[province];
        else state.control[province] = 'DEU';
      }
      recordReplay(history, state, land);
    }
    expect(history.frames.length).toBeLessThanOrEqual(REPLAY_CAP);
    expect(history.gapDays).toBeGreaterThan(7);
    // The newest moment is the map as it stands.
    expect(replayAt(history, replayLength(history) - 1)[province]).toBe(state.control[province] ?? 'POL');
  });

  it('a session keeps one as the game runs', () => {
    const session = new GameSession(start(), rules, land);
    expect(replayLength(session.replay)).toBe(1);
    session.advance(24 * 15);
    expect(replayLength(session.replay)).toBe(3);
  });
});

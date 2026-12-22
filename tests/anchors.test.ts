import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import {
  GameSession,
  anchorPressure,
  checkAnchorBook,
  checkInvariants,
  dayFromText,
  fingerprint,
  freeWarScores,
  leverShare,
  optionsOf,
  readAnchor,
  steeredOffensive,
  type Anchor,
  type AnchorBook,
  type Strategy,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
const book = RULES.anchors as AnchorBook;
const hourOf = (text: string) => dayFromText(text) * 24;

const warsaw = book.anchors.find((a) => a.id === 'warsaw') as Anchor;

describe('the Timeline layer (anchors)', () => {
  it('has a sound book: dates in order, strengths in range', () => {
    expect(checkAnchorBook(book)).toEqual([]);
    expect(book.anchors.filter((a) => a.enemy).length).toBeGreaterThan(1);
    expect(book.anchors.some((a) => !a.enemy)).toBe(true);
  });

  it('reads an anchor as waiting, on schedule or behind, and pressure grows from the ideal day to the deadline', () => {
    const state = newGameState(scenario, 3);
    state.hour = hourOf('1939-08-01');
    expect(readAnchor(state, warsaw, land, dayFromText('1939-08-01')).state).toBe('wait');
    expect(readAnchor(state, warsaw, land, dayFromText('1939-09-10')).state).toBe('on');
    const early = readAnchor(state, warsaw, land, dayFromText('1939-10-20'));
    const late = readAnchor(state, warsaw, land, dayFromText('1939-12-15'));
    expect(early.state).toBe('behind');
    expect(early.pressureMilli).toBeGreaterThan(0);
    expect(late.pressureMilli).toBe(warsaw.strength);
    expect(early.pressureMilli).toBeLessThan(late.pressureMilli);
  });

  it('lapses when the world went another way', () => {
    const state = newGameState(scenario, 3);
    const gone: Anchor = { ...warsaw, requires: [{ type: 'gone', country: 'DEU' }] };
    expect(readAnchor(state, gone, land, dayFromText('1939-10-20')).state).toBe('lapsed');
  });

  it('gives pressure only to the country and enemy of a steered anchor that is behind', () => {
    const state = newGameState(scenario, 3);
    state.hour = hourOf('1939-11-01');
    expect(anchorPressure(state, book, land, 'DEU').POL).toBeGreaterThan(0);
    expect(anchorPressure(state, book, land, 'FRA')).toEqual({});
    expect(anchorPressure(state, undefined, land, 'DEU')).toEqual({});
  });

  it('makes an army bolder under pressure and leaves the style alone without it', () => {
    const plain = RULES.strategy!.default as Strategy;
    expect(steeredOffensive(plain, 'POL')).toEqual(plain.offensive);
    const steered: Strategy = { ...plain, steer: { pressure: { POL: 1000 }, levers: book.levers } };
    const s = steeredOffensive(steered, 'POL');
    expect(s.oddsMilli).toBeLessThan(plain.offensive.oddsMilli);
    expect(s.planningMilli).toBeLessThan(plain.offensive.planningMilli);
    expect(s.holdMilli).toBeLessThan(plain.offensive.holdMilli);
    expect(s.mainWantMilli!).toBeGreaterThan(plain.offensive.mainWantMilli!);
    expect(steeredOffensive(steered, 'FRA')).toEqual(plain.offensive);
    expect(leverShare(500, 1000)).toBe(500);
    expect(leverShare(500, 0)).toBe(0);
  });
});

describe('the Computer play rule and Free play', () => {
  it('is a game rule that is absent at its standard', () => {
    const session = new GameSession(newGameState(scenario, 5), RULES, land);
    expect(optionsOf(session.state).computer).toBe('historical');
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: false, agendas: 'historical', computer: 'free', endYear: 2100 }).ok).toBe(true);
    expect(session.state.options).toEqual({ computer: 'free' });
    expect(optionsOf(session.state).computer).toBe('free');
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: false, agendas: 'historical', computer: 'historical', endYear: 2100 }).ok).toBe(true);
    expect(session.state.options).toBeUndefined();
    expect(session.issue({ type: 'game.setOptions', country: 'DEU', ironman: false, agendas: 'historical', computer: 'wild' as 'free', endYear: 2100 }).ok).toBe(false);
  });

  it('scores neighbours with a breakdown, and refuses while it is too early or too calm', () => {
    const state = newGameState(scenario, 5);
    const ai = RULES.politics!.ai!;
    const armies: Record<string, number> = {};
    for (const id in state.units) armies[state.units[id]!.owner] = (armies[state.units[id]!.owner] ?? 0) + 1;
    const sides = (target: string) => ({ ours: ['DEU'], theirs: [target] });
    expect(freeWarScores(state, ai, 'DEU', land, (id) => armies[id] ?? 0, sides, 0)).toEqual([]);
    state.hour = hourOf('1938-06-01');
    state.diplomacy.alarmMilli = 900;
    const scores = freeWarScores(state, ai, 'DEU', land, (id) => armies[id] ?? 0, sides, 0);
    expect(scores.length).toBeGreaterThan(0);
    for (const s of scores) expect(s.parts.reduce((n, p) => n + p.milli, 0)).toBeGreaterThan(-100000);
    const sorted = [...scores].sort((a, b) => b.totalMilli - a.totalMilli);
    expect(scores.map((s) => s.target)).toEqual(sorted.map((s) => s.target));
  });

  it('plays two months of Free play the same way twice and breaks no sanity rule', () => {
    const play = () => {
      const session = new GameSession(newGameState(scenario, 7), RULES, land);
      session.state.options = { computer: 'free' };
      session.aiCountries = Object.keys(session.state.countries).sort();
      session.advance(24 * 62);
      return session;
    };
    const a = play(), b = play();
    expect(fingerprint(a.state)).toBe(fingerprint(b.state));
    expect(checkInvariants(a.state, RULES, land)).toEqual([]);
  }, 30_000);
});

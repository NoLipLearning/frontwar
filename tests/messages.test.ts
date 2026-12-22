import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createInitialState, endWar, isBattleLog, newBattleLog, newFleet, startWar, type GameState, type PoliticsRules } from '../src/sim';
import { look, messagesSince } from '../src/ui/messageLog';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const politics: PoliticsRules = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') };
const names = ['DEU', 'POL', 'GBR', 'FRA'];
const line = (_: GameState, e: { kind: string; a: string; b: string }) => `${e.kind} ${e.a} ${e.b}`;

function small(): GameState {
  return createInitialState({
    seed: 1,
    countries: names.map((id) => ({ id, name: id })),
    politics: { countries: names.map((id) => ({ id, ideology: id === 'DEU' ? 'fascist' : 'democratic', leader: '', party: '' })) },
  } as never);
}

describe('headlines and the message log', () => {
  it('say nothing when nothing happened', () => {
    const state = small();
    expect(messagesSince(look(state), state, 'FRA', line)).toEqual([]);
  });

  it('make a headline of a war, for the whole world', () => {
    const state = small();
    const before = look(state);
    startWar(state, politics, 'DEU', 'POL');
    const fresh = messagesSince(before, state, 'FRA', line);
    const war = fresh.find((m) => m.tone === 'war');
    expect(war, JSON.stringify(fresh)).toBeTruthy();
    expect(war!.big).toBe(true);
    expect(war!.mine).toBe(false);
    expect(messagesSince(before, state, 'POL', line).find((m) => m.tone === 'war')!.mine).toBe(true);
    // Seen once, told once.
    expect(messagesSince(look(state), state, 'FRA', line)).toEqual([]);
  });

  it('tell of the peace when a war ends', () => {
    const state = small();
    const id = startWar(state, politics, 'DEU', 'POL');
    const before = look(state);
    endWar(state, id);
    const fresh = messagesSince(before, state, 'POL', line);
    const peace = fresh.find((m) => m.key === `p${id}`);
    expect(peace, JSON.stringify(fresh)).toBeTruthy();
    expect(peace!.tone).toBe('peace');
    expect(peace!.mine).toBe(true);
    expect(peace!.text).toContain('DEU');
  });

  it('tell of a fleet sunk whole and of single ships lost, not of a fleet split or a change of country', () => {
    const state = small();
    state.fleets.F1 = newFleet('F1', 'GBR', 1, { battleship: 1, destroyer: 4 });
    state.fleets.F2 = newFleet('F2', 'GBR', 1, { destroyer: 6 });
    let before = look(state, 'GBR');
    // Split in two: the same ships.
    state.fleets.F2.ships = { destroyer: 3 };
    state.fleets.F3 = newFleet('F3', 'GBR', 1, { destroyer: 3 });
    expect(messagesSince(before, state, 'GBR', line)).toEqual([]);
    before = look(state, 'GBR');
    delete state.fleets.F1;
    state.fleets.F2.ships = { destroyer: 2 };
    const texts = messagesSince(before, state, 'GBR', line).map((m) => m.text);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('1 battleship, 4 destroyers');
    expect(texts[1]).toContain('1 destroyer');
    expect(messagesSince(before, state, 'FRA', line)).toEqual([]);
  });
});

describe('the battle log in a save', () => {
  it('is taken back only when it is whole', () => {
    expect(isBattleLog(JSON.parse(JSON.stringify(newBattleLog())))).toBe(true);
    for (const bad of [undefined, null, {}, { records: 3 }, { records: [{ province: 'x' }] }]) expect(isBattleLog(bad)).toBe(false);
  });
});

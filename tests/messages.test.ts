import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createInitialState, endWar, startWar, type GameState, type PoliticsRules } from '../src/sim';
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
});

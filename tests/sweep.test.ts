import { describe, expect, it } from 'vitest';
import { checkPaths, checkPlan, combos, games, shardOf } from '../tools/lib/sweep';
import type { SweepPlan } from '../tools/lib/sweep-types';
import { loadWorld } from '../tools/lib/world';

const plan = (over: Partial<SweepPlan> = {}): SweepPlan => ({
  name: 'test-plan',
  test: { kind: 'war', war: 'france' },
  settings: { 'rules.a.b': [1, 2, 3], 'rules.c': [true, false] },
  repeats: 3,
  ...over,
});

describe('tuning sweep plan', () => {
  it('plays every combination plus the baseline, the same seeds in each', () => {
    const list = combos(plan());
    expect(list.length).toBe(1 + 3 * 2);
    expect(list[0]!.values).toEqual({});
    expect(new Set(list.map((c) => JSON.stringify(c.values))).size).toBe(list.length);
    const g = games(plan());
    expect(g.length).toBe(7 * 3);
    // Repeat r has the same seed in every combination (common random numbers).
    for (const x of g) expect(x.seed).toBe(1 + x.rep);
    expect(new Set(g.map((x) => x.run)).size).toBe(g.length);
  });

  it('picks the same random subset every time, and can drop the baseline', () => {
    const p = plan({ design: { random: 4, seed: 7 }, baseline: false });
    const a = combos(p), b = combos(p);
    expect(a).toEqual(b);
    expect(a.length).toBe(4);
    expect(a.every((c) => Object.keys(c.values).length === 2)).toBe(true);
  });

  it('draws random numbers from ranges, spread over each range', () => {
    const p = plan({ settings: { 'rules.a': { min: 0, max: 100 }, 'rules.b': { min: 1, max: 2, whole: false }, 'rules.c': [1, 2] }, design: { random: 20, seed: 3 } });
    expect(() => checkPlan(p)).not.toThrow();
    const list = combos(p).slice(1);
    expect(list.length).toBe(20);
    const a = list.map((c) => c.values['rules.a'] as number);
    expect(a.every((v) => Number.isInteger(v) && v >= 0 && v <= 100)).toBe(true);
    // Every fifth of the range is used (Latin hypercube).
    for (let q = 0; q < 5; q++) expect(a.some((v) => v >= q * 20 && v <= q * 20 + 20)).toBe(true);
    expect(list.some((c) => !Number.isInteger(c.values['rules.b']))).toBe(true);
    expect(combos(p)).toEqual(combos(p));
    expect(() => checkPlan(plan({ settings: { 'rules.a': { min: 0, max: 1 } } }))).toThrow();
  });

  it('splits games into shards that cover each game once', () => {
    const all = games(plan());
    const seen = [1, 2, 3, 4].flatMap((k) => shardOf(all, `${k}/4`).map((g) => g.run)).sort();
    expect(seen).toEqual(all.map((g) => g.run).sort());
    expect(() => shardOf(all, '5/4')).toThrow();
  });

  it('refuses broken plans and settings that name no rule', () => {
    expect(() => checkPlan(plan({ name: 'bad name' }))).toThrow();
    expect(() => checkPlan(plan({ repeats: 0 }))).toThrow();
    expect(() => checkPlan(plan({ settings: { 'nowhere.x': [1] } }))).toThrow();
    expect(() => checkPlan(plan())).not.toThrow();
    const world = loadWorld();
    expect(checkPaths(plan(), world).length).toBe(2);
    expect(checkPaths(plan({ settings: {} }), world)).toEqual([]);
    // A country override of a default strategy number is a real rule.
    expect(checkPaths(plan({ settings: { 'rules.strategy.countries.DEU.offensive.oddsMilli': [300] } }), world)).toEqual([]);
  });
});

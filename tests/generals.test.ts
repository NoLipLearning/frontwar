import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { madeUpGeneral } from '../src/ui/generalNames';

const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8')) as { commanders: Record<string, { name: string; skill: number }[]> };

describe('generals', () => {
  it('are on record for every great power', () => {
    for (const c of ['ITA', 'GBR', 'USA', 'JPN', 'CHN']) expect(scenario.commanders[c]?.length ?? 0, c).toBeGreaterThanOrEqual(8);
    for (const list of Object.values(scenario.commanders)) expect(new Set(list.map((g) => g.name)).size).toBe(list.length);
  });

  it('get a made-up name of their own where nobody is on record', () => {
    for (const c of ['SWE', 'CHN', 'BRA', 'XXX']) {
      const names = Array.from({ length: 30 }, (_, i) => madeUpGeneral(c, i + 1));
      expect(new Set(names.slice(0, 12)).size, c).toBe(12);
      for (const n of names) expect(n).toMatch(/^\S+ \S.*$/);
      expect(madeUpGeneral(c, 3)).toBe(names[2]);
    }
  });
});

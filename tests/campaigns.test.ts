import { describe, expect, it } from 'vitest';
import campaigns from '../data/ai/campaigns.json';
import world from '../public/map/world.json';
import { buildingUpOn } from '../src/sim/ai';
import { dayFromText } from '../src/sim/calendar';

// The campaign plans (data/ai/campaigns.json) must name real countries and states.
describe('campaign plans', () => {
  const states = new Set((world.states as { id: string }[]).map((s) => s.id));
  const countries = new Set((world.states as { id: string; country?: string }[]).map((s) => s.id.split('-')[0]!));
  it('names known states and dates', () => {
    for (const [owner, list] of Object.entries(campaigns.countries)) {
      const ids = new Set<string>();
      for (const c of list as { id: string; enemies: string[]; axes?: string[][]; buildUp?: string; buildUpEnd?: string; roads?: string; main?: number; forward?: string[] }[]) {
        expect(ids.has(c.id), `${owner} ${c.id} twice`).toBe(false);
        ids.add(c.id);
        expect(c.enemies.length).toBeGreaterThan(0);
        for (const axis of c.axes ?? []) for (const goal of axis) {
          if (goal === 'capital') continue;
          if (goal.startsWith('capital:')) { expect(countries.has(goal.slice(8)), `${owner} ${c.id} ${goal}`).toBe(true); continue; }
          expect(states.has(goal), `${owner} ${c.id} ${goal}`).toBe(true);
        }
        if (c.main !== undefined) expect(c.main, `${owner} ${c.id} main`).toBeLessThan((c.axes ?? []).length);
        for (const ally of c.forward ?? []) expect(countries.has(ally), `${owner} ${c.id} forward ${ally}`).toBe(true);
        if (c.buildUp) expect(c.buildUp).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        if (c.roads) expect(c.roads).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        if (c.buildUpEnd) expect(c.buildUp && c.buildUpEnd > c.buildUp, `${owner} ${c.id} buildUpEnd`).toBe(true);
      }
    }
  });

  it('builds up only between buildUp and buildUpEnd', () => {
    const c = { id: 'x', enemies: ['FIN'], buildUp: '1939-10-15', buildUpEnd: '1940-03-13' };
    const day = (text: string) => dayFromText(text);
    expect(buildingUpOn(c, day('1939-10-14'))).toBe(false);
    expect(buildingUpOn(c, day('1939-10-15'))).toBe(true);
    expect(buildingUpOn(c, day('1940-03-13'))).toBe(true);
    expect(buildingUpOn(c, day('1940-03-14'))).toBe(false);
    expect(buildingUpOn({ id: 'y', enemies: ['SUN'], buildUp: '1941-04-01' }, day('1944-01-01'))).toBe(true);
    expect(buildingUpOn({ id: 'z', enemies: ['SUN'] }, day('1944-01-01'))).toBe(false);
  });
});

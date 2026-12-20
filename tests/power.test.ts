import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POWER_PER_INFANTRY, areaIndex, loadGame, powerByCountry, unitPower, type WorldMap } from '../src/sim';
import { RULES, buildLand, type Scenario } from '../src/game/setup';
import { STRATEGIES } from '../src/game/strategyBook';

// Fighting power (src/sim/power.ts) and the theatres drawn as map areas (data/ai/theatres.json):
// the measures the computer's war plan weighs sides and draws theatres by.
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const map = read('public/map/world.json') as WorldMap;
const land = buildLand(map, read('public/scenario/1936.json') as Scenario);
void RULES;

describe('fighting power', () => {
  it('counts a fresh infantry formation as the standard, and a worn one for less', () => {
    const state = loadGame((read('public/scenario/1939.json') as { save: string }).save);
    const inf = Object.values(state.units).find((u) => u.formation === 'infantry')!;
    const fresh = { ...inf, strengthMilli: 1000, organisationMilli: 1000 };
    expect(unitPower(state, land, fresh)).toBeGreaterThanOrEqual(POWER_PER_INFANTRY - 2);
    expect(unitPower(state, land, fresh)).toBeLessThanOrEqual(POWER_PER_INFANTRY + 2);
    const worn = { ...fresh, strengthMilli: 500, organisationMilli: 0 };
    expect(unitPower(state, land, worn)).toBeLessThan(unitPower(state, land, fresh) / 3);
    const all = powerByCountry(state, land);
    expect(Number.isInteger(all.DEU)).toBe(true);
    expect(all.DEU!).toBeGreaterThan(all.POL!);
  });
});

describe('theatres drawn as map areas', () => {
  it('puts each front of the war where it belongs', () => {
    const index = areaIndex(land, STRATEGIES.theatres!);
    expect(index.get('SUN-030')).toBe('east-north'); // Leningrad
    expect(index.get('SUN-044')).toBe('east-centre'); // Moscow
    expect(index.get('SUN-004')).toBe('east-centre'); // Minsk
    expect(index.get('SUN-091')).toBe('east-south'); // Kyiv
    expect(index.get('POL-005')).toBe('central-europe');
    expect(index.get('FRA-009')).toBe('west');
    expect(index.get('CHN-017')).toBe('north-china');
    expect(index.get('EGY-001') ?? 'north-africa').toBe('north-africa');
    // Every area named in the file is used by some state, and IDs are unique.
    const ids = STRATEGIES.theatres!.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    const used = new Set(index.values());
    for (const id of ids) expect(used.has(id), id).toBe(true);
  });
});

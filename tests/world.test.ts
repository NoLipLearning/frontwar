import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateWorld, type WorldMap } from '../src/sim';

const world = JSON.parse(readFileSync('public/map/world.json', 'utf8')) as WorldMap;

describe('world map data', () => {
  it('has no structural mistakes', () => {
    expect(validateWorld(world)).toEqual([]);
  });

  it('is about the planned size', () => {
    expect(world.provinces.length).toBeGreaterThan(2500);
    expect(world.provinces.length).toBeLessThan(4096);
  });

  it('includes the first playable countries', () => {
    const ids = world.countries.map((c) => c.id);
    for (const id of ['DEU', 'FRA', 'POL', 'GBR', 'ITA']) expect(ids).toContain(id);
  });

  it('shows 1936 Europe, not modern Europe', () => {
    const ids = world.countries.map((c) => c.id);
    for (const id of ['SUN', 'CSK', 'YUG']) expect(ids).toContain(id);
    for (const id of ['RUS', 'UKR', 'BLR', 'CZE', 'SVK', 'SRB', 'HRV', 'MDA']) expect(ids).not.toContain(id);
    const owner = (name: string) => world.states.find((s) => s.name === name)?.country;
    expect(owner('East Prussia')).toBe('DEU');
    expect(owner('Lwów')).toBe('POL');
    expect(owner('Bukovina')).toBe('ROU');
  });

  it('gives every country at least one state', () => {
    const withStates = new Set(world.states.map((s) => s.country));
    for (const country of world.countries) expect(withStates.has(country.id), country.id).toBe(true);
  });

  it('gives the Alps mountains and the Sahara desert', () => {
    const count = (country: string, terrain: string) =>
      world.provinces.filter((p) => p.terrain === terrain && p.state.startsWith(`${country}-`)).length;
    expect(count('CHE', 'mountain')).toBeGreaterThan(0);
    expect(count('LBY', 'desert')).toBeGreaterThan(0);
    expect(count('NLD', 'mountain')).toBe(0);
  });

  it('catches a broken map', () => {
    const broken: WorldMap = { ...world, provinces: world.provinces.map((p, i) => (i === 0 ? { ...p, state: 'NOPE-001' } : p)) };
    expect(validateWorld(broken).length).toBeGreaterThan(0);
  });
});

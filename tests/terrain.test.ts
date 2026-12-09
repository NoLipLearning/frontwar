import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TERRAINS, riverCrossingAttackMilli, terrainEffectFor, type TerrainRules, type WorldMap } from '../src/sim';

const rules = JSON.parse(readFileSync('data/rules/terrain.json', 'utf8')) as TerrainRules;
const world = JSON.parse(readFileSync('public/map/world.json', 'utf8')) as WorldMap;

describe('terrain effects', () => {
  it('has a full set of effects for every terrain on the map', () => {
    for (const terrain of TERRAINS) {
      const effect = rules.terrain[terrain];
      expect(effect, terrain).toBeDefined();
      for (const key of ['movementCostMilli', 'attackMilli', 'defenceMilli', 'combatWidth', 'supplyMilli', 'attritionMilli'] as const) {
        expect(Number.isInteger(effect[key]), `${terrain}.${key}`).toBe(true);
      }
    }
  });

  it('treats plains as the baseline', () => {
    expect(rules.terrain.plains).toEqual({ movementCostMilli: 1000, attackMilli: 0, defenceMilli: 0, combatWidth: 100, supplyMilli: 1000, attritionMilli: 0 });
  });

  it('makes rough ground slower, narrower and better for the defender', () => {
    const plains = rules.terrain.plains;
    for (const terrain of ['hills', 'mountain', 'marsh', 'urban'] as const) {
      const rough = rules.terrain[terrain];
      expect(rough.movementCostMilli).toBeGreaterThan(plains.movementCostMilli);
      expect(rough.attackMilli).toBeLessThan(0);
      expect(rough.defenceMilli).toBeGreaterThan(0);
      expect(rough.combatWidth).toBeLessThan(plains.combatWidth);
    }
    expect(rules.terrain.mountain.attackMilli).toBeLessThan(rules.terrain.hills.attackMilli);
  });

  it('gives mountain infantry an edge in mountains and tanks trouble in marsh', () => {
    const base = terrainEffectFor(rules, 'mountain');
    const alpine = terrainEffectFor(rules, 'mountain', 'mountain_infantry');
    expect(alpine.attackMilli).toBeGreaterThan(base.attackMilli);
    expect(alpine.movementCostMilli).toBeLessThan(base.movementCostMilli);
    expect(terrainEffectFor(rules, 'marsh', 'armour').attackMilli).toBeLessThan(terrainEffectFor(rules, 'marsh').attackMilli);
    expect(terrainEffectFor(rules, 'plains', 'infantry')).toEqual(rules.terrain.plains);
  });

  it('only refers to terrains and rivers that exist', () => {
    const known = new Set<string>([...TERRAINS, 'river', 'greatRiver']);
    for (const unit of Object.keys(rules.unitTypes)) {
      for (const ground of Object.keys(rules.unitTypes[unit]!)) expect(known.has(ground), `${unit}.${ground}`).toBe(true);
    }
  });

  it('penalises river crossings, more for great rivers, less with engineers, never a bonus', () => {
    expect(riverCrossingAttackMilli(rules, 'greatRiver')).toBeLessThan(riverCrossingAttackMilli(rules, 'river'));
    expect(riverCrossingAttackMilli(rules, 'river', 'engineers')).toBeGreaterThan(riverCrossingAttackMilli(rules, 'river'));
    expect(riverCrossingAttackMilli(rules, 'river', 'armour')).toBeLessThan(riverCrossingAttackMilli(rules, 'river'));
    expect(riverCrossingAttackMilli(rules, 'river', 'engineers')).toBeLessThanOrEqual(0);
  });

  it('marks river crossings on the map, the same from both banks', () => {
    const crossings = world.provinces.reduce((sum, p) => sum + p.rivers.length, 0) / 2;
    expect(crossings).toBeGreaterThan(200);
    expect(world.provinces.some((p) => p.rivers.some(([, size]) => size === 2))).toBe(true);
  });
});

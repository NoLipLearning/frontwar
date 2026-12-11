import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, TERRAINS, buildLandData, createInitialState, currentBattles, hourOfYear, riverCrossingAttackMilli, terrainEffectFor, weatherAt, weatherOf, type EconomyRules, type LandRules, type TerrainRules, type UnitState, type WorldMap } from '../src/sim';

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

describe('seasons', () => {
  const weather = rules.weather!;
  const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8'));
  const land = buildLandData(world, JSON.parse(readFileSync('data/rules/land.json', 'utf8')) as LandRules, rules);
  // These tests were written for open ground on the French-German border; woods (tests/cover.test.ts) are covered elsewhere.
  land.terrain = land.terrain.map((t) => (t === 'forest' || t === 'jungle' ? 'plains' : t));
  const economy = JSON.parse(readFileSync('data/rules/economy.json', 'utf8')) as EconomyRules;
  const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;

  it('follow the month and the latitude, six months apart either side of the equator', () => {
    // Moscow in January and in July; the same latitude south has them the other way round.
    expect(weatherAt(weather, 5575, 1)).toBe('snow');
    expect(weatherAt(weather, 5575, 7)).toBe('clear');
    expect(weatherAt(weather, 5575, 4)).toBe('mud');
    expect(weatherAt(weather, -5575, 7)).toBe('snow');
    expect(weatherAt(weather, -5575, 1)).toBe('clear');
    // The desert is always clear; the tropics have a rainy season.
    for (let month = 1; month <= 12; month++) expect(weatherAt(weather, 3000, month)).toBe('clear');
    expect(weatherAt(weather, 1500, 7)).toBe('mud');
    expect(weatherAt(weather, 1500, 1)).toBe('clear');
    expect(weatherAt(undefined, 5575, 1)).toBe('clear');
    for (const band of weather.bands) for (const m of [...band.mud, ...band.snow]) expect(m >= 1 && m <= 12).toBe(true);
  });

  it('snow slows a march and weakens an attack; the same in summer is quicker and stronger', () => {
    // A German province next to a French one on plains with no river between.
    let german = 0, french = 0;
    for (const p of world.provinces) {
      if (ownerOf(p.id) !== 'DEU') continue;
      const i = p.neighbours.findIndex((n, k) => ownerOf(n) === 'FRA' && land.terrain[n] === 'plains' && land.river[p.id]![k] === 0);
      if (i >= 0) { german = p.id; french = p.neighbours[i]!; break; }
    }
    const run = (startHour: number, defended: boolean) => {
      const units = [{ owner: 'DEU', formation: 'infantry', province: german }];
      if (defended) units.push({ owner: 'FRA', formation: 'infantry', province: french });
      const state = createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states.map(({ forts: _f, ...s }: { forts?: number }) => s), units });
      state.hour = startHour;
      const session = new GameSession(state, economy, land);
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
      const unit = Object.values(state.units)[0] as UnitState;
      session.issue({ type: 'unit.move', country: 'DEU', unit: unit.id, path: [french] });
      session.advance(2);
      if (defended) return currentBattles(state, land)[0]!.attackers.orgLossMilli;
      let hours = 2;
      while (unit.province !== french && hours < 2000) { session.advance(1); hours++; }
      return hours;
    };
    const january = hourOfYear(1937), july = hourOfYear(1937) + 182 * 24;
    const probe = createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units: [] });
    probe.hour = january;
    expect(weatherOf(probe, land, french)).toBe('snow');
    probe.hour = july;
    expect(weatherOf(probe, land, french)).toBe('clear');
    expect(run(january, false)).toBeGreaterThan(run(july, false));
    expect(run(january, true)).toBeGreaterThan(run(july, true));
  });
});

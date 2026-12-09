import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  controllerOf,
  createInitialState,
  newFleet,
  withinKm,
  type AirRules,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;

/** A British port and a French coast province in the same or a neighbouring sea zone, with France unfortified there. */
const crossing = () => {
  const ports: number[] = [...new Set<number>([...scenario.ports.map((p: { province: number }) => p.province), ...scenario.navalBases.map((b: { province: number }) => b.province)])];
  const british = ports.filter((p) => ownerOf(p) === 'GBR').sort((a, b) => a - b);
  for (const p of world.provinces) {
    if (ownerOf(p.id) !== 'FRA' || !land.seaOf[p.id]) continue;
    const from = british.find((b) => withinKm(land, land.state[b]!, land.state[p.id]!, 300));
    if (from) return { from, target: p.id };
  }
  throw new Error('no crossing');
};

const setup = (formation: string, province: number) => {
  const state = createInitialState({
    seed: 3,
    countries: scenario.countries,
    states: scenario.states.map((s: { forts?: number }) => ({ ...s, forts: 0 })),
    units: [{ owner: 'GBR', formation, province }],
    navalBases: scenario.navalBases,
    ports: scenario.ports,
  });
  const session = new GameSession(state, rules, land);
  session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'FRA' });
  return { state, session, unit: Object.values(state.units)[0] as UnitState };
};

describe('landings', () => {
  it('lands from the sea on an empty enemy coast after the preparation time', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    const convoys = state.countries.GBR!.convoys;
    expect(convoys).toBeGreaterThanOrEqual(10);
    const result = session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
    expect(result).toEqual({ ok: true });
    expect(state.landings).toHaveLength(1);
    // Moving is refused while the landing is being prepared.
    expect(session.issue({ type: 'unit.move', country: 'GBR', unit: unit.id, path: [land.neighbours[from]![0]!] }).ok).toBe(false);
    session.advance(24 * 6);
    expect(unit.province).toBe(from);
    session.advance(24 + 1);
    expect(unit.province).toBe(target);
    expect(controllerOf(state, land, target)).toBe('GBR');
    expect(unit.organisationMilli).toBeLessThanOrEqual(300);
    expect(state.landings).toBeUndefined();
  });

  it('is beaten back when enemy warships outgun its own off the coast', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    const french = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'FRA')!;
    state.fleets['F-test'] = { ...newFleet('F-test', 'FRA', french, { battleship: 4 }), sea: land.seaOf[target]! };
    session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
    const before = unit.strengthMilli;
    session.advance(24 * 7 + 1);
    expect(unit.province).toBe(from);
    expect(unit.strengthMilli).toBeLessThan(before);
    expect(controllerOf(state, land, target)).toBe('FRA');
  });

  it('drops paratroopers from an airfield within range, and only paratroopers', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('paratroopers', from);
    expect(session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'air' }).ok).toBe(false);
    state.airfields[land.state[from]!] = 1;
    expect(session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'air' })).toEqual({ ok: true });
    session.advance(24 * 3 + 1);
    expect(unit.province).toBe(target);
    // Ordinary infantry cannot jump.
    const other = setup('infantry', from);
    other.state.airfields[land.state[from]!] = 1;
    expect(other.session.issue({ type: 'unit.land', country: 'GBR', unit: other.unit.id, target, by: 'air' }).ok).toBe(false);
  });

  it('cancels and frees the transports', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
    expect(session.issue({ type: 'unit.cancelLanding', country: 'GBR', unit: unit.id })).toEqual({ ok: true });
    expect(state.landings).toBeUndefined();
    session.advance(24 * 8);
    expect(unit.province).toBe(from);
  });
});

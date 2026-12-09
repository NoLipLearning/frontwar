import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  createInitialState,
  currentBattles,
  validateCommand,
  type EconomyRules,
  type LandRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
  resourceLedger,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const setup = (units: { owner: string; formation: string; province: number }[]) => {
  const state = createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units });
  return { session: new GameSession(state, rules, land), state, units: Object.values(state.units) as UnitState[] };
};
const border = () => {
  for (const p of world.provinces) {
    if (ownerOf(p.id) !== 'DEU') continue;
    for (let i = 0; i < p.neighbours.length; i++) {
      const n = p.neighbours[i]!;
      if (ownerOf(n) === 'FRA' && land.river[p.id]![i] === 0) return { german: p.id, french: n };
    }
  }
  throw new Error('no border');
};

describe('forts', () => {
  it('start where the 1936 record puts them: the Maginot Line in France', () => {
    const french = scenario.states.filter((s: { owner: string; forts?: number }) => s.owner === 'FRA' && (s.forts ?? 0) >= 4);
    expect(french.length).toBeGreaterThan(0);
  });

  it('can be built up to level 5 in your own states, with the queue counted', () => {
    const { session, state } = setup([]);
    const id = scenario.states.find((s: { owner: string; forts?: number }) => s.owner === 'POL' && !s.forts).id as string;
    for (let i = 0; i < 5; i++) expect(session.issue({ type: 'construction.add', country: 'POL', state: id, building: 'fort' }).ok).toBe(true);
    expect(validateCommand(state, { type: 'construction.add', country: 'POL', state: id, building: 'fort' }, rules).ok).toBe(false);
    expect(validateCommand(state, { type: 'construction.add', country: 'DEU', state: id, building: 'fort' }, rules).ok).toBe(false);
    session.advance(24 * 400);
    expect(state.states[id]!.forts).toBeGreaterThan(0);
  });

  it('make the owner\'s defenders stronger', () => {
    const { german, french } = border();
    const fight = (forts: number) => {
      const { session, state, units } = setup([{ owner: 'DEU', formation: 'infantry', province: german }, { owner: 'FRA', formation: 'infantry', province: french }]);
      state.states[land.state[french]!]!.forts = forts;
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
      session.issue({ type: 'unit.move', country: 'DEU', unit: units[0]!.id, path: [french] });
      return currentBattles(state, land)[0]!.defenders;
    };
    const none = fight(0), three = fight(3);
    expect(three.lines[0]!.fortMilli).toBe(3 * land.rules.combat.fortDefencePerLevelMilli!);
    expect(three.power).toBeGreaterThan(none.power);
  });
});

describe('coastal forts and refineries', () => {
  const coastal = (id: string) => (land.provincesOfState[id] ?? []).some((p) => land.seaOf[p]! > 0);

  it('coastal forts are built only in states with a coast', () => {
    const { session } = setup([]);
    const german = scenario.states.filter((s: { owner: string }) => s.owner === 'DEU').map((s: { id: string }) => s.id as string);
    const inland = german.find((id: string) => !coastal(id))!, shore = german.find((id: string) => coastal(id))!;
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: inland, building: 'coastalFort' })).toEqual({ ok: false, reason: 'Coastal forts need a coast' });
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: shore, building: 'coastalFort' })).toEqual({ ok: true });
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: inland, building: 'radar' })).toEqual({ ok: true });
  });

  it('a refinery makes oil every day', () => {
    const { session, state } = setup([]);
    const id = scenario.states.find((s: { owner: string }) => s.owner === 'DEU').id as string;
    const oil = () => resourceLedger(state, rules, 'DEU').find((l) => l.resource === 'oil')!.outputDaily;
    const before = oil();
    state.states[id]!.refineries = 2;
    const yearly = 2 * rules.buildings.refinery.yieldsYearly!.oil!;
    expect(oil() - before).toBeGreaterThanOrEqual(Math.floor((yearly * 1000) / 365) - 1);
    const stock = state.countries.DEU!.resourceStock.oil ?? 0;
    session.advance(24 * 10);
    expect((state.countries.DEU!.resourceStock.oil ?? 0) - stock).toBeGreaterThan(Math.floor((yearly * 1000 * 9) / 365));
  });
});

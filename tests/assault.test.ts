import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession, battleForecaster, buildLandData, checkInvariants, controllerOf, createInitialState, currentBattles, fingerprint, loadGame, newFleet, saveGame, withinKm,
  type AirRules, type EconomyRules, type LandRules, type NavyRules, type TerrainRules, type UnitState, type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
const PREP = land.rules.landings!.seaPrepDays;
const assault = land.rules.landings!.assault!;
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;
const britishPorts = scenario.ports.map((p: { province: number }) => p.province).filter((p: number) => ownerOf(p) === 'GBR' && land.seaOf[p]) as number[];
/** A French beach on open ground, and a British port near it. */
const BEACH = world.provinces.find((p) => land.state[p.id]!.startsWith('FRA') && ownerOf(p.id) === 'FRA' && land.seaOf[p.id] && land.terrain[p.id] === 'plains' && britishPorts.some((b) => withinKm(land, land.state[b]!, land.state[p.id]!, 400)))!.id;
const LONDON = britishPorts.find((b) => withinKm(land, land.state[b]!, land.state[BEACH]!, 400))!;

interface Setup { n: number; kind?: string; foes: number; forts?: number; ships?: number; seed?: number; wait?: number }
/** British formations in port with a landing prepared on a beach where French formations stand. */
function storm({ n, kind = 'infantry', foes, forts = 0, ships = 0, seed = 3, wait = 150 }: Setup) {
  const state = createInitialState({
    seed,
    countries: scenario.countries,
    states: scenario.states.map((s: { id: string }) => ({ ...s, forts: 0, coastalForts: s.id === land.state[BEACH] ? forts : 0 })),
    units: [...Array.from({ length: n }, () => ({ owner: 'GBR', formation: kind, province: LONDON })), ...Array.from({ length: foes }, () => ({ owner: 'FRA', formation: 'infantry', province: BEACH }))],
    navalBases: scenario.navalBases,
    ports: scenario.ports,
  });
  state.countries.GBR!.convoys = 1000;
  const session = new GameSession(state, rules, land);
  session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'FRA' });
  const of = (owner: string) => Object.values(state.units).filter((u) => u.owner === owner) as UnitState[];
  const british = of('GBR');
  // January's snow is over by the time the landing goes in.
  session.advance(24 * wait);
  if (ships > 0) state.fleets['F-gbr'] = { ...newFleet('F-gbr', 'GBR', Number(Object.keys(state.navalBases).find((b) => ownerOf(Number(b)) === 'GBR')), { battleship: ships }), sea: land.seaOf[BEACH]! };
  for (const u of british) expect(session.issue({ type: 'unit.land', country: 'GBR', unit: u.id, target: BEACH, by: 'sea' })).toEqual({ ok: true });
  return { state, session, british, ashore: () => british.filter((u) => state.units[u.id]?.province === BEACH).length };
}
const begin = (s: Setup) => { const g = storm(s); g.session.advance(24 * PREP + 1); return g; };
const attackers = (g: ReturnType<typeof begin>) => currentBattles(g.state, land).find((b) => b.province === BEACH)!.attackers;

describe('storming a guarded beach', () => {
  /** Plays on until the assault is decided. */
  const fight = (g: ReturnType<typeof begin>) => { for (let h = 0; g.state.landings && h < 1500; h += 6) g.session.advance(6); return g; };

  it('is a battle fought from the boats, not a landing called off', () => {
    const g = begin({ n: 5, foes: 1 });
    expect(g.state.landings).toHaveLength(5);
    expect(g.state.landingNews!.every((n) => n.outcome === 'storming')).toBe(true);
    // They fight on the beach while their place is still the port.
    for (const u of g.british) expect(u.province).toBe(LONDON);
    const side = attackers(g);
    expect(side.engaged).toHaveLength(5);
    expect(side.lines[0]).toMatchObject({ seaMilli: assault.attackMilli, riverMilli: 0 });
    g.session.advance(12);
    expect(g.british[0]!.organisationMilli).toBeLessThan(1000);
    expect(checkInvariants(g.state, rules, land)).toEqual([]);
  });

  it('puts them ashore when the defenders break', () => {
    const g = fight(begin({ n: 5, foes: 1, ships: 6 }));
    expect(g.ashore()).toBe(5);
    expect(controllerOf(g.state, land, BEACH)).toBe('GBR');
    expect(g.state.landingNews!.at(-1)!.outcome).toBe('stormed');
    // Nobody comes ashore in better order than onto an empty beach.
    for (const u of g.british) expect(u.organisationMilli).toBeLessThanOrEqual(land.rules.landings!.arriveOrgMilli);
  });

  it('sends a beaten force back to port with losses', () => {
    const g = fight(begin({ n: 3, foes: 2 }));
    expect(g.ashore()).toBe(0);
    expect(controllerOf(g.state, land, BEACH)).toBe('FRA');
    for (const u of g.british) {
      expect(u.province).toBe(LONDON);
      expect(u.strengthMilli).toBeLessThan(1000 - assault.withdrawStrengthLossMilli);
    }
    expect(g.state.landingNews!.at(-1)!.outcome).toBe('repulsed');
    expect(g.state.landings).toBeUndefined();
  });

  it('is easier for marines, and with warships offshore, and harder against coastal forts', () => {
    const power = (s: Partial<Setup>) => { const g = begin({ n: 5, foes: 2, ...s }); return { own: attackers(g).lines[0]!, foe: currentBattles(g.state, land).find((b) => b.province === BEACH)!.defenders.power }; };
    const plain = power({});
    expect(power({ kind: 'marines' }).own.seaMilli).toBe(assault.marineAttackMilli);
    expect(power({ forts: 4 }).own.seaMilli).toBe(assault.attackMilli + 4 * assault.perFortMilli);
    expect(power({ forts: 4 }).own.power).toBeLessThan(plain.own.power);
    expect(power({ ships: 6 }).foe).toBeLessThan(plain.foe);
  });

  it('costs the men who are called back from the beach, and nobody who has not sailed', () => {
    const g = begin({ n: 5, foes: 2 });
    const [first] = g.british;
    const before = first!.strengthMilli;
    expect(g.session.issue({ type: 'unit.cancelLanding', country: 'GBR', unit: first!.id })).toEqual({ ok: true });
    g.session.advance(1);
    expect(before - first!.strengthMilli).toBeGreaterThanOrEqual(assault.withdrawStrengthLossMilli);
    const early = storm({ n: 1, foes: 2, wait: 0 });
    early.session.issue({ type: 'unit.cancelLanding', country: 'GBR', unit: early.british[0]!.id });
    early.session.advance(1);
    expect(early.british[0]!.strengthMilli).toBe(1000);
  });

  it('fights on the same after a save', () => {
    const g = begin({ n: 5, foes: 1 });
    g.session.advance(12);
    const again = new GameSession(loadGame(saveGame(g.state)), rules, land);
    fight(g);
    again.advance(g.state.hour - again.state.hour);
    expect(fingerprint(again.state)).toBe(fingerprint(g.state));
  });

  it('has odds the staff can work out beforehand: they tell a won assault from a lost one', () => {
    const odds = (s: Setup) => { const g = begin(s); return battleForecaster(g.state, land, new Set(['GBR', 'FRA']))(BEACH, g.british, Object.values(g.state.units).filter((u) => u.owner === 'FRA'), true); };
    expect(odds({ n: 5, foes: 1, ships: 6 })).toBeGreaterThan(assault.ai!.oddsMilli);
    expect(odds({ n: 3, foes: 2 })).toBeLessThan(assault.ai!.giveUpOddsMilli);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import airJson from '../data/rules/air.json';
import economyJson from '../data/rules/economy.json';
import landJson from '../data/rules/land.json';
import terrainJson from '../data/rules/terrain.json';
import {
  GameSession,
  MILLI,
  afterBombing,
  airSupport,
  buildLandData,
  carrierAirMilli,
  carrierPlanes,
  createInitialState,
  currentBombing,
  currentSeaBattles,
  currentStrikes,
  fingerprint,
  openWar,
  planAirOrders,
  supplyCapacityMilli,
  validateCommand,
  wingsByTarget,
  type AirRules,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const AIR = airJson as unknown as AirRules;
const RULES = economyJson as unknown as EconomyRules;

/** Two states side by side: A (attacker) and B (defender). */
function toyWorld(): WorldMap {
  const province = (id: number, state: string, neighbours: number[]) => ({ id, state, x: id * 10, y: 10, area: 10, coastal: false, neighbours, terrain: 'plains' as const, rivers: [], km: neighbours.map(() => 100), sea: 0 });
  return {
    note: '', borders: '', width: 100, height: 100, projection: { type: 'miller', latTop: 84 },
    countries: [{ id: 'AAA', name: 'A', colour: [1, 2, 3] }, { id: 'BBB', name: 'B', colour: [4, 5, 6] }],
    states: [
      { id: 'A-1', name: 'West', country: 'AAA', provinces: [1], builtUp: 0, lon: 1000, lat: 5000 },
      { id: 'B-1', name: 'Middle', country: 'BBB', provinces: [2], builtUp: 0, lon: 1300, lat: 5000 },
    ],
    provinces: [province(1, 'A-1', [2]), province(2, 'B-1', [1])],
    seas: [],
  } as unknown as WorldMap;
}

/** AAA bombs B-1; BBB defends it with fighters on the given mission. */
function raid(defence: 'interception' | 'superiority' | null, opts: { escorts?: boolean; antiAir?: number } = {}) {
  const land = buildLandData(toyWorld(), landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, undefined, AIR);
  const wings = [{ owner: 'AAA', type: 'bomber', planes: 300, base: 'A-1' }];
  if (opts.escorts) wings.push({ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' });
  if (defence) wings.push({ owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' });
  const state = createInitialState({
    seed: 1,
    countries: [{ id: 'AAA', name: 'A', resourceStock: { oil: 100000 } }, { id: 'BBB', name: 'B', resourceStock: { oil: 100000 } }],
    states: [{ id: 'A-1', owner: 'AAA', workshops: 1, infrastructure: 5, slots: 5 }, { id: 'B-1', owner: 'BBB', workshops: 4, infrastructure: 5, slots: 5 }],
    units: [],
    airfields: [{ state: 'A-1', level: 5 }, { state: 'B-1', level: 5 }],
    wings,
  });
  if (opts.antiAir) state.states['B-1']!.antiAir = opts.antiAir;
  openWar(state, 'AAA', 'BBB');
  for (const wing of Object.values(state.wings)) {
    wing.target = 'B-1';
    wing.mission = wing.owner === 'AAA' ? (wing.type === 'bomber' ? 'bombing' : 'superiority') : defence!;
  }
  return { land, state, session: new GameSession(state, RULES, land) };
}

describe('strategic bombing against the defence', () => {
  it('interceptors cut more of a raid than fighters on superiority, and escorts win some back', () => {
    const share = (r: ReturnType<typeof raid>) => currentBombing(r.state, AIR)[0]!.shareMilli;
    const open = share(raid(null)), patrol = share(raid('superiority')), intercept = share(raid('interception'));
    expect(open).toBe(MILLI);
    expect(patrol).toBeLessThan(open);
    expect(intercept).toBeLessThan(patrol);
    expect(share(raid('interception', { escorts: true }))).toBeGreaterThan(intercept);
  });

  it('interceptors take no part over a land battle', () => {
    const { state } = raid('interception');
    const wings = wingsByTarget(state).get('B-1')!;
    // Over the land battle only the bombers' side is in the sky.
    expect(airSupport(AIR, wings, ['BBB'], ['AAA'], state).shareMilli).toBe(0);
  });

  it('anti-air spoils the bombing and shoots bombers down', () => {
    const plain = currentBombing(raid(null).state, AIR)[0]!;
    const guns = raid(null, { antiAir: 5 });
    const hit = currentBombing(guns.state, AIR)[0]!;
    expect(hit.antiAirCutMilli).toBe(5 * AIR.raids!.antiAirCutPerLevelMilli);
    expect(hit.damageMilli).toBeLessThan(plain.damageMilli);
    guns.session.advance(24);
    const bombers = Object.values(guns.state.wings).find((w) => w.type === 'bomber')!;
    // Refilled from the store only when there is one; here there is none.
    // 300 bombers over level 5 guns at 15 chances in 10,000 per level: 2 shot down and a one in four chance of a third.
    expect(300 - bombers.planes === 2 || 300 - bombers.planes === 3).toBe(true);
  });

  it('the computer sends its fighters to intercept raids on its industry', () => {
    const { state, land } = raid('superiority');
    const fighter = Object.values(state.wings).find((w) => w.owner === 'BBB')!;
    fighter.mission = 'rest'; fighter.target = '';
    expect(planAirOrders(state, land, 'BBB')).toContainEqual({ type: 'wing.mission', country: 'BBB', wing: fighter.id, mission: 'interception', target: 'B-1' });
  });

  it('only friendly ground can be defended by interceptors', () => {
    const { state, land } = raid(null);
    const bomber = Object.values(state.wings).find((w) => w.owner === 'AAA')!;
    state.wings[bomber.id]!.type = 'fighter';
    expect(validateCommand(state, { type: 'wing.mission', country: 'AAA', wing: bomber.id, mission: 'interception', target: 'B-1' }, RULES, land).ok).toBe(false);
    expect(validateCommand(state, { type: 'wing.mission', country: 'AAA', wing: bomber.id, mission: 'interception', target: 'A-1' }, RULES, land).ok).toBe(true);
  });

  it('bomb damage slows shipyards and the supply roads carry', () => {
    const { state, land } = raid(null);
    const before = supplyCapacityMilli(state, land, 'BBB', 'B-1');
    state.states['B-1']!.bombedMilli = 400;
    expect(supplyCapacityMilli(state, land, 'BBB', 'B-1')).toBeLessThan(before);
    expect(afterBombing(10, 400)).toBe(6);
  });
});

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const NAVY = read('data/rules/navy.json') as NavyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const realLand = buildLandData(world, landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, NAVY, AIR);
const start = () => createInitialState({ seed: 3, countries: scenario.countries, states: scenario.states, units: [], navalBases: scenario.navalBases, fleets: scenario.fleets, ports: scenario.ports, airfields: scenario.airfields, wings: [] });

describe('strikes on ships', () => {
  /** Japan at war with the United States; a Japanese wing of 300 close-support aircraft over a US fleet. */
  const strike = (kind: 'portStrike' | 'navalStrike', planes = 300) => {
    const state = start();
    openWar(state, 'JPN', 'USA');
    const fleet = Object.values(state.fleets).filter((f) => f.owner === 'USA').sort((a, b) => (a.id < b.id ? -1 : 1))[0]!;
    let target = realLand.state[fleet.base]!;
    if (kind === 'navalStrike') {
      fleet.sea = realLand.seaOf[fleet.base]!;
      target = Object.keys(realLand.stateSeas).sort().find((s) => realLand.stateSeas[s]!.includes(fleet.sea))!;
    }
    const base = Object.keys(state.states).sort().find((s) => state.states[s]!.owner === 'JPN')!;
    state.nextWingId += 1;
    const id = `W${String(state.nextWingId).padStart(6, '0')}`;
    state.wings[id] = { id, owner: 'JPN', type: 'close_support', planes, size: planes, base, mission: kind, target };
    state.airfields[base] = Math.max(state.airfields[base] ?? 0, 5);
    return { state, fleet, id, session: new GameSession(state, RULES, realLand) };
  };

  it('a port strike sinks the big ships first and costs aircraft to the guns', () => {
    // Nine wings: a fleet in a dockyard mends faster than three wings can hurt it.
    const { state, fleet, id, session } = strike('portStrike', 900);
    const s = currentStrikes(state, realLand)[0]!;
    expect(s.kind).toBe('portStrike');
    expect(s.hits).toBeGreaterThan(0);
    expect(s.antiAir).toBeGreaterThan(0);
    const battleships = fleet.ships.battleship ?? 0;
    const destroyers = fleet.ships.destroyer ?? 0;
    // A week of mass raids sinks battleships and has not yet reached the destroyers.
    session.advance(24 * 7);
    const after = state.fleets[fleet.id];
    expect(after?.ships.battleship ?? 0).toBeLessThan(battleships);
    expect(after?.ships.destroyer ?? 0).toBe(destroyers);
    expect(state.wings[id]!.planes).toBeLessThan(900);
  });

  it('a naval strike hits a fleet at sea off the target coast, screens first', () => {
    const { state, fleet, session } = strike('navalStrike');
    expect(currentStrikes(state, realLand)[0]?.kind).toBe('navalStrike');
    const ships = Object.values(fleet.ships).reduce((a, b) => a + b, 0);
    session.advance(24 * 3);
    const left = Object.values(state.fleets[fleet.id]?.ships ?? {}).reduce((a, b) => a + b, 0);
    expect(left).toBeLessThan(ships);
  });

  it('replays identically', () => {
    const run = () => { const { session } = strike('portStrike'); session.advance(24 * 2); return fingerprint(session.state); };
    expect(run()).toBe(run());
  });
});

describe('carrier air groups', () => {
  it('fly half as much with half their aircraft, and refill in port from the store', () => {
    const state = start();
    const fleet = Object.values(state.fleets).find((f) => (f.ships.carrier ?? 0) > 0)!;
    const full = carrierAirMilli(NAVY, fleet);
    expect(full).toBe((fleet.ships.carrier ?? 0) * MILLI);
    fleet.planesLost = Math.floor(carrierPlanes(NAVY, fleet) / 2);
    expect(carrierAirMilli(NAVY, fleet)).toBeLessThanOrEqual(Math.ceil(full / 2) + 1);
    state.countries[fleet.owner]!.stockpile.fighter = 1000;
    const session = new GameSession(state, RULES, realLand);
    session.advance(24 * 12);
    expect(state.fleets[fleet.id]!.planesLost).toBeUndefined();
    expect(state.countries[fleet.owner]!.stockpile.fighter).toBeLessThan(1000);
  });

  it('strike in sea battles and lose aircraft to the enemy\'s guns', () => {
    const state = start();
    openWar(state, 'JPN', 'USA');
    const jpn = Object.values(state.fleets).find((f) => f.owner === 'JPN' && (f.ships.carrier ?? 0) > 0)!;
    const usa = Object.values(state.fleets).find((f) => f.owner === 'USA')!;
    jpn.sea = usa.sea = realLand.seaOf[jpn.base]!;
    const battle = currentSeaBattles(state, realLand)[0]!;
    const japan = battle.sides.find((s) => s.country === 'JPN')!;
    expect(japan.airHits).toBeGreaterThan(0);
    // Without the contact roll, so the two fleets are sure to fight that day.
    const sure = { ...realLand, navy: { ...realLand.navy!, battle: { ...realLand.navy!.battle, contact: undefined } } };
    const session = new GameSession(state, RULES, sure);
    session.advance(24);
    expect(state.fleets[jpn.id]?.planesLost ?? 0).toBeGreaterThan(0);
  });
});

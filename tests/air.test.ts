import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import airJson from '../data/rules/air.json';
import economyJson from '../data/rules/economy.json';
import landJson from '../data/rules/land.json';
import terrainJson from '../data/rules/terrain.json';
import {
  GameSession, STATE_VERSION, afterBombing, airSupport, arsenalTotals, currentBombing, workshopTotals, buildLandData, createInitialState, currentAirBattles, currentBattles, dailyAir, loadGame, planAirOrders, planMissileOrders, missileSite, saveGame, withinKm, wingsByTarget,
  type AirRules, type EconomyRules, type LandRules, type TerrainRules, type WorldMap,
} from '../src/sim';

const AIR = airJson as unknown as AirRules;
const RULES = economyJson as unknown as EconomyRules;

/** Three states in a row, each one province: A (west), B (middle), C (far east, 2,000 km off). */
function world(): WorldMap {
  const province = (id: number, state: string, neighbours: number[]) => ({ id, state, x: id * 10, y: 10, area: 10, coastal: false, neighbours, terrain: 'plains' as const, rivers: [], km: neighbours.map(() => 100), sea: 0 });
  return {
    note: '', borders: '', width: 100, height: 100, projection: { type: 'miller', latTop: 84 },
    countries: [{ id: 'AAA', name: 'A', colour: [1, 2, 3] }, { id: 'BBB', name: 'B', colour: [4, 5, 6] }],
    states: [
      { id: 'A-1', name: 'West', country: 'AAA', provinces: [1], builtUp: 0, lon: 1000, lat: 5000 },
      { id: 'B-1', name: 'Middle', country: 'BBB', provinces: [2], builtUp: 0, lon: 1300, lat: 5000 },
      { id: 'B-2', name: 'Far', country: 'BBB', provinces: [3], builtUp: 0, lon: 4000, lat: 5000 },
    ],
    provinces: [province(1, 'A-1', [2]), province(2, 'B-1', [1, 3]), province(3, 'B-2', [2])],
    seas: [],
  } as unknown as WorldMap;
}

function setup(wings: { owner: string; type: string; planes: number; base: string }[], units: { owner: string; formation: string; province: number }[] = []) {
  const land = buildLandData(world(), landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, undefined, AIR);
  const region = (id: string, owner: string) => ({ id, owner, workshops: 1, infrastructure: 5, slots: 5 });
  const state = createInitialState({
    seed: 1,
    countries: [{ id: 'AAA', name: 'A', resourceStock: { oil: 100000 } }, { id: 'BBB', name: 'B', resourceStock: { oil: 100000 } }],
    states: [region('A-1', 'AAA'), region('B-1', 'BBB'), region('B-2', 'BBB')],
    units,
    airfields: [{ state: 'A-1', level: 5 }, { state: 'B-1', level: 5 }, { state: 'B-2', level: 1 }],
    wings,
  });
  return { land, state, session: new GameSession(state, RULES, land) };
}

describe('air range', () => {
  it('measures between state centres in whole kilometres', () => {
    const { land } = setup([]);
    // 3 degrees of longitude at 50 degrees north is about 214 km; 30 degrees is about 2,140 km.
    expect(withinKm(land, 'A-1', 'B-1', 220)).toBe(true);
    expect(withinKm(land, 'A-1', 'B-1', 200)).toBe(false);
    expect(withinKm(land, 'A-1', 'B-2', 1500)).toBe(false);
    expect(withinKm(land, 'A-1', 'A-1', 0)).toBe(true);
  });
});

describe('air missions', () => {
  it('accepts a mission in range for the right kind of aircraft and refuses the rest', () => {
    const { session, state } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'bomber', planes: 100, base: 'A-1' }]);
    const [fighter, bomber] = Object.keys(state.wings).sort() as [string, string];
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: fighter, mission: 'superiority', target: 'B-1' }).ok).toBe(true);
    expect(state.wings[fighter]!.target).toBe('B-1');
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: fighter, mission: 'support', target: 'B-1' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: fighter, mission: 'superiority', target: 'B-2' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.mission', country: 'BBB', wing: fighter, mission: 'superiority', target: 'B-1' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: bomber, mission: 'support', target: 'B-1' }).ok).toBe(true);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: bomber, mission: 'rest', target: '' }).ok).toBe(true);
    expect(state.wings[bomber]!.mission).toBe('rest');
  });

  it('moves a wing only to an airfield its country holds with room for it', () => {
    const { session, state } = setup([{ owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }, { owner: 'BBB', type: 'fighter', planes: 150, base: 'B-2' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }]);
    const [first, , third] = Object.keys(state.wings).sort() as [string, string, string];
    expect(session.issue({ type: 'wing.rebase', country: 'BBB', wing: first, base: 'A-1' }).ok).toBe(false);
    // B-2 is level 1: room for 200, and 150 are there already.
    expect(session.issue({ type: 'wing.rebase', country: 'BBB', wing: third, base: 'B-2' }).ok).toBe(false);
    state.airfields['B-2'] = 2;
    expect(session.issue({ type: 'wing.rebase', country: 'BBB', wing: third, base: 'B-2' }).ok).toBe(true);
    expect(state.wings[third]!.base).toBe('B-2');
  });
});

describe('air combat', () => {
  it('radar makes the state owner\'s aircraft hit harder over it', () => {
    const { session, state } = setup([{ owner: 'AAA', type: 'fighter', planes: 2000, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 2000, base: 'B-1' }]);
    const [a, b] = Object.keys(state.wings).sort() as [string, string];
    session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    session.advance(1);
    const raiderLosses = () => currentAirBattles(state, AIR)[0]!.sides.find((s) => s.country === 'AAA')!.losses;
    const defenderLosses = () => currentAirBattles(state, AIR)[0]!.sides.find((s) => s.country === 'BBB')!.losses;
    const before = raiderLosses(), unchanged = defenderLosses();
    state.states['B-1']!.radar = 5;
    expect(raiderLosses()).toBeGreaterThan(before);
    expect(defenderLosses()).toBe(unchanged);
  });

  it('costs both sides aircraft each day when they are at war over the same state', () => {
    const { session, state } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 50, base: 'B-1' }]);
    const [a, b] = Object.keys(state.wings).sort() as [string, string];
    session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    session.advance(24);
    expect(state.wings[a]!.planes).toBe(100);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    expect(currentAirBattles(state, AIR)).toHaveLength(1);
    session.advance(24);
    // 50 fighters are 500 attack: 1 aircraft a day. 100 fighters are 1,000 attack: 2 a day.
    expect(state.wings[a]!.planes).toBe(99);
    expect(state.wings[b]!.planes).toBe(48);
  });

  it('refills a wing from stockpiled aircraft', () => {
    const { state, land } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }]);
    const wing = state.wings[Object.keys(state.wings)[0]!]!;
    wing.planes = 90;
    state.countries.AAA!.stockpile.fighter = 3;
    dailyAir(state, land);
    expect(wing.planes).toBe(92);
    dailyAir(state, land);
    expect(wing.planes).toBe(93);
    expect(state.countries.AAA!.stockpile.fighter).toBe(0);
  });

  it('sends wings to another field when theirs is lost, and loses them when there is none', () => {
    const { state, land } = setup([{ owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }, { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }]);
    const [b, a] = Object.keys(state.wings).sort() as [string, string];
    state.states['B-1']!.owner = 'AAA';
    state.states['A-1']!.owner = 'BBB';
    state.states['B-2']!.owner = 'AAA';
    dailyAir(state, land);
    expect(state.wings[b]!.base).toBe('A-1');
    expect(state.wings[a]!.base).toBe('B-1');
    state.states['A-1']!.owner = 'AAA';
    dailyAir(state, land);
    expect(state.wings[b]).toBeUndefined();
  });
});

describe('air support', () => {
  it('adds to a side in proportion to support flown, up to the cap, and enemy fighters cut it', () => {
    const { state, session } = setup([{ owner: 'AAA', type: 'close_support', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 30, base: 'B-1' }]);
    const [cas, fighters] = Object.keys(state.wings).sort() as [string, string];
    session.issue({ type: 'wing.mission', country: 'AAA', wing: cas, mission: 'support', target: 'B-1' });
    const over = () => wingsByTarget(state).get('B-1');
    // 100 aircraft at 10 support each are 1,000 points: +10%.
    expect(airSupport(AIR, over(), ['AAA'], ['BBB'])).toEqual({ milli: 100, points: 1000, shareMilli: 1000 });
    session.issue({ type: 'wing.mission', country: 'BBB', wing: fighters, mission: 'superiority', target: 'B-1' });
    // 100 air attack against 300: a quarter of the sky, so a quarter of the support.
    expect(airSupport(AIR, over(), ['AAA'], ['BBB'])).toEqual({ milli: 25, points: 1000, shareMilli: 250 });
    state.wings[cas]!.planes = 400;
    session.issue({ type: 'wing.mission', country: 'BBB', wing: fighters, mission: 'rest', target: '' });
    expect(airSupport(AIR, over(), ['AAA'], ['BBB']).milli).toBe(AIR.combat.maxSupportMilli);
  });

  it('strengthens the supported side in a land battle', () => {
    const units = [{ owner: 'AAA', formation: 'infantry', province: 1 }, { owner: 'BBB', formation: 'infantry', province: 2 }];
    const plain = setup([], units);
    const backed = setup([{ owner: 'AAA', type: 'close_support', planes: 100, base: 'A-1' }], units);
    for (const game of [plain, backed]) {
      game.session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
      const attacker = Object.keys(game.state.units).sort()[0]!;
      expect(game.session.issue({ type: 'unit.move', country: 'AAA', unit: attacker, path: [2] }).ok).toBe(true);
    }
    backed.session.issue({ type: 'wing.mission', country: 'AAA', wing: Object.keys(backed.state.wings)[0]!, mission: 'support', target: 'B-1' });
    const before = currentBattles(plain.state, plain.land)[0]!;
    const after = currentBattles(backed.state, backed.land)[0]!;
    expect(after.attackers.air.milli).toBe(100);
    expect(after.attackers.power).toBe(Math.floor((before.attackers.power * 1100) / 1000));
    expect(after.defenders.power).toBe(before.defenders.power);
    expect(after.defenders.orgLossMilli).toBeGreaterThan(before.defenders.orgLossMilli);
  });
});

describe('bombing of industry', () => {
  const raid = (defenders: number) => {
    const wings = [{ owner: 'AAA', type: 'bomber', planes: 300, base: 'A-1' }];
    if (defenders > 0) wings.push({ owner: 'BBB', type: 'fighter', planes: defenders, base: 'B-1' });
    const game = setup(wings);
    const region = game.state.states['B-1']!;
    region.workshops = 10; region.arsenals = 10; region.slots = 20;
    const [a, b] = Object.keys(game.state.wings).sort() as [string, string | undefined];
    expect(game.session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'bombing', target: 'B-1' }).ok).toBe(true);
    if (b) game.session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    return { ...game, region };
  };

  it('puts Workshops and Arsenals out of work day by day, up to the cap, and is repaired when the raids stop', () => {
    const { state, session, region } = raid(0);
    session.advance(24);
    expect(region.bombedMilli).toBeUndefined();
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    // 300 bombers fly 3,000 points: 3% a day with nobody in the way.
    expect(currentBombing(state, AIR)).toEqual([{ state: 'B-1', antiAirCutMilli: 0, points: 3000, shareMilli: 1000, damageMilli: 30 }]);
    session.advance(24 * 10);
    const after = region.bombedMilli!;
    expect(after).toBe(10 * 30 - 9 * AIR.bombing!.repairDailyMilli);
    expect(workshopTotals(state).BBB).toBe(afterBombing(10, after) + 1);
    expect(arsenalTotals(state).BBB).toBe(afterBombing(10, after));
    expect(afterBombing(10, after)).toBeLessThan(10);
    session.advance(24 * 60);
    expect(region.bombedMilli).toBe(AIR.bombing!.maxDamageMilli);
    session.issue({ type: 'wing.mission', country: 'AAA', wing: Object.keys(state.wings)[0]!, mission: 'rest', target: '' });
    session.advance(24 * 10);
    expect(region.bombedMilli).toBe(AIR.bombing!.maxDamageMilli - 10 * AIR.bombing!.repairDailyMilli);
    session.advance(24 * 200);
    expect(region.bombedMilli).toBeUndefined();
    expect(arsenalTotals(state).BBB).toBe(10);
  });

  it('is cut by fighters defending the state, and fighters cannot bomb', () => {
    const { state, session } = raid(200);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    const [hit] = currentBombing(state, AIR);
    // 300 bombers have 600 air attack against the fighters' 2,000.
    expect(hit!.shareMilli).toBe(Math.floor((600 * 1000) / 2600));
    expect(hit!.damageMilli).toBeLessThan(30);
    const fighter = Object.values(state.wings).find((w) => w.type === 'fighter')!;
    expect(session.issue({ type: 'wing.mission', country: 'BBB', wing: fighter.id, mission: 'bombing', target: 'A-1' }).ok).toBe(false);
  });

  it('is flown by the computer\'s bombers when no battle is in reach', () => {
    const { state, land, session } = setup([{ owner: 'AAA', type: 'bomber', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }]);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    const orders = planAirOrders(state, land, 'AAA');
    expect(orders.map((o) => o.type === 'wing.mission' && [o.mission, o.target])).toEqual([['bombing', 'B-1']]);
    state.states['B-1']!.bombedMilli = AIR.bombing!.maxDamageMilli;
    expect(planAirOrders(state, land, 'AAA')).toEqual([]);
  });
});

describe('guided missiles', () => {
  it('are fired from store at enemy industry in range of the country\'s own ground, and nothing stops them', () => {
    const { state, land, session } = setup([{ owner: 'BBB', type: 'fighter', planes: 500, base: 'B-1' }]);
    const rules = AIR.missiles!;
    state.countries.AAA!.stockpile[rules.equipment] = 150;
    const launch = (target: string, count: number) => session.issue({ type: 'missile.launch', country: 'AAA', target, count });
    expect(launch('B-1', 50).ok).toBe(false);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    expect(missileSite(state, land, 'AAA', 'B-1')).toBe('A-1');
    // The far state is 2,000 km off; a launch is never more than the largest salvo or the store.
    expect(launch('B-2', 50).ok).toBe(false);
    expect(launch('B-1', rules.maxSalvo + 1).ok).toBe(false);
    expect(launch('A-1', 10).ok).toBe(false);
    expect(launch('B-1', 50).ok).toBe(true);
    expect(state.states['B-1']!.bombedMilli).toBe(50 * rules.damageMilliPerMissile);
    expect(state.countries.AAA!.stockpile[rules.equipment]).toBe(100);
    // The computer fires a full launch at what it can reach.
    expect(planMissileOrders(state, land, 'AAA')).toEqual([{ type: 'missile.launch', country: 'AAA', target: 'B-1', count: 100 }]);
    expect(planMissileOrders(state, land, 'BBB')).toEqual([]);
    state.states['B-1']!.bombedMilli = AIR.bombing!.maxDamageMilli;
    expect(planMissileOrders(state, land, 'AAA')).toEqual([]);
    expect(launch('B-1', 100).ok).toBe(true);
    expect(state.states['B-1']!.bombedMilli).toBe(AIR.bombing!.maxDamageMilli);
  });
});

describe('carrier aircraft', () => {
  it('count as support and air attack for their side over a coastal state', () => {
    expect(airSupport(AIR, undefined, ['AAA'], ['BBB'])).toEqual({ milli: 0, points: 0, shareMilli: 1000 });
    // Two carriers: 800 support points, 8% with a clear sky.
    expect(airSupport(AIR, undefined, ['AAA'], ['BBB'], undefined, { points: 800, airAttack: 600, enemyAirAttack: 0 })).toEqual({ milli: 80, points: 800, shareMilli: 1000 });
    // An enemy carrier off the same coast contests the sky.
    expect(airSupport(AIR, undefined, ['AAA'], ['BBB'], undefined, { points: 800, airAttack: 600, enemyAirAttack: 300 }).milli).toBe(Math.floor((80 * Math.floor((600 * 1000) / 900)) / 1000));
  });
});

describe('the computer in the air', () => {
  it('flies over the front in war and rests at peace', () => {
    const { state, land, session } = setup(
      [{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'close_support', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'bomber', planes: 100, base: 'B-2' }],
      [{ owner: 'AAA', formation: 'infantry', province: 1 }, { owner: 'BBB', formation: 'infantry', province: 2 }, { owner: 'BBB', formation: 'infantry', province: 2 }],
    );
    expect(planAirOrders(state, land, 'AAA')).toEqual([]);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    const orders = planAirOrders(state, land, 'AAA');
    expect(orders.map((o) => o.type === 'wing.mission' && [o.mission, o.target])).toEqual([['superiority', 'B-1'], ['support', 'B-1']]);
    for (const o of orders) expect(session.issue(o).ok).toBe(true);
    expect(planAirOrders(state, land, 'AAA')).toEqual([]);
    // The bomber at the far field is 2,000 km from the front: out of range, so it stays down.
    expect(planAirOrders(state, land, 'BBB')).toEqual([]);
    session.issue({ type: 'diplomacy.makePeace', country: 'AAA', target: 'BBB' });
    expect(planAirOrders(state, land, 'AAA').every((o) => o.type === 'wing.mission' && o.mission === 'rest')).toBe(true);
  });
});

describe('saves', () => {
  it('gives a save from before the air war empty airfields and wings', () => {
    const { state } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }]);
    const old = JSON.parse(saveGame(state));
    old.version = 9;
    old.state.version = 9;
    delete old.state.airfields; delete old.state.wings; delete old.state.nextWingId;
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded.version).toBe(STATE_VERSION);
    expect(loaded.wings).toEqual({});
    expect(loaded.airfields).toEqual({});
    expect(loaded.nextWingId).toBe(0);
  });
});

describe('the 1936 air forces', () => {
  const scenario = JSON.parse(readFileSync(join(__dirname, '..', 'public', 'scenario', '1936.json'), 'utf8')) as { wings: { owner: string; type: string; planes: number; base: string }[]; airfields: { state: string; level: number; names: string[] }[]; states: { id: string; owner: string }[] };
  const planes = (owner: string, type: string) => scenario.wings.filter((w) => w.owner === owner && w.type === type).reduce((n, w) => n + w.planes, 0);

  it('gives Germany the front line on record for 1 August 1936, by role', () => {
    // 251 fighters; 372 bombers, 450 transport bombers and 119 naval aircraft; 51 dive bombers, 320 reconnaissance and 270 army co-operation.
    expect(planes('DEU', 'fighter')).toBe(251);
    expect(planes('DEU', 'bomber')).toBe(941);
    expect(planes('DEU', 'close_support')).toBe(641);
  });

  it('bases every wing at an airfield of its own country with room for it', () => {
    const level = new Map(scenario.airfields.map((a) => [a.state, a.level]));
    const owner = new Map(scenario.states.map((s) => [s.id, s.owner]));
    const load = new Map<string, number>();
    for (const w of scenario.wings) {
      expect(owner.get(w.base)).toBe(w.owner);
      load.set(w.base, (load.get(w.base) ?? 0) + w.planes);
    }
    for (const [base, n] of load) expect(n).toBeLessThanOrEqual((level.get(base) ?? 0) * AIR.planesPerAirfieldLevel);
    expect(scenario.airfields.find((a) => a.names.includes('Biggin Hill'))?.state.startsWith('GBR')).toBe(true);
  });
});

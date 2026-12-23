import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import airJson from '../data/rules/air.json';
import economyJson from '../data/rules/economy.json';
import landJson from '../data/rules/land.json';
import terrainJson from '../data/rules/terrain.json';
import {
  GameSession, STATE_VERSION, MILLI, acesOf, presence, supplyTable, wingSkill, afterBombing, airSupport, arsenalTotals, currentBombing, workshopTotals, buildLandData, createInitialState, currentAirBattles, currentBattles, dailyAir, loadGame, planAirOrders, planMissileOrders, missileSite, saveGame, withinKm, wingsByTarget,
  type AirRules, type EconomyRules, type LandRules, type TerrainRules, type WorldMap,
} from '../src/sim';
import type { Habits } from '../src/sim/strategy';

// Accidents are left out of the exact sums below; they have a test of their own.
const AIR_WITH_ACCIDENTS = airJson as unknown as AirRules;
const AIR = { ...AIR_WITH_ACCIDENTS, combat: { ...AIR_WITH_ACCIDENTS.combat, accidentsPer10000: 0 } } as AirRules;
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

function setup(wings: { owner: string; type: string; planes: number; base: string }[], units: { owner: string; formation: string; province: number }[] = [], air: AirRules = AIR) {
  const land = buildLandData(world(), landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, undefined, air);
  // Night thins out air support; these tests fight at midnight, so it is switched off (tests/landwar.test.ts covers it).
  delete land.rules.combat.night;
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
    // 50 fighters are 500 attack: under 1 aircraft a day at 1 a thousand, so the least, 1. 100 fighters are 1,000 attack: 1 a day.
    expect(state.wings[a]!.planes).toBe(99);
    expect(state.wings[b]!.planes).toBe(49);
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
    // The defenders have no aircraft up against 100 supporting ones: they hold none of the sky and fight up to 15% weaker.
    expect(after.defenders.lowAirMilli).toBe(150);
    expect(after.defenders.power).toBe(Math.floor((before.defenders.power * 850) / 1000));
    expect(after.attackers.lowAirMilli).toBe(0);
    expect(after.defenders.orgLossMilli).toBeGreaterThan(before.defenders.orgLossMilli);
  });

  it('weakens a side that holds under 30% of the air attack, in proportion, and spares one that holds more', () => {
    const units = [{ owner: 'AAA', formation: 'infantry', province: 1 }, { owner: 'BBB', formation: 'infantry', province: 2 }];
    const game = (defenders: number) => {
      const g = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: defenders, base: 'B-1' }], units);
      g.session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
      const attacker = Object.keys(g.state.units).sort()[0]!;
      g.session.issue({ type: 'unit.move', country: 'AAA', unit: attacker, path: [2] });
      const [a, b] = Object.keys(g.state.wings).sort() as [string, string];
      g.session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
      g.session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
      return currentBattles(g.state, g.land)[0]!;
    };
    // 100 against 100: half the sky each, no penalty.
    expect(game(100).defenders.lowAirMilli).toBe(0);
    // 100 against 20: the smaller side holds 1/6 of the sky: 15% x (300 - 166) / 300 is 6%.
    expect(game(20).defenders.lowAirMilli).toBe(Math.floor((150 * (300 - 166)) / 300));
    expect(game(20).attackers.lowAirMilli).toBe(0);
  });
});

describe('air losses', () => {
  const war = (wings: { owner: string; type: string; planes: number; base: string }[]) => {
    const g = setup(wings);
    g.session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    return g;
  };

  it('lose 1 aircraft for every 1,000 points of enemy attack, and each lost aircraft costs 2 men', () => {
    expect(AIR.combat.planesLostPer1000Attack).toBe(1);
    const { session, state } = war([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }]);
    const [a, b] = Object.keys(state.wings).sort() as [string, string];
    session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    state.countries.AAA!.manpower = 1000;
    state.countries.BBB!.manpower = 1000;
    session.advance(24);
    // 1,000 points of attack each: 1 aircraft lost on each side, 2 men.
    expect(state.wings[a]!.planes).toBe(99);
    expect(state.wings[b]!.planes).toBe(99);
    expect(state.countries.AAA!.manpower).toBe(998);
    expect(state.countries.BBB!.manpower).toBe(998);
  });

  it('never lose more than 2% of the aircraft in the battle in a day, however badly outnumbered', () => {
    expect(AIR.combat.maxDailyLossMilli).toBe(20);
    const { session, state } = war([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }]);
    const [a, b] = Object.keys(state.wings).sort() as [string, string];
    // Ten times the fighters: 10,000 points of attack would be 10 aircraft a day without the ceiling.
    state.wings[a]!.planes = 1000;
    state.wings[a]!.size = 1000;
    session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    expect(currentAirBattles(state, AIR)[0]!.sides.find((s) => s.country === 'BBB')!.losses).toBe(2);
    session.advance(24);
    expect(state.wings[b]!.planes).toBe(98);
    expect(state.wings[a]!.planes).toBe(999);
  });

  it('never take a country below no men', () => {
    const { session, state } = war([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }]);
    const [a, b] = Object.keys(state.wings).sort() as [string, string];
    session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    state.countries.AAA!.manpower = 1;
    session.advance(24);
    expect(state.countries.AAA!.manpower).toBe(0);
  });
});

describe('anti-air', () => {
  it('shoots down a share of each enemy wing flying support or superiority over the state, by the level of the guns', () => {
    const { session, state } = setup([
      { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' },
      { owner: 'AAA', type: 'close_support', planes: 100, base: 'A-1' },
      { owner: 'AAA', type: 'bomber', planes: 100, base: 'A-1' },
    ]);
    const [f, c, bomber] = Object.keys(state.wings).sort() as [string, string, string];
    session.issue({ type: 'wing.mission', country: 'AAA', wing: f, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'AAA', wing: c, mission: 'support', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'AAA', wing: bomber, mission: 'bombing', target: 'B-1' });
    // Level 10 guns and 100 aircraft a wing: 10 chances in 10,000 each per level is exactly 1 aircraft a day.
    expect(AIR.combat.antiAirLossPer10000).toBe(10);
    state.states['B-1']!.antiAir = 10;
    session.advance(24);
    // Not at war: the guns stay quiet.
    expect(state.wings[f]!.planes).toBe(100);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    state.countries.AAA!.manpower = 100;
    session.advance(24);
    expect(state.wings[f]!.planes).toBe(99);
    expect(state.wings[c]!.planes).toBe(99);
    // Raids on industry meet the guns through the raid rule: 15 chances in 10,000 per level, so 1 aircraft and an even chance of a second.
    const bombersLost = 100 - state.wings[bomber]!.planes;
    expect(bombersLost === 1 || bombersLost === 2).toBe(true);
    // 2 men for each aircraft lost.
    expect(state.countries.AAA!.manpower).toBe(100 - 2 * (2 + bombersLost));
  });

  it('does not touch the guns\' own side, or a state with no anti-air', () => {
    const { session, state } = setup([{ owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }, { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }]);
    const [b, a] = Object.keys(state.wings).sort() as [string, string];
    state.states['B-1']!.antiAir = 5;
    session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    session.advance(24);
    expect(state.wings[b]!.planes).toBe(100);
    // With the defenders' own fighters back on the ground there is no air battle either: only the guns could hurt.
    session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'rest', target: '' });
    session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
    state.states['B-1']!.antiAir = 0;
    session.advance(24);
    expect(state.wings[a]!.planes).toBe(100);
  });
});

describe('forming new wings', () => {
  it('takes a full wing of aircraft from store, rests for the deploy time, then can fly', () => {
    expect(AIR.deployDays).toBe(7);
    const { session, state } = setup([]);
    state.countries.AAA!.stockpile.fighter = 250;
    expect(session.issue({ type: 'wing.form', country: 'AAA', plane: 'fighter', base: 'B-1' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.form', country: 'AAA', plane: 'nonsense', base: 'A-1' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.form', country: 'AAA', plane: 'fighter', base: 'A-1' })).toEqual({ ok: true });
    const id = Object.keys(state.wings)[0]!;
    expect(state.wings[id]).toMatchObject({ owner: 'AAA', type: 'fighter', planes: 100, size: 100, base: 'A-1', mission: 'rest' });
    expect(state.countries.AAA!.stockpile.fighter).toBe(150);
    const mission = () => session.issue({ type: 'wing.mission', country: 'AAA', wing: id, mission: 'superiority', target: 'B-1' });
    expect(mission().ok).toBe(false);
    session.advance(24 * 6);
    expect(mission().ok).toBe(false);
    session.advance(24 + 1);
    expect(mission()).toEqual({ ok: true });
    expect(state.wings[id]!.readyHour).toBeUndefined();
  });

  it('needs aircraft in store, room on the airfield and a wing to spare', () => {
    const { session, state } = setup([{ owner: 'BBB', type: 'fighter', planes: 100, base: 'B-2' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-2' }]);
    state.countries.BBB!.stockpile.fighter = 99;
    expect(session.issue({ type: 'wing.form', country: 'BBB', plane: 'fighter', base: 'B-1' }).ok).toBe(false);
    state.countries.BBB!.stockpile.fighter = 300;
    // B-2 is level 1 (room for 200) and holds two wings already.
    expect(session.issue({ type: 'wing.form', country: 'BBB', plane: 'fighter', base: 'B-2' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.form', country: 'BBB', plane: 'fighter', base: 'B-1' }).ok).toBe(true);
  });

  it('a worn-down wing is rested by the computer until replacements bring it back up', () => {
    const { state, land, session } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }], [{ owner: 'AAA', formation: 'infantry', province: 1 }, { owner: 'BBB', formation: 'infantry', province: 2 }]);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    const wing = Object.values(state.wings)[0]!;
    const habits = { restWingBelowMilli: 400, flyWingAboveMilli: 700 } as Habits;
    const order = () => planAirOrders(state, land, 'AAA', habits).find((c) => c.type === 'wing.mission');
    expect(order()).toMatchObject({ mission: 'superiority' });
    wing.mission = 'superiority';
    wing.target = (order() as { target?: string } | undefined)?.target ?? wing.target;
    // Down to 39 aircraft of 100: it is pulled out to rest.
    wing.planes = 39;
    expect(order()).toMatchObject({ mission: 'rest' });
    wing.mission = 'rest';
    wing.target = '';
    // At 60 with aircraft coming from the store it waits; with none to wait for it flies again.
    wing.planes = 60;
    state.countries.AAA!.stockpile.fighter = 50;
    expect(order()).toBeUndefined();
    state.countries.AAA!.stockpile.fighter = 0;
    expect(order()).toMatchObject({ mission: 'superiority' });
    // Back at 70 it flies whatever is in store.
    wing.planes = 70;
    state.countries.AAA!.stockpile.fighter = 50;
    expect(order()).toMatchObject({ mission: 'superiority' });
  });

  it('worn wings beyond the few being refilled fly for the main effort as they are', () => {
    const worn = { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' };
    const { state, land, session } = setup([worn, worn, worn], [{ owner: 'AAA', formation: 'infantry', province: 1 }, { owner: 'BBB', formation: 'infantry', province: 2 }]);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    for (const wing of Object.values(state.wings)) wing.planes = 39;
    const flying = (main: string, extra: Partial<Habits>) => {
      state.strategy = { AAA: { posture: 'war', rival: 'BBB', main } } as unknown as typeof state.strategy;
      return planAirOrders(state, land, 'AAA', { restWingBelowMilli: 400, flyWingAboveMilli: 700, ...extra } as Habits).filter((c) => c.type === 'wing.mission' && c.mission === 'superiority').length;
    };
    // Without the rule all three wait on the ground, however long the aircraft take to come.
    expect(flying('BBB', {})).toBe(0);
    // Two wait for replacements, the third flies where the main effort is, and only there.
    expect(flying('BBB', { wornFlyMilli: 200 })).toBe(1);
    expect(flying('CCC', { wornFlyMilli: 200 })).toBe(0);
    // Below the last mark it stays down too.
    for (const wing of Object.values(state.wings)) wing.planes = 19;
    expect(flying('BBB', { wornFlyMilli: 200 })).toBe(0);
  });

  it('the computer moves wings to airfields in conquered ground it owns, but not under the enemy', () => {
    const { state, land, session } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }], [{ owner: 'AAA', formation: 'infantry', province: 2 }, { owner: 'BBB', formation: 'infantry', province: 3 }, { owner: 'BBB', formation: 'infantry', province: 3 }]);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    // The wing's range does not reach the front from A-1; B-1 now belongs to A, not yet settled.
    land.air = { ...land.air!, planes: { ...land.air!.planes, fighter: { ...land.air!.planes.fighter!, rangeKm: 2000 } } };
    state.states['B-1']!.owner = 'AAA';
    state.airfields['B-1'] = 2;
    state.hour = 24 * 7;
    const moves = () => planAirOrders(state, land, 'AAA').filter((c) => c.type === 'wing.rebase');
    state.occupation['B-1'] = { occupier: 'AAA', annexed: true } as unknown as (typeof state.occupation)[string];
    expect(moves()).toMatchObject([{ base: 'B-1' }]);
    state.occupation['B-1'] = { occupier: 'BBB' } as unknown as (typeof state.occupation)[string];
    expect(moves()).toEqual([]);
  });

  it('is done by the computer once a wing\'s worth of aircraft is in store', () => {
    const { state, land } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }]);
    state.countries.AAA!.stockpile.fighter = 99;
    expect(planAirOrders(state, land, 'AAA').some((c) => c.type === 'wing.form')).toBe(false);
    state.countries.AAA!.stockpile.fighter = 100;
    expect(planAirOrders(state, land, 'AAA').find((c) => c.type === 'wing.form')).toMatchObject({ plane: 'fighter', base: 'A-1' });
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
    // The bomber at the far field is 2,000 km from the front: out of range, so it flies no mission
    // but moves (on the weekly look) to an airfield of BBB's that reaches the front.
    const far = planAirOrders(state, land, 'BBB');
    expect(far.filter((o) => o.type === 'wing.mission')).toEqual([]);
    expect(far.every((o) => o.type === 'wing.rebase' && o.base !== 'B-2')).toBe(true);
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

describe('accidents', () => {
  it('take a few aircraft out on missions, at peace too, and none from wings at rest', () => {
    const { state } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }], [], AIR_WITH_ACCIDENTS);
    const { land } = setup([], [], AIR_WITH_ACCIDENTS);
    const [flying, resting] = Object.keys(state.wings).sort() as [string, string];
    state.wings[flying]!.mission = 'superiority';
    state.wings[flying]!.target = 'A-1';
    const manpower = state.countries.AAA!.manpower;
    let lost = 0;
    for (let d = 0; d < 365; d++) {
      const before = state.wings[flying]!.planes;
      dailyAir(state, land);
      lost += before - state.wings[flying]!.planes;
      state.wings[flying]!.planes = 100;
      state.wings[resting]!.planes = Math.min(state.wings[resting]!.planes, 100);
    }
    // 3 in 10,000 a day for 100 aircraft: about 11 a year.
    expect(lost).toBeGreaterThan(3);
    expect(lost).toBeLessThan(25);
    expect(state.wings[resting]!.planes).toBe(100);
    expect(state.countries.AAA!.manpower).toBe(Math.max(0, manpower - lost * (AIR.combat.manpowerPerPlaneLost ?? 0)));
  });
});

describe('naval bombers', () => {
  it('fly only against ships and strike harder than close support or bombers', () => {
    const { session, state } = setup([{ owner: 'AAA', type: 'naval_bomber', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'close_support', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'bomber', planes: 100, base: 'A-1' }]);
    const [nb, cs] = Object.keys(state.wings).sort() as [string, string, string];
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: nb, mission: 'bombing', target: 'B-1' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: nb, mission: 'superiority', target: 'B-1' }).ok).toBe(false);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: nb, mission: 'support', target: 'B-1' }).ok).toBe(true);
    const planes = AIR.planes;
    expect(planes.naval_bomber!.missions).toEqual(expect.arrayContaining(['navalStrike', 'portStrike']));
    expect(planes.naval_bomber!.naval!).toBeGreaterThan(planes.close_support!.naval! * 2);
    expect(planes.naval_bomber!.naval!).toBeGreaterThan(planes.bomber!.naval! * 3);
    expect(planes.naval_bomber!.support).toBeLessThan(planes.close_support!.support);
    expect(planes.naval_bomber!.rangeKm).toBe(planes.bomber!.rangeKm);
    void cs;
  });
});

describe('air supply', () => {
  const crowd = () => {
    const made = setup(
      [{ owner: 'AAA', type: 'transport', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }],
      Array.from({ length: 40 }, () => ({ owner: 'AAA', formation: 'infantry', province: 2 })),
    );
    made.state.states['B-1']!.infrastructure = 0;
    const supplyIn = () => supplyTable(made.state, made.land).get(`AAA|B-1`)!;
    return { ...made, supplyIn };
  };

  it('raises the supply of formations in the state, never above full, and is cut by enemy fighters', () => {
    const { session, state, supplyIn } = crowd();
    const [transport, fighter] = Object.keys(state.wings).sort() as [string, string];
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    const before = supplyIn().supplyMilli;
    expect(before).toBeLessThan(MILLI);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: transport, mission: 'airSupply', target: 'B-1' }).ok).toBe(true);
    const after = supplyIn();
    expect(after.airMilli).toBeGreaterThan(0);
    expect(after.supplyMilli).toBeGreaterThan(before);
    expect(after.airMilli!).toBeLessThanOrEqual(after.demandMilli);
    // A bigger wing cannot lift supply past full.
    state.wings[transport]!.planes = 100000;
    expect(supplyIn().supplyMilli).toBe(MILLI);
    expect(supplyIn().airMilli!).toBeLessThanOrEqual(supplyIn().demandMilli);
    state.wings[transport]!.planes = 100;
    // Enemy fighters over the state cut it down.
    session.issue({ type: 'wing.mission', country: 'BBB', wing: fighter, mission: 'superiority', target: 'B-1' });
    expect(supplyIn().supplyMilli).toBe(before);
  });

  it('refuses a state with none of your formations', () => {
    const { session, state } = crowd();
    const [transport] = Object.keys(state.wings).sort() as [string];
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: transport, mission: 'airSupply', target: 'A-1' }).ok).toBe(false);
  });

  it('takes losses over a state where the enemy holds the sky', () => {
    const { session, state, land } = crowd();
    const [transport, fighter] = Object.keys(state.wings).sort() as [string, string];
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    session.issue({ type: 'wing.mission', country: 'AAA', wing: transport, mission: 'airSupply', target: 'B-1' });
    session.issue({ type: 'wing.mission', country: 'BBB', wing: fighter, mission: 'superiority', target: 'B-1' });
    dailyAir(state, land);
    expect(state.wings[transport]!.planes).toBeLessThan(100);
  });
});

describe('wing experience and aces', () => {
  const war = () => {
    const made = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }]);
    const [a, b] = Object.keys(made.state.wings).sort() as [string, string];
    made.session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    made.session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'superiority', target: 'B-1' });
    made.session.issue({ type: 'wing.mission', country: 'BBB', wing: b, mission: 'superiority', target: 'B-1' });
    return { ...made, a, b };
  };
  const xp = AIR.experience!;

  it('grows with days of flying at war, is bounded, and gives a bonus by level', () => {
    const { state, land, a } = war();
    const wing = state.wings[a]!;
    expect(wingSkill(AIR, wing).attackMilli).toBe(0);
    const attackAt = () => presence(AIR, [wing], ['AAA'], state).airAttack;
    const green = attackAt();
    for (let i = 0; i < 60; i++) { wing.planes = wing.size; dailyAir(state, land); }
    expect(wing.experienceMilli).toBe(60 * xp.gainPerDayMilli);
    expect(wingSkill(AIR, wing).level).toBeGreaterThan(0);
    expect(attackAt()).toBeGreaterThan(green);
    for (let i = 0; i < 400; i++) { wing.planes = wing.size; dailyAir(state, land); }
    expect(wing.experienceMilli).toBe(xp.maxMilli);
    expect(wingSkill(AIR, wing).level).toBe(xp.levels.length - 1);
  });

  it('is not gained at rest or at peace', () => {
    const { session, state, land, a } = war();
    session.issue({ type: 'wing.mission', country: 'AAA', wing: a, mission: 'rest', target: '' });
    dailyAir(state, land);
    expect(state.wings[a]!.experienceMilli).toBeUndefined();
  });

  it('falls when replacement aircraft arrive', () => {
    const { state, land, a } = war();
    const wing = state.wings[a]!;
    wing.experienceMilli = 800;
    wing.planes = 50;
    state.countries.AAA!.stockpile.fighter = 50;
    dailyAir(state, land);
    expect(wing.experienceMilli).toBeLessThan(800 + xp.gainPerDayMilli);
  });

  it('produces aces by the seed, never beyond the caps, and loses them when the wing is hurt', () => {
    const run = (seed: number) => {
      const { state, land, a, b } = war();
      state.rngState = seed;
      const lines = { ...land.air!, experience: { ...xp, aces: { ...xp.aces, chancePer10000: 3000 } } };
      const l2 = { ...land, air: lines } as typeof land;
      for (let i = 0; i < 300; i++) { for (const w of [a, b]) state.wings[w]!.planes = state.wings[w]!.size; dailyAir(state, l2); }
      return { state, a, b };
    };
    const one = run(5), two = run(5);
    expect(one.state.wings[one.a]!.aces).toBe(two.state.wings[two.a]!.aces);
    expect(one.state.wings[one.a]!.aces).toBe(xp.aces.maxPerWing);
    expect(acesOf(one.state, 'AAA')).toBeLessThanOrEqual(xp.aces.maxPerCountry);
    // A wing below the at-risk mark loses aces.
    const wing = one.state.wings[one.a]!;
    wing.planes = 10;
    wing.aces = 3;
    const lines = { ...xp, aces: { ...xp.aces, lossPer1000: 1000, chancePer10000: 0 } };
    const land = buildLandData(world(), landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, undefined, { ...AIR, experience: lines });
    dailyAir(one.state, land);
    expect(one.state.wings[one.a]!.aces).toBeUndefined();
  });
});

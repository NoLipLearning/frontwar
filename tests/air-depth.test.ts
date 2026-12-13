import { describe, expect, it } from 'vitest';
import airJson from '../data/rules/air.json';
import economyJson from '../data/rules/economy.json';
import researchJson from '../data/rules/research.json';
import landJson from '../data/rules/land.json';
import terrainJson from '../data/rules/terrain.json';
import {
  GameSession, buildLandData, createInitialState, currentAirBattles, currentBombing, dailyAir, kmBetween, openWar, planAirOrders, presence, rebaseHours, validateCommand, withinKm,
  type AirRules, type EconomyRules, type LandRules, type ResearchRules, type TerrainRules, type WorldMap,
} from '../src/sim';
import { productionTargets, strategyOf } from '../src/sim/strategy';
import { STRATEGIES } from '../src/game/strategyBook';

const AIR = airJson as unknown as AirRules;
const RULES = economyJson as unknown as EconomyRules;
const RESEARCH = researchJson as unknown as ResearchRules;

/** A (west), B (an hour or two east), C (far east, about 1,900 km from B). */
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

function setup(wings: { owner: string; type: string; planes: number; base: string }[], air: AirRules = AIR) {
  const land = buildLandData(world(), landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, undefined, air);
  const region = (id: string, owner: string) => ({ id, owner, workshops: 1, infrastructure: 5, slots: 5 });
  const state = createInitialState({
    seed: 1,
    countries: [{ id: 'AAA', name: 'A', resourceStock: { oil: 100000 } }, { id: 'BBB', name: 'B', resourceStock: { oil: 100000 } }],
    states: [region('A-1', 'AAA'), region('B-1', 'BBB'), region('B-2', 'BBB')],
    units: [],
    airfields: [{ state: 'A-1', level: 5 }, { state: 'B-1', level: 5 }, { state: 'B-2', level: 5 }],
    wings,
  });
  return { land, state, session: new GameSession(state, RULES, land) };
}

describe('heavy fighters and jet fighters', () => {
  it('are plane types of their own with their own equipment and research', () => {
    const heavy = AIR.planes.heavy_fighter!, jet = AIR.planes.jet_fighter!;
    expect(heavy.rangeKm).toBeGreaterThan(AIR.planes.fighter!.rangeKm * 1.5);
    expect(heavy.airAttack).toBeLessThan(AIR.planes.fighter!.airAttack);
    expect(heavy.missions).toEqual(expect.arrayContaining(['superiority', 'interception', 'support', 'navalStrike']));
    expect(jet.airAttack).toBeGreaterThan(AIR.planes.fighter!.airAttack * 2);
    expect(jet.rangeKm).toBeLessThan(AIR.planes.fighter!.rangeKm);
    expect(jet.missions).toEqual(['superiority', 'interception']);
    const eq = RULES.equipment as unknown as Record<string, { costMilli: number; requires?: string }>;
    expect(eq.heavy_fighter!.costMilli).toBeGreaterThan(eq.fighter!.costMilli);
    expect(eq.heavy_fighter!.costMilli).toBeLessThan(eq.bomber!.costMilli);
    expect(eq.heavy_fighter!.requires).toBe('heavy_fighter_1');
    expect(eq.jet_fighter!.requires).toBe('jet_fighter');
    const tech = (id: string) => RESEARCH.techs.find((t) => t.id === id)!;
    expect(tech('heavy_fighter_1').model).toEqual({ family: 'heavy_fighter', generation: 1 });
    expect(tech('heavy_fighter_3').year).toBe(1942);
    expect(tech('jet_fighter').model).toEqual({ family: 'jet_fighter', generation: 1 });
    expect(tech('jet_fighter').effects).toEqual({});
    expect(tech('jet_fighter_2').model).toEqual({ family: 'jet_fighter', generation: 2 });
    expect(Object.keys(tech('jet_fighter_2').effects)).toContain('air.jet_fighter.airAttack');
    // No later generation of the ordinary fighter any more.
    expect(RESEARCH.techs.filter((t) => t.model?.family === 'fighter').map((t) => t.model!.generation)).toEqual([1, 2, 3, 4]);
  });

  it('fly the missions their rules allow and a jet outfights a fighter wing', () => {
    const { land, state, session } = setup([{ owner: 'AAA', type: 'heavy_fighter', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'jet_fighter', planes: 100, base: 'A-1' }]);
    const [heavy, jet] = Object.keys(state.wings).sort() as [string, string];
    for (const w of Object.values(state.wings)) delete w.readyHour;
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: heavy, mission: 'navalStrike', target: 'B-1' }).ok).toBe(false); // no coast
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: heavy, mission: 'support', target: 'B-1' }).ok).toBe(true);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: heavy, mission: 'support', target: 'B-2' }).ok).toBe(false);
    // B-2 is about 2,100 km from A-1: beyond a heavy fighter's 1,200 km too.
    expect(withinKm(land, 'A-1', 'B-2', 1200)).toBe(false);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: jet, mission: 'superiority', target: 'B-1' }).ok).toBe(true);
    expect(session.issue({ type: 'wing.mission', country: 'AAA', wing: jet, mission: 'support', target: 'B-1' }).ok).toBe(false);
    const attack = (type: string) => presence(AIR, [{ ...state.wings[heavy]!, type, mission: 'superiority', planes: 100 }], ['AAA'], state).airAttack;
    expect(attack('jet_fighter')).toBeGreaterThan(attack('fighter') * 2);
    expect(attack('fighter')).toBeGreaterThan(attack('heavy_fighter'));
  });

  it('the computer builds heavy fighters and jets only once it has them, and fighters until then', () => {
    const strategy = strategyOf(STRATEGIES, 'DEU');
    const noResearch = (k: string) => k !== 'heavy_fighter' && k !== 'jet_fighter';
    const before = productionTargets(strategy, 'war', 100, noResearch);
    expect(before.heavy_fighter).toBeUndefined();
    expect(before.jet_fighter).toBeUndefined();
    const withHeavy = productionTargets(strategy, 'war', 100, (k) => k !== 'jet_fighter');
    expect(withHeavy.heavy_fighter).toBeGreaterThan(0);
    // Shares are rounded to whole Arsenals, so the two kinds together may differ from the plain fighters by one.
    expect(Math.abs(withHeavy.fighter! + withHeavy.heavy_fighter! - before.fighter!)).toBeLessThanOrEqual(1);
    const all = productionTargets(strategy, 'war', 1000, () => true);
    expect(all.jet_fighter).toBeGreaterThan(0);
  });
});

describe('rebasing takes time', () => {
  const near = [{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }];

  it('works out kilometres and hours from the state centres, with whole numbers', () => {
    const { land } = setup(near);
    const km = kmBetween(land, 'A-1', 'B-2');
    expect(km).toBeGreaterThan(1900);
    expect(km).toBeLessThan(2400);
    expect(withinKm(land, 'A-1', 'B-2', km)).toBe(true);
    expect(withinKm(land, 'A-1', 'B-2', km - 1)).toBe(false);
    expect(kmBetween(land, 'A-1', 'A-1')).toBe(0);
    expect(rebaseHours(land, AIR, 'A-1', 'B-1')).toBe(AIR.rebase!.baseHours + Math.ceil((kmBetween(land, 'A-1', 'B-1') * 24) / AIR.rebase!.kmPerDay));
    expect(rebaseHours(land, AIR, 'A-1', 'B-2')).toBeGreaterThan(rebaseHours(land, AIR, 'A-1', 'B-1'));
    expect(rebaseHours(land, { ...AIR, rebase: undefined }, 'A-1', 'B-2')).toBe(0);
  });

  it('keeps the wing from flying until it has landed, then frees it', () => {
    const { land, state, session } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }]);
    const [first] = Object.keys(state.wings).sort() as [string];
    const wing = state.wings[first]!;
    delete wing.readyHour;
    // Put the wing on a mission, then rebase it: it comes to rest at the new field.
    session.issue({ type: 'wing.mission', country: 'AAA', wing: first, mission: 'superiority', target: 'B-1' });
    // Move AAA's wing to a far field AAA holds.
    state.states['B-2']!.owner = 'AAA';
    const hours = rebaseHours(land, AIR, 'A-1', 'B-2');
    expect(hours).toBeGreaterThan(24);
    expect(session.issue({ type: 'wing.rebase', country: 'AAA', wing: first, base: 'B-2' }).ok).toBe(true);
    expect(wing.base).toBe('B-2');
    expect(wing.mission).toBe('rest');
    expect(wing.readyHour).toBe(state.hour + hours);
    expect(wing.ferrying).toBe(true);
    const cmd = { type: 'wing.mission', country: 'AAA', wing: first, mission: 'superiority', target: 'B-2' } as const;
    expect(validateCommand(state, cmd, RULES, land).ok).toBe(false);
    expect(session.issue(cmd).ok).toBe(false);
    session.advance(hours - 1);
    expect(session.issue(cmd).ok).toBe(false);
    session.advance(24);
    expect(wing.readyHour).toBeUndefined();
    expect(wing.ferrying).toBeUndefined();
    expect(session.issue(cmd).ok).toBe(true);
  });

  it('does not stop a wing that is still deploying from finishing later than its ferry flight', () => {
    const { land, state, session } = setup(near);
    const [id] = Object.keys(state.wings);
    const wing = state.wings[id!]!;
    wing.readyHour = state.hour + 24 * 30;
    state.states['B-2']!.owner = 'AAA';
    session.issue({ type: 'wing.rebase', country: 'AAA', wing: id!, base: 'B-2' });
    expect(wing.readyHour).toBe(state.hour + 24 * 30);
    dailyAir(state, land);
  });

  it('moves a wing at once when the rules have no rebase block', () => {
    const air = { ...AIR, rebase: undefined } as AirRules;
    const { state, session } = setup(near, air);
    const [id] = Object.keys(state.wings);
    delete state.wings[id!]!.readyHour;
    state.states['B-2']!.owner = 'AAA';
    expect(session.issue({ type: 'wing.rebase', country: 'AAA', wing: id!, base: 'B-2' }).ok).toBe(true);
    expect(state.wings[id!]!.readyHour).toBeUndefined();
  });

  it('the computer gives no mission to a wing in transit', () => {
    const { land, state } = setup([{ owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }]);
    const [a] = Object.keys(state.wings).sort() as [string];
    openWar(state, 'AAA', 'BBB');
    // A battle for the AI to fly over is not needed: a ready wing with nothing to do rests anyway, so check the readiness path directly.
    const wing = state.wings[a]!;
    delete wing.readyHour;
    state.hour = 100;
    wing.readyHour = state.hour + 50;
    wing.mission = 'rest';
    const orders = planAirOrders(state, land, 'AAA');
    expect(orders.filter((o) => o.type === 'wing.mission' && o.wing === a && o.mission !== 'rest')).toEqual([]);
  });
});

describe('radar and raids', () => {
  function raid(radar: number, defence: 'interception' | 'superiority') {
    const land = buildLandData(world(), landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, undefined, AIR);
    const state = createInitialState({
      seed: 1,
      countries: [{ id: 'AAA', name: 'A', resourceStock: { oil: 100000 } }, { id: 'BBB', name: 'B', resourceStock: { oil: 100000 } }],
      states: [{ id: 'A-1', owner: 'AAA', workshops: 1, infrastructure: 5, slots: 5 }, { id: 'B-1', owner: 'BBB', workshops: 4, infrastructure: 5, slots: 5 }, { id: 'B-2', owner: 'BBB', workshops: 1, infrastructure: 5, slots: 5 }],
      units: [],
      airfields: [{ state: 'A-1', level: 5 }, { state: 'B-1', level: 5 }],
      wings: [{ owner: 'AAA', type: 'bomber', planes: 300, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 100, base: 'B-1' }],
    });
    if (radar) state.states['B-1']!.radar = radar;
    openWar(state, 'AAA', 'BBB');
    for (const w of Object.values(state.wings)) {
      delete w.readyHour;
      w.target = 'B-1';
      w.mission = w.owner === 'AAA' ? 'bombing' : defence;
    }
    return { land, state };
  }

  it('gives interceptors a bonus per level against raids, which lets less of the bombing through', () => {
    const share = (radar: number) => currentBombing(raid(radar, 'interception').state, AIR)[0]!.shareMilli;
    expect(share(2)).toBeLessThan(share(0));
    expect(share(5)).toBeLessThan(share(2));
    // Level 5 radar adds 5 x 100 thousandths to the interceptors' 500: twice as hard as plain fighters (1,000 against 500 over patrol).
    const { state } = raid(5, 'interception');
    const wings = Object.values(state.wings).filter((w) => w.owner === 'BBB');
    const plain = presence(AIR, wings, ['BBB'], state, true).airAttack;
    const withRadar = presence(AIR, wings, ['BBB'], state, true, 'B-1').airAttack;
    expect(withRadar).toBe(Math.floor((plain * (1000 + 500 + 500)) / (1000 + 500)));
  });

  it('does not help fighters on patrol, nor interceptors over a state without radar, nor over a land battle', () => {
    const a = currentBombing(raid(0, 'superiority').state, AIR)[0]!.shareMilli;
    const b = currentBombing(raid(5, 'superiority').state, AIR)[0]!.shareMilli;
    expect(b).toBe(a);
    const { state } = raid(5, 'interception');
    const wings = Object.values(state.wings).filter((w) => w.owner === 'BBB');
    expect(presence(AIR, wings, ['BBB'], state, true, 'B-2').airAttack).toBe(presence(AIR, wings, ['BBB'], state, true).airAttack);
    // Not a raid: interceptors are not in the sky at all.
    expect(presence(AIR, wings, ['BBB'], state, false, 'B-1').airAttack).toBe(0);
  });

  it('costs the raiders more aircraft in the air battle over a state with radar', () => {
    const losses = (radar: number) => {
      const { state } = raid(radar, 'interception');
      return currentAirBattles(state, AIR)[0]!.sides.find((s) => s.country === 'AAA')!.losses;
    };
    expect(losses(5)).toBeGreaterThanOrEqual(losses(0));
  });
});

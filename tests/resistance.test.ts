import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  armyBonusMilli,
  buildLandData,
  checkInvariants,
  collaborationCase,
  createInitialState,
  dailyOccupation,
  demandCost,
  garrisonNeeds,
  generalLearns,
  loadGame,
  newArmy,
  occupationReport,
  openWar,
  planOccupationOrders,
  planVolunteerOrders,
  resistanceTarget,
  saveGame,
  startCivilWar,
  surrenderTable,
  traitHoursOf,
  volunteerScore,
  workshopTotals,
  type AirRules,
  type EconomyRules,
  type GameState,
  type General,
  type LandRules,
  type NavyRules,
  type PeaceRules,
  type PoliticsRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';
import { STRATEGIES } from '../src/game/strategyBook';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const politics = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') } as PoliticsRules;
const rules = { ...(read('data/rules/economy.json') as EconomyRules), politics, strategy: STRATEGIES };
const peace = read('data/rules/peace.json') as PeaceRules;
const occ = peace.occupation;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules, { peace });
const ops = land.rules.operations!;
const day = 24;

const setup = (armies: string[] = []) => {
  const state = createInitialState({ seed: 11, countries: scenario.countries, states: scenario.states, units: scenario.units.filter((u: { owner: string }) => armies.includes(u.owner)), politics: scenario.politics });
  return { state, session: new GameSession(state, rules, land) };
};
const statesOf = (state: GameState, c: string) => Object.keys(state.states).filter((id) => state.states[id]!.owner === c).sort();
const overrun = (state: GameState, by: string, ids: string[]) => {
  for (const id of ids) for (const p of land.provincesOfState[id]!) state.control[p] = by;
};
const post = (state: GameState, owner: string, province: number, id: string) => {
  state.units[id] = { id, owner, formation: 'infantry', province, strengthMilli: 1000, organisationMilli: 1000, lastCombatHour: -1, path: [], progressMilli: 0 };
};
/** Germany at war with France and holding one French state, with men to spare for garrisons. */
const occupied = (id = 'FRA-003') => {
  const game = setup();
  openWar(game.state, 'DEU', 'FRA');
  overrun(game.state, 'DEU', [id]);
  game.state.countries.DEU!.manpower = 2_000_000;
  return game;
};

describe('the level of resistance', () => {
  it('is the sum of its causes, and resistance moves towards it a step a day', () => {
    const { state, session } = occupied();
    session.advance(day);
    const record = state.occupation['FRA-003']!;
    const { targetMilli, causes } = resistanceTarget(state, peace, 'FRA-003', record, 0, 1000);
    // Foreign rule, and France fights on; the garrison is full and nobody complies yet.
    expect(causes.map((c) => c.key)).toEqual(['base', 'fightingOn']);
    expect(targetMilli).toBe(occ.target.baseMilli + occ.target.fightingOnMilli);
    expect(record.resistanceMilli).toBe(occ.startResistanceMilli + occ.target.stepUpMilli);
    session.advance(200 * day);
    // With its garrison posted the state settles below the rising and below the calm line, so compliance grows.
    const report = occupationReport(state, land, peace, 'FRA-003')!;
    expect(report.resistanceMilli).toBeGreaterThanOrEqual(report.targetMilli);
    expect(report.resistanceMilli).toBeLessThan(occ.target.baseMilli + occ.target.fightingOnMilli);
    expect(report.resistanceMilli).toBeLessThan(occ.calmMilli);
    expect(report.complianceMilli).toBeGreaterThan(0);
    expect(report.causes.some((c) => c.key === 'compliance' && c.milli < 0)).toBe(true);
    expect(report.canRise).toBe(true);
  });

  it('formations in the state, a full garrison and a milder law all lower it; a harsh law raises it', () => {
    const { state, session } = occupied();
    session.advance(day);
    const record = state.occupation['FRA-003']!;
    const at = (troops: number, met: number) => resistanceTarget(state, peace, 'FRA-003', record, troops, met).targetMilli;
    expect(at(0, 0)).toBeGreaterThan(at(0, 1000));
    expect(at(2, 1000)).toBe(at(0, 1000) - 2 * occ.target.perFormationMilli);
    expect(at(9, 1000)).toBe(at(0, 1000) - occ.target.maxFormations * occ.target.perFormationMilli);
    const civil = at(0, 1000);
    state.countries.DEU!.occupationLaw = 'harsh';
    expect(at(0, 1000)).toBe(civil + occ.laws!.harsh!.targetMilli);
    state.countries.DEU!.occupationLaw = 'military';
    expect(at(0, 1000)).toBeLessThan(civil);
  });
});

describe('sabotage and risings', () => {
  it('a restless state is sabotaged: factories stop and garrison men die', () => {
    const { state, session } = occupied();
    const target = statesOf(state, 'FRA').sort((a, b) => state.states[b]!.workshops - state.states[a]!.workshops)[0]!;
    overrun(state, 'DEU', [target]);
    // Every province held down, so the people cannot free one: resistance stays high and turns to sabotage.
    land.provincesOfState[target]!.forEach((p, i) => post(state, 'DEU', p, `G${i}`));
    state.countries.DEU!.occupationLaw = 'harsh';
    session.advance(day);
    state.occupation[target]!.resistanceMilli = 700;
    let damaged = false;
    for (let i = 0; i < 120; i++) {
      session.advance(day);
      damaged ||= (state.states[target]!.bombedMilli ?? 0) > 0;
    }
    const record = state.occupation[target]!;
    expect(record.sabotages).toBeGreaterThan(0);
    expect(record.sabotageDay).toBeGreaterThan(0);
    expect(damaged).toBe(true);
    expect(occupationReport(state, land, peace, target)!.sabotageChanceMilli).toBeGreaterThan(0);
    expect(checkInvariants(state, rules, land)).toEqual([]);
  });

  it('there is no sabotage while resistance is low', () => {
    const { state, session } = occupied();
    post(state, 'DEU', land.provincesOfState['FRA-003']![0]!, 'G0');
    post(state, 'DEU', land.provincesOfState['FRA-003']![0]!, 'G1');
    post(state, 'DEU', land.provincesOfState['FRA-003']![0]!, 'G2');
    state.countries.DEU!.occupationLaw = 'military';
    session.advance(day);
    state.occupation['FRA-003']!.complianceMilli = 600;
    session.advance(120 * day);
    expect(state.occupation['FRA-003']!.resistanceMilli).toBeLessThanOrEqual(occ.sabotage!.fromMilli);
    expect(state.occupation['FRA-003']!.sabotages).toBeUndefined();
  });

  it('the people rise where no formation stands, and an occupier who comes back finds resistance where the rising left it', () => {
    const { state, session } = occupied();
    const provinces = land.provincesOfState['FRA-003']!;
    session.advance(day);
    state.occupation['FRA-003']!.resistanceMilli = occ.uprisingMilli;
    state.countries.DEU!.manpower = 0;
    state.countries.DEU!.garrison = 0;
    session.advance(day);
    expect(state.occupation['FRA-003']).toBeUndefined();
    expect(state.control[provinces[0]!]).toBeUndefined();
    expect(state.diplomacy.events.some((e) => e.kind === 'uprising' && e.a === 'FRA' && e.b === 'DEU' && e.detail === 'FRA-003')).toBe(true);
    const left = state.states['FRA-003']!.unrestMilli!;
    expect(left).toBeGreaterThanOrEqual(occ.uprisingMilli - occ.uprisingReliefMilli);
    expect(left).toBeLessThan(occ.uprisingMilli);
    overrun(state, 'DEU', ['FRA-003']);
    dailyOccupation(state, land, peace);
    expect(state.states['FRA-003']!.unrestMilli).toBeUndefined();
    expect(state.occupation['FRA-003']!.resistanceMilli).toBeGreaterThanOrEqual(left);
  });

  it('a rising is crushed where every province is held down, and still costs resistance', () => {
    const { state, session } = occupied();
    land.provincesOfState['FRA-003']!.forEach((p, i) => post(state, 'DEU', p, `G${i}`));
    session.advance(day);
    state.occupation['FRA-003']!.resistanceMilli = occ.uprisingMilli + 50;
    dailyOccupation(state, land, peace);
    expect(state.occupation['FRA-003']!.resistanceMilli).toBeLessThanOrEqual(occ.uprisingMilli + 50 - occ.uprisingReliefMilli);
    expect(state.diplomacy.events.some((e) => e.kind === 'uprisingCrushed')).toBe(true);
    expect(Object.keys(state.control).length).toBe(land.provincesOfState['FRA-003']!.length);
  });
});

describe('land taken at a peace', () => {
  const annexed = () => {
    const game = setup();
    openWar(game.state, 'DEU', 'AUT');
    // Nobody gives up in the first week of a war.
    game.session.advance(7 * day);
    overrun(game.state, 'DEU', statesOf(game.state, 'AUT'));
    game.state.countries.DEU!.manpower = 2_000_000;
    game.session.advance(day);
    game.session.issue({ type: 'peace.submit', country: 'DEU', loser: 'AUT', demands: [{ kind: 'annex' }] });
    game.session.advance(day);
    return game;
  };

  it('stays unsettled: it yields little at first, needs a garrison, and can be built on', () => {
    const { state, session } = annexed();
    const taken = Object.keys(state.occupation);
    expect(taken.length).toBeGreaterThan(0);
    for (const id of taken) {
      expect(state.states[id]!.owner).toBe('DEU');
      expect(state.occupation[id]).toMatchObject({ occupier: 'DEU', annexed: true });
      expect(state.occupation[id]!.complianceMilli).toBeGreaterThanOrEqual(occ.annexed!.startComplianceMilli);
      expect(state.occupation[id]!.yieldMilli).toBeLessThan(occ.yieldMaxMilli);
    }
    expect(garrisonNeeds(state, peace, 'DEU').total).toBeGreaterThan(0);
    // Austria is gone, so nobody will rise in arms.
    expect(occupationReport(state, land, peace, taken[0]!)!.canRise).toBe(false);
    const site = taken.find((id) => state.states[id]!.slots > state.states[id]!.workshops + state.states[id]!.arsenals);
    if (site) {
      state.countries.DEU!.construction = [{ state: site, building: 'workshop', progressMilli: 0 }];
      session.advance(day);
      expect(state.countries.DEU!.construction[0]!.progressMilli).toBeGreaterThan(0);
    }
    expect(checkInvariants(state, rules, land)).toEqual([]);
    const again = loadGame(saveGame(state));
    expect(again.occupation).toEqual(state.occupation);
  });

  it('becomes the owner\'s like any other once its people fully comply', () => {
    const { state, session } = annexed();
    const id = Object.keys(state.occupation)[0]!;
    const early = workshopTotals(state).DEU!;
    for (const key of Object.keys(state.occupation)) state.occupation[key]!.complianceMilli = 995;
    session.advance(10 * day);
    expect(state.occupation[id]).toBeUndefined();
    expect(state.states[id]!.owner).toBe('DEU');
    expect(workshopTotals(state).DEU!).toBeGreaterThan(early);
    session.advance(day);
    expect(state.countries.DEU!.garrison).toBeUndefined();
  });
});

describe('collaboration governments', () => {
  /** Germany holds the richest half of France, with the people there complying. */
  const held = () => {
    const game = occupied();
    const { state } = game;
    const rich = statesOf(state, 'FRA').sort((a, b) => state.states[b]!.workshops + state.states[b]!.arsenals - state.states[a]!.workshops - state.states[a]!.arsenals || (a < b ? -1 : 1));
    const taken = rich.slice(0, Math.ceil(rich.length / 3)).filter((id) => land.state[state.countries.FRA!.capital] !== id);
    overrun(state, 'DEU', taken);
    game.session.advance(day);
    return { ...game, taken };
  };
  const collaborate = { type: 'occupation.collaborate', country: 'DEU', target: 'FRA' } as const;

  it('needs land held, compliance and Mandate', () => {
    const { state, session, taken } = held();
    state.countries.DEU!.mandateMilli = 200_000;
    expect(collaborationCase(state, land, peace, 'DEU', 'FRA').shareMilli).toBeGreaterThanOrEqual(occ.collaboration!.minShareMilli);
    const refused = session.issue(collaborate);
    expect(refused.ok).toBe(false);
    for (const id of taken) state.occupation[id]!.complianceMilli = 500;
    state.countries.DEU!.mandateMilli = 0;
    expect(session.issue(collaborate).ok).toBe(false);
    state.countries.DEU!.mandateMilli = 200_000;
    expect(session.issue({ ...collaborate, target: 'POL' }).ok).toBe(false);
    expect(session.issue(collaborate).ok).toBe(true);
    expect(state.countries.DEU!.mandateMilli).toBe(200_000 - occ.collaboration!.costMandateMilli);
    expect(state.diplomacy.collaboration).toEqual({ FRA: 'DEU' });
    expect(session.issue(collaborate).ok).toBe(false);
    expect(state.diplomacy.events.at(-1)).toMatchObject({ kind: 'collaboration', a: 'DEU', b: 'FRA' });
    expect(checkInvariants(state, rules, land)).toEqual([]);
  });

  it('calms the land, cuts the garrison, brings surrender nearer and makes a puppet cheap', () => {
    const { state, session, taken } = held();
    for (const id of taken) state.occupation[id]!.complianceMilli = 500;
    state.countries.DEU!.mandateMilli = 200_000;
    const id = taken[0]!;
    const before = {
      target: resistanceTarget(state, peace, id, state.occupation[id]!, 0, 1000).targetMilli,
      garrison: garrisonNeeds(state, peace, 'DEU').total,
      pressure: surrenderTable(state, land, peace).get('FRA')!.pressureMilli,
      puppet: demandCost(state, land, peace, 'FRA', 'DEU', { kind: 'puppet' }),
    };
    expect(session.issue(collaborate).ok).toBe(true);
    const c = occ.collaboration!;
    expect(resistanceTarget(state, peace, id, state.occupation[id]!, 0, 1000).targetMilli).toBe(before.target + c.targetMilli);
    expect(garrisonNeeds(state, peace, 'DEU').total).toBeLessThan(before.garrison);
    expect(surrenderTable(state, land, peace).get('FRA')!.pressureMilli).toBe(before.pressure + c.surrenderMilli);
    expect(demandCost(state, land, peace, 'FRA', 'DEU', { kind: 'puppet' })).toBe(Math.floor((before.puppet * c.puppetCostMilli) / 1000));
    // The peace turns it into the government: France becomes Germany's puppet, and the record is closed.
    overrun(state, 'DEU', statesOf(state, 'FRA'));
    session.aiCountries = ['DEU'];
    // Nobody gives up in the first week of a war.
    session.advance(10 * day);
    expect(state.countries.FRA!.overlord).toBe('DEU');
    expect(state.diplomacy.collaboration).toBeUndefined();
  });

  it('ends when the war does', () => {
    const { state, session, taken } = held();
    for (const id of taken) state.occupation[id]!.complianceMilli = 500;
    state.countries.DEU!.mandateMilli = 200_000;
    expect(session.issue(collaborate).ok).toBe(true);
    state.wars = [];
    state.conflicts = [];
    session.advance(day);
    expect(state.diplomacy.collaboration).toBeUndefined();
    expect(state.diplomacy.events.some((e) => e.kind === 'collaborationEnded')).toBe(true);
  });
});

describe('the computer rules what it holds', () => {
  it('takes the law its government prefers, a calmer one when resistance runs high, and the cheapest when short of men', () => {
    const { state, session } = occupied();
    session.advance(day);
    const want = occ.ai!.prefer[state.politics.DEU!.ideology]!;
    expect(planOccupationOrders(state, land, 'DEU')).toEqual(want === 'civil' ? [] : [{ type: 'occupation.setLaw', country: 'DEU', law: want }]);
    state.countries.DEU!.occupationLaw = 'harsh';
    state.occupation['FRA-003']!.resistanceMilli = occ.ai!.highResistanceMilli;
    const calmest = Object.keys(occ.laws!).sort((a, b) => occ.laws![a]!.targetMilli - occ.laws![b]!.targetMilli)[0]!;
    expect(planOccupationOrders(state, land, 'DEU')).toEqual([{ type: 'occupation.setLaw', country: 'DEU', law: calmest }]);
    state.countries.DEU!.manpower = 0;
    state.countries.DEU!.garrison = 1;
    const cheapest = Object.keys(occ.laws!).sort((a, b) => occ.laws![a]!.garrisonPerMillion - occ.laws![b]!.garrisonPerMillion)[0]!;
    expect(planOccupationOrders(state, land, 'DEU')).toEqual([{ type: 'occupation.setLaw', country: 'DEU', law: cheapest }]);
    // A country that holds no foreign land has nothing to decide.
    expect(planOccupationOrders(state, land, 'POL')).toEqual([]);
  });

  it('sets up a collaboration government when it can', () => {
    const { state, session } = occupied();
    const rich = statesOf(state, 'FRA').filter((id) => land.state[state.countries.FRA!.capital] !== id);
    overrun(state, 'DEU', rich);
    session.advance(day);
    for (const id of rich) state.occupation[id]!.complianceMilli = 600;
    state.countries.DEU!.mandateMilli = 200_000;
    expect(planOccupationOrders(state, land, 'DEU')).toContainEqual({ type: 'occupation.collaborate', country: 'DEU', target: 'FRA' });
  });
});

describe('the computer sends volunteers', () => {
  it('to the side in a civil war its government stands with, and calls them home when it goes to war itself', () => {
    const { state, session } = setup(['DEU', 'SUN', 'ESP', 'BEL']);
    startCivilWar(state, land, peace.civilWar!, 'ESP', 'fascist', 450);
    const ai = land.rules.wartime!.volunteers.ai!;
    expect(volunteerScore(state, ai, politics, STRATEGIES, 'DEU', 'ESP_R')).toBeGreaterThanOrEqual(ai.minScoreMilli);
    expect(volunteerScore(state, ai, politics, STRATEGIES, 'DEU', 'ESP')).toBeLessThan(ai.minScoreMilli);
    expect(volunteerScore(state, ai, politics, STRATEGIES, 'SUN', 'ESP')).toBeGreaterThanOrEqual(ai.minScoreMilli);
    const orders = planVolunteerOrders(state, land, politics, STRATEGIES, 'DEU');
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ type: 'volunteers.send', country: 'DEU', target: 'ESP_R' });
    // A small army keeps its formations at home.
    expect(planVolunteerOrders(state, land, politics, STRATEGIES, 'BEL')).toEqual([]);
    for (const order of orders) expect(session.issue(order).ok).toBe(true);
    expect(Object.values(state.units).filter((u) => u.volunteerOf === 'DEU' && u.owner === 'ESP_R').length).toBeGreaterThan(0);
    // Nothing more to send this month.
    expect(planVolunteerOrders(state, land, politics, STRATEGIES, 'DEU')).toEqual([]);
    openWar(state, 'DEU', 'POL');
    expect(planVolunteerOrders(state, land, politics, STRATEGIES, 'DEU')).toEqual([{ type: 'volunteers.recall', country: 'DEU', target: 'ESP_R' }]);
  });
});

describe('generals earn traits from the fighting they do', () => {
  it('hours on one kind of ground earn its trait, which counts only there', () => {
    const rule = ops.traits!.mountaineer!;
    const general: General = { name: '', skill: 1 };
    generalLearns(ops, general, 10, 0, [{ terrain: 'plains', unitType: 'infantry', attacking: 10, defending: 0 }]);
    expect(general.traitHours).toBeUndefined();
    generalLearns(ops, general, rule.hours - 1, 0, [{ terrain: 'mountain', unitType: 'infantry', attacking: rule.hours - 1, defending: 0 }]);
    expect(traitHoursOf(general, 'mountaineer', rule)).toBe(rule.hours - 1);
    expect(general.traits ?? []).not.toContain('mountaineer');
    generalLearns(ops, general, 0, 1, [{ terrain: 'hills', unitType: 'infantry', attacking: 0, defending: 1 }]);
    expect(general.traits).toContain('mountaineer');
    expect(general.traitHours?.mountaineer).toBeUndefined();
    const army = { ...newArmy('A1', 'DEU', 1, general), planningMilli: 0 };
    const plain = { ...newArmy('A2', 'DEU', 2, { name: '', skill: general.skill, traits: (general.traits ?? []).filter((t) => t !== 'mountaineer') }), planningMilli: 0 };
    const extra = (where?: { terrain: 'mountain' | 'plains'; unitType: string }) => armyBonusMilli(ops, army, true, where) - armyBonusMilli(ops, plain, true, where);
    expect(extra({ terrain: 'mountain', unitType: 'infantry' })).toBe(rule.attackMilli);
    expect(extra({ terrain: 'plains', unitType: 'infantry' })).toBe(0);
    expect(extra()).toBe(0);
  });

  it('attacks made with armour earn the armour trait, for armoured formations only', () => {
    const rule = ops.traits!.armour_leader!;
    const general: General = { name: '', skill: 1 };
    generalLearns(ops, general, 0, rule.hours, [{ terrain: 'plains', unitType: 'armour', attacking: 0, defending: rule.hours }]);
    expect(general.traits ?? []).not.toContain('armour_leader');
    generalLearns(ops, general, rule.hours, 0, [{ terrain: 'plains', unitType: 'armour', attacking: rule.hours, defending: 0 }]);
    expect(general.traits).toContain('armour_leader');
    const army = { ...newArmy('A1', 'DEU', 1, general), planningMilli: 0 };
    const bare = { ...newArmy('A2', 'DEU', 2, { ...general, traits: general.traits!.filter((t) => t !== 'armour_leader') }), planningMilli: 0 };
    expect(armyBonusMilli(ops, army, true, { terrain: 'plains', unitType: 'armour' }) - armyBonusMilli(ops, bare, true, { terrain: 'plains', unitType: 'armour' })).toBe(rule.attackMilli);
    expect(armyBonusMilli(ops, army, true, { terrain: 'plains', unitType: 'infantry' })).toBe(armyBonusMilli(ops, bare, true, { terrain: 'plains', unitType: 'infantry' }));
  });
});

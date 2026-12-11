import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  armyBonusMilli,
  buildLandData,
  canEnter,
  createInitialState,
  garrisonNeeds,
  resistanceTarget,
  loadGame,
  modifierOf,
  openWar,
  syncWars,
  saveGame,
  checkInvariants,
  dailyOperations,
  type AirRules,
  type DifficultyRules,
  type EconomyRules,
  type GameState,
  type LandRules,
  type NavyRules,
  type PeaceRules,
  type PoliticsRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const politics = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') } as PoliticsRules;
const rules = { ...(read('data/rules/economy.json') as EconomyRules), politics, difficulty: read('data/rules/difficulty.json') as DifficultyRules };
const peace = read('data/rules/peace.json') as PeaceRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules, { peace });
const cmd = land.rules.operations!.command!;
const day = 24;

const setup = (armies: string[]) => {
  const state = createInitialState({ seed: 7, countries: scenario.countries, states: scenario.states, units: scenario.units.filter((u: { owner: string }) => armies.includes(u.owner)), politics: scenario.politics });
  return { state, session: new GameSession(state, rules, land) };
};
const unitsOf = (state: GameState, c: string) => Object.keys(state.units).filter((id) => state.units[id]!.owner === c).sort();
const statesOf = (state: GameState, c: string) => Object.keys(state.states).filter((id) => state.states[id]!.owner === c).sort();
const capitalOf = (state: GameState, c: string) => state.countries[c]!.capital;

describe('the high command', () => {
  it('command power builds up daily and pays for a field marshal, a trait and an order', () => {
    const { state, session } = setup(['DEU']);
    session.advance(day * 10);
    expect(state.countries.DEU!.commandMilli).toBe(cmd.dailyMilli * 10);
    const units = unitsOf(state, 'DEU');
    expect(session.issue({ type: 'army.create', country: 'DEU', units: units.slice(0, 3) }).ok).toBe(true);
    const army = Object.keys(state.armies)[0]!;
    expect(session.issue({ type: 'army.promote', country: 'DEU', army }).ok).toBe(false);
    state.countries.DEU!.commandMilli = cmd.maxMilli;
    const before = armyBonusMilli(land.rules.operations!, state.armies[army], true);
    expect(session.issue({ type: 'army.promote', country: 'DEU', army }).ok).toBe(true);
    expect(session.issue({ type: 'army.promote', country: 'DEU', army }).ok).toBe(false);
    expect(session.issue({ type: 'army.trait', country: 'DEU', army, trait: 'attacker' }).ok).toBe(true);
    expect(session.issue({ type: 'army.order', country: 'DEU', army, order: 'all_out_attack' }).ok).toBe(true);
    expect(session.issue({ type: 'army.order', country: 'DEU', army, order: 'hold_fast' }).ok).toBe(false);
    expect(state.countries.DEU!.commandMilli).toBe(cmd.maxMilli - cmd.promoteCostMilli - cmd.traitCostMilli - cmd.orders.all_out_attack!.costMilli);
    expect(armyBonusMilli(land.rules.operations!, state.armies[army], true) - before).toBe(cmd.marshalAttackMilli + 50 + cmd.orders.all_out_attack!.attackMilli!);
    // A field marshal's army holds twice as many formations.
    const max = land.rules.operations!.maxUnitsPerArmy;
    if (units.length > max) expect(session.issue({ type: 'army.assign', country: 'DEU', army, units: units.slice(0, max + 1) }).ok).toBe(true);
    session.advance(day * (cmd.orders.all_out_attack!.days + 1));
    expect(state.armies[army]!.order).toBeUndefined();
    expect(loadGame(saveGame(state)).armies[army]!.general.fieldMarshal).toBe(true);
    expect(checkInvariants(state, rules, land)).toEqual([]);
  });
  it('staff planning makes an army that stands ready build its planning twice as fast', () => {
    const { state, session } = setup(['DEU']);
    const units = unitsOf(state, 'DEU');
    expect(session.issue({ type: 'army.create', country: 'DEU', units: units.slice(0, 2) }).ok).toBe(true);
    expect(session.issue({ type: 'army.create', country: 'DEU', units: units.slice(2, 4) }).ok).toBe(true);
    const [a, b] = Object.keys(state.armies).sort() as [string, string];
    for (const id of [a, b]) { state.armies[id]!.plan = 'front'; state.armies[id]!.planningMilli = 0; state.armies[id]!.general.skill = 1; }
    for (const u of units.slice(0, 4)) state.units[u]!.path = [];
    state.countries.DEU!.commandMilli = cmd.maxMilli;
    expect(session.issue({ type: 'army.order', country: 'DEU', army: a, order: 'staff_planning' }).ok).toBe(true);
    dailyOperations(state, land);
    const ops = land.rules.operations!;
    expect(state.armies[b]!.planningMilli).toBe(ops.planningDailyMilli);
    expect(state.armies[a]!.planningMilli).toBe(ops.planningDailyMilli * 2);
  });
});

describe('volunteers', () => {
  it('a country at peace sends formations to one at war, and they come home when its wars end', () => {
    const { state, session } = setup(['SUN', 'ESP', 'FRA']);
    const mine = unitsOf(state, 'SUN');
    expect(session.issue({ type: 'volunteers.send', country: 'SUN', target: 'ESP', units: mine.slice(0, 2) }).ok).toBe(false);
    state.wars.push('ESP|FRA');
    const limit = Math.min(land.rules.wartime!.volunteers.maxFormations, Math.floor(mine.length / land.rules.wartime!.volunteers.ownPerVolunteer));
    expect(limit).toBeGreaterThan(1);
    expect(session.issue({ type: 'volunteers.send', country: 'SUN', target: 'ESP', units: mine.slice(0, limit + 1) }).ok).toBe(false);
    expect(session.issue({ type: 'volunteers.send', country: 'SUN', target: 'ESP', units: mine.slice(0, limit) })).toEqual({ ok: true });
    const sent = state.units[mine[0]!]!;
    expect(sent.owner).toBe('ESP');
    expect(sent.volunteerOf).toBe('SUN');
    expect(sent.province).toBe(capitalOf(state, 'ESP'));
    expect(session.issue({ type: 'volunteers.send', country: 'SUN', target: 'ESP', units: [mine[limit]!] }).ok).toBe(false);
    state.wars = [];
    session.advance(day * 8);
    expect(state.units[mine[0]!]!.owner).toBe('SUN');
    expect(state.units[mine[0]!]!.volunteerOf).toBeUndefined();
    expect(state.units[mine[0]!]!.province).toBe(capitalOf(state, 'SUN'));
  });
});

describe('military access', () => {
  it('is given by like-minded governments and allies, refused by others, and can be taken away', () => {
    const { state, session } = setup(['DEU', 'ITA']);
    const austrian = land.provincesOfState[statesOf(state, 'AUT')[0]!]![0]!;
    expect(canEnter(state, land, 'DEU', austrian)).toBe(false);
    expect(state.politics.DEU!.ideology).toBe(state.politics.ITA!.ideology);
    const italian = capitalOf(state, 'ITA');
    expect(session.issue({ type: 'access.ask', country: 'DEU', target: 'FRA' }).ok).toBe(false);
    expect(session.issue({ type: 'access.ask', country: 'DEU', target: 'ITA' }).ok).toBe(true);
    expect(canEnter(state, land, 'DEU', italian)).toBe(true);
    expect(canEnter(state, land, 'ITA', capitalOf(state, 'DEU'))).toBe(false);
    expect(session.issue({ type: 'access.grant', country: 'ITA', target: 'DEU', on: false }).ok).toBe(true);
    expect(canEnter(state, land, 'DEU', italian)).toBe(false);
    // A formation left where it may no longer stand is sent home.
    const unit = state.units[unitsOf(state, 'DEU')[0]!]!;
    unit.province = italian;
    session.advance(day * 8);
    expect(unit.province).toBe(capitalOf(state, 'DEU'));
    // Members of one faction cross each other's ground freely.
    expect(session.issue({ type: 'access.grant', country: 'FRA', target: 'DEU', on: true }).ok).toBe(true);
    expect(canEnter(state, land, 'DEU', capitalOf(state, 'FRA'))).toBe(true);
  });
});

describe('governments in exile', () => {
  it('part of a fallen army escapes to the faction leader and returns when the country is freed', () => {
    const { state, session } = setup(['DEU', 'POL', 'GBR']);
    const id = String(++state.diplomacy.nextFactionId);
    state.diplomacy.factions[id] = { id, name: 'Allies', leader: 'GBR', members: ['GBR', 'POL'] };
    openWar(state, 'DEU', 'POL');
    openWar(state, 'DEU', 'GBR');
    syncWars(state);
    // Nobody gives up in the first week of a war.
    session.advance(day * (peace.surrender.minWarDays ?? 0));
    const polish = unitsOf(state, 'POL').length;
    for (const s of statesOf(state, 'POL')) for (const p of land.provincesOfState[s]!) state.control[p] = 'DEU';
    session.advance(day);
    expect(state.conferences.some((c) => c.loser === 'POL')).toBe(true);
    const exiles = Object.values(state.units).filter((u) => u.exileOf === 'POL');
    expect(exiles.length).toBe(Math.floor((polish * land.rules.wartime!.exileShareMilli) / 1000));
    expect(exiles.every((u) => u.owner === 'GBR' && u.province === capitalOf(state, 'GBR'))).toBe(true);
    expect(state.diplomacy.exiles).toEqual({ POL: 'GBR' });
    expect(unitsOf(state, 'POL')).toHaveLength(0);
    // Poland is freed: its soldiers go home.
    state.conferences = [];
    for (const p of Object.keys(state.control)) delete state.control[Number(p)];
    session.advance(day * 8);
    expect(unitsOf(state, 'POL').length).toBe(exiles.length);
    expect(state.diplomacy.exiles).toBeUndefined();
  });
});

describe('occupation laws and garrisons', () => {
  it('garrisons come out of manpower, and a harsher law takes more out of the land for more men', () => {
    const { state, session } = setup([]);
    state.wars.push('DEU|POL');
    const target = statesOf(state, 'POL')[0]!;
    for (const p of land.provincesOfState[target]!) state.control[p] = 'DEU';
    state.countries.DEU!.manpower = 1_000_000;
    session.advance(day);
    const civil = garrisonNeeds(state, peace, 'DEU').total;
    expect(civil).toBeGreaterThan(0);
    expect(Math.abs(state.countries.DEU!.garrison! - civil)).toBeLessThan(20);
    expect(state.countries.DEU!.manpower).toBe(1_000_000 - state.countries.DEU!.garrison!);
    const yieldCivil = state.occupation[target]!.yieldMilli;
    expect(session.issue({ type: 'occupation.setLaw', country: 'DEU', law: 'nonsense' }).ok).toBe(false);
    expect(session.issue({ type: 'occupation.setLaw', country: 'DEU', law: 'harsh' }).ok).toBe(true);
    session.advance(day);
    expect(garrisonNeeds(state, peace, 'DEU').total).toBeGreaterThan(civil * 2);
    expect(state.occupation[target]!.yieldMilli).toBeGreaterThan(yieldCivil);
    // With no men to post, resistance heads for a higher level.
    const guarded = resistanceTarget(state, peace, target, state.occupation[target]!, 0, 1000).targetMilli;
    expect(resistanceTarget(state, peace, target, state.occupation[target]!, 0, 0).targetMilli).toBe(Math.min(1000, guarded + peace.occupation.target.unguardedMilli));
    // The land is given back: the men return to the pool.
    for (const p of land.provincesOfState[target]!) delete state.control[p];
    state.countries.DEU!.garrison = 500;
    session.advance(day);
    expect(state.countries.DEU!.garrison).toBeUndefined();
    expect(state.countries.DEU!.manpower).toBeGreaterThanOrEqual(500);
  });
});

describe('difficulty', () => {
  it('is a head start or a handicap for one country, chosen before the clock moves', () => {
    const { state, session } = setup([]);
    expect(session.issue({ type: 'game.setDifficulty', country: 'DEU', level: 'easy' }).ok).toBe(true);
    expect(modifierOf(state, 'DEU', 'attackMilli')).toBe(rules.difficulty.levels.easy!.attackMilli);
    expect(modifierOf(state, 'FRA', 'attackMilli')).toBe(0);
    expect(session.issue({ type: 'game.setDifficulty', country: 'DEU', level: 'hard' }).ok).toBe(true);
    expect(modifierOf(state, 'DEU', 'productionOutputMilli')).toBeLessThan(0);
    expect(session.issue({ type: 'game.setDifficulty', country: 'DEU', level: 'normal' }).ok).toBe(true);
    expect(state.handicaps).toBeUndefined();
    session.advance(1);
    expect(session.issue({ type: 'game.setDifficulty', country: 'DEU', level: 'easy' }).ok).toBe(false);
  });
});

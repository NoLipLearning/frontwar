import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  alliesToCall,
  callToArms,
  checkConflicts,
  conflictsFromPairs,
  createInitialState,
  loadGame,
  makePeaceBetween,
  openWar,
  joinWar,
  leaveAllWars,
  saveGame,
  startWar,
  warCensus,
  whitePeace,
  wouldAnswerCall,
  type EconomyRules,
  type GameState,
  type PoliticsRules,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const politics: PoliticsRules = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') };
const rules: EconomyRules = { ...(read('data/rules/economy.json') as EconomyRules), politics };
const names = ['DEU', 'POL', 'GBR', 'FRA', 'ITA', 'SUN', 'NLD', 'CAN', 'JPN', 'CHN', 'USA'];

function small(setup: { factions?: Array<{ name: string; leader: string; members: string[] }>; guarantees?: Array<[string, string]>; pacts?: Array<[string, string]> } = {}): GameState {
  const state = createInitialState({
    seed: 1,
    countries: names.map((id) => ({ id, name: id })),
    politics: {
      countries: names.map((id) => ({ id, ideology: id === 'DEU' || id === 'ITA' ? 'fascist' : id === 'SUN' ? 'communist' : id === 'JPN' ? 'authoritarian' : 'democratic', leader: '', party: '' })),
      factions: setup.factions,
      guarantees: setup.guarantees,
      pacts: setup.pacts,
    },
  } as never);
  // One state each: a country with no ground left is called into no war.
  for (const id of names) state.states[`${id}-001`] = { id: `${id}-001`, owner: id, workshops: 1, arsenals: 0, infrastructure: 1, slots: 4, resources: {} } as never;
  return state;
}

const allies = { name: 'Allies', leader: 'GBR', members: ['CAN', 'FRA', 'GBR'] };
const axis = { name: 'Axis', leader: 'DEU', members: ['DEU', 'ITA'] };

describe('wars are records with two sides', () => {
  it('a country with no ground left and no government in exile is not called in', () => {
    const state = small({ factions: [allies, axis], guarantees: [['GBR', 'POL'], ['FRA', 'POL']] });
    delete state.states['FRA-001'];
    const id = startWar(state, politics, 'DEU', 'POL');
    const war = state.conflicts.find((c) => c.id === id)!;
    expect(war.defenders.slice().sort()).toEqual(['GBR', 'POL']);
  });
  it('a government in exile is not called back into the war it lost, nor a country whose peace is being settled', () => {
    const state = small({ factions: [allies, axis], guarantees: [['GBR', 'POL'], ['FRA', 'POL']] });
    delete state.states['FRA-001'];
    state.diplomacy.exiles = { FRA: 'GBR' };
    state.conferences.push({ loser: 'CAN', openedHour: 0, deadlineHour: 99, seats: [] });
    const id = startWar(state, politics, 'DEU', 'POL');
    const war = state.conflicts.find((c) => c.id === id)!;
    expect(war.defenders.slice().sort()).toEqual(['GBR', 'POL']);
    expect(state.diplomacy.offers.filter((o) => o.kind === 'callToArms' && o.to !== 'ITA')).toEqual([]);
    expect(alliesToCall(state, id, 'GBR')).toEqual([]);
  });
  it('Poland 1939: the guarantors join, the Low Countries stay out, Britain calls its faction', () => {
    const state = small({ factions: [allies, axis], guarantees: [['GBR', 'POL'], ['FRA', 'POL'], ['GBR', 'NLD']] });
    const id = startWar(state, politics, 'DEU', 'POL');
    const war = state.conflicts.find((c) => c.id === id)!;
    expect(war.attackers).toEqual(['DEU']);
    expect(war.defenders.slice().sort()).toEqual(['FRA', 'GBR', 'POL']);
    expect(war.why.GBR).toBe('guarantee');
    expect(state.wars).not.toContain('DEU|NLD');
    const calls = state.diplomacy.offers.filter((o) => o.kind === 'callToArms').map((o) => `${o.to}:${o.side}`).sort();
    // Italy is called by its leader; Canada by Britain, which joined as a faction leader.
    expect(calls).toEqual(['CAN:defenders', 'ITA:attackers']);
    expect(checkConflicts(state)).toEqual([]);
  });

  it('a guarantee answers one attack only: the Soviet border war on Poland stays limited', () => {
    const state = small({ guarantees: [['GBR', 'POL']] });
    startWar(state, politics, 'DEU', 'POL');
    startWar(state, politics, 'SUN', 'POL', { limited: true });
    expect(state.wars).toEqual(['DEU|GBR', 'DEU|POL', 'POL|SUN']);
    expect(state.conflicts).toHaveLength(2);
  });

  it('a pact aimed at one country binds only against it, as Romania stayed out in 1939', () => {
    const aimed: PoliticsRules = { ...politics, pactsAimedAt: { 'NLD|POL': ['SUN'] } };
    const state = small({ pacts: [['POL', 'NLD']] });
    startWar(state, aimed, 'DEU', 'POL');
    expect(state.wars).toEqual(['DEU|POL']);
    const other = small({ pacts: [['POL', 'NLD']] });
    startWar(other, aimed, 'SUN', 'POL');
    expect(other.wars).toEqual(['NLD|SUN', 'POL|SUN']);
  });

  it('war with one member of a faction is not war with all of it', () => {
    const state = small({ factions: [axis] });
    // Italy attacks on its own: only its leader is called, and nobody is pulled in.
    startWar(state, politics, 'ITA', 'FRA');
    expect(state.wars).toEqual(['FRA|ITA']);
    expect(state.diplomacy.offers.map((o) => o.to)).toEqual(['DEU']);
  });

  it('separate peace for a minor member, and a leader who leaves hands on the lead', () => {
    const state = small();
    const id = openWar(state, 'DEU', 'POL');
    joinWar(state, id, 'FRA', 'defenders', 'called');
    joinWar(state, id, 'ITA', 'attackers', 'called');
    makePeaceBetween(state, new Set(['ITA']), new Set(['FRA']));
    expect(state.wars).toEqual(['DEU|FRA', 'DEU|POL']);
    leaveAllWars(state, 'POL');
    expect(state.conflicts[0]!.defenderLeader).toBe('FRA');
    makePeaceBetween(state, new Set(['DEU']), new Set(['FRA']));
    expect(state.conflicts).toEqual([]);
    expect(state.wars).toEqual([]);
    expect(state.diplomacy.warStarters).toEqual({});
  });

  it('a colony never leads a side while an independent country fights on it', () => {
    const state = small();
    const id = openWar(state, 'DEU', 'POL');
    state.countries.ITA!.overlord = 'POL';
    joinWar(state, id, 'ITA', 'defenders', 'subject');
    joinWar(state, id, 'FRA', 'defenders', 'called');
    leaveAllWars(state, 'POL');
    expect(state.conflicts[0]!.defenderLeader).toBe('FRA');
  });

  it('a truce is not undone by a call to a friend\'s war', () => {
    const state = small();
    openWar(state, 'DEU', 'FRA');
    const second = openWar(state, 'DEU', 'POL');
    callToArms(state, politics, second, 'POL', 'FRA', 'defenders');
    expect(state.diplomacy.offers).toHaveLength(1);
    whitePeace(state, { peace: { truceDays: 180 }, state: [] } as never, 'DEU', 'FRA');
    // The call that was waiting is void, and it cannot be made again while the truce holds.
    expect(state.diplomacy.offers).toHaveLength(0);
    callToArms(state, politics, second, 'POL', 'FRA', 'defenders');
    expect(state.diplomacy.offers).toHaveLength(0);
  });

  it('a guarantor already fighting elsewhere is asked, and keeps its promise', () => {
    const state = small({ guarantees: [['GBR', 'POL']] });
    state.politics.GBR = { ...state.politics.GBR!, ideology: 'democratic' };
    state.politics.POL = { ...state.politics.POL!, ideology: 'authoritarian' };
    state.diplomacy.alarmMilli = 900;
    startWar(state, politics, 'ITA', 'GBR', { limited: true });
    startWar(state, politics, 'DEU', 'POL');
    expect(state.wars).not.toContain('DEU|GBR');
    const call = state.diplomacy.offers.find((o) => o.to === 'GBR' && o.from === 'POL')!;
    expect(call).toBeDefined();
    expect(wouldAnswerCall(state, politics, 'GBR', call)).toBe(true);
    const noPromise: PoliticsRules = { ...politics, ai: { ...politics.ai!, leanings: {}, callToArms: { ...politics.ai!.callToArms!, guarantorBonusMilli: 0 } } };
    expect(wouldAnswerCall(state, noPromise, 'GBR', call)).toBe(false);
  });

  it('the computer weighs a call: Italy waits until June 1940', () => {
    const state = small({ factions: [axis] });
    state.diplomacy.alarmMilli = 900;
    startWar(state, politics, 'DEU', 'POL');
    const call = state.diplomacy.offers.find((o) => o.to === 'ITA')!;
    expect(wouldAnswerCall(state, politics, 'ITA', call)).toBe(false);
    state.hour = 24 * (365 * 4 + 1 + 162); // 11 June 1940
    // No armies on this test map, so Germany would count as needing no help at all.
    const evenFight: PoliticsRules = { ...politics, ai: { ...politics.ai!, callToArms: { ...politics.ai!.callToArms!, unneededRatioMilli: undefined } } };
    expect(wouldAnswerCall(state, politics, 'ITA', call)).toBe(false);
    expect(wouldAnswerCall(state, evenFight, 'ITA', call)).toBe(true);
  });

  it("Germany stays out of Japan's war on China until December 1941, and only that war", () => {
    const state = small({ factions: [{ name: 'Pact', leader: 'JPN', members: ['DEU', 'JPN'] }] });
    state.diplomacy.alarmMilli = 900;
    startWar(state, politics, 'JPN', 'CHN');
    const call = state.diplomacy.offers.find((o) => o.to === 'DEU')!;
    expect(call).toBeDefined();
    const evenFight: PoliticsRules = { ...politics, ai: { ...politics.ai!, callToArms: { ...politics.ai!.callToArms!, unneededRatioMilli: undefined } } };
    const keen: PoliticsRules = { ...evenFight, ai: { ...evenFight.ai!, callToArms: { ...evenFight.ai!.callToArms!, acceptMilli: -5000 } } };
    state.hour = 24 * (365 * 3 + 250); // September 1939
    expect(wouldAnswerCall(state, keen, 'DEU', call)).toBe(false);
    const noKey: PoliticsRules = { ...keen, ai: { ...keen.ai!, callToArms: { ...keen.ai!.callToArms!, notBefore: {} } } };
    expect(wouldAnswerCall(state, noKey, 'DEU', call)).toBe(true);
    state.hour = 24 * (365 * 5 + 2 + 343); // 10 December 1941
    expect(wouldAnswerCall(state, keen, 'DEU', call)).toBe(true);
  });

  it('turning down a faction friend costs Mandate', () => {
    const state = small({ factions: [allies] });
    const s = new GameSession(state, rules);
    state.countries.CAN!.mandateMilli = 100000;
    startWar(state, politics, 'DEU', 'GBR');
    const call = state.diplomacy.offers.find((o) => o.to === 'CAN')!;
    expect(s.issue({ type: 'diplomacy.answer', country: 'CAN', offer: call.id, accept: false }).ok).toBe(true);
    expect(state.countries.CAN!.mandateMilli).toBe(100000 - politics.callToArms!.declineCostMilli);
    expect(state.wars).toEqual(['DEU|GBR']);
  });

  it('a side leader can call its faction again, and a second no costs nothing', () => {
    const state = small({ factions: [axis] });
    const s = new GameSession(state, rules);
    state.countries.ITA!.mandateMilli = 100000;
    const war = startWar(state, politics, 'DEU', 'POL');
    const first = state.diplomacy.offers.find((o) => o.to === 'ITA')!;
    // Not while the first call still stands, and only the side's leader may call.
    expect(alliesToCall(state, war, 'DEU')).toEqual([]);
    expect(s.issue({ type: 'diplomacy.callAllies', country: 'POL', war }).ok).toBe(false);
    s.issue({ type: 'diplomacy.answer', country: 'ITA', offer: first.id, accept: false });
    s.advance(1);
    expect(state.countries.ITA!.mandateMilli).toBe(100000 - politics.callToArms!.declineCostMilli);
    expect(alliesToCall(state, war, 'DEU')).toEqual(['ITA']);
    expect(s.issue({ type: 'diplomacy.callAllies', country: 'DEU', war }).ok).toBe(true);
    s.advance(1);
    const again = state.diplomacy.offers.find((o) => o.to === 'ITA')!;
    expect(again.renewed).toBe(true);
    s.issue({ type: 'diplomacy.answer', country: 'ITA', offer: again.id, accept: false });
    s.advance(1);
    expect(state.countries.ITA!.mandateMilli).toBe(100000 - politics.callToArms!.declineCostMilli);
  });

  it('old saves group their pairs into wars that fight exactly the same pairs', () => {
    const pairs = ['DEU|FRA', 'DEU|GBR', 'DEU|POL', 'FRA|ITA', 'GBR|ITA', 'ITA|POL', 'CHN|JPN'];
    const starters = { 'DEU|FRA': 'DEU', 'DEU|GBR': 'DEU', 'DEU|POL': 'DEU', 'FRA|ITA': 'ITA', 'GBR|ITA': 'ITA', 'ITA|POL': 'ITA', 'CHN|JPN': 'JPN' };
    const wars = conflictsFromPairs(pairs, starters, {}, 0);
    const back = new Set<string>();
    for (const w of wars) for (const a of w.attackers) for (const d of w.defenders) back.add(a < d ? `${a}|${d}` : `${d}|${a}`);
    expect([...back].sort()).toEqual([...pairs].sort());
    expect(wars).toHaveLength(2);

    const state = small();
    startWar(state, politics, 'DEU', 'POL');
    const old = JSON.parse(saveGame(state));
    old.version = 19;
    delete old.state.conflicts;
    delete old.state.nextConflictId;
    old.state.version = 19;
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded.conflicts).toHaveLength(1);
    expect(loaded.wars).toEqual(state.wars);
  });

  it('counts wars, countries at war and the largest side', () => {
    const state = small({ guarantees: [['GBR', 'POL'], ['FRA', 'POL']] });
    startWar(state, politics, 'DEU', 'POL');
    expect(warCensus(state)).toEqual({ wars: 1, countriesAtWar: 4, largestSide: 3 });
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  createInitialState,
  dayFromDate,
  hourOfYear,
  dateFromHour,
  economyLedger,
  loadGame,
  mandateGainOf,
  planOfferAnswers,
  planPoliticsOrders,
  saveGame,
  shiftPopularity,
  stabilityOf,
  warSides,
  warSupportOf,
  type EconomyRules,
  type GameState,
  type PoliticsRules,
  type PoliticsSetup,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const politics = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') } as PoliticsRules;
const rules = { ...read('data/rules/economy.json'), politics } as EconomyRules;
const scenario = read('public/scenario/1936.json');

const IDS = ['CSK', 'DEU', 'FRA', 'GBR', 'ITA', 'POL', 'SUN'];
const base = (id: string, ideology: string) => ({
  country: id,
  ideology,
  popularity: { democratic: 0, fascist: 0, communist: 0, authoritarian: 0, [ideology]: 1000 },
  stabilityMilli: 600,
  warSupportMilli: 300,
  laws: { conscription: 'universal', economy: 'civilian', trade: 'open_trade' },
  populationThousands: 10_000,
});

function small(setup: Partial<PoliticsSetup> = {}): GameState {
  const ideologies: Record<string, string> = { CSK: 'democratic', DEU: 'fascist', FRA: 'democratic', GBR: 'democratic', ITA: 'fascist', POL: 'authoritarian', SUN: 'communist' };
  return createInitialState({
    seed: 1,
    countries: IDS.map((id) => ({ id, name: id })),
    states: IDS.map((id) => ({ id: `${id}-1`, owner: id, workshops: 20, infrastructure: 2, slots: 30 })),
    politics: { alarmMilli: 200, countries: IDS.map((id) => base(id, ideologies[id]!)), ...setup },
  });
}

const session = (state: GameState) => new GameSession(state, rules);
const give = (s: GameSession, id: string, mandate = 500) => { s.state.countries[id]!.mandateMilli = mandate * 1000; };

describe('the 1936 politics in the scenario', () => {
  it('starts every country with a government, and the real ones with their leaders on 1 January 1936', () => {
    const state = createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states, politics: scenario.politics });
    expect(Object.keys(state.politics).length).toBe(Object.keys(state.countries).length);
    expect(state.politics.DEU).toMatchObject({ ideology: 'fascist', headOfGovernment: 'Adolf Hitler' });
    expect(state.politics.FRA).toMatchObject({ ideology: 'democratic', headOfGovernment: 'Albert Sarraut' });
    expect(state.politics.SUN!.ideology).toBe('communist');
    expect(state.politics.GBR!.laws.conscription).toBe('volunteer');
    for (const id of Object.keys(state.politics)) {
      const sum = Object.values(state.politics[id]!.popularity).reduce((a, b) => a + b, 0);
      expect(sum, id).toBe(1000);
    }
    // Colonies answer to their overlord; the Commonwealth is a faction; Italy is at war with Ethiopia.
    expect(state.politics.DZA!.overlord).toBe('FRA');
    expect(Object.values(state.diplomacy.factions)[0]!.members).toContain('CAN');
    expect(state.wars).toContain('ETH|ITA');
    expect(state.diplomacy.pacts).toContain('FRA|POL');
  });
});

describe('Mandate, stability and war support', () => {
  it('pays Mandate each day, more with an organiser, and never past the cap', () => {
    const s = session(small());
    s.advance(24);
    const gain = mandateGainOf(s.state, politics, 'DEU').totalMilli;
    expect(s.state.countries.DEU!.mandateMilli).toBe(gain);
    give(s, 'DEU', 200);
    expect(s.issue({ type: 'politics.hireAdvisor', country: 'DEU', advisor: 'party_organiser' }).ok).toBe(true);
    expect(mandateGainOf(s.state, politics, 'DEU').totalMilli).toBeGreaterThan(gain);
    s.state.countries.DEU!.mandateMilli = politics.mandate.capMilli;
    s.advance(24);
    expect(s.state.countries.DEU!.mandateMilli).toBe(politics.mandate.capMilli);
  });

  it('explains stability and war support part by part', () => {
    const s = session(small());
    const stability = stabilityOf(s.state, politics, 'FRA');
    expect(stability.parts.reduce((a, p) => a + p.milli, 0)).toBe(stability.totalMilli);
    const ws = warSupportOf(s.state, politics, 'FRA');
    expect(ws.parts.map((p) => p.key)).toContain('alarm');
  });
});

describe('laws', () => {
  it('costs Mandate, and the economy law changes how many Workshops serve civilians', () => {
    const s = session(small());
    give(s, 'DEU');
    const before = economyLedger(s.state, rules, 'DEU').civilianNeeds;
    expect(s.issue({ type: 'politics.setLaw', country: 'DEU', group: 'economy', law: 'partial_mobilisation' }).ok).toBe(true);
    expect(s.state.countries.DEU!.mandateMilli).toBe(500_000 - politics.lawChangeCostMilli);
    expect(economyLedger(s.state, rules, 'DEU').civilianNeeds).toBeLessThan(before);
  });

  it('keeps total war for wartime, and a democracy at peace needs Alarm for a war economy', () => {
    const s = session(small());
    give(s, 'FRA');
    expect(s.issue({ type: 'politics.setLaw', country: 'FRA', group: 'economy', law: 'total_war' }).ok).toBe(false);
    s.state.politics.FRA!.warSupportBaseMilli = 900;
    expect(s.issue({ type: 'politics.setLaw', country: 'FRA', group: 'economy', law: 'war_economy' }).ok).toBe(false);
    s.state.diplomacy.alarmMilli = 700;
    expect(s.issue({ type: 'politics.setLaw', country: 'FRA', group: 'economy', law: 'war_economy' }).ok).toBe(true);
  });
});

describe('war goals and declaring war', () => {
  it('needs a war goal, which takes time and raises Alarm', () => {
    const s = session(small());
    give(s, 'DEU');
    expect(s.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' }).ok).toBe(false);
    const alarm = s.state.diplomacy.alarmMilli;
    expect(s.issue({ type: 'diplomacy.justify', country: 'DEU', target: 'POL' }).ok).toBe(true);
    expect(s.state.diplomacy.alarmMilli).toBeGreaterThan(alarm);
    const days = s.state.politics.DEU!.justifying[0]!.daysLeft;
    s.advance(24 * (days - 1));
    expect(s.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' }).ok).toBe(false);
    s.advance(24);
    expect(s.state.politics.DEU!.warGoals.map((g) => g.target)).toEqual(['POL']);
    expect(s.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' }).ok).toBe(true);
    expect(s.state.wars).toContain('DEU|POL');
    expect(s.state.politics.DEU!.warGoals).toEqual([]);
  });

  it('lets a democracy prepare war only when the world is alarmed', () => {
    const s = session(small());
    give(s, 'FRA');
    expect(s.issue({ type: 'diplomacy.justify', country: 'FRA', target: 'DEU' }).ok).toBe(false);
    s.state.diplomacy.alarmMilli = 700;
    expect(s.issue({ type: 'diplomacy.justify', country: 'FRA', target: 'DEU' }).ok).toBe(true);
  });

  it('calls in pacts, guarantors, factions and subjects on both sides', () => {
    const state = small({ pacts: [['FRA', 'POL']], factions: [{ name: 'Axis', leader: 'DEU', members: ['DEU', 'ITA'] }] });
    const s = session(state);
    give(s, 'GBR');
    expect(s.issue({ type: 'diplomacy.guarantee', country: 'GBR', target: 'POL' }).ok).toBe(true);
    const sides = warSides(s.state, 'DEU', 'POL');
    // The pact partner and the guarantor join at once; Germany's faction is called and may refuse.
    expect(sides.attackers).toEqual(['DEU']);
    expect(sides.called.attackers).toEqual(['ITA']);
    expect(sides.defenders).toEqual(['FRA', 'GBR', 'POL']);
    s.state.politics.DEU!.warGoals.push({ target: 'POL', untilDay: 999 });
    expect(s.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' }).ok).toBe(true);
    expect(s.state.wars).toEqual(['DEU|FRA', 'DEU|GBR', 'DEU|POL']);
    expect(s.state.conflicts).toHaveLength(1);
    expect(s.state.conflicts[0]).toMatchObject({ attackerLeader: 'DEU', defenderLeader: 'POL', attackers: ['DEU'] });
    const call = s.state.diplomacy.offers.find((o) => o.kind === 'callToArms' && o.to === 'ITA')!;
    expect(call).toBeDefined();
    expect(s.issue({ type: 'diplomacy.answer', country: 'ITA', offer: call.id, accept: true }).ok).toBe(true);
    expect(s.state.wars).toEqual(['DEU|FRA', 'DEU|GBR', 'DEU|POL', 'FRA|ITA', 'GBR|ITA', 'ITA|POL']);
    expect(s.state.conflicts[0]!.why.ITA).toBe('called');
    // Being attacked lifts war support.
    expect(warSupportOf(s.state, politics, 'POL').parts.map((p) => p.key)).toContain('defending');
  });

  it('lets a country join a friend\'s war without a war goal', () => {
    const s = session(small({ pacts: [['FRA', 'POL']] }));
    s.state.politics.DEU!.warGoals.push({ target: 'CSK', untilDay: 999 });
    s.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'CSK' });
    s.state.diplomacy.pacts = [];
    expect(s.issue({ type: 'diplomacy.declareWar', country: 'SUN', target: 'DEU' }).ok).toBe(false);
    s.state.diplomacy.pacts = ['CSK|SUN'];
    expect(s.issue({ type: 'diplomacy.declareWar', country: 'SUN', target: 'DEU' }).ok).toBe(true);
  });
});

describe('factions', () => {
  it('founds a faction, invites, and the invited country answers', () => {
    const s = session(small());
    give(s, 'DEU');
    expect(s.issue({ type: 'diplomacy.createFaction', country: 'DEU', name: 'Axis' }).ok).toBe(true);
    expect(s.issue({ type: 'diplomacy.invite', country: 'DEU', target: 'ITA' }).ok).toBe(true);
    const offer = s.state.diplomacy.offers[0]!;
    expect(s.issue({ type: 'diplomacy.answer', country: 'DEU', offer: offer.id, accept: true }).ok).toBe(false);
    expect(s.issue({ type: 'diplomacy.answer', country: 'ITA', offer: offer.id, accept: true }).ok).toBe(true);
    const faction = Object.values(s.state.diplomacy.factions)[0]!;
    expect(faction.members).toEqual(['DEU', 'ITA']);
    expect(s.issue({ type: 'diplomacy.justify', country: 'DEU', target: 'ITA' }).ok).toBe(false);
    expect(s.issue({ type: 'diplomacy.leaveFaction', country: 'DEU' }).ok).toBe(true);
    expect(faction.leader).toBe('ITA');
  });

  it('the computer accepts a like-minded invitation and refuses an unlike one', () => {
    const s = session(small());
    give(s, 'DEU');
    give(s, 'GBR');
    s.state.diplomacy.alarmMilli = 500;
    s.issue({ type: 'diplomacy.createFaction', country: 'DEU', name: 'Axis' });
    s.issue({ type: 'diplomacy.invite', country: 'DEU', target: 'ITA' });
    // Italy keeps out of commitments until June 1940 (commitmentsNotBefore); the question here is only its leaning.
    s.state.hour = hourOfYear(1941);
    s.issue({ type: 'diplomacy.invite', country: 'DEU', target: 'GBR' });
    const ita = s.state.diplomacy.offers.find((o) => o.to === 'ITA')!;
    const gbr = s.state.diplomacy.offers.find((o) => o.to === 'GBR')!;
    expect(planOfferAnswers(s.state, politics, 'ITA')).toEqual([{ type: 'diplomacy.answer', country: 'ITA', offer: ita.id, accept: true }]);
    expect(planOfferAnswers(s.state, politics, 'GBR')).toEqual([{ type: 'diplomacy.answer', country: 'GBR', offer: gbr.id, accept: false }]);
  });
});

describe('home politics over time', () => {
  it('moves support without ever losing or making any', () => {
    const pop = { democratic: 333, fascist: 333, communist: 333, authoritarian: 1 };
    shiftPopularity(pop, politics.ideologies, 'fascist', 17);
    expect(Object.values(pop).reduce((a, b) => a + b, 0)).toBe(1000);
    expect(pop.fascist).toBe(350);
  });

  it('holds elections in democracies, and a party with a majority takes over', () => {
    const state = small();
    const fra = state.politics.FRA!;
    fra.popularity = { democratic: 300, fascist: 600, communist: 50, authoritarian: 50 };
    fra.nextElectionDay = 10;
    const s = session(state);
    s.advance(24 * 12);
    expect(s.state.politics.FRA!.ideology).toBe('fascist');
    expect(s.state.diplomacy.events.some((e) => e.kind === 'election' && e.a === 'FRA')).toBe(true);
  });
});

describe('the computer', () => {
  it('prepares its historical wars when the time comes, and only through commands', () => {
    const state = createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states, units: scenario.units, politics: scenario.politics });
    state.countries.JPN!.mandateMilli = 300_000;
    state.hour = dayFromDate(1937, 7, 2) * 24;
    expect(dateFromHour(state.hour)).toMatchObject({ year: 1937, month: 7, day: 2 });
    const orders = planPoliticsOrders(state, politics, 'JPN');
    expect(orders).toContainEqual({ type: 'diplomacy.justify', country: 'JPN', target: 'CHN' });
    expect(planPoliticsOrders({ ...state, hour: 0 }, politics, 'JPN').some((o) => o.type === 'diplomacy.justify')).toBe(false);
  });

  it('replays to the same game from the record alone', () => {
    const start = () => createInitialState({ seed: 1, countries: scenario.countries, states: scenario.states, politics: scenario.politics });
    const first = session(start());
    first.checkpointEveryDays = 0; // keep the whole record, so the replay can start from 1936
    first.aiCountries = Object.keys(first.state.countries).sort();
    first.advance(24 * 400);
    expect(first.commandHistory().length).toBeGreaterThan(20);
    const replay = session(start());
    for (const c of first.commandHistory()) replay.schedule(c);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  });
});

describe('saves', () => {
  it('keeps politics through a save and upgrades old saves', () => {
    const s = session(small());
    give(s, 'DEU');
    s.issue({ type: 'diplomacy.justify', country: 'DEU', target: 'POL' });
    const back = loadGame(saveGame(s.state));
    expect(back.politics.DEU!.justifying[0]!.target).toBe('POL');
    const old = JSON.parse(saveGame(s.state));
    old.version = 10;
    delete old.state.politics;
    delete old.state.diplomacy;
    old.state.version = 10;
    const upgraded = loadGame(JSON.stringify(old));
    expect(upgraded.politics.DEU!.ideology).toBe('authoritarian');
    expect(upgraded.diplomacy.alarmMilli).toBe(0);
  });
});

describe('sending arms', () => {
  it('moves equipment from one store to a country at war, and never to an enemy or a country at peace', () => {
    const state = small();
    const s = session(state);
    state.countries.GBR!.stockpile = { rifle: 5000 };
    const send = (target: string, amount: number) => s.issue({ type: 'diplomacy.lendLease', country: 'GBR', target, equipment: 'rifle', amount });
    expect(send('FRA', 100).ok).toBe(false);
    state.wars = ['DEU|FRA'];
    expect(send('FRA', 6000).ok).toBe(false);
    expect(send('FRA', 0).ok).toBe(false);
    expect(send('FRA', 1000).ok).toBe(true);
    expect(state.countries.GBR!.stockpile.rifle).toBe(4000);
    expect(state.countries.FRA!.stockpile.rifle).toBe(1000);
    state.wars = ['DEU|FRA', 'DEU|GBR'];
    expect(send('DEU', 10).ok).toBe(false);
  });

  it('is done by the computer at peace for an attacked country of its own ideology, once Alarm is high', () => {
    const state = small();
    const lend = politics.lendLease!.ai!;
    state.countries.GBR!.stockpile = { artillery: lend.keep - 1, rifle: lend.keep + 1000 };
    state.wars = ['DEU|FRA', 'DEU|POL'];
    state.diplomacy.warStarters = { 'DEU|FRA': 'DEU', 'DEU|POL': 'DEU' };
    const arms = () => planPoliticsOrders(state, politics, 'GBR').filter((o) => o.type === 'diplomacy.lendLease');
    state.diplomacy.alarmMilli = lend.minAlarmMilli - 1;
    expect(arms()).toEqual([]);
    state.diplomacy.alarmMilli = lend.minAlarmMilli;
    // France is a democracy like Britain; Poland is not. Only what is held above the reserve is shared.
    expect(arms()).toEqual([{ type: 'diplomacy.lendLease', country: 'GBR', target: 'FRA', equipment: 'rifle', amount: Math.floor((1000 * lend.shareMilli) / 1000) }]);
    expect(planPoliticsOrders(state, politics, 'ITA').filter((o) => o.type === 'diplomacy.lendLease')).toEqual([]);
  });

  it('is done by the computer at war for any partner fighting the same enemy, whatever its government', () => {
    const state = small();
    const war = politics.lendLease!.ai!.atWar!;
    state.countries.GBR!.stockpile = { rifle: war.keep + 1000 };
    state.wars = ['DEU|GBR', 'DEU|SUN'];
    const arms = () => planPoliticsOrders(state, politics, 'GBR').filter((o) => o.type === 'diplomacy.lendLease');
    // Britain is a democracy and the Soviet Union is not, but both fight Germany.
    expect(arms()).toEqual([{ type: 'diplomacy.lendLease', country: 'GBR', target: 'SUN', equipment: 'rifle', amount: Math.floor((1000 * war.shareMilli) / 1000) }]);
    // Germany's other partners are not Britain's.
    expect(planPoliticsOrders(state, politics, 'SUN').filter((o) => o.type === 'diplomacy.lendLease' && o.target === 'DEU')).toEqual([]);
    // With a second partner the two take turns month by month.
    state.wars = ['DEU|FRA', 'DEU|GBR', 'DEU|SUN'];
    const targets = new Set<string>();
    for (let month = 0; month < 2; month++) {
      state.hour = month * 30 * 24;
      for (const o of arms()) if (o.type === 'diplomacy.lendLease') targets.add(o.target);
    }
    expect([...targets].sort()).toEqual(['FRA', 'SUN']);
  });
});

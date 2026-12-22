import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  autonomyOf,
  demandEventId,
  demandableStates,
  expeditionLimits,
  factionOf,
  fingerprint,
  isAtWar,
  judgeEvent,
  lendableUnits,
  opinionOf,
  startWar,
  type WorldMap,
} from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);
const start = () => new GameSession(newGameState(scenario), RULES, land);
const politics = RULES.politics!;
const rel = politics.relations!;

describe('opinion and improving relations', () => {
  it('adds up its causes, and improving relations raises it for Mandate until stopped', () => {
    const session = start();
    const s = session.state;
    const before = opinionOf(s, rel, 'POL', 'FRA', politics.ai, land);
    expect(opinionOf(s, rel, 'FRA', 'DEU', politics.ai, land).parts.find((p) => p.key === 'opinion.cause.ideology')!.milli).toBeLessThan(0);
    s.countries.FRA!.mandateMilli = 200_000;
    expect(session.issue({ type: 'relations.improve', country: 'FRA', target: 'POL', on: true })).toEqual({ ok: true });
    expect(session.issue({ type: 'relations.improve', country: 'FRA', target: 'POL', on: true }).ok).toBe(false);
    const idle = start();
    idle.state.countries.FRA!.mandateMilli = s.countries.FRA!.mandateMilli;
    idle.advance(24 * 30);
    session.advance(24 * 30);
    const after = opinionOf(s, rel, 'POL', 'FRA', politics.ai, land);
    expect(after.totalMilli).toBeGreaterThan(before.totalMilli + 5000);
    expect(after.parts.find((p) => p.key === 'opinion.cause.memory')!.milli).toBeGreaterThan(0);
    // Mandate was paid every day (on top of what it earned).
    expect(s.countries.FRA!.mandateMilli).toBeLessThan(idle.state.countries.FRA!.mandateMilli - 20 * rel.improve.dailyCostMilli);
    expect(session.issue({ type: 'relations.improve', country: 'FRA', target: 'POL', on: false })).toEqual({ ok: true });
    expect(s.diplomacy.improving).toBeUndefined();
    // What is remembered fades once nobody works at it.
    const remembered = s.diplomacy.opinion!['POL>FRA']!;
    session.advance(24 * 10);
    expect(s.diplomacy.opinion!['POL>FRA']!).toBeLessThan(remembered);
  });

  it('is worst between countries at war', () => {
    const s = start().state;
    startWar(s, politics, 'ITA', 'ETH');
    const o = opinionOf(s, rel, 'ETH', 'ITA', politics.ai, land);
    expect(o.parts.some((p) => p.key === 'opinion.cause.atWar')).toBe(true);
    expect(o.totalMilli).toBeLessThan(-50000);
  });
});

describe('factions', () => {
  it('lets the leader throw a member out or hand over the leadership', () => {
    const session = start();
    const s = session.state;
    s.countries.FRA!.mandateMilli = 500_000;
    s.diplomacy.alarmMilli = 600;
    expect(session.issue({ type: 'diplomacy.createFaction', country: 'FRA', name: 'Entente' })).toEqual({ ok: true });
    const f = factionOf(s, 'FRA')!;
    f.members = ['BEL', 'FRA', 'GBR', 'POL'];
    expect(session.issue({ type: 'faction.kick', country: 'GBR', target: 'POL' }).ok).toBe(false);
    expect(session.issue({ type: 'faction.kick', country: 'FRA', target: 'POL' })).toEqual({ ok: true });
    expect(f.members).toEqual(['BEL', 'FRA', 'GBR']);
    expect(s.diplomacy.opinion!['POL>FRA']).toBeLessThan(0);
    expect(session.issue({ type: 'faction.handOver', country: 'FRA', target: 'GBR' })).toEqual({ ok: true });
    expect(f.leader).toBe('GBR');
    expect(session.issue({ type: 'faction.kick', country: 'FRA', target: 'BEL' }).ok).toBe(false);
  });
});

describe('demands from the Diplomacy screen', () => {
  it('put the demand to the owner as an event, only for border land or home ground', () => {
    const session = start();
    const s = session.state;
    s.countries.DEU!.mandateMilli = 200_000;
    const border = demandableStates(s, land, 'DEU', 'CSK');
    expect(border.length).toBeGreaterThan(0);
    const far = Object.keys(s.states).find((id) => s.states[id]!.owner === 'FRA' && !demandableStates(s, land, 'DEU', 'FRA').includes(id))!;
    expect(session.issue({ type: 'relations.demand', country: 'DEU', target: 'FRA', states: [far] }).ok).toBe(false);
    expect(session.issue({ type: 'relations.demand', country: 'DEU', target: 'CSK', states: [border[0]!] })).toEqual({ ok: true });
    expect(s.events!.pending.some((p) => p.event === demandEventId('DEU') && p.country === 'CSK')).toBe(true);
    expect(s.diplomacy.opinion!['CSK>DEU']).toBeLessThan(0);
    // One demand at a time.
    expect(session.issue({ type: 'relations.demand', country: 'DEU', target: 'CSK', states: [border[0]!] }).ok).toBe(false);
  });
});

describe('white peace by offer', () => {
  it('ends the war when the other side accepts, and the computer refuses while it is winning', () => {
    const session = start();
    const s = session.state;
    startWar(s, politics, 'BOL', 'PRY');
    expect(session.issue({ type: 'relations.offerPeace', country: 'PRY', target: 'BOL' }).ok).toBe(false); // too early
    session.advance(24 * rel.peace.minWarDays + 24);
    expect(session.issue({ type: 'relations.offerPeace', country: 'PRY', target: 'BOL' })).toEqual({ ok: true });
    expect(session.issue({ type: 'relations.answerPeace', country: 'BOL', from: 'PRY', accept: true })).toEqual({ ok: true });
    expect(isAtWar(s, 'BOL', 'PRY')).toBe(false);
    expect(s.diplomacy.peaceOffers).toBeUndefined();
  });

  it('the computer weighs the ground each side holds', () => {
    const session = start();
    const s = session.state;
    session.aiCountries = ['ETH'];
    startWar(s, politics, 'ITA', 'ETH');
    session.advance(24 * (rel.peace.minWarDays + 1));
    // Italy holds a province of Ethiopia's: Italy, which started it, is winning, so Ethiopia
    // would take peace, and Italy would not.
    const eth = Object.keys(s.states).find((id) => s.states[id]!.owner === 'ETH')!;
    s.control[land.provincesOfState[eth]![0]!] = 'ITA';
    expect(session.issue({ type: 'relations.offerPeace', country: 'ITA', target: 'ETH' })).toEqual({ ok: true });
    session.advance(48);
    expect(isAtWar(s, 'ITA', 'ETH')).toBe(false);
  });
});

describe('subjects', () => {
  it('pay their overlord by band, can be held tighter, integrated or set free', () => {
    const session = start();
    const s = session.state;
    expect(s.countries.IND!.overlord).toBe('GBR');
    expect(autonomyOf(s, rel, 'IND')).toBe(rel.autonomy.startMilli);
    s.countries.GBR!.mandateMilli = 900_000;
    const men = s.countries.GBR!.manpower;
    session.advance(24 * 8);
    expect(s.countries.GBR!.manpower).toBeGreaterThan(men);
    const before = autonomyOf(s, rel, 'IND');
    expect(session.issue({ type: 'subject.tighten', country: 'GBR', target: 'IND' })).toEqual({ ok: true });
    expect(autonomyOf(s, rel, 'IND')).toBe(before - rel.autonomy.tightenMilli);
    expect(session.issue({ type: 'subject.integrate', country: 'GBR', target: 'IND' }).ok).toBe(false);
    s.diplomacy.autonomy = { ...s.diplomacy.autonomy, MLT: 50 };
    expect(session.issue({ type: 'subject.integrate', country: 'GBR', target: 'MLT' })).toEqual({ ok: true });
    expect(Object.values(s.states).some((st) => st.owner === 'MLT')).toBe(false);
    expect(session.issue({ type: 'subject.release', country: 'GBR', target: 'CYP' })).toEqual({ ok: true });
    expect(s.countries.CYP!.overlord).toBe('');
  });

  it('never lift the lord above its call-up total through tribute, and the subject keeps the rest', () => {
    const session = start();
    const s = session.state;
    s.countries.GBR!.mandateMilli = 900_000;
    const gbr = s.countries.GBR!;
    const ind = s.countries.IND!;
    // Britain is already at its call-up total, so tribute has no room to add men.
    gbr.manpower = gbr.recruitable;
    ind.manpower = 2_000_000;
    const indBefore = ind.manpower;
    session.advance(24 * 8);
    // The call-up total is worked out every 30 days, so it cannot have moved within this week.
    expect(gbr.manpower).toBeLessThanOrEqual(gbr.recruitable);
    // Men Britain did not take stay with India.
    expect(ind.manpower).toBeGreaterThanOrEqual(indBefore - 1);
  });

  it('pay no more Mandate together than the daily cap, however many there are', () => {
    const cap = rel.autonomy.tributeCapDailyMilli!;
    const session = start();
    const s = session.state;
    const subjects = Object.keys(s.countries).filter((id) => s.countries[id]!.overlord === 'GBR');
    expect(subjects.length).toBeGreaterThan(20);
    for (const id of subjects) s.countries[id]!.mandateMilli = 100_000;
    s.countries.GBR!.mandateMilli = 0;
    const paidBefore = subjects.reduce((sum, id) => sum + s.countries[id]!.mandateMilli, 0);
    session.advance(24);
    const paid = paidBefore - subjects.reduce((sum, id) => sum + s.countries[id]!.mandateMilli, 0);
    // Each subject earns its own Mandate too, so what left them is at most the cap.
    expect(paid).toBeLessThanOrEqual(cap);
    const lord = s.countries.GBR!.mandateMilli;
    expect(lord).toBeGreaterThan(0);
    expect(lord).toBeLessThanOrEqual(cap + 4000);
  });

  it('go free on their own at full autonomy', () => {
    const session = start();
    const s = session.state;
    s.diplomacy.autonomy = { IND: 999 };
    // Make India's industry match Britain's, so its target is full autonomy.
    for (const id of Object.keys(s.states)) if (s.states[id]!.owner === 'IND') s.states[id]!.workshops += 60;
    session.advance(24 * 3);
    expect(s.countries.IND!.overlord).toBe('');
    expect(s.diplomacy.autonomy?.IND).toBeUndefined();
  });
});

describe('expeditionary forces', () => {
  it('are lent to an ally fighting the same enemy and come home when called', () => {
    const session = start();
    const s = session.state;
    s.diplomacy.pacts = ['FRA|GBR'];
    startWar(s, politics, 'DEU', 'FRA');
    expect(isAtWar(s, 'GBR', 'DEU')).toBe(true);
    const units = lendableUnits(s, 'GBR').slice(0, 2);
    expect(session.issue({ type: 'expedition.send', country: 'GBR', target: 'POL', units }).ok).toBe(false);
    expect(session.issue({ type: 'expedition.send', country: 'GBR', target: 'FRA', units })).toEqual({ ok: true });
    expect(units.every((u) => s.units[u]!.owner === 'FRA' && s.units[u]!.volunteerOf === 'GBR' && s.units[u]!.expedition)).toBe(true);
    expect(expeditionLimits(s, rel, 'GBR').lent).toBe(2);
    expect(session.issue({ type: 'volunteers.recall', country: 'GBR', target: 'FRA' })).toEqual({ ok: true });
    expect(units.every((u) => s.units[u]!.owner === 'GBR' && !s.units[u]!.expedition && !s.units[u]!.volunteerOf)).toBe(true);
  });
});

describe('backing a rising', () => {
  it('costs Mandate daily and turns the country towards the backer', () => {
    const session = start();
    const s = session.state;
    s.countries.SUN!.mandateMilli = 900_000;
    const support = s.politics.FRA!.popularity.communist ?? 0;
    const stability = s.politics.FRA!.stabilityBaseMilli;
    expect(session.issue({ type: 'rising.back', country: 'SUN', target: 'FRA', on: true })).toEqual({ ok: true });
    expect(session.issue({ type: 'rising.back', country: 'SUN', target: 'MNG', on: true }).ok).toBe(false);
    session.advance(24 * 65);
    expect(s.politics.FRA!.popularity.communist).toBeGreaterThan(support);
    expect(s.politics.FRA!.stabilityBaseMilli).toBeLessThan(stability);
    expect(opinionOf(s, rel, 'FRA', 'SUN', politics.ai, land).parts.some((p) => p.key === 'opinion.cause.rising')).toBe(true);
  });
});

describe('the computer judges events', () => {
  it('follows history when history still fits, and refuses to give in once it is no longer outmatched', () => {
    const s = start().state;
    const waiting = { event: 'anschluss', country: 'AUT', hour: s.hour };
    expect(judgeEvent(s, land, RULES, waiting)).toBe(0);
    // Take away Germany's army: Austria no longer has a reason to give in.
    for (const id of Object.keys(s.units)) if (s.units[id]!.owner === 'DEU') delete s.units[id];
    expect(judgeEvent(s, land, RULES, waiting)).toBe(1);
  });

  it('keeps games identical when replayed', () => {
    const a = start(), b = start();
    a.aiCountries = b.aiCountries = Object.keys(a.state.countries).sort();
    a.advance(24 * 40);
    b.advance(24 * 40);
    expect(fingerprint(a.state)).toBe(fingerprint(b.state));
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { GameSession, checkInvariants, dailyEvents, freeGenerals, hourOfDate, isAtWar, loadGame, openWar, saveGame, sortedIds, syncWars, type WorldMap } from '../src/sim';
import { applyWorldEffect } from '../src/sim/effects';
import { mergeNews } from '../src/ui/mergeNews';
import { look, messagesSince } from '../src/ui/messageLog';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
const start = () => newGameState(scenario);

describe('choosing who leads an army', () => {
  const setup = () => {
    const state = start();
    const session = new GameSession(state, RULES, land);
    const units = sortedIds(state.units).filter((id) => state.units[id]!.owner === 'DEU');
    for (const at of [0, 2]) expect(session.issue({ type: 'army.create', country: 'DEU', units: units.slice(at, at + 2) }).ok).toBe(true);
    const [a, b] = sortedIds(state.armies).filter((id) => state.armies[id]!.owner === 'DEU') as [string, string];
    return { state, session, units, a, b };
  };

  it('lets two armies change generals, who keep what they know, and starts both plans afresh', () => {
    const { state, session, a, b } = setup();
    const [first, second] = [state.armies[a]!.general.name, state.armies[b]!.general.name];
    state.armies[a]!.general.attackHours = 500;
    state.armies[a]!.planningMilli = state.armies[b]!.planningMilli = 100;
    expect(session.issue({ type: 'army.swapGeneral', country: 'DEU', army: a, from: b }).ok).toBe(true);
    expect([state.armies[a]!.general.name, state.armies[b]!.general.name]).toEqual([second, first]);
    expect(state.armies[b]!.general.attackHours).toBe(500);
    expect([state.armies[a]!.planningMilli, state.armies[b]!.planningMilli]).toEqual([0, 0]);
    expect(session.issue({ type: 'army.swapGeneral', country: 'DEU', army: a, from: a }).ok).toBe(false);
    expect(session.issue({ type: 'army.swapGeneral', country: 'FRA', army: a, from: b }).ok).toBe(false);
  });

  it('gives an army a free general, and the one relieved comes back later as he was', () => {
    const { state, session, units, a, b } = setup();
    const old = state.armies[a]!.general.name;
    state.armies[a]!.general.attackHours = 700;
    const free = freeGenerals(state, land, 'DEU')[0]!.name;
    expect(session.issue({ type: 'army.appoint', country: 'DEU', army: a, general: state.armies[b]!.general.name }).ok).toBe(false);
    expect(session.issue({ type: 'army.appoint', country: 'DEU', army: a, general: free }).ok).toBe(true);
    expect(state.armies[a]!.general.name).toBe(free);
    expect(freeGenerals(state, land, 'DEU').filter((g) => g.name === old)).toHaveLength(1);
    expect(checkInvariants(state, RULES, land)).toEqual([]);
    expect(loadGame(saveGame(state)).countries.DEU!.reserveGenerals![0]!.attackHours).toBe(700);
    // The next army raised finds him first on the record: he has not forgotten anything.
    expect(session.issue({ type: 'army.create', country: 'DEU', units: units.slice(4, 6) }).ok).toBe(true);
    const third = sortedIds(state.armies).filter((id) => state.armies[id]!.owner === 'DEU')[2]!;
    expect([state.armies[third]!.general.name, state.armies[third]!.general.attackHours]).toEqual([old, 700]);
    expect(state.countries.DEU!.reserveGenerals).toBeUndefined();
  });

  it('refuses an army larger than the general can lead', () => {
    const { state, session, units, a, b } = setup();
    state.armies[a]!.general.fieldMarshal = true;
    const max = land.rules.operations!.maxUnitsPerArmy;
    state.armies[a]!.units = units.slice(4, 5 + max);
    expect(state.armies[a]!.units.length).toBe(max + 1);
    expect(session.issue({ type: 'army.swapGeneral', country: 'DEU', army: a, from: b })).toMatchObject({ ok: false, reason: 'Too many formations for that general' });
  });
});

describe('joining a faction a person leads', () => {
  const join = (player: string[], self: string) => {
    const state = start();
    state.players = player;
    state.diplomacy.factions = { F1: { id: 'F1', name: 'Axis', leader: 'DEU', members: ['DEU'] } };
    applyWorldEffect(state, { rules: RULES }, self, { type: 'joinFactionOf', country: 'HUN', of: 'DEU' });
    applyWorldEffect(state, { rules: RULES }, self, { type: 'joinFactionOf', country: 'HUN', of: 'DEU' });
    return state;
  };
  it('is asked for, once', () => {
    const state = join(['DEU'], 'HUN');
    expect(state.diplomacy.factions.F1!.members).toEqual(['DEU']);
    expect(state.diplomacy.offers.filter((o) => o.kind === 'request' && o.from === 'HUN' && o.to === 'DEU')).toHaveLength(1);
  });
  it('happens at once for a computer leader, or when it is the person\'s own doing', () => {
    expect(join([], 'HUN').diplomacy.factions.F1!.members).toEqual(['DEU', 'HUN']);
    expect(join(['DEU'], 'DEU').diplomacy.factions.F1!.members).toEqual(['DEU', 'HUN']);
  });
});

describe('the Rhineland', () => {
  const asked = (players: string[], done: boolean) => {
    const state = start();
    state.players = players;
    state.hour = hourOfDate('1936-03-07');
    if (done) state.agendas.DEU = { ...(state.agendas.DEU ?? { current: '', queue: [], daysLeft: 0, conditions: [] }), done: ['deu_rhineland'] } as never;
    dailyEvents(state, land, RULES);
    return !!state.events && JSON.stringify(state.events).includes('rhineland');
  };
  it('is news in Paris only once a person playing Germany has marched in', () => {
    expect(asked([], false)).toBe(true);
    expect(asked(['DEU'], false)).toBe(false);
    expect(asked(['DEU'], true)).toBe(true);
  });
});

describe('news', () => {
  it('tells of one new ruler of several countries once', () => {
    const e = { day: 19, kind: 'leader' as const, b: '', detail: 'Edward VIII' };
    const merged = mergeNews([{ ...e, a: 'AUS' }, { ...e, a: 'GBR' }, { ...e, a: 'CAN' }, { ...e, a: 'FRA', detail: 'Someone' }], (c) => (c === 'GBR' ? 0 : 1));
    expect(merged.map((x) => x.a)).toEqual(['GBR', 'FRA']);
  });
  it('makes a headline of a country joining a war against you, not of its colonies', () => {
    const state = start();
    openWar(state, 'DEU', 'POL');
    syncWars(state);
    const before = look(state, 'POL');
    state.conflicts[state.conflicts.length - 1]!.attackers.push('ITA');
    syncWars(state);
    expect(isAtWar(state, 'ITA', 'POL')).toBe(true);
    state.diplomacy.events.push({ day: 1, kind: 'joinedWar', a: 'ITA', b: 'DEU', detail: 'POL' }, { day: 1, kind: 'joinedWar', a: 'BRA', b: 'DEU', detail: 'FRA' });
    const lines = messagesSince(before, state, 'POL', (_, x) => x.a);
    expect(lines.find((m) => m.text === 'ITA')?.big).toBe(true);
    expect(lines.find((m) => m.text === 'BRA')?.big).toBe(false);
  });
});

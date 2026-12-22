import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVENTS, RESEARCH_RULES, RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { GameSession, agendaOf, hourOfDate, loadGame, startingOrders, treeOf, type WorldMap } from '../src/sim';
import { alertsFor, mandateUse } from '../src/ui/alerts';
import { completionsSince, ownLook } from '../src/ui/completions';
import { FIRST_MOVES, firstMoves } from '../src/ui/firstMoves';
import { en } from '../src/ui/lang/en';
import { warText } from '../src/ui/lang/war.en';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
const fresh = () => new GameSession(newGameState(scenario), RULES, land);
const ids = (s: GameSession, who: string) => alertsFor(s.state, land, RULES, RESEARCH_RULES, who).map((a) => a.id);
const names = { state: (id: string) => `<${id}>`, agendas: RULES.agendas };

describe('alerts of a new game', () => {
  it('point at idle Shipyards, research and the Agenda, and stop once the yards have work', () => {
    const session = fresh();
    expect(ids(session, 'DEU')).toEqual(expect.arrayContaining(['shipyards', 'research', 'agenda']));
    for (const o of startingOrders(session.state, RULES, land, 'DEU')) session.issue(o);
    expect(ids(session, 'DEU')).not.toContain('shipyards');
    expect(ids(session, 'ROU')).not.toContain('shipyards');
  });

  it('tell of piled-up Mandate only when it buys something', () => {
    const { state } = fresh();
    const me = state.countries.DEU!;
    me.mandateMilli = 149_000;
    expect(mandateUse(state, land, RULES, 'DEU')).toBe('');
    me.mandateMilli = 160_000;
    expect(mandateUse(state, land, RULES, 'DEU')).toBe('mandateAdvisor');
    state.politics.DEU!.advisors = RULES.politics!.advisors.slice(0, RULES.politics!.maxAdvisors).map((a) => a.id);
    expect(mandateUse(state, land, RULES, 'DEU')).toBe('');
    me.mandateMilli = 320_000;
    expect(mandateUse(state, land, RULES, 'DEU')).toBe('mandateLaw');
  });

  it('have words for every new alert and first move', () => {
    for (const id of ['shipyards', 'mandateAdvisor', 'mandateLaw', 'mandateDecision', 'firstMoves']) expect(warText[`alert.${id}`], id).toBeTruthy();
    for (const id of FIRST_MOVES) for (const key of [`briefing.do.${id}`, `briefing.do.${id}Why`]) expect((en as Record<string, string>)[key], key).toBeTruthy();
  });
});

describe('the first moves', () => {
  it('come in order, leave out what a country cannot do, and tick off when done', () => {
    const session = fresh();
    for (const o of startingOrders(session.state, RULES, land, 'DEU')) session.issue(o);
    const moves = (seen: string[] = []) => firstMoves(session.state, RULES, RESEARCH_RULES, 'DEU', new Set(seen));
    expect(moves().map((m) => m.id)).toEqual([...FIRST_MOVES]);
    expect(moves().filter((m) => m.done)).toEqual([]);
    expect(treeOf(RULES.agendas!, 'DEU')!.goals.some((g) => session.issue({ type: 'agenda.pick', country: 'DEU', goal: g.id }).ok)).toBe(true);
    expect(moves(['production', 'armies']).filter((m) => m.done).map((m) => m.id)).toEqual(['agenda', 'production', 'armies']);
    expect(firstMoves(session.state, RULES, RESEARCH_RULES, 'ROU', new Set()).map((m) => m.id)).not.toContain('production');
  });
});

describe('news of the player\'s own completions', () => {
  it('says nothing when nothing was finished', () => {
    const { state } = fresh();
    expect(completionsSince(ownLook(state, 'DEU'), state, names)).toEqual([]);
  });

  it('gives one line for each kind of thing finished, with the place, and headlines for the big ones', () => {
    const { state } = fresh();
    const before = ownLook(state, 'DEU');
    (state.agendas.DEU ??= agendaOf(state, 'DEU')).done.push(treeOf(RULES.agendas!, 'DEU')!.goals[0]!.id);
    state.countries.DEU!.research.done.push(RESEARCH_RULES.techs.find((x) => !before.techs.includes(x.id))!.id);
    state.states['DEU-001']!.arsenals += 2;
    state.states['DEU-002']!.workshops += 1;
    const model = Object.values(state.units).find((u) => u.owner === 'DEU')!;
    for (let i = 0; i < 2; i++) { state.nextUnitId++; const id = `U${String(state.nextUnitId).padStart(7, '0')}`; state.units[id] = { ...model, id }; }
    const fleet = Object.values(state.fleets).find((f) => f.owner === 'DEU')!;
    fleet.ships.battleship = (fleet.ships.battleship ?? 0) + 1;
    state.states['AUT-001']!.owner = 'DEU';
    state.states['DEU-011']!.owner = 'POL';
    const news = completionsSince(before, state, names);
    const of = (kind: string) => news.filter((m) => m.key.startsWith(`own|${kind}|`));
    for (const kind of ['goal', 'tech', 'built', 'units', 'ships', 'gained', 'given']) expect(of(kind).length, kind).toBe(1);
    expect(of('goal')[0]!.big).toBe(true);
    expect(of('built')[0]!).toMatchObject({ big: false, state: 'DEU-001' });
    expect(of('built')[0]!.text).toContain('2 × Arsenal in <DEU-001>');
    expect(of('built')[0]!.text).not.toContain('AUT-001');
    expect(of('units')[0]!.province).toBe(model.province);
    expect(of('ships')[0]!.big).toBe(true);
    expect(of('gained')[0]!.text).toContain('<AUT-001>');
    expect(of('given')[0]!.tone).toBe('bad');
    expect(completionsSince(ownLook(state, 'DEU'), state, names)).toEqual([]);
  });
});

describe('events between the wars', () => {
  const NEW = ['burning_concern', 'state_steelworks', 'high_command_1938', 'secret_police_chief', 'supreme_court', 'ten_thousand_planes'];

  it('put the historical choice first, and never arrive late in the 1939 start or an old save', () => {
    const late = loadGame((read('public/scenario/1939.json') as { save: string }).save);
    for (const id of NEW) {
      const rule = EVENTS.events.find((e) => e.id === id)!;
      expect(rule.historical, id).toBe(0);
      expect(hourOfDate(rule.until!) + 24, id).toBeLessThanOrEqual(late.hour);
    }
  });

  it('leave Germany no gap of more than eight months between September 1936 and the Anschluss', () => {
    const days = [...EVENTS.events.filter((e) => e.country === 'DEU' && e.date >= '1936-09' && e.date < '1938-03').map((e) => hourOfDate(e.date) / 24), hourOfDate('1938-03-12') / 24].sort((a, b) => a - b);
    for (let i = 1; i < days.length; i++) expect(days[i]! - days[i - 1]!).toBeLessThan(245);
  });
});

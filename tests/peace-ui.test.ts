import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, buildLandData, createInitialState, demandBudget, demandCost, setupPolitics, startWar, type EconomyRules, type GameState, type PeaceRules, type WorldMap } from '../src/sim';
import { blocNames, blocsOf } from '../src/ui/blocs';
import { relations } from '../src/ui/DiplomacyPanel';
import { look, messagesSince } from '../src/ui/messageLog';
import { lookAtPeace, overlordName, peaceNews, treatyLine } from '../src/ui/peaceNews';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const peace = read('data/rules/peace.json') as PeaceRules;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(read('public/map/world.json') as WorldMap, read('data/rules/land.json'), read('data/rules/terrain.json'), read('data/rules/navy.json'), read('data/rules/air.json'), { peace });
const rules = read('data/rules/economy.json') as EconomyRules;
const day = 24;

const statesOf = (state: GameState, c: string) => Object.keys(state.states).filter((id) => state.states[id]!.owner === c).sort();

/** Denmark beaten by Germany alone, with the conference sitting. */
function beaten() {
  const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units.filter((u: { owner: string }) => u.owner === 'DNK') });
  setupPolitics(state, scenario.politics);
  const session = new GameSession(state, rules, land);
  startWar(state, undefined, 'DEU', 'DNK');
  session.advance(7 * day);
  for (const id of statesOf(state, 'DNK')) for (const p of land.provincesOfState[id]!) state.control[p] = 'DEU';
  const before = { player: lookAtPeace(state, 'DNK'), log: look(state) };
  session.advance(day);
  return { state, session, before };
}

describe('the end of a war on the screen', () => {
  it('tells the loser it gave up, then what it lost and who rules it', () => {
    const { state, session, before } = beaten();
    const news = peaceNews(before.player, state, 'DNK');
    expect(news).toMatchObject({ kind: 'beaten', winners: ['DEU'] });
    expect(news!.kind === 'beaten' && news!.formations).toBeGreaterThan(0);
    const mid = { player: lookAtPeace(state, 'DNK'), winner: lookAtPeace(state, 'DEU'), colony: lookAtPeace(state, 'GRL'), log: look(state) };
    // Told once.
    expect(peaceNews(mid.player, state, 'DNK')).toBeUndefined();
    session.issue({ type: 'peace.submit', country: 'DEU', loser: 'DNK', demands: [{ kind: 'puppet' }] });
    session.advance(day);
    expect(peaceNews(mid.player, state, 'DNK')).toMatchObject({ kind: 'settled', role: 'loser' });
    expect(peaceNews(mid.winner, state, 'DEU')).toMatchObject({ kind: 'settled', role: 'winner' });
    expect(peaceNews(mid.colony, state, 'GRL')).toMatchObject({ kind: 'settled', role: 'subject' });
    // The panels read the live record, not the one from the start of the game.
    expect(overlordName(state, 'DNK')).toBe('Germany');
    expect(relations(state, 'DNK', 'DEU')).toContain('rel.overlord');
    expect(relations(state, 'DEU', 'DNK')).toContain('rel.subject');
    // And the message log says how the conference ended.
    const line = messagesSince(mid.log, state, 'DEU', () => '').find((m) => m.key.startsWith('t'));
    expect(line).toMatchObject({ big: true, mine: true, text: treatyLine(state, state.peaceLog.at(-1)!) });
    expect(line!.text).toBe('The peace on Denmark is settled: it becomes a puppet of Germany.');
  });

  it('says nothing after another game is loaded', () => {
    const { state, before } = beaten();
    expect(peaceNews({ ...before.player, hour: state.hour + 1 }, state, 'DNK')).toBeUndefined();
    expect(peaceNews({ ...before.player, player: 'DEU' }, state, 'DNK')).toBeUndefined();
  });

  it('prices a list of demands without touching the game', () => {
    const { state } = beaten();
    const copy = JSON.stringify(state.states);
    const id = statesOf(state, 'DNK')[0]!;
    const cost = demandCost(state, land, peace, 'DNK', 'DEU', { kind: 'take', state: id });
    const plan = demandBudget(state, land, peace, 'DNK', 'DEU', cost, [{ kind: 'annex' }, { kind: 'take', state: id }]);
    expect(plan.costs).toEqual([-1, cost]);
    expect(plan.leftMilli).toBe(0);
    expect(plan.after.states[id]!.owner).toBe('DEU');
    expect(JSON.stringify(state.states)).toBe(copy);
  });

  it('folds an empire into one line', () => {
    const { state } = beaten();
    const all = Object.keys(state.countries).filter((c) => c === 'GBR' || state.countries[c]!.overlord === 'GBR').sort();
    expect(all.length).toBeGreaterThan(40);
    expect(blocsOf(state, [...all, 'POL']).map((b) => b.id)).toEqual(['GBR', 'POL']);
    expect(blocNames(state, [...all, 'POL'])).toBe(`United Kingdom with ${all.length - 1} subjects, Poland`);
    // A subject on its own is still named.
    expect(blocNames(state, ['IND'])).not.toBe('');
  });
});

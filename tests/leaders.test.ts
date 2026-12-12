import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, assembleAgendaBook, buildLandData, createInitialState, hourOfDate, type AgendaTree, type EconomyRules, type EventsData, type LandRules, type TerrainRules, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const politicsRules = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') };
rules.politics = politicsRules;
rules.agendas = assembleAgendaBook(
  read('data/agendas/index.json'),
  ['DEU', 'FRA', 'POL', 'SUN', 'GBR', 'USA', 'JPN', 'CHN', 'ITA', 'generic'].map((id) => read(`data/agendas/${id}.json`) as AgendaTree),
  { fort: 5, coastalFort: 5, antiAir: 5, radar: 5, refinery: 3 },
);
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const events = read('data/rules/events.json') as EventsData;
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
land.events = events;
land.politicsRules = politicsRules;
const start = () => createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units: scenario.units, politics: scenario.politics });
const day = (date: string) => hourOfDate(date);

describe('leaders', () => {
  it('has the king change twice in 1936 and the Prime Minister in 1937', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = scenario.countries.map((c: { id: string }) => c.id);
    expect(session.state.politics.GBR!.headOfState).toBe('George V');
    session.advance(day('1936-02-01'));
    expect(session.state.politics.GBR!.headOfState).toBe('Edward VIII');
    expect(session.state.politics.CAN!.headOfState).toBe('Edward VIII');
    session.advance(day('1936-12-20') - day('1936-02-01'));
    expect(session.state.politics.GBR!.headOfState).toBe('George VI');
    expect(session.state.politics.AUS!.headOfState).toBe('George VI');
    expect(session.state.politics.GBR!.headOfGovernment).toBe('Stanley Baldwin');
    session.advance(day('1937-06-15') - day('1936-12-20'));
    expect(session.state.politics.GBR!.headOfGovernment).toBe('Neville Chamberlain');
  }, 120_000);

  it('does not overwrite a leader the player put there', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    session.aiCountries = scenario.countries.map((c: { id: string }) => c.id);
    state.politics.GBR!.headOfGovernment = 'Oswald Mosley';
    session.advance(day('1937-06-15'));
    expect(session.state.politics.GBR!.headOfGovernment).toBe('Oswald Mosley');
  }, 120_000);

  it('lets an Agenda goal install another leader and ideology', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    const before = state.politics.GBR!.popularity.fascist;
    session.issue({ type: 'agenda.pick', country: 'GBR', goal: 'gbr_path_mosley' });
    session.advance(day('1936-01-01') + 24 * 75);
    const p = session.state.politics.GBR!;
    expect(p.headOfGovernment).toBe('Oswald Mosley');
    expect(p.ideology).toBe('fascist');
    expect(p.popularity.fascist ?? 0).toBeGreaterThan(before ?? 0);
  }, 120_000);
});

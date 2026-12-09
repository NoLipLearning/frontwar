import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  createInitialState,
  loadGame,
  populationTotals,
  recruitableFrom,
  recruitableTotals,
  saveGame,
  STATE_VERSION,
  landWorth,
  yearlyGrowth,
  type EconomyRules,
  type PopulationRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const people = read('data/rules/population.json') as PopulationRules;
const rules = { ...(read('data/rules/economy.json') as EconomyRules), population: people };
const scenario = read('public/scenario/1936.json');
const world = read('public/map/world.json') as WorldMap;
const nameOf = (id: string) => world.states.find((s) => s.id === id)!.name;
const statesOf = (country: string) => scenario.states.filter((s: { owner: string }) => s.owner === country);

const small = () =>
  createInitialState({
    seed: 1,
    countries: [{ id: 'AAA', name: 'A' }, { id: 'BBB', name: 'B' }],
    states: [
      { id: 'AAA-001', owner: 'AAA', workshops: 2, infrastructure: 2, slots: 10, population: 1_000_000, births: 300, deaths: 150 },
      { id: 'BBB-001', owner: 'BBB', workshops: 9, infrastructure: 2, slots: 10, population: 4_000_000, births: 150, deaths: 120, resources: { coal: 20000 } },
    ],
  });

describe('people in the 1936 start', () => {
  it('shares every country total out over its states, to the person', () => {
    for (const country of scenario.countries) {
      const mine = statesOf(country.id);
      if (!country.populationThousands || mine.length === 0) continue;
      const sum = mine.reduce((a: number, s: { population: number }) => a + s.population, 0);
      expect(sum, country.id).toBe(country.populationThousands * 1000);
      for (const s of mine) expect(s.births, s.id).toBeGreaterThan(0);
    }
  });

  it('follows the census: the Rhine and Westphalia, Berlin, and Moscow are the big ones', () => {
    const german = statesOf('DEU').sort((a: { population: number }, b: { population: number }) => b.population - a.population);
    expect(nameOf(german[0].id)).toBe('North Rhine-Westphalia');
    // Rhine Province + Westphalia (12.67 million in 1933), scaled to the 1936 total.
    expect(german[0].population).toBeGreaterThan(12_000_000);
    expect(german[0].population).toBeLessThan(14_000_000);
    const moscow = statesOf('SUN').find((s: { id: string }) => nameOf(s.id) === 'Moscow');
    expect(moscow.population).toBeGreaterThan(5_000_000);
  });

  it('uses each country’s own 1936 birth and death rates', () => {
    const fra = statesOf('FRA')[0];
    expect([fra.births, fra.deaths]).toEqual([150, 153]);
    const pol = statesOf('POL')[0];
    expect([pol.births, pol.deaths]).toEqual([262, 142]);
  });

  it('puts coal and oil where they were mined', () => {
    const byCoal = statesOf('DEU').sort((a: { resources: { coal?: number } }, b: { resources: { coal?: number } }) => (b.resources.coal ?? 0) - (a.resources.coal ?? 0));
    expect(nameOf(byCoal[0].id)).toBe('North Rhine-Westphalia');
    const sovietOil = statesOf('SUN').reduce((a: number, s: { resources: { oil?: number } }) => a + (s.resources.oil ?? 0), 0);
    const biggest = Math.max(...statesOf('SUN').map((s: { resources: { oil?: number } }) => s.resources.oil ?? 0));
    // Baku and Grozny: about nine tenths of Soviet oil in two Caucasus states.
    expect(biggest / sovietOil).toBeGreaterThan(0.6);
  });
});

describe('births, deaths and the long run', () => {
  it('grows each state on 1 January by its births less its deaths', () => {
    const session = new GameSession(small(), rules);
    session.advance(366 * 24); // 1936 is a leap year: this ends on 1 January 1937
    expect(session.state.states['AAA-001']!.population).toBe(1_015_000);
    expect(session.state.states['BBB-001']!.population).toBe(4_012_000);
    // Rates take a step towards the long-run rates; deaths fall faster than births.
    expect(session.state.states['AAA-001']!.births).toBe(300 - Math.trunc(((300 - 115) * 25) / 1000));
    expect(session.state.states['AAA-001']!.deaths).toBe(150 - Math.trunc(((150 - 105) * 40) / 1000));
  });

  it('does nothing without population rules', () => {
    const { population: _, ...noPeople } = rules;
    const session = new GameSession(small(), noPeople);
    session.advance(367 * 24);
    expect(session.state.states['AAA-001']!.population).toBe(1_000_000);
  });

  it('keeps fast-growing countries within reason by 2100', () => {
    const state = small();
    const session = new GameSession(state, rules);
    const s = state.states['AAA-001']!;
    s.births = 380;
    s.deaths = 240;
    // 164 New Years from 1937 to 2100, without running every hour.
    for (let year = 0; year < 164; year++) {
      s.population += yearlyGrowth(s);
      s.births += Math.trunc(((people.longRunBirths - s.births) * people.birthTransitionYearlyMilli) / 1000) || Math.sign(people.longRunBirths - s.births);
      s.deaths += Math.trunc(((people.longRunDeaths - s.deaths) * people.deathTransitionYearlyMilli) / 1000) || Math.sign(people.longRunDeaths - s.deaths);
    }
    // The poorest 1936 rates kept unchanged would multiply it ninefold; the transition keeps it
    // in the range of real countries that grew fastest in the twentieth century.
    expect(s.population).toBeGreaterThan(2_000_000);
    expect(s.population).toBeLessThan(6_000_000);
    expect(session.state.version).toBe(STATE_VERSION);
  });
});

describe('land worth taking', () => {
  it('moves people, manpower and output with the land when a state changes hands', () => {
    const state = small();
    expect(populationTotals(state)).toEqual({ AAA: 1_000_000, BBB: 4_000_000 });
    // Handed over at a peace as home ground: its people count as the new owner's own.
    Object.assign(state.states['BBB-001']!, { owner: 'AAA', core: 'AAA' });
    expect(populationTotals(state)).toEqual({ AAA: 5_000_000 });
    expect(recruitableTotals(state, people).AAA).toBe(30_000 + 120_000);
  });

  it('calls up far fewer men from people who are not the owner’s own', () => {
    const state = small();
    const region = state.states['BBB-001']! as typeof state.states[string] & { core?: string };
    region.owner = 'AAA';
    region.core = 'BBB';
    expect(recruitableFrom(region, people)).toEqual({ men: 12_000, foreign: true });
  });

  it('values a state for its people, industry and raw materials', () => {
    const state = small();
    expect(landWorth(state.states['AAA-001']!, people)).toBe(10 + 20);
    expect(landWorth(state.states['BBB-001']!, people)).toBe(40 + 90 + 20);
  });
});

describe('saves', () => {
  it('upgrades a save from before people existed', () => {
    const state = small() as any;
    state.version = 10;
    for (const id of Object.keys(state.states)) {
      delete state.states[id].population;
      delete state.states[id].births;
      delete state.states[id].deaths;
    }
    const loaded = loadGame(saveGame(state));
    expect(loaded.version).toBe(STATE_VERSION);
    expect(loaded.states['AAA-001']).toMatchObject({ population: 0, births: 0, deaths: 0 });
  });
});

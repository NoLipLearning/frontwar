import { dateFromHour, HOURS_PER_DAY } from './calendar';
import { MILLI, sortedIds, type CountryId, type GameState, type RegionState, type StateId } from './state';

/**
 * People. Every state has its own population and its own birth and death rates, so land
 * is worth taking for the people on it as well as for its factories and raw materials.
 *
 * - Population is a whole number of people. The 1936 figures come from census returns
 *   (see tools/build-scenario.mjs and data/history/population_regions.csv).
 * - Births and deaths are per 10,000 people a year (190 means 19.0 per thousand), from
 *   each country's 1936 vital statistics.
 * - Once a year, on 1 January, each state grows by its births less its deaths. Then its
 *   rates move part of the way towards long-run rates: the demographic transition, in
 *   which death rates fall first and birth rates follow a generation later. Without it a
 *   1936 birth rate kept until 2100 would multiply some countries twentyfold.
 * - The people on a state belong to it, not to its owner: a conquered state keeps its
 *   own people and rates. Manpower is drawn from the people a country owns; people who
 *   are not its own (see `homelandOf`) serve at a much smaller share.
 */

/** Balance numbers, loaded from data/rules/population.json. */
export interface PopulationRules {
  /** Births and deaths per 10,000 a year that every state's rates drift towards. */
  longRunBirths: number;
  longRunDeaths: number;
  /** Share of the gap to the long-run rate closed each year, in thousandths. */
  birthTransitionYearlyMilli: number;
  deathTransitionYearlyMilli: number;
  /** Share of a country's own people who can be called up, in thousandths. */
  recruitableMilli: number;
  /** Of people who are not the owner's own, the share of `recruitableMilli` that serves, in thousandths. */
  foreignRecruitableMilli: number;
  /** What a state is worth when choosing where to attack, in points. */
  worth: {
    perMillionPeople: number;
    perWorkshop: number;
    perArsenal: number;
    /** Points per million tonnes a year of each raw material (resources are in thousand tonnes). Missing ones count nothing. */
    perKiloTonne: Record<string, number>;
  };
}

/**
 * The country whose own people live in a state. The peace rules record this as the state's
 * `core` (its 1936 owner); where no core is recorded the owner counts as the homeland.
 */
export function homelandOf(region: RegionState): CountryId {
  return (region as RegionState & { core?: CountryId }).core ?? region.owner;
}

/** People of every country, counted in one pass over the states (a sum, so order does not matter). */
export function populationTotals(state: GameState): Record<CountryId, number> {
  const totals: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    totals[s.owner] = (totals[s.owner] ?? 0) + s.population;
  }
  return totals;
}

/** Men a state gives its owner's call-up, with the cause for the interface. */
export function recruitableFrom(region: RegionState, rules: PopulationRules): { men: number; foreign: boolean } {
  const foreign = homelandOf(region) !== region.owner;
  const share = foreign ? Math.floor((rules.recruitableMilli * rules.foreignRecruitableMilli) / MILLI) : rules.recruitableMilli;
  return { men: Math.floor((region.population * share) / MILLI), foreign };
}

/** Men every country could call up from the people it owns. One pass over the states. */
export function recruitableTotals(state: GameState, rules: PopulationRules): Record<CountryId, number> {
  const totals: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    totals[s.owner] = (totals[s.owner] ?? 0) + recruitableFrom(s, rules).men;
  }
  return totals;
}

/** Yearly growth of a state at its current rates, in people. Can be negative. */
export function yearlyGrowth(region: RegionState): number {
  return Math.trunc((region.population * (region.births - region.deaths)) / 10_000);
}

/** One step towards a target, at least 1 so that a rate always arrives. */
function towards(value: number, target: number, milli: number): number {
  if (value === target) return value;
  const step = Math.trunc(((target - value) * milli) / MILLI);
  if (step !== 0) return value + step;
  return value + (target > value ? 1 : -1);
}

/** What a state is worth to a country choosing what to take, in points. Pure. */
export function landWorth(region: RegionState, rules: PopulationRules): number {
  const w = rules.worth;
  let worth = Math.floor((region.population * w.perMillionPeople) / 1_000_000) + region.workshops * w.perWorkshop + region.arsenals * w.perArsenal;
  for (const resource of Object.keys(region.resources).sort()) {
    worth += Math.floor((region.resources[resource]! * (w.perKiloTonne[resource] ?? 0)) / 1000);
  }
  return worth;
}

/** Whether the day that has just begun is 1 January. */
export function isNewYear(hour: number): boolean {
  const d = dateFromHour(hour);
  return d.month === 1 && d.day === 1 && hour % HOURS_PER_DAY === 0;
}

/** The yearly round: every state grows, then its rates take a step along the transition. */
export function yearlyPopulation(state: GameState, rules: PopulationRules): void {
  // The year's fallen leave the people of the country's own states, by their size.
  for (const id of sortedIds(state.countries)) {
    const c = state.countries[id]!;
    const fallen = c.fallen ?? 0;
    if (fallen <= 0) continue;
    const home = (sortedIds(state.states) as StateId[]).filter((s) => state.states[s]!.owner === id && state.states[s]!.core === id);
    const total = home.reduce((n, s) => n + state.states[s]!.population, 0);
    if (total > 0) for (const s of home) { const r = state.states[s]!; r.population = Math.max(0, r.population - Math.floor((fallen * r.population) / total)); }
    delete c.fallen;
  }
  for (const id of sortedIds(state.states) as StateId[]) {
    const s = state.states[id]!;
    s.population = Math.max(0, s.population + yearlyGrowth(s));
    s.births = towards(s.births, rules.longRunBirths, rules.birthTransitionYearlyMilli);
    s.deaths = towards(s.deaths, rules.longRunDeaths, rules.deathTransitionYearlyMilli);
  }
}

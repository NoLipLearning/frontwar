import { HOURS_PER_DAY } from './calendar';
import { applyCommand, compareScheduled, type ScheduledCommand } from './commands';
import { dailyConstruction, dailyProduction, dailyResources, type EconomyRules } from './economy';
import { dailyArmiesWith, dailyConvoys, hourlyCombat, hourlyMovement, supplyTable, type LandData } from './land';
import { dailyAir } from './air';
import { dailyIntel } from './intel';
import { dailyResearch } from './research';
import { dailyPeace } from './peace';
import { dailyCivilWars } from './civilwar';
import { dailyTraining } from './formations';
import { homelandOf, isNewYear, yearlyPopulation, type PopulationRules } from './population';
import { dailySeaBattles, hourlySailing } from './navy';
import { dailyPolitics, recruitableMilli } from './politics';
import { dailyAgendas, modifierOf } from './agenda';
import { dailyOperations, runOperations } from './operations';
import { dailyEvents } from './events';
import { dailyTreaties } from './treaties';
import { dailyWartime } from './wartime';
import { hourlyLandings } from './landings';
import { dailyFuel, dailyShipyards, dailyShortages, dailyTrade } from './trade';
import { MILLI, sortedIds, type GameState } from './state';

/** Mandate every country earns per day, in thousandths. A placeholder rule until milestone 5. */
export const DAILY_MANDATE_MILLI = 2 * MILLI;

/**
 * Advances the game by exactly one hour (architecture rule 4).
 * `commands` are the commands scheduled for the current hour. Given the same state
 * and the same commands, the result is always identical. `land` is the map as armies
 * see it; without it there is no map and nothing marches.
 */
export function stepHour(state: GameState, commands: ReadonlyArray<ScheduledCommand>, rules: EconomyRules, land?: LandData): void {
  const due = commands.filter((c) => c.hour === state.hour).sort(compareScheduled);
  for (const scheduled of due) applyCommand(state, scheduled.command, rules, land);

  if (land) {
    // Armies with plans look them over every few hours and give their formations orders.
    const every = land.rules.operations?.executeEveryHours ?? 0;
    if (every > 0 && state.hour % every === 0) runOperations(state, land);
    hourlyCombat(state, land);
    hourlyMovement(state, land);
    hourlyLandings(state, land);
    hourlySailing(state, land);
  }

  state.hour += 1;
  if (state.hour % HOURS_PER_DAY === 0) {
    const ids = dailyUpdate(state, rules, land);
    dailyShipyards(state, rules, land, ids);
    if (land) {
      if (land.intel) dailyIntel(state, land.intel);
      const supply = supplyTable(state, land);
      dailyArmiesWith(state, land, supply);
      dailyTraining(state, land);
      dailyConvoys(state, land, supply);
      dailySeaBattles(state, land);
      dailyAir(state, land);
      dailyCivilWars(state, land);
      dailyPeace(state, land);
      dailyOperations(state, land);
      dailyEvents(state, land, rules);
      dailyTreaties(state);
      dailyWartime(state, land, ids);
      dailyFuel(state, land);
    }
  }
}

/**
 * Men each country can call up: a share of the people in the states it owns, set by its
 * conscription law (or the population rules where there is no law), and far less from people
 * who are not its own. Worked out every 30 days, so land won or lost and a change of law show
 * in recruiting. A country with no census figures keeps the pool it had.
 */
function refreshRecruitable(state: GameState, rules: EconomyRules, people: PopulationRules, ids: string[]): void {
  const share: Record<string, number> = {};
  const totals: Record<string, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    let milli = share[s.owner];
    if (milli === undefined) milli = share[s.owner] = (rules.politics && recruitableMilli(state, rules.politics, s.owner)) || people.recruitableMilli;
    if (homelandOf(s) !== s.owner) milli = Math.floor((milli * people.foreignRecruitableMilli) / MILLI);
    totals[s.owner] = (totals[s.owner] ?? 0) + Math.floor((s.population * milli) / MILLI);
  }
  for (const id of ids) if ((totals[id] ?? 0) > 0) state.countries[id]!.recruitable = totals[id]!;
}

/** Economy, politics, supply and intelligence resolve once per game day. */
function dailyUpdate(state: GameState, rules: EconomyRules, land?: LandData): string[] {
  // Sorted once for the day and shared, because sorting 200 countries four times a day adds up by 2100.
  const ids = sortedIds(state.countries);
  if (rules.politics) {
    // Mandate, war goals, elections and Alarm (src/sim/politics.ts).
    dailyPolitics(state, rules.politics, ids);
  } else {
    for (const id of ids) state.countries[id]!.mandateMilli += DAILY_MANDATE_MILLI;
  }
  // Conditions from Agendas add to or take from the daily Mandate.
  for (const id of ids) {
    const extra = modifierOf(state, id, 'dailyMandateMilli');
    if (extra !== 0) state.countries[id]!.mandateMilli = Math.max(0, state.countries[id]!.mandateMilli + extra);
  }
  dailyAgendas(state, rules.agendas, land, ids, { land, rules, conditions: land?.events?.conditions });
  dailyConstruction(state, rules, ids);
  dailyProduction(state, rules, ids);
  dailyResources(state, rules, state.hour / HOURS_PER_DAY - 1, ids);
  if (rules.population && isNewYear(state.hour)) yearlyPopulation(state, rules.population);
  if (rules.population && (state.hour / HOURS_PER_DAY) % 30 === 0) refreshRecruitable(state, rules, rules.population, ids);
  if (rules.research) dailyResearch(state, rules.research, ids);
  dailyTrade(state, ids);
  // How short industry is of raw materials changes slowly: worked out once a week.
  if ((state.hour / HOURS_PER_DAY) % 7 === 1) dailyShortages(state, rules, ids);
  return ids;
}

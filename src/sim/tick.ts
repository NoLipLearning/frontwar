import { HOURS_PER_DAY } from './calendar';
import { applyCommand, compareScheduled, type ScheduledCommand } from './commands';
import { dailyConstruction, dailyProduction, dailyResources, type EconomyRules } from './economy';
import { dailyArmiesWith, dailyConvoys, hourlyCombat, hourlyMovement, supplyTable, type LandData } from './land';
import { dailyAir } from './air';
import { dailySeaBattles, hourlySailing } from './navy';
import { dailyOperations, runOperations } from './operations';
import { dailyEvents } from './events';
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
    const ids = dailyUpdate(state, rules);
    dailyShipyards(state, rules, land, ids);
    if (land) {
      const supply = supplyTable(state, land);
      dailyArmiesWith(state, land, supply);
      dailyConvoys(state, land, supply);
      dailySeaBattles(state, land);
      dailyAir(state, land);
      dailyOperations(state, land);
      dailyEvents(state, land);
      dailyFuel(state, land);
    }
  }
}

/** Economy, politics, supply and intelligence resolve once per game day. */
function dailyUpdate(state: GameState, rules: EconomyRules): string[] {
  // Sorted once for the day and shared, because sorting 200 countries four times a day adds up by 2100.
  const ids = sortedIds(state.countries);
  for (const id of ids) {
    state.countries[id]!.mandateMilli += DAILY_MANDATE_MILLI;
  }
  dailyConstruction(state, rules, ids);
  dailyProduction(state, rules, ids);
  dailyResources(state, rules, state.hour / HOURS_PER_DAY - 1, ids);
  dailyTrade(state, ids);
  // How short industry is of raw materials changes slowly: worked out once a week.
  if ((state.hour / HOURS_PER_DAY) % 7 === 1) dailyShortages(state, rules, ids);
  return ids;
}

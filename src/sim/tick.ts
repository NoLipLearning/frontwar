import { weeklyWarContact } from './wars';
import { HOURS_PER_DAY } from './calendar';
import { applyCommand, compareScheduled, type ScheduledCommand } from './commands';
import { dailyConstruction, dailyProduction, dailyResources, trimProductionLines, type EconomyRules } from './economy';
import { dailyArmiesWith, dailyConvoys, hourlyCombat, hourlyMovement, supplyTable, type LandData, type StandingKeep } from './land';
import { dailyAir } from './air';
import { dailyExperiencePools, dailyWarExperience } from './experience';
import { dailyIntel } from './intel';
import { dailyResearch } from './research';
import { dailyPeace } from './peace';
import { dailyCivilWars } from './civilwar';
import { dailyTraining } from './formations';
import { homelandOf, isNewYear, yearlyPopulation, type PopulationRules } from './population';
import { dailyCarrierAir, dailyFits, dailyRepair, dailySeaBattles, hourlySailing } from './navy';
import { dailyAdmirals, dailyMines, dailyNavalMissions } from './missions';
import { dailyPolitics, recruitableMilli } from './politics';
import { dailyAgendas, modifierOf } from './agenda';
import { dailyOperations, runOperations } from './operations';
import { dailyEvents } from './events';
import { dailyTreaties } from './treaties';
import { dailyWartime } from './wartime';
import { dailyRelations } from './relations';
import { hourlyLandings } from './landings';
import { dailyFuel, dailyShipyards, dailyShortages, dailyTrade } from './trade';
import { dailyTradeRelations } from './traderelations';
import { dailyShipping } from './shipping';
import { MILLI, sortedIds, type GameState } from './state';
import { begin, end } from './profile';

/** Mandate every country earns per day, in thousandths. A placeholder rule until milestone 5. */
export const DAILY_MANDATE_MILLI = 2 * MILLI;

/**
 * Advances the game by exactly one hour (architecture rule 4).
 * `commands` are the commands scheduled for the current hour. Given the same state
 * and the same commands, the result is always identical. `land` is the map as armies
 * see it; without it there is no map and nothing marches.
 */
export function stepHour(state: GameState, commands: ReadonlyArray<ScheduledCommand>, rules: EconomyRules, land?: LandData): void {
  for (const _ of stepHourParts(state, commands, rules, land));
}

/** The same hour in parts: each `yield` is a place where the caller may pause (GameSession.stepPart). Nothing may change the state until the last part is done. */
export function* stepHourParts(state: GameState, commands: ReadonlyArray<ScheduledCommand>, rules: EconomyRules, land?: LandData): Generator<void, void> {
  const due = commands.filter((c) => c.hour === state.hour).sort(compareScheduled);
  begin('commands');
  for (const scheduled of due) applyCommand(state, scheduled.command, rules, land);
  end('commands');

  if (land) {
    // Armies with plans look them over every few hours and give their formations orders.
    const every = land.rules.operations?.executeEveryHours ?? 0;
    begin('battle plans');
    if (every > 0 && state.hour % every === 0) runOperations(state, land);
    end('battle plans');
    yield;
    begin('combat');
    const keep: StandingKeep = {};
    hourlyCombat(state, land, keep);
    end('combat');
    yield;
    begin('marching');
    hourlyMovement(state, land, keep);
    end('marching');
    begin('landings');
    hourlyLandings(state, land);
    end('landings');
    begin('sailing');
    hourlySailing(state, land);
    end('sailing');
    yield;
  }

  state.hour += 1;
  if (state.hour % HOURS_PER_DAY === 0) {
    begin('politics');
    const ids = yield* dailyUpdate(state, rules, land);
    end('politics');
    yield;
    begin('shipyards');
    dailyShipyards(state, rules, land, ids);
    end('shipyards');
    yield;
    if (land) {
      begin('intelligence');
      if (land.intel) dailyIntel(state, land.intel);
      end('intelligence');
      yield;
      begin('supply table');
      const supply = supplyTable(state, land);
      end('supply table');
      yield;
      begin('army supply');
      dailyArmiesWith(state, land, supply);
      end('army supply');
      yield;
      begin('training');
      dailyTraining(state, land);
      end('training');
      yield;
      begin('convoys');
      const raid = dailyConvoys(state, land, supply);
      end('convoys');
      yield;
      begin('shipping');
      if (shipsByConvoy(rules, land)) {
        dailyShipping(state, rules, land, supply, ids, raid);
        weeklyShortages(state, rules, ids);
      }
      end('shipping');
      yield;
      begin('sea battles');
      dailyFits(state, land);
      const fought = dailySeaBattles(state, land);
      dailyRepair(state, land);
      dailyCarrierAir(state, land);
      end('sea battles');
      yield;
      begin('naval missions');
      dailyMines(state, land);
      dailyAdmirals(state, land, fought);
      dailyNavalMissions(state, land, supply);
      end('naval missions');
      yield;
      begin('air');
      const flown = dailyAir(state, land);
      end('air');
      yield;
      begin('experience');
      dailyExperiencePools(state, land.rules.experiencePools);
      dailyWarExperience(state, land.rules.experiencePools, fought, flown);
      end('experience');
      yield;
      begin('civil wars');
      dailyCivilWars(state, land);
      end('civil wars');
      yield;
      begin('peace');
      dailyPeace(state, land);
      end('peace');
      yield;
      begin('wars');
      if ((state.hour / HOURS_PER_DAY) % 7 === 3) weeklyWarContact(state, land, land.politicsRules?.callToArms?.quietLeaveDays ?? 0);
      end('wars');
      yield;
      begin('armies daily');
      dailyOperations(state, land);
      end('armies daily');
      yield;
      begin('events');
      dailyEvents(state, land, rules);
      dailyTreaties(state);
      end('events');
      yield;
      begin('high command');
      dailyWartime(state, land, ids);
      end('high command');
      yield;
      begin('diplomacy');
      dailyRelations(state, land.politicsRules, land);
      end('diplomacy');
      yield;
      begin('fuel');
      dailyFuel(state, land);
      end('fuel');
      yield;
      // Land may have changed hands since production ran: no line keeps Arsenals its country lost.
      begin('production');
      trimProductionLines(state);
      end('production');
      yield;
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
    if (milli === undefined) {
      const base = (rules.politics && recruitableMilli(state, rules.politics, s.owner)) || people.recruitableMilli;
      // Conditions (a slump, men needed in the factories) put part of the recruitable people out of reach.
      milli = share[s.owner] = Math.max(0, Math.floor((base * (MILLI + modifierOf(state, s.owner, 'recruitableMilli'))) / MILLI));
    }
    if (homelandOf(s) !== s.owner) milli = Math.floor((milli * people.foreignRecruitableMilli) / MILLI);
    totals[s.owner] = (totals[s.owner] ?? 0) + Math.floor((s.population * milli) / MILLI);
  }
  for (const id of ids) if ((totals[id] ?? 0) > 0) state.countries[id]!.recruitable = totals[id]!;
}

/** Economy, politics, supply and intelligence resolve once per game day. */
/** Whether trade and lend-lease travel by convoy in this game. */
const shipsByConvoy = (rules: EconomyRules, land?: LandData) => !!land && (!!rules.trade?.shipping || !!rules.politics?.lendLease?.stream);

/**
 * How short industry is of raw materials changes slowly: worked out once a week. Always after the
 * day's goods have come in: a country living on imports has an empty store until its ships arrive.
 */
function weeklyShortages(state: GameState, rules: EconomyRules, ids: string[]): void {
  if ((state.hour / HOURS_PER_DAY) % 7 === 1) dailyShortages(state, rules, ids);
}

function* dailyUpdate(state: GameState, rules: EconomyRules, land?: LandData): Generator<void, string[]> {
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
  begin('agendas');
  dailyAgendas(state, rules.agendas, land, ids, { land, rules, conditions: land?.events?.conditions });
  end('agendas');
  yield;
  begin('construction');
  dailyConstruction(state, rules, ids);
  end('construction');
  yield;
  begin('production');
  dailyProduction(state, rules, ids);
  end('production');
  yield;
  begin('resources');
  dailyResources(state, rules, state.hour / HOURS_PER_DAY - 1, ids);
  end('resources');
  yield;
  begin('population');
  if (rules.population && isNewYear(state.hour)) yearlyPopulation(state, rules.population);
  end('population');
  yield;
  begin('population');
  if (rules.population && (state.hour / HOURS_PER_DAY) % 30 === 0) refreshRecruitable(state, rules, rules.population, ids);
  end('population');
  yield;
  begin('research');
  if (rules.research) dailyResearch(state, rules.research, ids);
  end('research');
  yield;
  begin('trade');
  if (rules.trade?.relations) dailyTradeRelations(state, rules, ids);
  // With a map and shipping rules, goods travel in the shipping round after army supply instead.
  if (!shipsByConvoy(rules, land)) dailyTrade(state, ids);
  end('trade');
  yield;
  // Goods that travel by convoy are not in yet: industry is judged after the shipping round.
  begin('trade');
  if (!shipsByConvoy(rules, land)) weeklyShortages(state, rules, ids);
  end('trade');
  yield;
  return ids;
}

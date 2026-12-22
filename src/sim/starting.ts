import { withinKm } from './air';
import { designFor, leanToScarce } from './ai';
import type { Command } from './commands';
import { arsenalTotals, type EconomyRules } from './economy';
import { formationRule } from './formations';
import { controllerOf, type LandData, type UnitId } from './land';
import type { ProvinceId } from './world';
import { sortedIds, type CountryId, type GameState } from './state';
import { nextShip, postureOf, productionTargets, strategyOf } from './strategy';
import { canProduce } from './traderelations';
import { shipyardCount } from './trade';

/** A group of formations smaller than this is left as a garrison, unless it is all the country has. */
const SMALLEST_ARMY = 3;
/** Small groups this close to another, in kilometres, join it. */
const NEAR_KM = 1000;

/**
 * What a country's staff would have in hand on the first day, for a country a person takes over:
 * production lines in the mix of its strategy file, ships on its slips, and its formations grouped
 * into armies. Only what is still untouched is filled in, so a start that already has lines keeps them.
 *
 * It gives ordinary commands and changes nothing itself. The interface issues them in the game's first
 * hour (single player) or the host does before sending the game out (multiplayer), so replays and every
 * machine have them. Countries the computer plays never get them: it sets up its own.
 */
export function startingOrders(state: GameState, rules: EconomyRules, land: LandData | undefined, country: CountryId): Command[] {
  if (state.hour !== (state.startHour ?? 0) || !state.countries[country]) return [];
  return [...startingLines(state, rules, land, country), ...startingShips(state, rules, land, country), ...startingArmies(state, land, country)];
}

function startingLines(state: GameState, rules: EconomyRules, land: LandData | undefined, country: CountryId): Command[] {
  const own = state.countries[country]!;
  const total = arsenalTotals(state)[country] ?? 0;
  if (!rules.strategy || total === 0 || own.production.length > 0) return [];
  const strategy = strategyOf(rules.strategy, country);
  const targets = productionTargets(strategy, postureOf(state, country), total, (id) => canProduce(state, rules, country, id));
  const needs = land && formationRule(state, land, strategy.designs ? designFor(state, land, country, 'infantry', strategy.designs) : 'infantry')?.equipment;
  if (needs) leanToScarce(targets, own.stockpile, needs, total, strategy.habits?.storeGlutMilli ?? 0);
  return Object.keys(targets)
    .filter((id) => targets[id]! > 0)
    .sort((a, b) => targets[b]! - targets[a]! || (a < b ? -1 : 1))
    .slice(0, rules.maxProductionLines)
    .map((equipment) => ({ type: 'production.addLine', country, equipment, arsenals: targets[equipment]! }));
}

function startingShips(state: GameState, rules: EconomyRules, land: LandData | undefined, country: CountryId): Command[] {
  const trade = rules.trade;
  const yards = trade ? shipyardCount(state, country) : 0;
  if (!trade || !rules.strategy || !land?.navy || yards === 0 || state.countries[country]!.shipQueue?.length) return [];
  const classes = land.navy.classes;
  const strategy = strategyOf(rules.strategy, country);
  // Enough hulls that no yard stands idle.
  const wanted = Math.min(Math.max(1, trade.maxParallelShips ?? 1), Math.ceil(yards / Math.max(1, trade.maxYardsPerShip ?? yards)));
  return Array.from({ length: wanted }, (_, n) => ({ type: 'shipyard.queue', country, kind: nextShip(state, country, strategy, (k) => !!classes[k] && !!trade.ships[k], n) }));
}

function startingArmies(state: GameState, land: LandData | undefined, country: CountryId): Command[] {
  const ops = land?.rules.operations;
  if (!land || !ops) return [];
  for (const id in state.armies) if (state.armies[id]!.owner === country) return [];
  const units = sortedIds(state.units).filter((id) => state.units[id]!.owner === country);
  // Formations that can reach each other over their country's own ground belong together.
  const groups: UnitId[][] = [];
  const groupAt = new Map<ProvinceId, UnitId[]>();
  for (const id of units) {
    const at = state.units[id]!.province;
    let group = groupAt.get(at);
    if (!group) {
      group = [];
      groups.push(group);
      groupAt.set(at, group);
      const queue = [at];
      for (let i = 0; i < queue.length; i++) {
        for (const next of land.neighbours[queue[i]!] ?? []) {
          if (groupAt.has(next) || controllerOf(state, land, next) !== country) continue;
          groupAt.set(next, group);
          queue.push(next);
        }
      }
    }
    group.push(id);
  }
  const stateOf = (id: UnitId) => land.state[state.units[id]!.province] ?? '';
  const lon = (id: UnitId) => land.stateLon[land.stateIndex[stateOf(id)] ?? 0] ?? 0;
  // Armies start with a third of their places free, for the formations to come.
  const size = Math.max(1, Math.floor((ops.maxUnitsPerArmy * 2) / 3));
  const orders: Command[] = [];
  groups.sort((a, b) => b.length - a.length || (a[0]! < b[0]! ? -1 : 1));
  // A garrison across a strait joins the first group near by (Kyushu with Honshu, Corsica with France).
  const armed: UnitId[][] = [];
  for (const group of groups) {
    const near = group.length < SMALLEST_ARMY ? armed.find((other) => other.some((id) => withinKm(land, stateOf(group[0]!), stateOf(id), NEAR_KM))) : undefined;
    if (near) near.push(...group);
    else armed.push(group);
  }
  for (const group of armed) {
    if (group.length < SMALLEST_ARMY && group !== armed[0]) continue;
    const west = [...group].sort((a, b) => lon(a) - lon(b) || (a < b ? -1 : 1));
    const armies = Math.ceil(group.length / size);
    for (let n = 0; n < armies && orders.length < ops.maxArmiesPerCountry; n++) {
      orders.push({ type: 'army.create', country, units: west.slice(Math.floor((n * west.length) / armies), Math.floor(((n + 1) * west.length) / armies)).sort() });
    }
  }
  return orders;
}

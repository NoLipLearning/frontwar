import type { Command } from './commands';
import { arsenalTotals } from './economy';
import { atWar, canEnter, controllerOf, findPath, type LandData, type UnitState } from './land';
import type { CountryId, GameState } from './state';
import type { ProvinceId } from './world';

/**
 * The computer's handling of armies. It only ever produces commands, the same ones a
 * player gives, so it cannot do anything a player could not, and a recorded game
 * replays without running it again.
 */

/** How far, in provinces, a formation looks for somewhere to fight. */
const SEARCH_DEPTH = 14;
/** A formation rests until it has this much organisation back. */
const READY_ORGANISATION_MILLI = 600;
/** Attackers wanted for each defender before an attack goes in. */
const ODDS = 2;

/** The nearest province held by an enemy, and the province from which it would be entered. */
function nearestEnemyGround(state: GameState, land: LandData, unit: UnitState): { target: ProvinceId; from: ProvinceId } | null {
  const seen = new Set<ProvinceId>([unit.province]);
  let frontier = [unit.province];
  for (let depth = 0; depth < SEARCH_DEPTH && frontier.length > 0; depth++) {
    const next: ProvinceId[] = [];
    for (const at of frontier) {
      // Neighbour lists are in ID order, so the first find is the same on every machine.
      for (const n of land.neighbours[at]!) {
        if (seen.has(n) || !canEnter(state, land, unit.owner, n)) continue;
        seen.add(n);
        if (controllerOf(state, land, n) !== unit.owner) return { target: n, from: at };
        next.push(n);
      }
    }
    frontier = next;
  }
  return null;
}

/** Orders for one country's idle formations for the coming day. Empty when it is at peace. */
export function planArmyOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  if (!state.wars.some((w) => w.startsWith(`${country}|`) || w.endsWith(`|${country}`))) return [];
  const mine: UnitState[] = [];
  const enemiesAt = new Map<ProvinceId, number>();
  const committed = new Map<ProvinceId, number>();
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id]!;
    if (unit.owner === country) {
      mine.push(unit);
      const goal = unit.path[unit.path.length - 1];
      if (goal !== undefined) committed.set(goal, (committed.get(goal) ?? 0) + 1);
    } else if (atWar(state, country, unit.owner)) {
      enemiesAt.set(unit.province, (enemiesAt.get(unit.province) ?? 0) + 1);
    }
  }
  const commands: Command[] = [];
  // Formations waiting next to a defended province, by that province, so they can go in together.
  const waiting = new Map<ProvinceId, UnitState[]>();
  for (const unit of mine) {
    if (unit.path.length > 0 || unit.organisationMilli < READY_ORGANISATION_MILLI) continue;
    const found = nearestEnemyGround(state, land, unit);
    if (!found) continue;
    const defenders = enemiesAt.get(found.target) ?? 0;
    if (found.from !== unit.province) {
      // Not at the front yet: march up to it.
      const path = findPath(state, land, country, unit.formation, unit.province, found.from);
      if (path && path.length > 0) commands.push({ type: 'unit.move', country, unit: unit.id, path });
    } else if (defenders === 0) {
      commands.push({ type: 'unit.move', country, unit: unit.id, path: [found.target] });
    } else {
      const list = waiting.get(found.target);
      if (list) list.push(unit);
      else waiting.set(found.target, [unit]);
    }
  }
  for (const target of [...waiting.keys()].sort((a, b) => a - b)) {
    const ready = waiting.get(target)!;
    if (ready.length + (committed.get(target) ?? 0) < ODDS * (enemiesAt.get(target) ?? 0)) continue;
    for (const unit of ready) commands.push({ type: 'unit.move', country, unit: unit.id, path: [target] });
  }
  return commands;
}

/**
 * The computer's handling of industry, for now only this: Arsenals that make nothing
 * are put to work on infantry equipment, so its armies can be rebuilt.
 */
export function planEconomyOrders(state: GameState, country: CountryId, arsenals: Record<CountryId, number> = arsenalTotals(state)): Command[] {
  const own = state.countries[country];
  const total = arsenals[country] ?? 0;
  if (!own || total === 0 || own.production.length > 0) return [];
  return [
    { type: 'production.addLine', country, equipment: 'infantry_kit' },
    { type: 'production.setArsenals', country, index: 0, arsenals: total },
  ];
}

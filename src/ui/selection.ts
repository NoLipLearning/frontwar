/**
 * Picking formations and putting them in armies, as the genre does it: Shift and a click adds a stack to what is picked
 * (or takes it out), a click on an army card picks the whole army, and picked formations go into an army in one press.
 * Pure helpers over the game state, so they can be tested without a browser. They only read state; orders still go
 * through commands.
 */
import { armyCapacity, armyId, armyOfUnits, sortedIds, type GameState, type LandData } from '../sim';

/** What is picked after Shift and a click on a stack: its formations join, or leave when every one of them was in already. */
export function toggleGroup(now: readonly string[], stack: readonly string[]): string[] {
  const allIn = stack.length > 0 && stack.every((id) => now.includes(id));
  if (allIn) return now.filter((id) => !stack.includes(id));
  return [...now, ...stack.filter((id) => !now.includes(id))];
}

/** The formations of `player` that belong to no army, in ID order. */
export function looseFormations(state: GameState, player: string): string[] {
  const inArmy = new Set<string>();
  for (const id in state.armies) for (const u of state.armies[id]!.units) inArmy.add(u);
  return sortedIds(state.units).filter((id) => state.units[id]!.owner === player && !inArmy.has(id));
}

/** The ID the next army raised will have (`army.create` counts up before it names it). */
export const nextArmy = (state: GameState): string => armyId(state.nextArmyId + 1);

/**
 * Which of the picked formations a new army takes: those in no army first, at most `max`, so raising several armies
 * from one stack never empties the last one. Only when every one of them is in an army already are they moved.
 * `left` are the picked ones in no army that did not fit, ready for the next army.
 */
export function newArmyFrom(state: GameState, picked: readonly string[], max: number): { units: string[]; left: string[] } {
  const inArmy = armyOfUnits(state);
  const loose = picked.filter((id) => !inArmy.has(id));
  const from = loose.length > 0 ? loose : picked;
  return { units: from.slice(0, max), left: loose.slice(max) };
}

/** The living formations of an army, as a pick. */
export function armyPick(state: GameState, army: string, player: string): string[] {
  const a = state.armies[army];
  if (!a || a.owner !== player) return [];
  return a.units.filter((id) => state.units[id]?.owner === player);
}

/**
 * Which of the picked formations can go into `army`: those not in it already, as many as it has room for.
 * `left` is how many did not fit.
 */
export function fitIntoArmy(state: GameState, land: LandData, army: string, picked: readonly string[]): { units: string[]; left: number } {
  const a = state.armies[army];
  if (!a) return { units: [], left: 0 };
  const fresh = picked.filter((id) => !a.units.includes(id) && state.units[id]?.owner === a.owner);
  const room = Math.max(0, armyCapacity(land, a) - a.units.length);
  return { units: fresh.slice(0, room), left: Math.max(0, fresh.length - room) };
}

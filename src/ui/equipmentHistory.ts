import type { GameState } from '../sim';

/**
 * What the player held of each kind of equipment, one sample a game day, kept in the interface
 * (not in the game state, so no save changes). It starts when the game screen opens and starts
 * again when the clock goes backwards (a load) or another country is played. At most `KEEP` days.
 */
const KEEP = 120;

interface Held { country: string; lastDay: number; days: number[]; stock: Record<string, number[]> }
let held: Held = { country: '', lastDay: -1, days: [], stock: {} };

/** Notes today's store of every kind of equipment for `country`. Does nothing twice in one day. */
export function recordEquipment(state: GameState, country: string): void {
  const day = Math.floor(state.hour / 24);
  if (held.country !== country || day < held.lastDay) held = { country, lastDay: -1, days: [], stock: {} };
  if (day === held.lastDay) return;
  const own = state.countries[country];
  if (!own) return;
  held.lastDay = day;
  held.days.push(day);
  const kinds = new Set([...Object.keys(own.stockpile), ...Object.keys(held.stock)]);
  for (const kind of kinds) {
    const row = (held.stock[kind] ??= new Array<number>(held.days.length - 1).fill(0));
    row.push(own.stockpile[kind] ?? 0);
  }
  if (held.days.length > KEEP) {
    held.days.shift();
    for (const kind in held.stock) held.stock[kind]!.shift();
  }
}

/** The store of one kind of equipment on each sampled day, oldest first, for `country`. */
export function stockHistory(country: string, kind: string): number[] {
  return held.country === country ? held.stock[kind] ?? [] : [];
}

/** Days the history covers. */
export function historyDays(country: string): number {
  return held.country === country ? held.days.length : 0;
}

/** Change in store over the last `days` sampled days, or undefined when the history is too short. */
export function stockChange(country: string, kind: string, days: number): number | undefined {
  const row = stockHistory(country, kind);
  if (row.length < 2) return undefined;
  const back = Math.min(days, row.length - 1);
  return row[row.length - 1]! - row[row.length - 1 - back]!;
}

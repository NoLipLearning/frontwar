import type { LandData } from './land';
import { sortedIds, type CountryId, type GameState } from './state';
import { HOURS_PER_DAY } from './calendar';

/**
 * Country statistics over time, for the Charts screen.
 *
 * The history is NOT part of `GameState`: it is only read, never fed back into the rules,
 * so it stays out of the fingerprint and out of the save version. Every machine that runs
 * the same game records the same history, because each sample is worked out from the state.
 *
 * It stays small for a game running to 2100 (architecture rule 9): samples start a week
 * apart, and when the history is full every other sample is dropped and the gap doubles.
 * So a 164-year game still holds at most `STATS_CAP` samples, recent or old.
 */

/** What is measured for each country. The order is the order of the numbers in a sample. */
export const STAT_KEYS = [
  'workshops',
  'arsenals',
  'factories',
  'states',
  'provinces',
  'formations',
  'armyStrength',
  'warships',
  'aircraft',
  'convoys',
  'convoysSunk',
  'equipment',
  'mandate',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];

/** Number of samples kept before the oldest ones are thinned out. */
export const STATS_CAP = 240;
/** Days between samples at the start of a game. */
export const STATS_FIRST_GAP_DAYS = 7;

export interface StatsHistory {
  /** Days between samples now. Doubles each time the history is thinned. */
  gapDays: number;
  /** Game hour of each sample, oldest first. */
  hours: number[];
  /**
   * For each country, one row of numbers per sample (in `STAT_KEYS` order), lined up with `hours`.
   * A country that held nothing at a sample gets null there, so its line breaks.
   */
  rows: Record<CountryId, (number[] | null)[]>;
}

export function newStatsHistory(): StatsHistory {
  return { gapDays: STATS_FIRST_GAP_DAYS, hours: [], rows: {} };
}

/** The numbers for every country that holds anything, right now. Armies count as whole formations in thousandths. */
export function measureCountries(state: GameState, land?: LandData): Record<CountryId, number[]> {
  const ids = sortedIds(state.countries);
  const at = new Map<CountryId, number[]>();
  for (const id of ids) at.set(id, new Array<number>(STAT_KEYS.length).fill(0));
  const K = Object.fromEntries(STAT_KEYS.map((k, i) => [k, i])) as Record<StatKey, number>;
  const add = (country: CountryId, key: StatKey, n: number) => {
    const row = at.get(country);
    if (row) row[K[key]] = row[K[key]]! + n;
  };

  for (const sid of sortedIds(state.states)) {
    const s = state.states[sid]!;
    add(s.owner, 'workshops', s.workshops);
    add(s.owner, 'arsenals', s.arsenals);
    add(s.owner, 'factories', s.workshops + s.arsenals);
    add(s.owner, 'states', 1);
    if (land) add(s.owner, 'provinces', land.provincesOfState[sid]?.length ?? 0);
  }
  if (land) {
    // Occupied provinces count for whoever holds them.
    for (const key of Object.keys(state.control)) {
      const province = Number(key);
      const owner = state.states[land.state[province] ?? '']?.owner;
      if (owner) add(owner, 'provinces', -1);
      add(state.control[province]!, 'provinces', 1);
    }
  }
  for (const uid of sortedIds(state.units)) {
    const u = state.units[uid]!;
    add(u.owner, 'formations', 1);
    add(u.owner, 'armyStrength', u.strengthMilli);
  }
  for (const fid of sortedIds(state.fleets)) {
    const f = state.fleets[fid]!;
    let ships = 0;
    for (const kind in f.ships) ships += f.ships[kind]!;
    add(f.owner, 'warships', ships);
  }
  for (const wid of sortedIds(state.wings)) add(state.wings[wid]!.owner, 'aircraft', state.wings[wid]!.planes);
  for (const id of ids) {
    const c = state.countries[id]!;
    add(id, 'convoys', c.convoys);
    add(id, 'convoysSunk', c.convoysSunk);
    let kit = 0;
    for (const kind in c.stockpile) kit += c.stockpile[kind]!;
    add(id, 'equipment', kit);
    add(id, 'mandate', Math.floor(c.mandateMilli / 1000));
  }

  const result: Record<CountryId, number[]> = {};
  for (const id of ids) {
    const row = at.get(id)!;
    // A country with no land, armies, fleets or aircraft is gone from the map: leave it out.
    if (row[K.states] === 0 && row[K.provinces] === 0 && row[K.formations] === 0 && row[K.warships] === 0 && row[K.aircraft] === 0) continue;
    result[id] = row;
  }
  return result;
}

/** Whether a sample is due at the state's current hour. Samples fall on whole days. */
export function statsDue(history: StatsHistory, hour: number): boolean {
  if (hour % HOURS_PER_DAY !== 0) return false;
  const last = history.hours[history.hours.length - 1];
  return last === undefined || hour - last >= history.gapDays * HOURS_PER_DAY;
}

/** Adds one sample. When the history is full, every other sample is dropped first and the gap doubles. */
export function recordStats(history: StatsHistory, hour: number, sample: Record<CountryId, number[]>): void {
  if (history.hours.length >= STATS_CAP) thin(history);
  const index = history.hours.length;
  history.hours.push(hour);
  for (const id of Object.keys(sample)) {
    let rows = history.rows[id];
    if (!rows) rows = history.rows[id] = new Array(index).fill(null);
    rows.push(sample[id]!);
  }
  // Countries absent from this sample get a gap.
  for (const id of Object.keys(history.rows)) {
    const rows = history.rows[id]!;
    if (rows.length === index) rows.push(null);
  }
}

/** Keeps the oldest sample and every second one after it, and doubles the gap between samples. */
function thin(history: StatsHistory): void {
  const keep = (_: unknown, i: number) => i % 2 === 0;
  history.hours = history.hours.filter(keep);
  for (const id of Object.keys(history.rows)) {
    const rows = history.rows[id]!.filter(keep);
    if (rows.every((r) => r === null)) delete history.rows[id];
    else history.rows[id] = rows;
  }
  history.gapDays *= 2;
}

/** One country's values for one statistic, as (hour, value) points; null where it held nothing. */
export function statSeries(history: StatsHistory, country: CountryId, key: StatKey): (number | null)[] {
  const i = STAT_KEYS.indexOf(key);
  return (history.rows[country] ?? []).map((row) => (row ? row[i]! : null));
}

/** Checks that something loaded from a save looks like a stats history. */
export function isStatsHistory(value: unknown): value is StatsHistory {
  const v = value as StatsHistory;
  return !!v && typeof v.gapDays === 'number' && Array.isArray(v.hours) && typeof v.rows === 'object' && v.rows !== null;
}

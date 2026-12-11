import { HOURS_PER_DAY } from './calendar';
import { controllerOf, type LandData } from './land';
import type { CountryId, GameState } from './state';

/**
 * Who held every province over time, for the replay viewer (the map of the whole game played
 * back). Like the statistics it is NOT part of `GameState`: it is only read, never fed back
 * into the rules, so it stays out of the fingerprint and the save version.
 *
 * It holds the map at the first sample and then only what changed hands between samples. It
 * stays small to 2100 (architecture rule 9): samples start a week apart, and when the history
 * is full neighbouring samples are joined in pairs and the gap doubles.
 */
export interface ReplayHistory {
  /** Days between samples now. Doubles each time the history is thinned. */
  gapDays: number;
  /** Countries in the order they were first seen; holders are numbers into this list. */
  countries: CountryId[];
  /** Game hour of the first sample, or -1 before there is one. */
  firstHour: number;
  /** The holder of each province at the first sample, by province number (-1: nobody, sea). */
  first: number[];
  /** Later samples, oldest first: the provinces that changed hands since the one before, as province, holder pairs. */
  frames: { hour: number; changes: number[] }[];
  /** The holders at the newest sample (what the next one is compared with). */
  last: number[];
}

/** Samples kept after the first before neighbours are joined. */
export const REPLAY_CAP = 520;
/** Days between samples at the start of a game. */
export const REPLAY_FIRST_GAP_DAYS = 7;

export function newReplayHistory(): ReplayHistory {
  return { gapDays: REPLAY_FIRST_GAP_DAYS, countries: [], firstHour: -1, first: [], frames: [], last: [] };
}

export function isReplayHistory(value: unknown): value is ReplayHistory {
  const h = value as Partial<ReplayHistory> | null;
  return !!h && typeof h.gapDays === 'number' && h.gapDays > 0 && typeof h.firstHour === 'number' && Array.isArray(h.countries) && Array.isArray(h.first) && Array.isArray(h.frames) && Array.isArray(h.last) && h.last.length === h.first.length;
}

/** The hour of the newest sample, or -1 when there is none. */
export const replayEnd = (history: ReplayHistory): number => (history.frames.length > 0 ? history.frames[history.frames.length - 1]!.hour : history.firstHour);

/** Whether a sample is due at this hour. */
export function replayDue(history: ReplayHistory, hour: number): boolean {
  if (history.firstHour < 0) return true;
  return hour - replayEnd(history) >= history.gapDays * HOURS_PER_DAY;
}

/** Takes a sample: the first one records the whole map, later ones what changed hands. */
export function recordReplay(history: ReplayHistory, state: GameState, land: LandData): void {
  const index = new Map(history.countries.map((id, i) => [id, i]));
  const numberOf = (id: CountryId | undefined): number => {
    if (id === undefined) return -1;
    let n = index.get(id);
    if (n === undefined) {
      n = history.countries.length;
      history.countries.push(id);
      index.set(id, n);
    }
    return n;
  };
  const provinces = land.state.length;
  if (history.firstHour < 0 || history.first.length !== provinces) {
    const first = new Array<number>(provinces).fill(-1);
    history.countries = [];
    index.clear();
    for (let p = 1; p < provinces; p++) if (land.state[p]) first[p] = numberOf(controllerOf(state, land, p));
    history.first = first;
    history.last = [...first];
    history.firstHour = state.hour;
    history.frames = [];
    history.gapDays = REPLAY_FIRST_GAP_DAYS;
    return;
  }
  const changes: number[] = [];
  for (let p = 1; p < provinces; p++) {
    if (!land.state[p]) continue;
    const holder = numberOf(controllerOf(state, land, p));
    if (holder !== history.last[p]) {
      changes.push(p, holder);
      history.last[p] = holder;
    }
  }
  history.frames.push({ hour: state.hour, changes });
  if (history.frames.length > REPLAY_CAP) thin(history);
}

/** Joins neighbouring samples in pairs (the later holder wins) and doubles the gap. */
function thin(history: ReplayHistory): void {
  const joined: ReplayHistory['frames'] = [];
  for (let i = 0; i < history.frames.length; i += 2) {
    const a = history.frames[i]!;
    const b = history.frames[i + 1];
    if (!b) {
      joined.push(a);
      break;
    }
    const holders = new Map<number, number>();
    for (const frame of [a, b]) for (let k = 0; k < frame.changes.length; k += 2) holders.set(frame.changes[k]!, frame.changes[k + 1]!);
    const changes: number[] = [];
    for (const province of [...holders.keys()].sort((x, y) => x - y)) changes.push(province, holders.get(province)!);
    joined.push({ hour: b.hour, changes });
  }
  history.frames = joined;
  history.gapDays *= 2;
}

/** How many moments the replay can show: the first sample and every later one. */
export const replayLength = (history: ReplayHistory): number => (history.firstHour < 0 ? 0 : history.frames.length + 1);

/** The hour of moment `at` (0 is the first sample). */
export const replayHour = (history: ReplayHistory, at: number): number => (at <= 0 ? history.firstHour : history.frames[Math.min(at, history.frames.length) - 1]!.hour);

/** The holder of every province at moment `at`, as country IDs by province number ('' for nobody). */
export function replayAt(history: ReplayHistory, at: number): CountryId[] {
  const holders = [...history.first];
  const upTo = Math.min(at, history.frames.length);
  for (let f = 0; f < upTo; f++) {
    const changes = history.frames[f]!.changes;
    for (let k = 0; k < changes.length; k += 2) holders[changes[k]!] = changes[k + 1]!;
  }
  return holders.map((n) => (n < 0 ? '' : history.countries[n] ?? ''));
}

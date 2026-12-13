import { HOURS_PER_DAY } from './calendar';

/**
 * Alarm over time, for the Alarm history screen.
 *
 * Like the country statistics, this is NOT part of `GameState`: it is only read, never fed
 * back into the rules, so it stays out of the fingerprint and the save version. It is not
 * saved either; after a load it starts again from the loaded day.
 *
 * Two lists keep it small for a game running to 2100 (architecture rule 9):
 * - `recent`: one entry per day for the last `ALARM_RECENT_DAYS` days, for the list of changes.
 * - `days`/`milli`: a long series for the chart. Samples start `ALARM_FIRST_GAP_DAYS` apart;
 *   when it holds more than `ALARM_CAP` samples, every other one is dropped and the gap doubles.
 */

/** Days kept one by one. */
export const ALARM_RECENT_DAYS = 120;
/** Samples kept in the long series before it thins itself. */
export const ALARM_CAP = 240;
/** Days between long-series samples at the start of a game. */
export const ALARM_FIRST_GAP_DAYS = 3;
/** Smallest daily move that counts as a change, in thousandths (0.5 percentage points). */
export const ALARM_CHANGE_MILLI = 5;

export interface AlarmEntry {
  day: number;
  milli: number;
}

export interface AlarmLog {
  /** Days between long-series samples now. Doubles each time the series is thinned. */
  gapDays: number;
  /** One entry per day, oldest first, at most `ALARM_RECENT_DAYS`. */
  recent: AlarmEntry[];
  /** Game day of each long-series sample, oldest first. */
  days: number[];
  /** Alarm at each long-series sample, in thousandths, lined up with `days`. */
  milli: number[];
}

export function newAlarmLog(): AlarmLog {
  return { gapDays: ALARM_FIRST_GAP_DAYS, recent: [], days: [], milli: [] };
}

/** Notes Alarm for a game day. A day already noted is left alone. */
export function recordAlarm(log: AlarmLog, day: number, milli: number): void {
  const last = log.recent[log.recent.length - 1];
  if (last && last.day >= day) return;
  log.recent.push({ day, milli });
  if (log.recent.length > ALARM_RECENT_DAYS) log.recent.splice(0, log.recent.length - ALARM_RECENT_DAYS);
  const lastDay = log.days[log.days.length - 1];
  if (lastDay === undefined || day - lastDay >= log.gapDays) {
    log.days.push(day);
    log.milli.push(milli);
    if (log.days.length > ALARM_CAP) {
      log.days = log.days.filter((_, i) => i % 2 === 0);
      log.milli = log.milli.filter((_, i) => i % 2 === 0);
      log.gapDays *= 2;
    }
  }
}

/** Is a new day's entry due at this game hour? True on the first hour of a day, and when nothing is noted yet. */
export function alarmDue(log: AlarmLog, hour: number): boolean {
  return hour % HOURS_PER_DAY === 0 || log.recent.length === 0;
}

export interface AlarmChange {
  /** The day Alarm moved. */
  day: number;
  /** The day before, from which it moved. */
  from: number;
  /** How far it moved, in thousandths (negative when it fell). */
  delta: number;
  /** Alarm after the move. */
  milli: number;
}

/** The days Alarm moved by at least `min` thousandths, newest first, at most `limit` of them. */
export function alarmChanges(log: AlarmLog, min = ALARM_CHANGE_MILLI, limit = 40): AlarmChange[] {
  const out: AlarmChange[] = [];
  for (let i = log.recent.length - 1; i > 0 && out.length < limit; i--) {
    const now = log.recent[i]!;
    const before = log.recent[i - 1]!;
    const delta = now.milli - before.milli;
    if (Math.abs(delta) >= min) out.push({ day: now.day, from: before.day, delta, milli: now.milli });
  }
  return out;
}

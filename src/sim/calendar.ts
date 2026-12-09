/**
 * Converts the simulation clock (hours since 1 January 1936) to calendar dates
 * using integer arithmetic only. Valid for any year, so a game can run to 2100 and beyond.
 */

export const HOURS_PER_DAY = 24;

export interface GameDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
}

/** Days from 1970-01-01 to 1936-01-01. */
const EPOCH_1936_DAYS = -12419;

function civilFromDays(daysSince1970: number): { year: number; month: number; day: number } {
  const z = daysSince1970 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return { year, month, day };
}

/** Days from 1970-01-01 to a calendar date (the inverse of civilFromDays). */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The game hour at midnight starting a calendar date. Dates before 1936 give negative hours. */
export function hourFromDate(year: number, month: number, day: number): number {
  return (daysFromCivil(year, month, day) - EPOCH_1936_DAYS) * HOURS_PER_DAY;
}

export function dateFromHour(hour: number): GameDate {
  const dayIndex = Math.floor(hour / HOURS_PER_DAY);
  const { year, month, day } = civilFromDays(EPOCH_1936_DAYS + dayIndex);
  return { year, month, day, hour: hour - dayIndex * HOURS_PER_DAY };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatDate(date: GameDate): string {
  const hh = date.hour < 10 ? `0${date.hour}` : `${date.hour}`;
  return `${hh}:00, ${date.day} ${MONTHS[date.month - 1]} ${date.year}`;
}

/** The game hour at 00:00 on 1 January of a year. Negative for years before 1936. */
export const hourOfYear = (year: number): number => hourOfYearStart(year);

/** The game hour at 00:00 on 1 January of a year. Negative for years before 1936. */
export function hourOfYearStart(year: number): number {
  return (daysFromCivil(year, 1, 1) - EPOCH_1936_DAYS) * HOURS_PER_DAY;
}

/** Days since 1 January 1936 for a calendar date (the inverse of `dateFromHour`, by whole days). */
export function dayFromDate(year: number, month: number, day: number): number {
  return daysFromCivil(year, month, day) - EPOCH_1936_DAYS;
}

/** Days since 1 January 1936 for a "YYYY-MM-DD" text, or -1 when it cannot be read. */
export function dayFromText(text: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return m ? dayFromDate(Number(m[1]), Number(m[2]), Number(m[3])) : -1;
}

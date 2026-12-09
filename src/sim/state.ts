/**
 * The whole game lives in one serialisable object (architecture rule 2).
 * Only plain data here: no classes, functions, Maps, Sets or Dates.
 * All quantities are whole numbers (rule 6). Fractions are stored in thousandths.
 */

export const STATE_VERSION = 1;

/** Fixed-point scale: 1000 means 1.000 */
export const MILLI = 1000;

export type CountryId = string;

export interface CountryState {
  id: CountryId;
  name: string;
  /** Mandate (political currency), in thousandths. */
  mandateMilli: number;
}

export interface GameState {
  /** Save format version. Bumped whenever the shape of this object changes. */
  version: number;
  /** Hours since 00:00 on 1 January 1936. There is no upper limit. */
  hour: number;
  /** State of the simulation's own random generator. */
  rngState: number;
  /** Countries keyed by ID. Always iterate in sorted ID order (rule 7). */
  countries: Record<CountryId, CountryState>;
}

export interface NewGameOptions {
  seed: number;
  countries: ReadonlyArray<{ id: CountryId; name: string }>;
}

export function createInitialState(options: NewGameOptions): GameState {
  const countries: Record<CountryId, CountryState> = {};
  for (const c of options.countries) {
    countries[c.id] = { id: c.id, name: c.name, mandateMilli: 0 };
  }
  return {
    version: STATE_VERSION,
    hour: 0,
    rngState: options.seed >>> 0,
    countries,
  };
}

/** IDs of a record in stable, sorted order. Use this for every loop over game objects. */
export function sortedIds<T>(record: Record<string, T>): string[] {
  return Object.keys(record).sort();
}

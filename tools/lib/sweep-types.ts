// The shapes shared by the tuning sweep (tools/sweep.ts), its runner (tools/lib/sweep.ts) and its
// report (tools/lib/sweep-report.ts). A sweep plays many computer-only games for each combination of
// rule settings, with the same dice for every combination, and records what happened in each.

/** What one game of a sweep plays. */
export type SweepTest =
  /** One war from a saved world just before it (see tools/lib/quick.ts): fast, but settings only act from the cut date. */
  | { kind: 'war'; war: 'france' | 'soviet'; until?: string; saves?: number }
  /** A whole game from a start, scored against the history yardsticks (data/ai/league.json). `until` (YYYY-MM-DD) stops it on that day, and only the yardsticks due by then are judged (the pre-war ones, see PEACE_MILESTONES). */
  | { kind: 'game'; years: number; start?: '1936' | '1939'; mode?: 'historical' | 'free'; until?: string };

/** What a good result looks like for one outcome, so combinations can be ranked. */
export interface SweepGoal {
  /** Aim for this value (closer is better)... */
  target?: number;
  /** ...within this distance counts as fully on target (default 0). */
  tolerance?: number;
  /** ...or simply more / less is better. */
  better?: 'higher' | 'lower';
  /** How much this goal counts in the overall rank (default 1). */
  weight?: number;
}

export interface SweepPlan {
  name: string;
  /** One or two plain sentences: what is being tried and why. */
  description?: string;
  test: SweepTest;
  /**
   * Rule path (starting rules. or land., as for npm run quick --set) to the values to try: a list of
   * values, or a range {min, max} from which a random design draws numbers (whole numbers unless
   * "whole": false). Ranges need a random design.
   */
  settings: Record<string, unknown[] | SweepRange>;
  /**
   * grid = every combination of the listed values; random = this many combinations drawn at random
   * (spread evenly over every range and list: a Latin hypercube, so each part of each range is tried).
   */
  design?: 'grid' | { random: number; seed?: number };
  /** Also play the rules as they are, with no setting changed (default true). */
  baseline?: boolean;
  /** Games per combination; game number r uses the same dice in every combination. */
  repeats: number;
  /** The first seed (default 1). */
  seed?: number;
  /** Outcome name to what good looks like. */
  goals?: Record<string, SweepGoal>;
}

/** A range of numbers to draw from at random. */
export interface SweepRange { min: number; max: number; whole?: boolean }

export const isRange = (v: unknown): v is SweepRange => !!v && typeof v === 'object' && !Array.isArray(v) && typeof (v as SweepRange).min === 'number' && typeof (v as SweepRange).max === 'number';

/** One combination of settings. Combination 0 is the baseline (no settings) when the plan asks for one. */
export interface SweepCombo {
  id: number;
  values: Record<string, unknown>;
}

export interface OutcomeInfo {
  label: string;
  /** Unit for display, such as "days", "provinces", "%". */
  unit: string;
  /** How to read it without a goal. */
  note?: string;
}

/** One game of a sweep, one line of results.jsonl. */
export interface SweepRecord {
  /** `${combo}#${rep}`: unique in a sweep. */
  run: string;
  combo: number;
  values: Record<string, unknown>;
  rep: number;
  seed: number;
  /** Outcome name to number; null = it did not happen (e.g. the capital never fell). */
  outcomes: Record<string, number | null>;
  seconds: number;
  /** Set when the game crashed; outcomes is then empty. */
  error?: string;
  /** The why report's one-line verdict (the objective fell, or the first broken link from armies to objective). */
  why?: string;
  /** Whole games: each war followed with the diary ("DEU-FRA", "DEU-SUN", "JPN-CHN", "GBR-DEU") and its verdict. */
  whys?: Record<string, string>;
  /** What the computer did: counted refusal reasons ("DEU army.attack: <reason>") and alarm days ("DEU army.idle"), the most frequent of each. */
  behaviour?: { refused: Record<string, number>; alarms: Record<string, number> };
}

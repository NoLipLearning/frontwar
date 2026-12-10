/**
 * Optional timing of the simulation's parts, for the speed report (`npm run speed`).
 *
 * The simulation itself never reads a clock (architecture rule 6). A test tool may hand it a
 * profiler, which is told when each part of an hour or a day begins and ends and does the timing
 * itself. With no profiler set, each mark is one comparison. The profiler never sees or changes
 * the game, so a timed game plays out exactly as an untimed one.
 */
export interface Profiler {
  begin(part: string): void;
  end(part: string): void;
}

let active: Profiler | null = null;

/** Hands the simulation a profiler, or takes it away with null. */
export function setProfiler(profiler: Profiler | null): void {
  active = profiler;
}

/** Marks the start of a timed part. */
export function begin(part: string): void {
  if (active) active.begin(part);
}

/** Marks the end of a timed part. */
export function end(part: string): void {
  if (active) active.end(part);
}

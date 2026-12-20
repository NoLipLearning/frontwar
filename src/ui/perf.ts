/**
 * A light stopwatch for the interface: how long the simulation, the screens and the map take each
 * second, so lag can be measured in the real game rather than guessed. Nothing in the simulation
 * reads it: only the interface uses it, to redraw the screens less often on a slow machine.
 * `window.frontwarPerf()` in the browser's console prints what was counted since it was last asked.
 */

interface Tally { count: number; ms: number; worst: number }

const tallies = new Map<string, Tally>();
const latest = new Map<string, number>();
let since = performance.now();

/** Adds one timing (milliseconds) under a name. */
export function note(name: string, ms: number): void {
  latest.set(name, ms);
  let t = tallies.get(name);
  if (!t) { t = { count: 0, ms: 0, worst: 0 }; tallies.set(name, t); }
  t.count++;
  t.ms += ms;
  if (ms > t.worst) t.worst = ms;
}

/** The most recent timing under a name (milliseconds), 0 before the first. */
export function lastTook(name: string): number {
  return latest.get(name) ?? 0;
}

/** Counts one event (a map redraw, say) without a duration. */
export function count(name: string): void {
  note(name, 0);
}

/** Times a piece of work under a name and returns its result. */
export function timed<T>(name: string, work: () => T): T {
  const started = performance.now();
  try {
    return work();
  } finally {
    note(name, performance.now() - started);
  }
}

export interface PerfReport {
  seconds: number;
  /** Per name: times per second, milliseconds per second, the slowest single time. */
  parts: Record<string, { perSecond: number; msPerSecond: number; worstMs: number }>;
}

/** What was counted since the last reset, per second of real time. */
export function perfReport(reset = false): PerfReport {
  const now = performance.now();
  const seconds = Math.max(0.001, (now - since) / 1000);
  const parts: PerfReport['parts'] = {};
  for (const [name, t] of [...tallies.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    parts[name] = { perSecond: Math.round((t.count / seconds) * 10) / 10, msPerSecond: Math.round((t.ms / seconds) * 10) / 10, worstMs: Math.round(t.worst * 10) / 10 };
  }
  if (reset) { tallies.clear(); since = now; }
  return { seconds: Math.round(seconds * 10) / 10, parts };
}

if (typeof window !== 'undefined') {
  (window as unknown as { frontwarPerf: (reset?: boolean) => PerfReport }).frontwarPerf = (reset = true) => perfReport(reset);
}

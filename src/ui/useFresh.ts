import { useRef } from 'react';

/** Whether something worked out before may still be shown: made from the same things, and not too old. Exported for the tests. */
export function stillFresh(before: { key: readonly unknown[]; at: number } | null, key: readonly unknown[], now: number, maxAgeMs: number): boolean {
  return before !== null && now - before.at < maxAgeMs && before.key.length === key.length && before.key.every((k, i) => Object.is(k, key[i]));
}

/**
 * Something costly the screens show while the clock runs (supply lines, alerts), worked out again at most every
 * `maxAgeMs` of real time instead of at every redraw. A change in `key` always works it out afresh: put in the
 * key whatever must show at once, such as the player's own orders.
 */
export function useFresh<T>(work: () => T, key: readonly unknown[], maxAgeMs = 600): T {
  const kept = useRef<{ key: readonly unknown[]; at: number; value: T } | null>(null);
  const now = performance.now();
  if (!stillFresh(kept.current, key, now, maxAgeMs)) kept.current = { key, at: now, value: work() };
  return kept.current!.value;
}

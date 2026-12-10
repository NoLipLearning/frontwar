import type { GameState } from './state';

/** Serialises any plain value with object keys in sorted order, so equal states give equal text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

function fnv1a(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * A short fingerprint of the entire game state (architecture rule 8).
 * Two machines with the same fingerprint are in the same game. Used by replay tests
 * now and by multiplayer sync checks later.
 */
export function fingerprint(state: GameState): string {
  const text = canonicalJson(state);
  const a = fnv1a(text, 0x811c9dc5).toString(16).padStart(8, '0');
  const b = fnv1a(text, 0x9747b28c).toString(16).padStart(8, '0');
  return a + b;
}

/** A short fingerprint of any plain value, such as the rule books (saves and multiplayer compare these). */
export function valueFingerprint(value: unknown): string {
  const text = canonicalJson(value);
  return fnv1a(text, 0x811c9dc5).toString(16).padStart(8, '0') + fnv1a(text, 0x9747b28c).toString(16).padStart(8, '0');
}

/**
 * Fingerprints of each top-level part of the state (countries, states, units, fleets...).
 * Multiplayer compares these between machines, so an out-of-sync report can say which
 * part of the game differs, which points straight at the rule that went wrong.
 */
export function fingerprintParts(state: GameState): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const key of Object.keys(state).sort()) {
    parts[key] = fnv1a(canonicalJson((state as unknown as Record<string, unknown>)[key]), 0x811c9dc5).toString(16).padStart(8, '0');
  }
  return parts;
}

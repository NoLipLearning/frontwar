import type { GameState } from './state';

/**
 * Seeded random numbers owned by the simulation (architecture rule 5).
 * Uses only 32-bit integer operations, so every machine produces the same sequence.
 * The interface must never call this: doing so would change the game's future.
 */
function nextUint32(state: GameState): number {
  let t = (state.rngState + 0x6d2b79f5) >>> 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** A whole number from 0 up to, but not including, `bound`. */
export function randomInt(state: GameState, bound: number): number {
  if (!Number.isInteger(bound) || bound <= 0) {
    throw new Error(`randomInt bound must be a positive integer, got ${bound}`);
  }
  // Rejection sampling keeps the result unbiased using integers only.
  const limit = 0x100000000 - (0x100000000 % bound);
  let value = nextUint32(state);
  while (value >= limit) value = nextUint32(state);
  return value % bound;
}

/** Roll a die with the given number of sides: 1..sides. */
export function rollDie(state: GameState, sides: number): number {
  return randomInt(state, sides) + 1;
}

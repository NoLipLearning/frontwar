import type { CountryId, GameState } from './state';

/**
 * Who fights whom, looked up from the war list (`state.wars`) without reading it through each time.
 * With every colony in its ruler's wars a world war has a few thousand pairs. Kept beside the state,
 * never in it, and worked out again whenever the list is replaced (`syncWars` always makes a new
 * one) or grows.
 */
const books = new WeakMap<readonly string[], { size: number; foes: Map<CountryId, Set<CountryId>> }>();
const NOBODY: ReadonlySet<CountryId> = new Set();

function foesBook(state: GameState): Map<CountryId, Set<CountryId>> {
  const list = state.wars;
  let book = books.get(list);
  if (!book || book.size !== list.length) {
    const foes = new Map<CountryId, Set<CountryId>>();
    const add = (a: CountryId, b: CountryId) => { const set = foes.get(a); if (set) set.add(b); else foes.set(a, new Set([b])); };
    for (const war of list) {
      const [a, b] = war.split('|') as [CountryId, CountryId];
      add(a, b);
      add(b, a);
    }
    book = { size: list.length, foes };
    books.set(list, book);
  }
  return book.foes;
}

/** Every country this one is at war with, in the order of the war list. Never change the answer. */
export const foesOf = (state: GameState, country: CountryId): ReadonlySet<CountryId> => foesBook(state).get(country) ?? NOBODY;

/** Whether a country is in any war. */
export const inAnyWar = (state: GameState, country: CountryId): boolean => foesBook(state).has(country);

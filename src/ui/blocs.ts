import { overlordOf, type GameState } from '../sim';
import { pt } from './lang/peace.en';
import { countryName } from './names';

/** A country in a list, with those of its subjects that are in the same list folded under it. */
export interface Bloc {
  id: string;
  subjects: string[];
}

/** Folds the subjects in a list under their overlord when it is in the list too, so an empire is one entry and not fifty. Keeps the order of the rest. */
export function blocsOf(state: GameState, ids: readonly string[]): Bloc[] {
  const listed = new Set(ids);
  const blocs = new Map<string, Bloc>();
  const lordIn = (id: string) => { const lord = overlordOf(state, id); return lord !== '' && listed.has(lord) ? lord : ''; };
  for (const id of ids) if (!lordIn(id)) blocs.set(id, { id, subjects: [] });
  for (const id of ids) {
    const lord = lordIn(id);
    if (!lord) continue;
    const bloc = blocs.get(lord);
    if (bloc) bloc.subjects.push(id);
    else blocs.set(id, { id, subjects: [] });
  }
  return [...blocs.values()];
}

/** "United Kingdom with 48 subjects, France with 31 subjects, Poland". */
export function blocNames(state: GameState, ids: readonly string[]): string {
  return blocsOf(state, ids).map((b) => (b.subjects.length > 0 ? pt('bloc.with', { name: countryName(state, b.id), n: b.subjects.length }) : countryName(state, b.id))).join(', ');
}

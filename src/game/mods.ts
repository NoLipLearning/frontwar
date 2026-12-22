/**
 * Data-only mods: a mod changes the game's numbers and words, never its code.
 *
 * A mod is one JSON file:
 *
 *   {
 *     "id": "longer-war",                 lower case letters, digits, - and _
 *     "name": "A longer war",
 *     "version": "1.0",
 *     "description": "Factories build more slowly; armies cost more.",
 *     "changes": { "economy": { ... }, "land": { ... } },   by rule book, see BOOKS
 *     "text": { "goal.deu_rearm": "..." }                    English words by key
 *   }
 *
 * Each change is laid over its rule book: objects merge key by key, and null removes a key. A list
 * of entries with an "id" (technologies, for one) merges by id: an entry with a known id changes
 * that entry, a new id is added at the end, and `{"id": "...", "remove": true}` takes one out.
 * Any other list, and any number or text, replaces what was there. The game's own rule books go through the same step with
 * no mods, so a mod sees exactly what the game uses.
 *
 * Mods are checked before use (see `checkMod`): a mod may not change a number into text, put a
 * fraction where the game counts in whole numbers, or add an entry shaped unlike its neighbours.
 * A mod that fails is not used at all, and the Mods screen says why.
 *
 * Which mods are on is kept in the browser. The rules are put together once when the game loads,
 * so turning a mod on or off reloads the page. Saves and multiplayer carry the rules fingerprint,
 * which mods change: a save made with mods says so, and a multiplayer room only takes players
 * whose mods match the host's.
 */

/** Rule books a mod may change, by the name used in `changes`. */
export const BOOKS = ['economy', 'air', 'intel', 'land', 'events', 'population', 'difficulty', 'navy', 'research', 'peace', 'terrain', 'politics', 'diplomacy-ai', 'agendas', 'strategy'] as const;
export type BookId = (typeof BOOKS)[number];

export interface Mod {
  id: string;
  name: string;
  version: string;
  description?: string;
  changes?: Partial<Record<BookId, unknown>>;
  text?: Record<string, string>;
}

const STORE_KEY = 'frontwar.mods';
const MAX_PROBLEMS = 20;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const kind = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v);
const isObject = (v: unknown): v is Record<string, unknown> => kind(v) === 'object';

/** A list whose entries all have an id: mods change it entry by entry. */
const isIdList = (v: unknown): v is { id: string }[] => Array.isArray(v) && v.length > 0 && v.every((e) => isObject(e) && typeof e.id === 'string');

/** The patch laid over the base: objects merge, lists of entries with ids merge by id, everything else replaces, null removes. */
export function applyPatch<T>(base: T, patch: unknown): T {
  if (isIdList(base) && Array.isArray(patch) && patch.every((e) => isObject(e) && typeof e.id === 'string')) {
    const out = [...base] as Record<string, unknown>[];
    for (const entry of patch as Record<string, unknown>[]) {
      const at = out.findIndex((e) => e.id === entry.id);
      if (entry.remove === true) {
        if (at >= 0) out.splice(at, 1);
      } else if (at >= 0) out[at] = applyPatch(out[at]!, entry);
      else out.push(entry);
    }
    return out as T;
  }
  if (!isObject(patch) || !isObject(base)) return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...base };
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value === null) delete out[key];
    else out[key] = applyPatch(out[key], value);
  }
  return out as T;
}

/** Reasons a patch does not fit its book, with the path of each. */
function checkPatch(base: unknown, patch: unknown, path: string, problems: string[]): void {
  if (problems.length >= MAX_PROBLEMS || patch === null) return;
  if (base === undefined) return checkNew(patch, path, problems);
  if (kind(base) !== kind(patch)) {
    problems.push(`${path}: should be ${kind(base) === 'list' ? 'a list' : `a ${kind(base)}`}, not ${kind(patch) === 'list' ? 'a list' : `a ${kind(patch)}`}`);
    return;
  }
  if (typeof patch === 'number' && typeof base === 'number' && Number.isInteger(base) && !Number.isInteger(patch)) {
    problems.push(`${path}: the game counts this in whole numbers (fractions are in thousandths), not ${patch}`);
    return;
  }
  if (isIdList(base) && Array.isArray(patch)) {
    const like = base[0] as Record<string, unknown>;
    for (const entry of patch as unknown[]) {
      if (!isObject(entry) || typeof entry.id !== 'string') {
        problems.push(`${path}: each entry needs an "id", to say which one it changes or adds`);
        continue;
      }
      if (entry.remove === true) continue;
      const known = (base as Record<string, unknown>[]).find((e) => e.id === entry.id);
      if (!known) for (const k of Object.keys(like)) if (entry[k] === undefined) problems.push(`${path}[${entry.id}]: a new entry needs "${k}", as the others have`);
      for (const k of Object.keys(entry)) if (k !== 'remove') checkPatch((known ?? like)[k], entry[k], `${path}[${entry.id}].${k}`, problems);
    }
    return;
  }
  if (isObject(patch) && isObject(base)) {
    const siblings = Object.values(base).filter(isObject);
    const dictionary = siblings.length >= 2 && siblings.length === Object.keys(base).length;
    for (const key of Object.keys(patch)) {
      if (base[key] === undefined && dictionary && patch[key] !== null) {
        // A new entry among others alike (a new technology, goal, building): shaped like the first one.
        const like = siblings[0]!;
        const entry = patch[key];
        if (!isObject(entry)) problems.push(`${path}.${key}: a new entry here should be an object like the others`);
        else for (const k of Object.keys(like)) if (entry[k] === undefined) problems.push(`${path}.${key}: a new entry needs "${k}", as the others have`);
        if (isObject(entry)) for (const k of Object.keys(entry)) checkPatch(like[k], entry[k], `${path}.${key}.${k}`, problems);
      } else checkPatch(base[key], patch[key], `${path}.${key}`, problems);
    }
  }
}

function checkNew(value: unknown, path: string, problems: string[]): void {
  if (typeof value === 'number' && !Number.isInteger(value)) problems.push(`${path}: whole numbers only, not ${value}`);
  else if (isObject(value)) for (const k of Object.keys(value)) checkNew(value[k], `${path}.${k}`, problems);
  else if (Array.isArray(value)) value.forEach((v, i) => checkNew(v, `${path}[${i}]`, problems));
}

/** The settings a mod writes that nothing in the game reads under that name: most often a slip of the pen. */
export function modWarnings(mod: unknown, books: Record<BookId, unknown>): string[] {
  if (!isObject(mod)) return [];
  const out: string[] = [];
  for (const key of Object.keys(mod)) if (!['id', 'name', 'version', 'description', 'changes', 'text'].includes(key)) out.push(key);
  const walk = (base: unknown, patch: unknown, path: string): void => {
    if (out.length >= MAX_PROBLEMS || !isObject(base) || !isObject(patch)) return;
    // A table of like entries (technologies, buildings) takes new names; so does an empty one.
    const values = Object.values(base);
    const table = values.length === 0 || (values.length >= 2 && values.every(isObject));
    for (const key of Object.keys(patch)) {
      if (base[key] === undefined) {
        if (!table && patch[key] !== null) out.push(`${path}.${key}`);
      } else walk(base[key], patch[key], `${path}.${key}`);
    }
  };
  if (isObject(mod.changes)) for (const book of BOOKS) walk(books[book], mod.changes[book], `changes.${book}`);
  return out.slice(0, MAX_PROBLEMS);
}

/** Everything wrong with a mod against the game's own rule books; empty when it can be used. */
export function checkMod(mod: unknown, books: Record<BookId, unknown>): string[] {
  const problems: string[] = [];
  if (!isObject(mod)) return ['A mod is a JSON object with an id, a name, a version and changes'];
  const m = mod as Partial<Mod>;
  if (typeof m.id !== 'string' || !/^[a-z0-9_-]{2,40}$/.test(m.id)) problems.push('id: 2 to 40 lower case letters, digits, - or _');
  if (typeof m.name !== 'string' || m.name.trim() === '') problems.push('name: missing');
  if (typeof m.version !== 'string' || m.version.trim() === '') problems.push('version: missing');
  if (m.changes !== undefined && !isObject(m.changes)) problems.push('changes: should be an object of rule books');
  for (const book of Object.keys(m.changes ?? {})) {
    if (!(BOOKS as readonly string[]).includes(book)) problems.push(`changes.${book}: no rule book by that name (there are ${BOOKS.join(', ')})`);
    else checkPatch(books[book as BookId], (m.changes as Record<string, unknown>)[book], book, problems);
  }
  if (m.text !== undefined) {
    if (!isObject(m.text)) problems.push('text: should be an object of words by key');
    else for (const [k, v] of Object.entries(m.text)) if (typeof v !== 'string') problems.push(`text.${k}: should be words`);
  }
  return problems.slice(0, MAX_PROBLEMS);
}

export interface ModList {
  /** Every mod added in this browser, in load order. */
  mods: Mod[];
  /** IDs of the mods that are on. */
  on: string[];
}

export function readModList(): ModList {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
    const list = raw ? (JSON.parse(raw) as ModList) : { mods: [], on: [] };
    return { mods: Array.isArray(list.mods) ? list.mods : [], on: Array.isArray(list.on) ? list.on : [] };
  } catch {
    return { mods: [], on: [] };
  }
}

export function writeModList(list: ModList): boolean {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Lays every mod that is on over the books, in order; mods that fail their check are left out. */
export function applyMods(books: Record<BookId, unknown>, mods: Mod[]): { books: Record<BookId, unknown>; used: Mod[]; text: Record<string, string> } {
  let out = books;
  const used: Mod[] = [];
  const text: Record<string, string> = {};
  for (const mod of mods) {
    if (checkMod(mod, books).length > 0) continue;
    out = { ...out };
    for (const book of Object.keys(mod.changes ?? {}) as BookId[]) out[book] = applyPatch(out[book], mod.changes![book]);
    Object.assign(text, mod.text ?? {});
    used.push(mod);
  }
  return { books: out, used, text };
}

/** The mods that are on, in load order. */
export function activeMods(): Mod[] {
  const list = readModList();
  return list.mods.filter((m) => list.on.includes(m.id));
}

export type { Json };

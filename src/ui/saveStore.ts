/**
 * The save library: every saved game kept in this browser, in its database (IndexedDB), which
 * holds far more than the few megabytes of simple browser storage. Saves are named, the last few
 * autosaves and quick saves roll over, and a copy is kept from before each update of the game, so a bad update
 * can be walked back. Files can still be exported to keep them outside the browser.
 */

/** 'ironman' is the one save of an ironman game: it is written over, never added to. */
export type SaveKind = 'manual' | 'quick' | 'auto' | 'beforeUpdate' | 'ironman';

export interface SaveEntry {
  id: string;
  kind: SaveKind;
  /** Which game it belongs to, so each game keeps its own autosaves. Kept beside the save, never in the game. Absent in older saves. */
  gameId?: string;
  /** The player's name for it (manual saves), or '' for autosaves. */
  name: string;
  /** The country it was played as ('' when watching). */
  country: string;
  /** The game hour it was saved at. */
  hour: number;
  /** When it was saved, in milliseconds since 1970 (this computer's clock; never part of the game). */
  savedAt: number;
  /** The game version and rules fingerprint it was saved with. */
  game: string;
  rules: string;
  /** The save itself (`saveGame`) and its chart history. */
  text: string;
  stats: unknown;
  /** Who held the map over time, for the replay viewer. Absent in saves from before it existed. */
  replay?: unknown;
  /** The battle log. Absent in saves from before it was kept. */
  battles?: unknown;
}

/** Autosaves kept for each game; older ones are dropped as new ones are made. */
export const AUTOSAVES_KEPT = 3;
/** Autosaves kept over all games together: the oldest go first. */
export const AUTOSAVES_TOTAL = 15;
/** Quick saves kept (F5, Ctrl+S, Menu), rolled over like autosaves. */
export const QUICK_KEPT = 3;
/** The longest name a save can have. */
export const SAVE_NAME_LENGTH = 60;
/** Copies kept from before an update of the game. */
export const BEFORE_UPDATE_KEPT = 2;

const DB = 'frontwar';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser keeps no saves'));
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}

/** Every save, newest first, without the game text (cheap to list). */
export async function listSaves(): Promise<Omit<SaveEntry, 'text' | 'stats' | 'replay'>[]> {
  const all = await run<SaveEntry[]>('readonly', (s) => s.getAll() as IDBRequest<SaveEntry[]>);
  return all
    .map(({ text: _t, stats: _s, replay: _r, ...rest }) => rest)
    .sort((a, b) => b.savedAt - a.savedAt || (a.id < b.id ? 1 : -1));
}

export const getSave = (id: string) => run<SaveEntry | undefined>('readonly', (s) => s.get(id) as IDBRequest<SaveEntry | undefined>);
/** Gives a save a new name (manual saves and autosaves alike; the game inside is untouched). */
export async function renameSave(id: string, name: string): Promise<void> {
  const old = await getSave(id);
  if (old) await run('readwrite', (s) => s.put({ ...old, name: name.trim().slice(0, SAVE_NAME_LENGTH) }));
}
export const deleteSave = (id: string) => run('readwrite', (s) => s.delete(id));

/** A new game's identifier, for `SaveEntry.gameId`. */
export const newGameId = (): string => `g${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Which autosaves to drop once `saved` is kept: all but the newest `AUTOSAVES_KEPT` of its game, then the oldest
 * over `AUTOSAVES_TOTAL`. `before` is the library as it was, newest first.
 */
export function autosavesToDrop(before: readonly { id: string; kind: SaveKind; gameId?: string }[], saved: { id: string; gameId?: string }): string[] {
  const autos = before.filter((s) => s.kind === 'auto' && s.id !== saved.id);
  const drop = new Set(autos.filter((s) => s.gameId === saved.gameId).slice(AUTOSAVES_KEPT - 1).map((s) => s.id));
  for (const s of autos.filter((x) => !drop.has(x.id)).slice(AUTOSAVES_TOTAL - 1)) drop.add(s.id);
  return [...drop];
}

/**
 * Keeps a save. Autosaves roll over (the newest `AUTOSAVES_KEPT` of each game stay). The first save made
 * by a new version of the game also keeps a copy of the newest save from the version before.
 */
export async function putSave(entry: Omit<SaveEntry, 'id'>, id?: string): Promise<SaveEntry> {
  const saves = await listSaves();
  const newest = saves[0];
  if (newest && newest.game !== entry.game && !saves.some((s) => s.kind === 'beforeUpdate' && s.game === newest.game)) {
    const old = await getSave(newest.id);
    if (old) await run('readwrite', (s) => s.put({ ...old, id: `u${old.savedAt}`, kind: 'beforeUpdate' }));
    for (const s of saves.filter((x) => x.kind === 'beforeUpdate').slice(BEFORE_UPDATE_KEPT - 1)) await deleteSave(s.id);
  }
  // An ironman game keeps its one save under the same ID, so each save writes over the last.
  const saved: SaveEntry = { ...entry, name: entry.name.slice(0, SAVE_NAME_LENGTH), id: id ?? `${entry.kind[0]}${entry.savedAt}` };
  await run('readwrite', (s) => s.put(saved));
  if (entry.kind === 'auto') {
    for (const old of autosavesToDrop(saves, saved)) await deleteSave(old);
  } else if (entry.kind === 'quick') {
    for (const s of saves.filter((x) => x.kind === 'quick' && x.id !== saved.id).slice(QUICK_KEPT - 1)) await deleteSave(s.id);
  }
  return saved;
}

/** The newest save of all, for Continue on the start screen. */
export async function newestSave(): Promise<Omit<SaveEntry, 'text' | 'stats' | 'replay'> | undefined> {
  return (await listSaves())[0];
}

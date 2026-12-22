import book from '../../data/map/names-1936.json';
import { dateFromHour, sortedIds, type GameState, type WorldMap } from '../sim';

/**
 * The names the player reads. The map data and older saves carry modern names ("Thailand"); this is the
 * one place that turns them into the names of the time (data/map/names-1936.json). Nothing here touches
 * the game state, so saves, fingerprints and IDs stay as they are and old saves show the new names too.
 */
export interface PeriodName {
  /** The name in the map data and in saves. Any other name was given by the player and is kept. */
  stock: string;
  name: string;
  /** The name once a subject of 1936 answers to nobody. */
  free?: string;
  /** Names taken later, oldest first, from a day ("1939-06-24") on. */
  later?: { from: string; name: string }[];
}

export const COUNTRY_NAMES = book.countries as Record<string, PeriodName>;
export const STATE_NAMES = book.states as Record<string, string>;

/** A date as a number that sorts: 19390624. */
const dayNumber = (year: number, month: number, day: number) => year * 10000 + month * 100 + day;

function periodName(state: GameState, id: string, entry: PeriodName): string {
  if (entry.free && state.countries[id]?.overlord === '') return entry.free;
  let name = entry.name;
  if (entry.later) {
    const d = dateFromHour(state.hour);
    const today = dayNumber(d.year, d.month, d.day);
    for (const l of entry.later) {
      const [y, m, day] = l.from.split('-').map(Number);
      if (dayNumber(y!, m!, day!) <= today) name = l.name;
    }
  }
  return name;
}

/** A country's name as the player should read it today, or its ID when there is no such country. */
export function countryName(state: GameState, id: string): string {
  const country = state.countries[id];
  if (!country) return id;
  const entry = COUNTRY_NAMES[id];
  if (entry) return country.name === entry.stock ? periodName(state, id, entry) : country.name;
  // The rebels of a civil war are named after the country they split from ("Communist Thailand").
  const home = id.endsWith('_R') ? id.slice(0, -2) : '';
  const homeEntry = COUNTRY_NAMES[home];
  if (homeEntry && country.name.endsWith(` ${homeEntry.stock}`)) return country.name.slice(0, -homeEntry.stock.length) + periodName(state, home, homeEntry);
  return country.name;
}

/** Country IDs in the order of the names shown. */
export function byCountryName(state: GameState, ids: readonly string[]): string[] {
  return ids.map((id) => ({ id, name: countryName(state, id) })).sort((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1)).map((c) => c.id);
}

/** Every country that owns land today. */
export function livingCountries(state: GameState): Set<string> {
  const alive = new Set<string>();
  for (const id in state.states) alive.add(state.states[id]!.owner);
  return alive;
}

/** The name to print across the map for each country that still owns land. */
export function mapNames(state: GameState): Record<string, string> {
  const names: Record<string, string> = {};
  for (const id of livingCountries(state)) names[id] = countryName(state, id);
  return names;
}

/** A subject without a ruler of its own needs an army of at least this many formations to be offered to a player. */
export const PLAYABLE_SUBJECT_FORMATIONS = 2;

/**
 * The countries a player may pick, by name: those that own land and act for themselves in the game's data.
 * That is every country with a ruler on record (independent countries, the dominions, puppets such as
 * Manchukuo), and a subject without one only when it has an army of its own (India, the Dutch East Indies).
 * The rest of the map's countries are colonies with nothing to play.
 */
export function playableCountries(state: GameState): string[] {
  const alive = livingCountries(state);
  const armies: Record<string, number> = {};
  for (const id in state.units) armies[state.units[id]!.owner] = (armies[state.units[id]!.owner] ?? 0) + 1;
  return byCountryName(state, sortedIds(state.countries).filter((id) => {
    if (!alive.has(id)) return false;
    const p = state.politics[id];
    if (p && (p.headOfState || p.headOfGovernment)) return true;
    return state.countries[id]!.overlord !== '' && (armies[id] ?? 0) >= PLAYABLE_SUBJECT_FORMATIONS;
  }));
}

export type PickGroup = 'own' | 'other' | 'subject';

/** The playable countries under the headings of a picker: those with their own Agenda first, then the other independent ones, then subjects. */
export function pickGroups(state: GameState, agendaTrees: Record<string, string>): { group: PickGroup; ids: string[] }[] {
  const groups: Record<PickGroup, string[]> = { own: [], other: [], subject: [] };
  for (const id of playableCountries(state)) groups[agendaTrees[id] ? 'own' : state.countries[id]!.overlord ? 'subject' : 'other'].push(id);
  return (['own', 'other', 'subject'] as const).map((group) => ({ group, ids: groups[group] })).filter((g) => g.ids.length > 0);
}

const stateLabels = new Map<string, string>();
/** A state's name once the map is loaded, for text far from the map (the news); its ID before that. */
export const stateLabel = (id: string): string => stateLabels.get(id) ?? STATE_NAMES[id] ?? id;

/** Gives the map's states and countries their 1936 names, as the map is loaded. IDs stay. */
export function nameWorld(world: WorldMap): WorldMap {
  for (const s of world.states) {
    s.name = STATE_NAMES[s.id] ?? s.name;
    stateLabels.set(s.id, s.name);
  }
  for (const c of world.countries) c.name = COUNTRY_NAMES[c.id]?.name ?? c.name;
  return world;
}

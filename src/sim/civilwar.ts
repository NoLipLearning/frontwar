/**
 * Civil wars. A country whose government has lost its hold (low stability, a strong rival
 * ideology) splits in two: the rebels take a joined-up part of the country away from the capital,
 * with the troops and aircraft standing there, and fight the government as a country of their own.
 * The war ends when one side would surrender: the country is made whole again under the winner's
 * ideology. The country keeps its ID either way, so its Agenda tree and its player carry on.
 * Rules in `data/rules/peace.json` (`civilWar`).
 */
import { HOURS_PER_DAY, dayFromText } from './calendar';
import type { LandData } from './land';
import { fixCapital, mustSurrender, statesOf, surrenderTable, transfer, type PeaceRules } from './peace';
import { logEvent, shiftPopularity, type Ideology } from './politics';
import { MILLI, newCountry, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { leaveAllWars, openWar } from './wars';

export interface CivilWarRules {
  /** Smaller countries do not split. */
  minStates: number;
  /** A rival ideology at least this popular, in a country at most this stable, rises. Checked monthly, at peace. */
  minPopularityMilli: number;
  maxStabilityMilli: number;
  /** The rebels' share of the country's states is the rival's popularity, kept between these. */
  minShareMilli: number;
  maxShareMilli: number;
  /** Stability the country is brought back to when the war is over, so it does not split again at once. */
  stabilityAfterMilli: number;
  /** Popularity the winning ideology gains when the rebels win. */
  winnerPopularityMilli: number;
  /** A side in a civil war gives up when this share of the worth of its ground is in the other's hands, if that is sooner than the ordinary surrender line. Absent: the ordinary line. */
  surrenderAtMilli?: number;
  /** ...but only once the civil war has run this many days. Absent: from the start. */
  surrenderAfterDays?: number;
  /** Civil wars that begin on a set day, if the country is still at peace and not yet ruled by that ideology. */
  historical?: { country: CountryId; date: string; ideology: Ideology; shareMilli: number; armyShareMilli?: number }[];
}

/** A civil war under way. */
export interface CivilWarRecord {
  /** The country that split, and still holds the capital. */
  parent: CountryId;
  rebel: CountryId;
  ideology: Ideology;
  startDay: number;
}

/** The ID the rebels of a country fight under. */
export const rebelId = (country: CountryId): CountryId => `${country}_R`;

const warKeyOf = (a: CountryId, b: CountryId) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const atWarAtAll = (state: GameState, country: CountryId) => state.wars.some((key) => key.split('|').includes(country));

/** The civil war a country is in, as either side. */
export function civilWarOf(state: GameState, country: CountryId): CivilWarRecord | undefined {
  return state.civilWars?.find((w) => w.parent === country || w.rebel === country);
}

/**
 * The states the rebels take: they start in the state furthest overland from the capital and
 * spread to its neighbours until they hold their share. The capital's state is never theirs.
 */
export function rebelStates(state: GameState, land: LandData, country: CountryId, shareMilli: number): StateId[] {
  const owned = statesOf(state, country);
  const capital = land.state[state.countries[country]?.capital ?? 0] ?? '';
  const mine = new Set(owned);
  const walk = (from: StateId, into: (id: StateId) => boolean): StateId[] => {
    const seen = new Set([from]), order = [from];
    for (let i = 0; i < order.length; i++) {
      const near = (land.stateNeighbours[land.stateIndex[order[i]!]!] ?? []).map((n) => land.stateIds[n]!).filter((id) => mine.has(id) && !seen.has(id) && into(id)).sort();
      for (const id of near) { seen.add(id); order.push(id); }
    }
    return order;
  };
  const want = Math.max(1, Math.floor((owned.length * shareMilli) / MILLI));
  // Breadth first from the capital: the last state reached is the furthest. With no capital on the map, the last state by ID.
  const reached = mine.has(capital) ? walk(capital, () => true) : owned;
  const seed = reached[reached.length - 1];
  if (seed === undefined || seed === capital) return [];
  return walk(seed, (id) => id !== capital).slice(0, want).sort();
}

/**
 * Splits a country. Returns false when it cannot split (too small, a puppet, already split, no politics).
 * With `armyShareMilli`, the rebels take at least that share of the formations: first those standing on their land,
 * then those nearest to it (furthest overland from the capital), as when an army rises with its officers.
 */
export function startCivilWar(state: GameState, land: LandData, rules: CivilWarRules, parent: CountryId, ideology: Ideology, shareMilli: number, armyShareMilli = 0): boolean {
  const home = state.countries[parent], politics = state.politics[parent];
  if (!home || !politics || home.overlord !== '' || politics.ideology === ideology || civilWarOf(state, parent)) return false;
  if (statesOf(state, parent).length < rules.minStates) return false;
  const share = Math.min(rules.maxShareMilli, Math.max(rules.minShareMilli, shareMilli));
  const taken = rebelStates(state, land, parent, share);
  if (taken.length === 0) return false;
  const rebel = rebelId(parent);
  const part = (n: number) => Math.floor((n * share) / MILLI);

  // The rebel country: the same people, laws and knowledge under another flag.
  const name = `${ideology.charAt(0).toUpperCase()}${ideology.slice(1)} ${home.name}`;
  const fresh = newCountry({ id: rebel, name });
  fresh.research = JSON.parse(JSON.stringify(home.research)) as typeof home.research;
  for (const kind of Object.keys(home.stockpile).sort()) {
    const n = part(home.stockpile[kind] ?? 0);
    if (n > 0) { fresh.stockpile[kind] = n; home.stockpile[kind] = (home.stockpile[kind] ?? 0) - n; }
  }
  for (const kind of Object.keys(home.resourceStock).sort()) {
    const n = part(home.resourceStock[kind] ?? 0);
    if (n > 0) { fresh.resourceStock[kind] = n; home.resourceStock[kind] = (home.resourceStock[kind] ?? 0) - n; }
  }
  fresh.manpower = part(home.manpower); home.manpower -= fresh.manpower;
  fresh.recruitable = part(home.recruitable); home.recruitable -= fresh.recruitable;
  state.countries[rebel] = fresh;
  const popularity: Record<string, number> = {};
  for (const i of Object.keys(politics.popularity)) popularity[i] = 0;
  popularity[ideology] = MILLI;
  const people = part(politics.populationThousands);
  politics.populationThousands -= people;
  state.politics[rebel] = {
    ideology, headOfState: '', headOfGovernment: '', party: '', popularity: popularity as Record<Ideology, number>,
    stabilityBaseMilli: rules.stabilityAfterMilli, warSupportBaseMilli: politics.warSupportBaseMilli, laws: { ...politics.laws }, advisors: [],
    overlord: '', nextElectionDay: -1, populationThousands: people, justifying: [], warGoals: [],
  };
  // Those who backed the rising have left with it.
  politics.popularity[politics.ideology] = (politics.popularity[politics.ideology] ?? 0) + (politics.popularity[ideology] ?? 0);
  politics.popularity[ideology] = 0;
  delete state.agendas[rebel];

  // Land, and the troops and aircraft standing on it.
  const lost = new Set(taken);
  for (const id of taken) transfer(state, land, id, rebel);
  const turned = new Set<string>();
  for (const id of sortedIds(state.units)) {
    const unit = state.units[id]!;
    if (unit.owner !== parent || !lost.has(land.state[unit.province] ?? '')) continue;
    unit.owner = rebel;
    unit.path = [];
    turned.add(id);
  }
  if (armyShareMilli > 0) {
    // The rest of the rising: formations nearest the rebels' land go over until they hold their share.
    const stay = sortedIds(state.units).filter((id) => state.units[id]!.owner === parent);
    const need = Math.floor(((stay.length + turned.size) * armyShareMilli) / MILLI) - turned.size;
    if (need > 0) {
      const rank = new Map<StateId, number>();
      const capital = land.state[home.capital] ?? '';
      const order = capital ? [capital] : [];
      const seen = new Set(order);
      for (let i = 0; i < order.length; i++) {
        rank.set(order[i]!, i);
        for (const n of (land.stateNeighbours[land.stateIndex[order[i]!]!] ?? []).map((k) => land.stateIds[k]!).sort()) {
          if (!seen.has(n) && state.states[n]?.owner === parent) { seen.add(n); order.push(n); }
        }
      }
      const far = (id: string) => rank.get(land.state[state.units[id]!.province] ?? '') ?? -1;
      const pick = stay.sort((a, b) => far(b) - far(a) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, need);
      for (const id of pick) {
        const unit = state.units[id]!;
        unit.owner = rebel;
        unit.path = [];
        turned.add(id);
      }
    }
  }
  if (turned.size > 0) {
    state.marching = state.marching.filter((id) => !turned.has(id));
    for (const id of sortedIds(state.armies)) {
      const army = state.armies[id]!;
      if (army.owner === parent && army.units.some((u) => turned.has(u))) army.units = army.units.filter((u) => !turned.has(u));
    }
  }
  for (const id of sortedIds(state.wings)) {
    const wing = state.wings[id]!;
    if (wing.owner === parent && lost.has(wing.base)) { wing.owner = rebel; wing.mission = 'rest'; wing.target = ''; }
  }
  if (land.peace) fixCapital(state, land, land.peace, rebel);

  const key = warKeyOf(parent, rebel);
  if (!state.wars.includes(key)) openWar(state, rebel, parent, 'rebels');
  if (state.diplomacy.truces) delete state.diplomacy.truces[key];
  (state.civilWars ??= []).push({ parent, rebel, ideology, startDay: Math.floor(state.hour / HOURS_PER_DAY) });
  logEvent(state, 'civilWar', parent, rebel, ideology);
  return true;
}

/** Makes the country whole again. With `rebelsWon`, it comes out under the rebels' ideology. */
export function endCivilWar(state: GameState, land: LandData, rules: CivilWarRules, record: CivilWarRecord, rebelsWon: boolean): void {
  const { parent, rebel } = record;
  const home = state.countries[parent]!, gone = state.countries[rebel]!;
  for (const id of statesOf(state, rebel)) transfer(state, land, id, parent);
  for (const p of Object.keys(state.control)) {
    const holder = state.control[Number(p)]!;
    const owner = state.states[land.state[Number(p)] ?? '']?.owner;
    if ((holder === rebel || holder === parent) && owner === parent) delete state.control[Number(p)];
  }
  for (const id in state.units) if (state.units[id]!.owner === rebel) state.units[id]!.owner = parent;
  for (const id in state.wings) if (state.wings[id]!.owner === rebel) state.wings[id]!.owner = parent;
  for (const id of sortedIds(state.armies)) if (state.armies[id]!.owner === rebel) delete state.armies[id];
  for (const kind of Object.keys(gone.stockpile).sort()) home.stockpile[kind] = (home.stockpile[kind] ?? 0) + (gone.stockpile[kind] ?? 0);
  for (const kind of Object.keys(gone.resourceStock).sort()) home.resourceStock[kind] = (home.resourceStock[kind] ?? 0) + (gone.resourceStock[kind] ?? 0);
  home.manpower += gone.manpower;
  home.recruitable += gone.recruitable;
  gone.stockpile = {}; gone.resourceStock = {}; gone.manpower = 0; gone.recruitable = 0; gone.capital = 0; gone.training = []; gone.production = []; gone.construction = [];
  // The rebels' other quarrels end with them.
  leaveAllWars(state, rebel);
  const politics = state.politics[parent];
  if (politics) {
    politics.populationThousands += state.politics[rebel]?.populationThousands ?? 0;
    politics.stabilityBaseMilli = Math.max(politics.stabilityBaseMilli, rules.stabilityAfterMilli);
    if (rebelsWon) {
      shiftPopularity(politics.popularity, Object.keys(politics.popularity).sort() as Ideology[], record.ideology, rules.winnerPopularityMilli);
      politics.ideology = record.ideology;
      politics.headOfGovernment = '';
      politics.party = '';
      politics.justifying = [];
      politics.nextElectionDay = -1;
    }
  }
  if (state.politics[rebel]) state.politics[rebel]!.populationThousands = 0;
  if (land.peace) fixCapital(state, land, land.peace, parent);
  state.civilWars = (state.civilWars ?? []).filter((w) => w !== record);
  if (state.civilWars.length === 0) delete state.civilWars;
  logEvent(state, 'civilWarEnded', parent, rebel, rebelsWon ? record.ideology : politics?.ideology ?? '');
}

/**
 * The daily round, before the peace round: civil wars that are decided end, the historical ones
 * begin on their day, and once a month unstable countries at peace may split.
 */
export function dailyCivilWars(state: GameState, land: LandData): void {
  const peace: PeaceRules | undefined = land.peace;
  const rules = peace?.civilWar;
  if (!peace || !rules) return;
  if (state.civilWars && state.civilWars.length > 0) {
    const table = surrenderTable(state, land, peace);
    for (const record of [...state.civilWars]) {
      const lost = (c: CountryId) => { const line = table.get(c); return (line !== undefined && mustSurrender(peace, line)) || statesOf(state, c).length === 0; };
      const parentLost = lost(record.parent), rebelLost = lost(record.rebel);
      // A side also fighting a foreign enemy surrenders to that war's winners at the peace round instead.
      const onlyEachOther = (c: CountryId, other: CountryId) => state.wars.every((key) => !key.split('|').includes(c) || key === warKeyOf(c, other));
      if (rebelLost && onlyEachOther(record.rebel, record.parent)) endCivilWar(state, land, rules, record, false);
      else if (parentLost && onlyEachOther(record.parent, record.rebel)) endCivilWar(state, land, rules, record, true);
      else if (!state.wars.includes(warKeyOf(record.parent, record.rebel))) endCivilWar(state, land, rules, record, false);
    }
  }
  const day = Math.floor(state.hour / HOURS_PER_DAY) - 1; // the day that has just ended
  for (const planned of rules.historical ?? []) {
    if (dayFromText(planned.date) !== day || atWarAtAll(state, planned.country)) continue;
    startCivilWar(state, land, rules, planned.country, planned.ideology, planned.shareMilli, planned.armyShareMilli);
  }
  if (day % 30 !== 0) return;
  for (const id of sortedIds(state.politics)) {
    const p = state.politics[id]!;
    if (p.stabilityBaseMilli > rules.maxStabilityMilli || atWarAtAll(state, id) || civilWarOf(state, id)) continue;
    let rival: Ideology | '' = '';
    for (const i of Object.keys(p.popularity).sort() as Ideology[]) {
      if (i !== p.ideology && (p.popularity[i] ?? 0) >= rules.minPopularityMilli && (rival === '' || (p.popularity[i] ?? 0) > (p.popularity[rival] ?? 0))) rival = i;
    }
    if (rival !== '') startCivilWar(state, land, rules, id, rival, p.popularity[rival] ?? 0);
  }
}

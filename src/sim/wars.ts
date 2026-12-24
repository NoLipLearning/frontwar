/**
 * Wars as records. A war is one thing with two sides, each with a leader, the way the genre
 * treats it: countries are called into a war and fight its other side, not every enemy of every
 * friend. `GameState.conflicts` holds the records and is the only truth.
 *
 * `state.wars` (pairs "A|B"), `diplomacy.warStarters` and `diplomacy.warSince` are kept as quick
 * lookups for the many rules that only ask "are these two fighting?". They are rebuilt from the
 * records by `syncWars` after every change, so no rule may write them directly.
 *
 * Imports only state and calendar, so every other module can use it.
 */

import { HOURS_PER_DAY } from './calendar';
import { sortedIds, type CountryId, type GameState } from './state';
import type { LandData } from './land';

export type WarSide = 'attackers' | 'defenders';

/** Why a country is in a war, for the tooltip. */
export type WarReason = 'leader' | 'subject' | 'pact' | 'guarantee' | 'faction' | 'called' | 'event' | 'rebels' | 'migrated';

export interface Conflict {
  id: number;
  /** Members in the order they joined; the leader is one of them. */
  attackers: CountryId[];
  defenders: CountryId[];
  attackerLeader: CountryId;
  defenderLeader: CountryId;
  /** The day the war began. */
  sinceDay: number;
  /** The day each member joined, and why. One entry per member. */
  joined: Record<CountryId, number>;
  why: Record<CountryId, WarReason>;
  /** Last day each non-leader member had contact with the enemy (border, troops on enemy ground). */
  contact?: Record<CountryId, number>;
  /** Only the two leaders fight: nobody is called in (border wars). */
  limited?: true;
}

const today = (state: GameState) => Math.floor(state.hour / HOURS_PER_DAY);
const pair = (a: CountryId, b: CountryId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function conflictById(state: GameState, id: number): Conflict | undefined {
  return state.conflicts.find((c) => c.id === id);
}

export function sideOf(conflict: Conflict, country: CountryId): WarSide | undefined {
  if (conflict.attackers.includes(country)) return 'attackers';
  if (conflict.defenders.includes(country)) return 'defenders';
  return undefined;
}

export const otherSide = (side: WarSide): WarSide => (side === 'attackers' ? 'defenders' : 'attackers');

export function leaderOf(conflict: Conflict, side: WarSide): CountryId {
  return side === 'attackers' ? conflict.attackerLeader : conflict.defenderLeader;
}

/** The wars a country is fighting, oldest first. */
export function conflictsOf(state: GameState, country: CountryId): Conflict[] {
  return state.conflicts.filter((c) => c.attackers.includes(country) || c.defenders.includes(country));
}

/**
 * Starts a war between two countries, each alone on its side. Returns its ID.
 * Who else joins is decided by the caller (`declareWar` in politics.ts calls allies).
 */
export function openWar(state: GameState, attacker: CountryId, defender: CountryId, why: WarReason = 'leader', limited = false): number {
  const id = ++state.nextConflictId;
  const day = today(state);
  const conflict: Conflict = {
    id,
    attackers: [attacker],
    defenders: [defender],
    attackerLeader: attacker,
    defenderLeader: defender,
    sinceDay: day,
    joined: { [attacker]: day, [defender]: day },
    why: { [attacker]: why === 'leader' ? 'leader' : why, [defender]: 'leader' },
  };
  if (limited) conflict.limited = true;
  state.conflicts.push(conflict);
  syncWars(state);
  return id;
}

/**
 * Puts a country on one side of a war. Refused (false) when it is already in it, or would end up
 * fighting its own overlord or subjects. Call `syncWars` afterwards, or pass sync.
 */
export function joinWar(state: GameState, id: number, country: CountryId, side: WarSide, why: WarReason, sync = true): boolean {
  const conflict = conflictById(state, id);
  if (!conflict || !state.countries[country] || sideOf(conflict, country)) return false;
  if (!canFight(state, country)) return false;
  conflict[side].push(country);
  conflict.joined[country] = today(state);
  conflict.why[country] = why;
  if (sync) syncWars(state);
  return true;
}

/**
 * A country with no ground left has nothing to fight with, and one whose peace is being settled has
 * laid down its arms: neither is called into a war. That goes for a government in exile too: its
 * soldiers already fight under its host's flag. (Poland's was called back by its faction every
 * month, and "gave up" again a few weeks later, for years.)
 */
export function canFight(state: GameState, country: CountryId): boolean {
  if (state.conferences.some((c) => c.loser === country)) return false;
  for (const id in state.states) if (state.states[id]!.owner === country) return true;
  return false;
}

/** Takes a country out of one war. A leader who leaves hands the side to the member who joined first; a subject leads only when nobody else is left. */
export function leaveWar(state: GameState, id: number, country: CountryId, sync = true): void {
  const conflict = conflictById(state, id);
  if (!conflict) return;
  const side = sideOf(conflict, country);
  if (!side) return;
  conflict[side] = conflict[side].filter((c) => c !== country);
  delete conflict.joined[country];
  delete conflict.why[country];
  if (conflict.contact) delete conflict.contact[country];
  if (conflict[side].length === 0) {
    state.conflicts = state.conflicts.filter((c) => c.id !== id);
  } else if (leaderOf(conflict, side) === country) {
    const next = conflict[side].find((c) => !state.countries[c]?.overlord) ?? conflict[side][0]!;
    if (side === 'attackers') conflict.attackerLeader = next;
    else conflict.defenderLeader = next;
    conflict.why[next] = 'leader';
  }
  if (sync) syncWars(state);
}

/** Takes a country out of every war (it surrendered, was annexed or its rising was put down). */
export function leaveAllWars(state: GameState, country: CountryId): void {
  for (const c of conflictsOf(state, country)) leaveWar(state, c.id, country, false);
  syncWars(state);
}

/** Ends a war for everyone. */
export function endWar(state: GameState, id: number): void {
  state.conflicts = state.conflicts.filter((c) => c.id !== id);
  syncWars(state);
}

/**
 * Peace between two groups of countries (each a country with its puppets). In each war where they
 * face each other: if both leaders are in the groups the war ends; otherwise the group that does
 * not hold its side's lead makes a separate peace and leaves (group A when neither leads).
 * Returns the pairs that stopped fighting.
 */
export function makePeaceBetween(state: GameState, groupA: ReadonlySet<CountryId>, groupB: ReadonlySet<CountryId>): string[] {
  const before = new Set(state.wars);
  for (const conflict of [...state.conflicts]) {
    let aSide: WarSide | undefined;
    for (const c of groupA) aSide ??= sideOf(conflict, c);
    if (!aSide) continue;
    const bSide = otherSide(aSide);
    if (!conflict[bSide].some((c) => groupB.has(c))) continue;
    const aLeads = groupA.has(leaderOf(conflict, aSide));
    const bLeads = groupB.has(leaderOf(conflict, bSide));
    if (aLeads && bLeads) { endWar(state, conflict.id); continue; }
    const leaving = aLeads ? groupB : groupA;
    for (const c of [...leaving].sort()) leaveWar(state, conflict.id, c, false);
  }
  syncWars(state);
  return [...before].filter((k) => !state.wars.includes(k)).sort();
}

/**
 * Rebuilds the quick lookups from the records: the sorted list of fighting pairs, who started
 * each pair's fighting (the attacking side's member) and the day it began (the later of the two
 * joining days, in the oldest war that has them).
 */
export function syncWars(state: GameState): void {
  const pairs = new Map<string, { starter: CountryId; since: number }>();
  for (const conflict of state.conflicts) {
    for (const a of conflict.attackers) {
      for (const d of conflict.defenders) {
        if (a === d) continue;
        const key = pair(a, d);
        if (pairs.has(key)) continue;
        pairs.set(key, { starter: a, since: Math.max(conflict.joined[a] ?? conflict.sinceDay, conflict.joined[d] ?? conflict.sinceDay) });
      }
    }
  }
  state.wars = [...pairs.keys()].sort();
  const d = state.diplomacy;
  if (!d) return;
  const starters: Record<string, CountryId> = {};
  const since: Record<string, number> = {};
  for (const key of state.wars) {
    starters[key] = pairs.get(key)!.starter;
    since[key] = pairs.get(key)!.since;
  }
  d.warStarters = starters;
  d.warSince = since;
}

/**
 * Groups an old flat list of pairs into wars (save migration 19 -> 20). A pair joins an earlier
 * war only if that adds no pair that was not already fighting, so the result fights exactly the
 * same pairs as before.
 */
export function conflictsFromPairs(pairs: ReadonlyArray<string>, starters: Readonly<Record<string, CountryId>>, since: Readonly<Record<string, number>>, day: number): Conflict[] {
  const fighting = new Set(pairs);
  const out: Conflict[] = [];
  let id = 0;
  for (const key of [...pairs].sort()) {
    const [x, y] = key.split('|') as [CountryId, CountryId];
    const a = starters[key] === y ? y : x;
    const b = a === x ? y : x;
    const started = since[key] ?? day;
    let placed = false;
    for (const conflict of out) {
      const aIn = sideOf(conflict, a), bIn = sideOf(conflict, b);
      if (aIn === 'defenders' || bIn === 'attackers') continue;
      if (!aIn && !bIn) continue;
      // Every new pair the two would make must already be fighting.
      const newAttackers = aIn ? [] : [a];
      const newDefenders = bIn ? [] : [b];
      const ok =
        newAttackers.every((n) => conflict.defenders.every((dd) => fighting.has(pair(n, dd)))) &&
        newDefenders.every((n) => conflict.attackers.every((aa) => fighting.has(pair(n, aa))));
      if (!ok) continue;
      for (const n of newAttackers) { conflict.attackers.push(n); conflict.joined[n] = started; conflict.why[n] = 'migrated'; }
      for (const n of newDefenders) { conflict.defenders.push(n); conflict.joined[n] = started; conflict.why[n] = 'migrated'; }
      placed = true;
      break;
    }
    if (placed) continue;
    out.push({ id: ++id, attackers: [a], defenders: [b], attackerLeader: a, defenderLeader: b, sinceDay: started, joined: { [a]: started, [b]: started }, why: { [a]: 'leader', [b]: 'leader' } });
  }
  return out;
}

/** Sizes for the sanity report: wars, countries at war and the largest side. */
export function warCensus(state: GameState): { wars: number; countriesAtWar: number; largestSide: number } {
  const at = new Set<CountryId>();
  let largest = 0;
  for (const c of state.conflicts) {
    for (const m of c.attackers) at.add(m);
    for (const m of c.defenders) at.add(m);
    largest = Math.max(largest, c.attackers.length, c.defenders.length);
  }
  return { wars: state.conflicts.length, countriesAtWar: at.size, largestSide: largest };
}

/** Problems with the war records, for the sanity alarms. */
export function checkConflicts(state: GameState): string[] {
  const out: string[] = [];
  const ids = new Set<number>();
  for (const c of state.conflicts) {
    if (ids.has(c.id)) out.push(`war ${c.id} listed twice`);
    ids.add(c.id);
    if (c.id > state.nextConflictId) out.push(`war ${c.id} above the counter`);
    if (!c.attackers.includes(c.attackerLeader) || !c.defenders.includes(c.defenderLeader)) out.push(`war ${c.id} leader not on its side`);
    for (const m of c.attackers) if (c.defenders.includes(m)) out.push(`war ${c.id}: ${m} on both sides`);
    for (const m of [...c.attackers, ...c.defenders]) {
      if (!state.countries[m]) out.push(`war ${c.id}: ${m} does not exist`);
      if (c.joined[m] === undefined || c.why[m] === undefined) out.push(`war ${c.id}: ${m} has no joining record`);
    }
    if (new Set(c.attackers).size !== c.attackers.length || new Set(c.defenders).size !== c.defenders.length) out.push(`war ${c.id} lists a member twice`);
  }
  const copy = JSON.stringify(state.wars);
  const probe = { ...state, wars: [] as string[], diplomacy: undefined } as unknown as GameState;
  syncWars(probe);
  if (JSON.stringify(probe.wars) !== copy) out.push('war pairs out of step with the war records');
  return out;
}

/** Countries in at least one war, sorted. */
export function countriesAtWar(state: GameState): CountryId[] {
  const at = new Set<CountryId>();
  for (const c of state.conflicts) for (const m of [...c.attackers, ...c.defenders]) at.add(m);
  return sortedIds(Object.fromEntries([...at].map((c) => [c, 1])));
}

/**
 * Once a week: a member of a war who has had no contact with the other side (no shared border,
 * no troops on its ground, no ground held either way) for `quietDays` leaves it quietly. Leaders,
 * subjects following their overlord and members of the side leader's own faction always stay.
 */
export function weeklyWarContact(state: GameState, land: LandData, quietDays: number): void {
  if (state.conflicts.length === 0 || quietDays <= 0) return;
  const day = today(state);
  // Who touches whom this week.
  const touch = new Set<string>();
  const ownerAt = (p: number) => state.states[land.state[p] ?? '']?.owner ?? '';
  for (let i = 0; i < land.stateIds.length; i++) {
    const a = state.states[land.stateIds[i]!]?.owner;
    if (!a) continue;
    for (const j of land.stateNeighbours[i] ?? []) {
      const b = state.states[land.stateIds[j]!]?.owner;
      if (b && b !== a) touch.add(`${a}>${b}`);
    }
  }
  for (const p in state.control) {
    const holder = state.control[Number(p)]!, owner = ownerAt(Number(p));
    if (owner && owner !== holder) { touch.add(`${holder}>${owner}`); touch.add(`${owner}>${holder}`); }
  }
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    const owner = ownerAt(u.province);
    if (owner && owner !== u.owner) touch.add(`${u.owner}>${owner}`);
  }
  const leaving: Array<[number, CountryId]> = [];
  for (const conflict of state.conflicts) {
    for (const side of ['attackers', 'defenders'] as const) {
      const foes = conflict[otherSide(side)];
      const leader = leaderOf(conflict, side);
      for (const c of conflict[side]) {
        if (c === leader) continue;
        const contact = (conflict.contact ??= {});
        if (foes.some((f) => touch.has(`${c}>${f}`))) { contact[c] = day; continue; }
        const overlord = state.countries[c]?.overlord ?? '';
        if (overlord && sideOf(conflict, overlord) === side) continue;
        if (sameFactionPlain(state, c, leader)) continue;
        const last = contact[c] ?? conflict.joined[c] ?? conflict.sinceDay;
        if (day - last >= quietDays) leaving.push([conflict.id, c]);
      }
    }
  }
  for (const [id, c] of leaving) leaveWar(state, id, c, false);
  if (leaving.length > 0) syncWars(state);
}

function sameFactionPlain(state: GameState, a: CountryId, b: CountryId): boolean {
  const factions = state.diplomacy?.factions;
  if (!factions) return false;
  for (const id of sortedIds(factions)) {
    const m = factions[id]!.members;
    if (m.includes(a)) return m.includes(b);
  }
  return false;
}

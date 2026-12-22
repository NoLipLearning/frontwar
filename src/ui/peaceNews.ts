import { conferenceFor, isAlive, overlordOf, type GameState, type PeaceRecord } from '../sim';
import { pt } from './lang/peace.en';
import { countryName } from './names';

/**
 * The moments of a peace the player must not miss, worked out by comparing two looks at the game:
 * their own surrender, the terms of a peace they were part of, and the end of their country.
 * Pure: it reads the state and changes nothing.
 */
export type PeaceNews =
  /** The player's country gave up: who sits at the table, and the forces it had. */
  | { kind: 'beaten'; winners: string[]; formations: number; fleets: number; wings: number }
  /** A conference that touched the player has settled: as the loser, a winner, or a subject passed on with the loser. */
  | { kind: 'settled'; role: 'loser' | 'winner' | 'subject'; record: PeaceRecord }
  /** The player's country lost its last land without a conference. */
  | { kind: 'gone'; winner: string };

export interface PeaceLook {
  hour: number;
  player: string;
  beaten: boolean;
  alive: boolean;
  capital: number;
  treaties: string[];
  formations: number;
  fleets: number;
  wings: number;
}

export const treatyKey = (r: PeaceRecord) => `${r.hour}|${r.loser}`;

export function lookAtPeace(state: GameState, player: string): PeaceLook {
  const count = (of: Record<string, { owner: string }>) => { let n = 0; for (const id in of) if (of[id]!.owner === player) n++; return n; };
  return {
    hour: state.hour, player, beaten: conferenceFor(state, player) !== undefined, alive: isAlive(state, player), capital: state.countries[player]?.capital ?? 0,
    treaties: state.peaceLog.map(treatyKey), formations: count(state.units), fleets: count(state.fleets), wings: count(state.wings),
  };
}

/** Longer apart than this, two looks are of different games (a save was loaded). */
const JUMP_HOURS = 24 * 31;

export function peaceNews(before: PeaceLook, state: GameState, player: string, ownerAt: (province: number) => string = () => ''): PeaceNews | undefined {
  if (before.player !== player || state.hour < before.hour || state.hour - before.hour > JUMP_HOURS) return undefined;
  const seen = new Set(before.treaties);
  const fresh = [...state.peaceLog].reverse().filter((r) => r.seats && r.hour >= before.hour && !seen.has(treatyKey(r)));
  const mine = fresh.find((r) => r.loser === player);
  if (mine) return { kind: 'settled', role: 'loser', record: mine };
  const conference = conferenceFor(state, player);
  if (conference && !before.beaten) {
    const winners = [...conference.seats].sort((a, b) => b.pointsMilli - a.pointsMilli || (a.country < b.country ? -1 : 1)).map((s) => s.country);
    return { kind: 'beaten', winners, formations: before.formations, fleets: before.fleets, wings: before.wings };
  }
  if (before.alive && !isAlive(state, player)) return { kind: 'gone', winner: before.capital > 0 ? ownerAt(before.capital) : '' };
  const passed = fresh.find((r) => r.passed?.some((x) => x.country === player));
  if (passed) return { kind: 'settled', role: 'subject', record: passed };
  const won = fresh.find((r) => r.seats!.some((s) => s.country === player));
  return won ? { kind: 'settled', role: 'winner', record: won } : undefined;
}

/** What a conference decided in one line: "The peace on Poland is settled: Germany takes 5 states, it becomes a puppet of ...". */
export function treatyLine(state: GameState, record: PeaceRecord): string {
  const name = (id: string) => countryName(state, id);
  const takes = new Map<string, number>();
  for (const r of record.results) if (r.demand.kind === 'take') takes.set(r.country, (takes.get(r.country) ?? 0) + 1);
  const terms = [...takes].map(([winner, n]) => pt('terms.take', { winner: name(winner), n }));
  for (const r of record.results) {
    if (r.demand.kind === 'annex' || r.demand.kind === 'puppet') terms.push(pt(r.demand.kind === 'puppet' ? 'terms.puppet' : takes.size > 0 ? 'terms.annexRest' : 'terms.annex', { winner: name(r.country) }));
    else if (r.demand.kind === 'liberate') terms.push(pt('terms.liberate', { target: name(r.demand.country) }));
  }
  const shown = terms.length > 5 ? [...terms.slice(0, 4), pt('terms.more', { n: terms.length - 4 })] : terms;
  return pt('terms.line', { name: name(record.loser), terms: shown.length > 0 ? shown.join(', ') : pt('terms.none') });
}

/** Who a country answers to, as the panels should say it: the live record, never the one from the start of the game. */
export const overlordName = (state: GameState, country: string) => { const lord = overlordOf(state, country); return lord ? countryName(state, lord) : ''; };

import { enemyHeld, isAtWar, sortedIds, type GameState, type LandingNews, type PoliticalEvent } from '../sim';
import { t, type TextKey } from './lang/en';
import { wt } from './lang/war.en';
import type { NewsGroup, NewsMode } from './settings';
import { countryName } from './names';
import { mergeNews } from './mergeNews';
import { treatyKey, treatyLine } from './peaceNews';

export type Tone = 'war' | 'peace' | 'bad' | 'good' | 'info' | 'done';

export interface Message {
  key: string;
  hour: number;
  text: string;
  tone: Tone;
  /** It touches the player's own country. */
  mine: boolean;
  /** Worth a headline across the map, not only a line in the log. */
  big: boolean;
  /** The kind of news, for the player's choice of what to show (`settings.news`). */
  group: NewsGroup;
  /** A country the news is about, so a click can show it on the map. */
  country?: string;
  /** The place it happened, shown instead of the country when it is known. */
  province?: number;
  /** The same, when only the state is known. */
  state?: string;
  /** The screen it is about, opened by a click when no place is known. */
  screen?: 'agenda' | 'research' | 'navy';
}

const GROUPS: Partial<Record<PoliticalEvent['kind'], NewsGroup>> = {
  war: 'wars', joinedWar: 'wars', civilWar: 'wars', uprising: 'wars',
  civilWarEnded: 'peace', borderPeace: 'peace', peaceOffered: 'peace', peaceRefused: 'peace', whitePeace: 'peace', annexed: 'peace', landCeded: 'peace',
  declined: 'treaties', noAnswer: 'treaties', treaty: 'treaties', treatyBroken: 'treaties', guarantee: 'treaties', factionCreated: 'treaties', factionJoined: 'treaties',
  demand: 'threats', demandRefused: 'threats', demandMet: 'threats', justify: 'threats', warGoal: 'threats',
};
/** The kind of news an event is. */
export const newsGroup = (kind: PoliticalEvent['kind']): NewsGroup => GROUPS[kind] ?? 'other';

/** Applies the player's choices: hidden kinds are dropped, log-only kinds lose their headline. */
export function filterNews(messages: Message[], news: Record<NewsGroup, NewsMode>): Message[] {
  return messages.filter((m) => news[m.group] !== 'off').map((m) => (news[m.group] === 'log' && m.big ? { ...m, big: false } : m));
}

/** What of the state the messages are worked out from: kept from one look to the next. */
export interface Seen {
  lastEvent: string;
  wars: Record<number, string>;
  conferences: string[];
  /** The player's ships by class, fleets by ID, and states wholly in enemy hands. */
  ships: Record<string, number>;
  fleets: Record<string, Record<string, number>>;
  lost: string[];
  /** Whose losses these are. */
  player: string;
  /** The hour looked at: landing reports from later are new. */
  hour: number;
  /** Peace conferences settled so far that the game still remembers. */
  treaties: string[];
}

/** Names of places for the messages, from the map. */
export interface PlaceNames {
  state: (id: string) => string;
  province: (id: number) => string;
}
const NO_NAMES: PlaceNames = { state: (id) => id, province: () => '' };

const sig = (e: PoliticalEvent | undefined) => (e ? `${e.day}|${e.kind}|${e.a}|${e.b}|${e.detail}` : '');

const TONES: Partial<Record<PoliticalEvent['kind'], Tone>> = {
  war: 'war', joinedWar: 'war', civilWar: 'war', uprising: 'war', treatyBroken: 'bad', declined: 'bad', noAnswer: 'bad', demand: 'bad', demandRefused: 'bad', justify: 'bad', warGoal: 'bad',
  civilWarEnded: 'peace', borderPeace: 'peace', whitePeace: 'peace', peaceRefused: 'bad', treaty: 'good', demandMet: 'good', guarantee: 'good', factionCreated: 'good', factionJoined: 'good',
};
/** News the whole world hears as a headline; the rest is a headline only when it touches the player. */
const WORLD_NEWS: PoliticalEvent['kind'][] = ['war', 'civilWar', 'civilWarEnded', 'borderPeace', 'treatyBroken', 'annexed', 'landCeded'];
/** Too small for the log unless it is about the player. */
const SMALL: PoliticalEvent['kind'][] = ['law', 'advisor', 'declined', 'noAnswer'];
/** News that is good for the second country named and bad for the first. */
const GAINS: PoliticalEvent['kind'][] = ['annexed', 'landCeded'];

export function look(state: GameState, player = ''): Seen {
  const wars: Record<number, string> = {};
  const name = (id: string) => countryName(state, id);
  for (const c of state.conflicts) wars[c.id] = `${name(c.attackerLeader)}|${name(c.defenderLeader)}|${[...c.attackers, ...c.defenders].join(',')}`;
  const ships: Seen['ships'] = {}, fleets: Seen['fleets'] = {};
  for (const id of sortedIds(state.fleets)) {
    const f = state.fleets[id]!;
    if (f.owner !== player) continue;
    fleets[id] = { ...f.ships };
    for (const kind in f.ships) ships[kind] = (ships[kind] ?? 0) + f.ships[kind]!;
  }
  const lost = player === '' ? [] : sortedIds(state.states).filter((id) => state.states[id]!.owner === player && enemyHeld(state, id));
  return { ships, fleets, lost, player, hour: state.hour, lastEvent: sig(state.diplomacy.events[state.diplomacy.events.length - 1]), wars, conferences: state.conferences.map((c) => c.loser), treaties: state.peaceLog.map(treatyKey) };
}

/**
 * What happened between two looks at the game: the news the simulation records, wars that ended
 * and countries that gave up. Pure: it reads the state and changes nothing.
 */
export function messagesSince(before: Seen, state: GameState, player: string, line: (state: GameState, e: PoliticalEvent) => string, names: PlaceNames = NO_NAMES): Message[] {
  const out: Message[] = [];
  const events = state.diplomacy.events;
  let from = events.length;
  while (from > 0 && sig(events[from - 1]) !== before.lastEvent) from--;
  // The last news seen has dropped off the list (or there was none): everything on it is new, but never a whole old list.
  const fresh = mergeNews(before.lastEvent === '' || from > 0 ? events.slice(from) : events.slice(-5), (c) => (c === player ? 0 : state.countries[c]?.overlord ? 2 : 1));
  for (const e of fresh) {
    const mine = e.a === player || e.b === player;
    if (SMALL.includes(e.kind) && !mine) continue;
    out.push({ key: `e${sig(e)}`, hour: e.day * 24, text: line(state, e), tone: GAINS.includes(e.kind) && mine ? (e.b === player ? 'good' : 'bad') : TONES[e.kind] ?? 'info', mine, big: mine || WORLD_NEWS.includes(e.kind) || (e.kind === 'joinedWar' && !state.countries[e.a]?.overlord && isAtWar(state, e.a, player)), group: newsGroup(e.kind), country: e.a === player ? e.b : e.a });
  }
  const name = (id: string) => countryName(state, id);
  for (const loser of state.conferences.map((c) => c.loser)) {
    if (before.conferences.includes(loser)) continue;
    out.push({ key: `s${loser}${state.hour}`, hour: state.hour, text: wt(loser === player ? 'msg.surrenderYou' : 'msg.surrender', { name: name(loser) }), tone: loser === player ? 'bad' : 'peace', mine: loser === player, big: true, group: 'peace', country: loser });
  }
  for (const r of state.peaceLog) {
    // Border wars tell their own news; `seats` marks a peace conference.
    if (!r.seats || before.treaties.includes(treatyKey(r))) continue;
    const mine = r.loser === player || r.seats.some((s) => s.country === player) || !!r.passed?.some((x) => x.country === player);
    out.push({ key: `t${treatyKey(r)}`, hour: r.hour, text: treatyLine(state, r), tone: r.loser === player ? 'bad' : 'peace', mine, big: true, group: 'peace', country: r.loser });
  }
  const now = new Set(state.conflicts.map((c) => c.id));
  for (const id in before.wars) {
    if (now.has(Number(id))) continue;
    const [a, b, members] = before.wars[id]!.split('|');
    const mine = (members ?? '').split(',').includes(player);
    out.push({ key: `p${id}`, hour: state.hour, text: wt('msg.peace', { a: a ?? '', b: b ?? '' }), tone: 'peace', mine, big: true, group: 'peace' });
  }
  out.push(...lossesSince(before, state, player, names));
  return out;
}

const shipWords = (ships: Record<string, number>) =>
  Object.keys(ships).filter((k) => ships[k]! > 0).sort().map((k) => `${ships[k]} ${t(`ship.${k}${ships[k] === 1 ? '' : '.many'}` as TextKey)}`).join(', ');

/** The player's own setbacks: ships and fleets sunk, states overrun, and how its landings went. */
function lossesSince(before: Seen, state: GameState, player: string, names: PlaceNames): Message[] {
  const out: Message[] = [];
  // Another country has been taken in hand since the last look: nothing of its own was lost.
  if (before.player !== player) return out;
  const now = look(state, player);
  const add = (key: string, text: string, province?: number, tone: Tone = 'bad') => out.push({ key: `${key}${state.hour}`, hour: state.hour, text, tone, mine: true, big: true, group: 'other', province });
  // Counted over the whole navy, so splitting and joining fleets is never taken for a loss.
  const sunk: Record<string, number> = {};
  for (const kind in before.ships) { const n = before.ships[kind]! - (now.ships[kind] ?? 0); if (n > 0) sunk[kind] = n; }
  if (Object.keys(sunk).length > 0) {
    // A fleet that is gone with no more ships than were lost went down whole.
    const gone = sortedIds(before.fleets).filter((id) => !now.fleets[id] && Object.keys(before.fleets[id]!).every((k) => before.fleets[id]![k]! <= (sunk[k] ?? 0)));
    for (const id of gone) {
      add(`f${id}`, wt('msg.fleetSunk', { fleet: t('fleet.name', { n: Number(id.slice(1)) }), ships: shipWords(before.fleets[id]!) }));
      for (const k in before.fleets[id]!) sunk[k] = Math.max(0, (sunk[k] ?? 0) - before.fleets[id]![k]!);
    }
    const rest = shipWords(sunk);
    if (rest) add('ships', wt('msg.shipsLost', { ships: rest }));
  }
  const fallen = now.lost.filter((id) => !before.lost.includes(id));
  if (fallen.length > 0) add('land', wt('msg.landLost', { n: fallen.length, states: fallen.slice(0, 4).map(names.state).join(', '), more: fallen.length > 4 ? wt('msg.landMore', { n: fallen.length - 4 }) : '' }));
  // One line for all the formations that failed together at one place.
  const groups = new Map<string, LandingNews[]>();
  for (const l of state.landingNews ?? []) {
    if (l.country !== player || l.hour < before.hour) continue;
    const key = `l${l.hour}|${l.target}|${l.outcome}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  for (const [key, list] of groups) add(key, wt(`msg.landing.${list[0]!.outcome}`, { n: list.length, place: names.province(list[0]!.target) }), list[0]!.target, list[0]!.outcome === 'stormed' ? 'good' : list[0]!.outcome === 'storming' ? 'war' : 'bad');
  return out;
}

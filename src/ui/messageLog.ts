import type { GameState, PoliticalEvent } from '../sim';
import { wt } from './lang/war.en';
import type { NewsGroup, NewsMode } from './settings';
import { countryName } from './names';
import { treatyKey, treatyLine } from './peaceNews';

export type Tone = 'war' | 'peace' | 'bad' | 'good' | 'info';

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
}

const GROUPS: Partial<Record<PoliticalEvent['kind'], NewsGroup>> = {
  war: 'wars', joinedWar: 'wars', civilWar: 'wars', uprising: 'wars',
  civilWarEnded: 'peace', borderPeace: 'peace', peaceOffered: 'peace', peaceRefused: 'peace', whitePeace: 'peace',
  treaty: 'treaties', treatyBroken: 'treaties', guarantee: 'treaties', factionCreated: 'treaties', factionJoined: 'treaties',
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
  /** Peace conferences settled so far that the game still remembers. */
  treaties: string[];
}

const sig = (e: PoliticalEvent | undefined) => (e ? `${e.day}|${e.kind}|${e.a}|${e.b}|${e.detail}` : '');

const TONES: Partial<Record<PoliticalEvent['kind'], Tone>> = {
  war: 'war', joinedWar: 'war', civilWar: 'war', uprising: 'war', treatyBroken: 'bad', demand: 'bad', demandRefused: 'bad', justify: 'bad', warGoal: 'bad',
  civilWarEnded: 'peace', borderPeace: 'peace', whitePeace: 'peace', peaceRefused: 'bad', treaty: 'good', demandMet: 'good', guarantee: 'good', factionCreated: 'good', factionJoined: 'good',
};
/** News the whole world hears as a headline; the rest is a headline only when it touches the player. */
const WORLD_NEWS: PoliticalEvent['kind'][] = ['war', 'civilWar', 'civilWarEnded', 'borderPeace', 'treatyBroken'];
/** Too small for the log unless it is about the player. */
const SMALL: PoliticalEvent['kind'][] = ['law', 'advisor'];

export function look(state: GameState): Seen {
  const wars: Record<number, string> = {};
  const name = (id: string) => countryName(state, id);
  for (const c of state.conflicts) wars[c.id] = `${name(c.attackerLeader)}|${name(c.defenderLeader)}|${[...c.attackers, ...c.defenders].join(',')}`;
  return { lastEvent: sig(state.diplomacy.events[state.diplomacy.events.length - 1]), wars, conferences: state.conferences.map((c) => c.loser), treaties: state.peaceLog.map(treatyKey) };
}

/**
 * What happened between two looks at the game: the news the simulation records, wars that ended
 * and countries that gave up. Pure: it reads the state and changes nothing.
 */
export function messagesSince(before: Seen, state: GameState, player: string, line: (state: GameState, e: PoliticalEvent) => string): Message[] {
  const out: Message[] = [];
  const events = state.diplomacy.events;
  let from = events.length;
  while (from > 0 && sig(events[from - 1]) !== before.lastEvent) from--;
  // The last news seen has dropped off the list (or there was none): everything on it is new, but never a whole old list.
  const fresh = before.lastEvent === '' || from > 0 ? events.slice(from) : events.slice(-5);
  for (const e of fresh) {
    const mine = e.a === player || e.b === player;
    if (SMALL.includes(e.kind) && !mine) continue;
    out.push({ key: `e${sig(e)}`, hour: e.day * 24, text: line(state, e), tone: TONES[e.kind] ?? 'info', mine, big: mine || WORLD_NEWS.includes(e.kind), group: newsGroup(e.kind), country: e.a === player ? e.b : e.a });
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
  return out;
}

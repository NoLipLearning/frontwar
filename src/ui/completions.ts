import { sortedIds, treeOf, type AgendaBook, type GameState } from '../sim';
import { agendaWords } from './agendaText';
import { designName } from './FormationsPanel';
import { at } from './lang/agendas.en';
import { t, type TextKey } from './lang/en';
import { rt } from './lang/research.en';
import { wt } from './lang/war.en';
import type { Message, Tone } from './messageLog';

/**
 * What the player's own country has finished, won or handed over between two looks at the game: Agenda
 * goals, technologies, buildings, formations, ships and states. Worked out by comparing the two looks, so
 * nothing is stored in the game. All of one kind since the last look (a day, or more at high speed) is one line.
 */
export interface OwnSeen {
  player: string;
  goals: string[];
  techs: string[];
  /** Levels of each kind of building in every state the country owns, by state. */
  buildings: Record<string, Record<string, number>>;
  /** The last formation raised by anyone: later ones are new. */
  lastUnit: number;
  ships: Record<string, number>;
  convoys: number;
  /** A convoy was on the slips. */
  convoyBuilding: boolean;
  /** States of others it holds in full. */
  taken: string[];
}

/** What the news needs to know besides the state. */
export interface CompletionNames {
  state: (id: string) => string;
  agendas?: AgendaBook;
}

const LEVELS = { workshop: 'workshops', arsenal: 'arsenals', shipyard: 'shipyards', infrastructure: 'infrastructure', fort: 'forts', antiAir: 'antiAir', coastalFort: 'coastalForts', radar: 'radar', refinery: 'refineries' } as const;
/** Ships whose launch is a headline. */
const CAPITAL_SHIPS = ['battleship', 'battlecruiser', 'carrier'];
/** Places named in one line before the rest are only counted. */
const NAMED = 4;

export function ownLook(state: GameState, player: string): OwnSeen {
  const me = state.countries[player];
  const out: OwnSeen = { player, goals: [...(state.agendas[player]?.done ?? [])], techs: [...(me?.research.done ?? [])], buildings: {}, lastUnit: state.nextUnitId, ships: {}, convoys: me?.convoys ?? 0, convoyBuilding: me?.shipQueue?.some((s) => s.kind === 'convoy') ?? false, taken: [] };
  for (const id in state.states) {
    const s = state.states[id]!;
    if (s.owner !== player) continue;
    const levels: Record<string, number> = { airfield: state.airfields[id] ?? 0 };
    for (const kind of Object.keys(LEVELS) as (keyof typeof LEVELS)[]) levels[kind] = s[LEVELS[kind]] ?? 0;
    out.buildings[id] = levels;
  }
  for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    if (fleet.owner === player) for (const kind in fleet.ships) out.ships[kind] = (out.ships[kind] ?? 0) + fleet.ships[kind]!;
  }
  out.taken = sortedIds(state.occupation).filter((id) => state.occupation[id]!.occupier === player && state.states[id]?.owner !== player);
  return out;
}

/** The news of the player's own country since the last look. Pure: it reads the state and changes nothing. */
export function completionsSince(before: OwnSeen, state: GameState, names: CompletionNames): Message[] {
  const { player } = before;
  const now = ownLook(state, player);
  const out: Message[] = [];
  const add = (kind: string, text: string, more: Partial<Message> = {}) => out.push({ key: `own|${kind}|${state.hour}|${text}`, hour: state.hour, text, tone: 'done' as Tone, mine: true, big: false, group: 'own', ...more });
  const fresh = (a: string[], b: string[]) => { const old = new Set(a); return b.filter((x) => !old.has(x)); };
  const places = (ids: string[]) => `${ids.slice(0, NAMED).map(names.state).join(', ')}${ids.length > NAMED ? wt('own.more', { n: ids.length - NAMED }) : ''}`;

  const goals = fresh(before.goals, now.goals);
  if (goals.length > 0) {
    const tree = names.agendas && treeOf(names.agendas, player);
    const words = names.agendas && agendaWords(state, names.agendas, player, names.state);
    for (const id of goals) {
      const reward = words ? (tree?.goals.find((g) => g.id === id)?.effects ?? []).flatMap(words.describeEffect).join('; ') : '';
      add('goal', wt(reward ? 'own.goal' : 'own.goalPlain', { name: at(`goal.${id}`), reward }), { big: true, screen: 'agenda' });
    }
  }
  const techs = fresh(before.techs, now.techs);
  if (techs.length > 0) add('tech', wt('own.tech', { n: techs.length, list: techs.map((id) => rt(`tech.${id}`)).join(', ') }), { big: true, screen: 'research' });

  // Buildings: only in states held at both looks, so land that changes hands is not taken for building.
  const built: string[] = [];
  let site = '';
  for (const id of sortedIds(now.buildings)) {
    const old = before.buildings[id];
    if (!old) continue;
    for (const kind of Object.keys(now.buildings[id]!)) {
      const n = now.buildings[id]![kind]! - (old[kind] ?? 0);
      if (n <= 0) continue;
      site ||= id;
      built.push(wt('own.builtAt', { what: `${n > 1 ? `${n} × ` : ''}${t(`building.${kind}` as TextKey)}`, place: names.state(id) }));
    }
  }
  if (built.length > 0) add('built', wt('own.built', { list: `${built.slice(0, NAMED).join(', ')}${built.length > NAMED ? wt('own.more', { n: built.length - NAMED }) : ''}` }), { state: site });

  const raised: Record<string, number> = {};
  let province = 0, count = 0;
  for (let n = before.lastUnit + 1; n <= state.nextUnitId; n++) {
    const unit = state.units[`U${String(n).padStart(7, '0')}`];
    if (unit?.owner !== player) continue;
    raised[unit.formation] = (raised[unit.formation] ?? 0) + 1;
    province ||= unit.province;
    count++;
  }
  if (count > 0) add('units', wt('own.units', { n: count, list: Object.keys(raised).sort().map((id) => `${raised[id]} × ${designName(state, id)}`).join(', ') }), { province });

  const launched: string[] = [];
  let capital = false;
  for (const kind of Object.keys(now.ships).sort()) {
    const n = now.ships[kind]! - (before.ships[kind] ?? 0);
    if (n <= 0) continue;
    launched.push(`${n} ${t(`ship.${kind}${n === 1 ? '' : '.many'}` as TextKey)}`);
    capital ||= CAPITAL_SHIPS.includes(kind);
  }
  if (launched.length > 0) add('ships', wt('own.ships', { list: launched.join(', ') }), { big: capital, screen: 'navy' });
  if (before.convoyBuilding && now.convoys > before.convoys) add('convoys', wt('own.convoys', { n: now.convoys - before.convoys }), { screen: 'navy' });

  const gained = fresh(Object.keys(before.buildings), sortedIds(now.buildings));
  const given = fresh(Object.keys(now.buildings), sortedIds(before.buildings)).filter((id) => state.states[id]);
  if (gained.length > 0) add('gained', wt('own.gained', { n: gained.length, list: places(gained) }), { big: true, state: gained[0] });
  if (given.length > 0) add('given', wt('own.given', { n: given.length, list: places(given) }), { big: true, tone: 'bad', state: given[0] });
  const taken = fresh(before.taken, now.taken);
  if (taken.length > 0) add('taken', wt('own.taken', { n: taken.length, list: places(taken) }), { big: true, state: taken[0] });
  return out;
}

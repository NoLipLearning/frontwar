import { dayFromText, HOURS_PER_DAY } from './calendar';
import { MILLI, type CountryId, type GameState } from './state';
import { atWar, type LandData } from './land';
import { underTreaty } from './treaties';

/**
 * History as data beside the rules: the Timeline layer. An anchor is a dated wish ("France's
 * capital falls between April and September 1940"). `anchorStatus` works out from the game state
 * alone, with nothing stored, whether it is early, on schedule, behind, done or no longer
 * possible; a campaign anchor that is behind gives its country pressure against the enemy, which
 * the computer's armies turn into willingness to attack and a bigger main effort. The same
 * tests are the yardsticks of `npm run league` (tools/league.ts). Rules in data/ai/anchors.json.
 */

export type AnchorTest =
  | { type: 'ownedBy'; state: string; country: string }
  | { type: 'atWar'; a: string; b: string }
  | { type: 'treaty'; a: string; b: string }
  | { type: 'exists'; country: string }
  | { type: 'gone'; country: string }
  /** The country's capital is held (or owned) by someone else, or the country is gone. */
  | { type: 'capitalLost'; country: string }
  /** The country or its subjects hold at least half the provinces of a state, owned or occupied. */
  | { type: 'controls'; country: string; state: string }
  /** The country is ruled by one of these ideologies. */
  | { type: 'ideology'; country: string; ideologies: string[] };

export interface Anchor {
  id: string;
  text: string;
  /** The country that should do it. */
  country: CountryId;
  /** The enemy its armies fight to bring it about. Absent: the anchor is only measured, never steered. */
  enemy?: CountryId;
  test: AnchorTest;
  /** First day it should be true, as YYYY-MM-DD. */
  from: string;
  /** The day it happened in history: pressure starts after it. */
  ideal: string;
  /** Last day it should be true; at this day the pressure is at its full strength. */
  by: string;
  /** Pressure at the deadline, in thousandths (0 to 1000). */
  strength: number;
  /** All must hold for the anchor to apply: when the world has gone another way it lapses. */
  requires?: AnchorTest[];
}

export interface AnchorLevers {
  /** At full pressure the odds an army wants before it attacks are cut by this share. */
  oddsCutMilli: number;
  /** At full pressure the share of the plan an army waits for is cut by this share. */
  planningCutMilli: number;
  /** At full pressure the main effort asks for this much more of its wanted formations. */
  mainWantAddMilli: number;
  /** At full pressure formations kept to hold quiet fronts are cut by this share. */
  holdCutMilli: number;
  /** The last resort: extra attack (thousandths) at full pressure for formations fighting the anchor's enemy. */
  backstopAttackMilli: number;
  /** Pressure at which the last resort starts, and at which it is at its full value. */
  backstopFromMilli: number;
  backstopFullMilli: number;
}

export interface AnchorBook {
  levers: AnchorLevers;
  anchors: Anchor[];
}

export type AnchorState = 'wait' | 'on' | 'behind' | 'done' | 'lapsed';

export interface AnchorReading {
  anchor: Anchor;
  state: AnchorState;
  /** Thousandths: 0 until the ideal day has passed, then rising to the anchor's strength at its deadline. */
  pressureMilli: number;
}

const owns = (state: GameState, country: string) => {
  for (const id in state.states) if (state.states[id]!.owner === country) return true;
  return false;
};

/** Whether the test holds in this game state. `land` is needed only for `capitalLost` and `controls`. */
export function anchorHolds(state: GameState, test: AnchorTest, land?: LandData): boolean {
  switch (test.type) {
    case 'capitalLost': {
      if (!owns(state, test.country)) return true;
      const capital = state.countries[test.country]?.capital ?? 0;
      if (!land || capital === 0) return false;
      const owner = state.states[land.state[capital] ?? '']?.owner;
      return owner !== undefined && (state.control[capital] ?? owner) !== test.country;
    }
    case 'controls': {
      if (!land) return false;
      const provinces = land.provincesOfState[test.state] ?? [];
      const ours = (c: string | undefined) => c !== undefined && (c === test.country || state.countries[c]?.overlord === test.country);
      const held = provinces.filter((p) => ours(state.control[p] ?? state.states[test.state]?.owner)).length;
      return provinces.length > 0 && held * 2 >= provinces.length;
    }
    case 'ownedBy': return state.states[test.state]?.owner === test.country;
    case 'atWar': return atWar(state, test.a, test.b);
    case 'treaty': return underTreaty(state, test.a, test.b);
    case 'exists': return owns(state, test.country);
    case 'gone': return !owns(state, test.country);
    case 'ideology': return test.ideologies.includes(state.politics[test.country]?.ideology ?? '');
  }
}

/** One anchor read on a day (days since 1 January 1936). */
export function readAnchor(state: GameState, anchor: Anchor, land: LandData | undefined, day: number): AnchorReading {
  if (anchorHolds(state, anchor.test, land)) return { anchor, state: 'done', pressureMilli: 0 };
  if (anchor.requires && !anchor.requires.every((t) => anchorHolds(state, t, land))) return { anchor, state: 'lapsed', pressureMilli: 0 };
  const from = dayFromText(anchor.from), ideal = dayFromText(anchor.ideal), by = dayFromText(anchor.by);
  if (day < from) return { anchor, state: 'wait', pressureMilli: 0 };
  if (day <= ideal) return { anchor, state: 'on', pressureMilli: 0 };
  const span = Math.max(1, by - ideal);
  const pressureMilli = Math.min(anchor.strength, Math.trunc((anchor.strength * (day - ideal)) / span));
  return { anchor, state: 'behind', pressureMilli };
}

export function readAnchors(state: GameState, book: AnchorBook, land: LandData | undefined, day = Math.floor(state.hour / HOURS_PER_DAY)): AnchorReading[] {
  return book.anchors.map((a) => readAnchor(state, a, land, day));
}

/**
 * The pressure on each enemy of a country, from its campaign anchors that are behind schedule,
 * the strongest of them. Empty for a country with none.
 */
export function anchorPressure(state: GameState, book: AnchorBook | undefined, land: LandData | undefined, country: CountryId): Record<CountryId, number> {
  const out: Record<CountryId, number> = {};
  if (!book) return out;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  for (const anchor of book.anchors) {
    if (anchor.country !== country || !anchor.enemy) continue;
    const reading = readAnchor(state, anchor, land, day);
    if (reading.state === 'behind' && reading.pressureMilli > (out[anchor.enemy] ?? 0)) out[anchor.enemy] = reading.pressureMilli;
  }
  return out;
}

/** The extra attack the last resort gives at a pressure: nothing below `backstopFromMilli`, the full value at `backstopFullMilli`. */
export function backstopAttack(levers: AnchorLevers, pressureMilli: number): number {
  if (pressureMilli <= levers.backstopFromMilli) return 0;
  const span = Math.max(1, levers.backstopFullMilli - levers.backstopFromMilli);
  return Math.trunc((levers.backstopAttackMilli * Math.min(span, pressureMilli - levers.backstopFromMilli)) / span);
}

/** Share of a lever's full effect that a pressure gives, in thousandths of the lever. */
export const leverShare = (milli: number, pressureMilli: number): number => Math.trunc((milli * Math.max(0, Math.min(MILLI, pressureMilli))) / MILLI);

/** Anchors checked for broken data: unknown dates, deadlines before the ideal day, strengths out of range. */
export function checkAnchorBook(book: AnchorBook): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const a of book.anchors) {
    if (seen.has(a.id)) problems.push(`${a.id}: used twice`);
    seen.add(a.id);
    const from = dayFromText(a.from), ideal = dayFromText(a.ideal), by = dayFromText(a.by);
    if (from < 0 || ideal < 0 || by < 0) problems.push(`${a.id}: a date is not YYYY-MM-DD`);
    else if (!(from <= ideal && ideal <= by)) problems.push(`${a.id}: dates must run from, ideal, by`);
    if (!Number.isInteger(a.strength) || a.strength < 0 || a.strength > MILLI) problems.push(`${a.id}: strength must be 0 to 1000`);
  }
  return problems;
}

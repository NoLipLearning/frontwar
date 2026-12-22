import { isPlayer } from './options';
import { HOURS_PER_DAY } from './calendar';
import type { Modifiers } from './agenda';
import { freeSlots, type EconomyRules } from './economy';
import { applyWorldEffect, demandEventId, ownsLand, transferStates, wouldYield, type EffectContext, type WorldEffect } from './effects';
import { warKey, type LandData } from './land';
import { factionOf, logEvent, logLand, overlordOf } from './politics';
import { MILLI, enemyHeld, sortedIds, type CountryId, type GameState, type StateId } from './state';

/**
 * Events and decisions.
 *
 * An event is a moment of history put to one country as a choice: accept a demand or refuse it,
 * protest or march. It fires on its date once its conditions hold, waits for an answer, and if
 * none comes within `answerDays` the country's historical choice is taken. Decisions are a menu
 * of actions a country may take for Mandate, each with a wait before it can be taken again;
 * some are open to every country, some only to a few.
 *
 * Both are data (data/rules/events.json), passed in as `LandData.events`. Their text lives in
 * src/ui/lang/events.en.ts. Nothing here grows without a bound: each event fires once, demands
 * wait one per demanding country, and the record of decisions holds one entry per country and
 * decision.
 *
 * Besides the events in the data there is one kind made during play: a territorial demand, put
 * by an Agenda goal or an event (effect `demand`) to the owner of the land, with the ID
 * `demand.<demander>`. Giving in hands the land over; refusing gives the demander a war goal.
 */

/** What an event answer can do: everything in effects.ts. '@' is the country the event is put to. */
export type EventEffect = WorldEffect;

export interface EventRule {
  id: string;
  country: CountryId;
  /** The first day it can fire, as YYYY-MM-DD. */
  date: string;
  /** The last day it can fire; after that it never will. */
  until?: string;
  /** Countries that must still own land. */
  exists?: CountryId[];
  /** Countries that must own no land. */
  gone?: CountryId[];
  /** Pairs that must not be at war with each other. */
  atPeace?: [CountryId, CountryId][];
  /** Pairs that must be at war with each other. */
  atWar?: [CountryId, CountryId][];
  /** true: the country must be at war with someone. false: with nobody. */
  atWarAtAll?: boolean;
  /** Pairs that must be in the same faction. */
  allied?: [CountryId, CountryId][];
  /** Pairs that must not be in the same faction. */
  notAllied?: [CountryId, CountryId][];
  /** Earlier answers it needs, as `event:option`. */
  after?: string[];
  /** Earlier answers that rule it out, as `event:option`. */
  notAfter?: string[];
  /** Agenda goals a person must have reached first, as [country, goal]: what the event tells of is theirs to do. Asked only of countries people play; the computer keeps history's date, as do games without Agendas (`goals`). */
  playerGoal?: [CountryId, string][];
  /** States the event's country must still own. */
  owns?: StateId[];
  /** States that must be owned by a given country, as [state, country]. */
  ownedBy?: [StateId, CountryId][];
  /** This person must still head the event country's government. */
  headOfGovernment?: string;
  /** The event's country must have formations on ground belonging to one of these countries. */
  troopsIn?: CountryId[];
  /** Pairs where the first is out of the fight with the second: not at war with it, or its capital taken. */
  outOfTheFight?: [CountryId, CountryId][];
  /** The event's country must have one of these ideologies. */
  ideology?: string[];
  /** World Alarm must be at least this, in thousandths. */
  alarmAtLeast?: number;
  /**
   * Countries that must be losing on their own ground, as [country, thousandths]: at least that share
   * of the provinces of the states the country owns is held by countries at war with it ('@': the event's country).
   */
  losing?: [CountryId, number][];
  /**
   * Countries whose capital province an enemy holds ('@': the event's country). France asked for an
   * armistice three days after Paris fell, with most of its army still in the field.
   */
  capitalHeld?: CountryId[];
  /**
   * Enemies the country must be done with, as [country, thousandths]: at peace with it, or holding at
   * least that share of its ground (Germany turned east once France was beaten, not before).
   */
  beaten?: [CountryId, number][];
  /** Once everything else holds, the chance each day that it fires, in thousandths. Absent: it fires at once. */
  chanceMilli?: number;
  options: { id: string; effects: EventEffect[] }[];
  /** The option the computer, and anyone who does not answer, takes: what happened in history. */
  historical: number;
  /**
   * Set on the question made up for an aggressor (see `askedFirst`): the event that waits for this
   * answer. Never set in the data. The computer always takes history here.
   */
  asks?: string;
}

/**
 * A war an event would start in the name of a country it is not put to (Germany's on Poland when
 * Poland refuses Danzig). That country is asked first, so that a player is never taken to war without
 * a word: the event waits until it has sent the demand. The computer sends it at once, so its history
 * runs as before.
 */
export function askedFirst(rule: EventRule): CountryId | undefined {
  for (const option of rule.options) {
    for (const e of option.effects) if (e.type === 'war' && e.attacker !== '@' && e.attacker !== rule.country && e.target === '@') return e.attacker;
  }
  return undefined;
}

const FIRST = 'first.';

/** The question put to the aggressor before `rule`: send the demand (history), drop it, or go straight to war. */
function firstQuestion(rule: EventRule, by: CountryId): EventRule {
  const war = rule.options.flatMap((o) => o.effects).find((e) => e.type === 'war' && e.attacker === by)!;
  return {
    id: `${FIRST}${rule.id}`,
    country: by,
    date: rule.date,
    asks: rule.id,
    options: [{ id: 'demand', effects: [] }, { id: 'hold', effects: [] }, { id: 'war', effects: [{ ...war, target: rule.country } as EventEffect] }],
    historical: 0,
  };
}

/** The question `rule` still waits on, if any. */
function unasked(state: GameState, rule: EventRule): EventRule | undefined {
  const by = askedFirst(rule);
  if (!by || !ownsLand(state, by) || state.events?.done.includes(`${FIRST}${rule.id}:demand`)) return undefined;
  return firstQuestion(rule, by);
}

/** An event held back for good: its aggressor chose not to send the demand. */
const dropped = (record: EventsState, rule: EventRule) => record.done.some((d) => d === `${FIRST}${rule.id}:hold` || d === `${FIRST}${rule.id}:war`);

/**
 * A saved game (the 1939 start too) may hold such an event already waiting, from before its aggressor
 * was asked: put the question to the aggressor first. Run when a game is loaded.
 */
export function askFirst(state: GameState, land: LandData): void {
  const record = state.events;
  if (!record || !land.events) return;
  record.pending = record.pending.map((w) => {
    const rule = w.from === undefined ? land.events!.events.find((e) => e.id === w.event) : undefined;
    const question = rule && unasked(state, rule);
    return question ? { event: question.id, country: question.country, hour: w.hour } : w;
  });
}

export type DecisionEffect =
  | WorldEffect
  /** One more Arsenal in the capital's state, if it has room. */
  | { type: 'arsenal' }
  /** One more Workshop in the capital's state, if it has room. */
  | { type: 'workshop' }
  /** One more Shipyard in the capital's state, if it has room. */
  | { type: 'shipyard' }
  /** One more level of infrastructure in the capital's state. */
  | { type: 'infrastructure' }
  /** One more level of forts, up to 5, in each named state the country holds (a line along a
   * border), or in the capital's state when none is named or held. */
  | { type: 'forts'; states?: string[] }
  /** One more level of anti-air, radar, coastal forts or refineries in the capital's state, up to 5. */
  | { type: 'level'; building: 'antiAir' | 'radar' | 'coastalForts' | 'refineries' }


export interface DecisionRule {
  id: string;
  costMilli: number;
  /** Days before it can be taken again. */
  cooldownDays: number;
  /** Only while the country is at war. */
  atWarOnly?: boolean;
  /** Only while the country is at peace. */
  atPeaceOnly?: boolean;
  /** Only these countries may take it. Absent: anyone. */
  countries?: CountryId[];
  /** Only governments of these ideologies. */
  ideology?: string[];
  /** Not before / not after these days (YYYY-MM-DD). */
  from?: string;
  until?: string;
  /** World Alarm at least this, in thousandths. */
  alarmAtLeast?: number;
  /** Can only ever be taken once. */
  once?: boolean;
  /** How keen the computer is on it, 0 to 10. 0 or absent: it never takes it. */
  ai?: number;
  effects: DecisionEffect[];
}

export interface EventsData {
  /** Days a country has to answer before its historical choice is made for it. */
  answerDays: number;
  events: EventRule[];
  decisions: DecisionRule[];
  /** Conditions events and decisions can start, with what they do. Text key `condition.<id>`. */
  conditions?: Record<string, Modifiers>;
  /** Head start the computer gives the historical option when it weighs an event (relations-ai.ts `judgeEvent`). Absent: 400. */
  aiHistoryBonus?: number;
}

/** One event waiting for an answer. Demands carry who asks and for what. */
export interface PendingEvent {
  event: string;
  country: CountryId;
  hour: number;
  from?: CountryId;
  states?: StateId[];
}

/** Events waiting for an answer, events answered (as `event:option`), and when each decision was last taken (`country|decision` to hour). */
export interface EventsState {
  pending: PendingEvent[];
  done: string[];
  decisions: Record<string, number>;
}

/** Days to answer a demand when the game has no events data. */
const DEFAULT_ANSWER_DAYS = 30;

const empty = (): EventsState => ({ pending: [], done: [], decisions: {} });

/** Hours from 1 January 1936 to the start of a YYYY-MM-DD day. Whole numbers only. */
export function hourOfDate(date: string): number {
  const [y0, m, d] = date.split('-').map(Number) as [number, number, number];
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  const days1970 = era * 146097 + doe - 719468;
  return (days1970 + 12419) * HOURS_PER_DAY;
}

function fighting(state: GameState, a: CountryId, b: CountryId): boolean {
  return state.wars.includes(warKey(a, b));
}

function atWarAtAll(state: GameState, c: CountryId): boolean {
  for (const w of state.wars) {
    const bar = w.indexOf('|');
    if (w.slice(0, bar) === c || w.slice(bar + 1) === c) return true;
  }
  return false;
}

function sameFaction(state: GameState, a: CountryId, b: CountryId): boolean {
  if (!state.diplomacy) return false;
  const f = factionOf(state, a);
  return !!f && f.members.includes(b);
}

/** A fixed roll from 0 to 999 for an event on a day: the same in every replay, and no draw from the game's random numbers. */
function roll(id: string, day: number): number {
  let h = 2166136261 ^ day;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) % 1000;
}

/** Thousandths of the provinces of a country's own states that countries at war with it hold. */
export function shareLost(state: GameState, land: LandData, country: CountryId): number {
  let own = 0, lost = 0;
  for (let p = 1; p < land.state.length; p++) {
    const sid = land.state[p];
    if (!sid || state.states[sid]?.owner !== country) continue;
    own++;
    const holder = state.control[p];
    if (holder !== undefined && holder !== country && fighting(state, holder, country)) lost++;
  }
  return own === 0 ? 0 : Math.floor((lost * MILLI) / own);
}

/** Whether a country's capital province is held by someone at war with it. */
export function capitalHeld(state: GameState, country: CountryId): boolean {
  const capital = state.countries[country]?.capital ?? 0;
  if (capital === 0) return false;
  const holder = state.control[capital];
  return holder !== undefined && holder !== country && fighting(state, holder, country);
}

function hasTroopsIn(state: GameState, land: LandData, country: CountryId, hosts: CountryId[]): boolean {
  for (const id in state.units) {
    const unit = state.units[id]!;
    const host = state.states[land.state[unit.province] ?? '']?.owner;
    if (unit.owner === country && host !== undefined && hosts.includes(host)) return true;
  }
  return false;
}

function ready(state: GameState, rule: EventRule, land?: LandData, goals = false): boolean {
  const record = state.events!;
  if (!ownsLand(state, rule.country)) return false;
  if (rule.until && state.hour >= hourOfDate(rule.until) + HOURS_PER_DAY) return false;
  if (rule.exists?.some((c) => !ownsLand(state, c))) return false;
  if (rule.gone?.some((c) => ownsLand(state, c))) return false;
  if (goals && rule.playerGoal?.some(([c, goal]) => isPlayer(state, c) && !state.agendas[c]?.done.includes(goal))) return false;
  if (rule.atPeace?.some(([a, b]) => fighting(state, a, b))) return false;
  if (rule.atWar?.some(([a, b]) => !fighting(state, a, b))) return false;
  if (rule.atWarAtAll !== undefined && atWarAtAll(state, rule.country) !== rule.atWarAtAll) return false;
  if (rule.allied?.some(([a, b]) => !sameFaction(state, a, b))) return false;
  if (rule.notAllied?.some(([a, b]) => sameFaction(state, a, b))) return false;
  if (rule.after?.some((a) => !record.done.includes(a))) return false;
  if (rule.notAfter?.some((a) => record.done.includes(a))) return false;
  if (rule.owns?.some((s) => state.states[s]?.owner !== rule.country)) return false;
  if (rule.ownedBy?.some(([s, c]) => state.states[s]?.owner !== c)) return false;
  if (rule.headOfGovernment && state.politics[rule.country]?.headOfGovernment !== rule.headOfGovernment) return false;
  if (rule.outOfTheFight?.some(([a, b]) => fighting(state, a, b) && !capitalHeld(state, a))) return false;
  if (rule.troopsIn && (!land || !hasTroopsIn(state, land, rule.country, rule.troopsIn))) return false;
  if (rule.ideology && !rule.ideology.includes(state.politics[rule.country]?.ideology ?? '')) return false;
  if (rule.alarmAtLeast !== undefined && (state.diplomacy?.alarmMilli ?? 0) < rule.alarmAtLeast) return false;
  if (rule.losing && (!land || rule.losing.some(([c, milli]) => shareLost(state, land, c === '@' ? rule.country : c) < milli))) return false;
  if (rule.capitalHeld?.some((c) => !capitalHeld(state, c === '@' ? rule.country : c))) return false;
  if (rule.beaten && (!land || rule.beaten.some(([c, milli]) => fighting(state, rule.country, c) && shareLost(state, land, c) < milli))) return false;
  if (rule.chanceMilli !== undefined && roll(rule.id, Math.floor(state.hour / HOURS_PER_DAY)) >= rule.chanceMilli) return false;
  return true;
}

/** The rule behind a waiting event: from the data, or made up for a demand. */
export function eventRuleOf(land: LandData | undefined, waiting: PendingEvent): EventRule | undefined {
  if (waiting.from !== undefined) {
    return {
      id: waiting.event,
      country: waiting.country,
      date: '1936-01-01',
      options: [
        { id: 'yield', effects: [] },
        { id: 'refuse', effects: [{ type: 'warGoal', by: waiting.from, on: '@' }] },
      ],
      historical: 1,
    };
  }
  if (waiting.event.startsWith(FIRST)) {
    const rule = land?.events?.events.find((e) => e.id === waiting.event.slice(FIRST.length));
    const by = rule && askedFirst(rule);
    return rule && by ? firstQuestion(rule, by) : undefined;
  }
  return land?.events?.events.find((e) => e.id === waiting.event);
}

/** The answer the computer gives: history for the events in the data, its own judgement for demands. */
export function computerAnswer(state: GameState, land: LandData | undefined, waiting: PendingEvent): number {
  if (waiting.from !== undefined) return wouldYield(state, waiting.country, waiting.from, waiting.states ?? []) ? 0 : 1;
  return eventRuleOf(land, waiting)?.historical ?? 0;
}

/** Once a day: fire events whose time has come, and answer for anyone who has let one wait too long. */
export function dailyEvents(state: GameState, land: LandData, rules?: EconomyRules): void {
  const data = land.events;
  // Demands are made during play, so they are answered even in a game without the events data.
  if (!data && !state.events?.pending.length) return;
  const record = (state.events ??= empty());
  if (data) {
    const answered = new Set(record.done.map((d) => d.slice(0, d.lastIndexOf(':'))));
    const waiting = new Set(record.pending.map((p) => p.event));
    for (const rule of data.events) {
      if (answered.has(rule.id) || waiting.has(rule.id) || dropped(record, rule)) continue;
      if (state.hour < hourOfDate(rule.date) || !ready(state, rule, land, rules?.agendas !== undefined)) continue;
      const next = unasked(state, rule) ?? rule;
      if (!waiting.has(next.id)) record.pending.push({ event: next.id, country: next.country, hour: state.hour });
    }
  }
  const late = state.hour - (data?.answerDays ?? DEFAULT_ANSWER_DAYS) * HOURS_PER_DAY;
  for (const w of [...record.pending]) {
    if (w.hour > late) continue;
    if (w.from === undefined && !eventRuleOf(land, w)) {
      record.pending = record.pending.filter((p) => p !== w);
      continue;
    }
    answerPending(state, land, w, computerAnswer(state, land, w), rules);
  }
}

/** Applies one answer to an event in the data. The caller has checked it is pending. Kept for callers that hold the rule. */
export function answerEvent(state: GameState, land: LandData, rule: EventRule, option: number, rules?: EconomyRules): void {
  const w = state.events?.pending.find((p) => p.event === rule.id) ?? { event: rule.id, country: rule.country, hour: state.hour };
  answerPending(state, land, w, option, rules);
}

/** Applies one answer to a waiting event or demand. */
export function answerPending(state: GameState, land: LandData, waiting: PendingEvent, option: number, rules?: EconomyRules): void {
  const record = (state.events ??= empty());
  const rule = eventRuleOf(land, waiting);
  record.pending = record.pending.filter((p) => p.event !== waiting.event);
  if (!rule || !rule.options[option]) return;
  const country = waiting.country;
  if (waiting.from !== undefined) {
    // Demands are not kept in the record of answers: the news list carries them.
    if (!ownsLand(state, country) || !ownsLand(state, waiting.from)) return;
    if (option === 0) {
      // The land asked for goes, from whichever of the asked country and its subjects holds it now.
      const states = waiting.states ?? [];
      for (const holder of [country, ...Object.keys(state.politics).filter((c) => overlordOf(state, c) === country).sort()]) {
        logLand(state, holder, waiting.from, transferStates(state, land, holder, states.filter((s) => state.states[s]?.owner === holder), waiting.from));
      }
      logEvent(state, 'demandMet', country, waiting.from);
    } else {
      logEvent(state, 'demandRefused', country, waiting.from);
    }
  } else {
    record.done.push(`${rule.id}:${rule.options[option]!.id}`);
  }
  // Conditions may have changed while it waited: a demand on land already gone does nothing.
  if (!ownsLand(state, country)) return;
  const ctx: EffectContext = { land, rules, conditions: land.events?.conditions };
  for (const effect of rule.options[option]!.effects) applyWorldEffect(state, ctx, country, effect);
  // The demand is sent: the country it goes to is asked at once.
  if (rule.asks && option === 0) {
    const next = land.events?.events.find((e) => e.id === rule.asks);
    if (next && ready(state, next, land, rules?.agendas !== undefined) && !record.pending.some((p) => p.event === next.id)) record.pending.push({ event: next.id, country: next.country, hour: state.hour });
  }
}

/** Whether a country may take a decision now, and if not why. */
export function decisionCheck(state: GameState, land: LandData | undefined, country: CountryId, id: string): { ok: true; rule: DecisionRule } | { ok: false; reason: string } {
  const rule = land?.events?.decisions.find((d) => d.id === id);
  if (!rule) return { ok: false, reason: 'Unknown decision' };
  const c = state.countries[country]!;
  if (rule.countries && !rule.countries.includes(country)) return { ok: false, reason: 'Not open to your country' };
  if (rule.ideology && !rule.ideology.includes(state.politics[country]?.ideology ?? '')) return { ok: false, reason: 'Not open to your kind of government' };
  if (rule.from && state.hour < hourOfDate(rule.from)) return { ok: false, reason: `Not before ${rule.from}` };
  if (rule.until && state.hour >= hourOfDate(rule.until) + HOURS_PER_DAY) return { ok: false, reason: `Only until ${rule.until}` };
  if (rule.alarmAtLeast !== undefined && (state.diplomacy?.alarmMilli ?? 0) < rule.alarmAtLeast) return { ok: false, reason: `Needs Alarm of ${rule.alarmAtLeast / 10}%` };
  // What no amount of Mandate would change comes first.
  if (rule.atWarOnly && !atWarAtAll(state, country)) return { ok: false, reason: 'Only in wartime' };
  if (rule.atPeaceOnly && atWarAtAll(state, country)) return { ok: false, reason: 'Only in peacetime' };
  const last = state.events?.decisions[`${country}|${id}`];
  if (last !== undefined && rule.once) return { ok: false, reason: 'Already done' };
  if (last !== undefined && state.hour < last + rule.cooldownDays * HOURS_PER_DAY) {
    return { ok: false, reason: `Can be taken again in ${Math.ceil((last + rule.cooldownDays * HOURS_PER_DAY - state.hour) / HOURS_PER_DAY)} days` };
  }
  if (c.mandateMilli < rule.costMilli) return { ok: false, reason: 'Not enough Mandate' };
  if (c.capital === 0 || state.states[land!.state[c.capital]!]?.owner !== country) return { ok: false, reason: 'Needs your capital' };
  // A decision that only builds is refused when it would build nothing, so no Mandate is spent for nothing.
  if (rule.effects.every(isBuilding) && !rule.effects.some((e) => siteFor(state, land!, country, e) !== null)) {
    const coast = rule.effects.some((e) => e.type === 'shipyard' || (e.type === 'level' && e.building === 'coastalForts'));
    return { ok: false, reason: coast ? 'No coastal state of yours has room for it' : 'No state of yours has room for it' };
  }
  return { ok: true, rule };
}

type Effect = DecisionRule['effects'][number];
const isBuilding = (e: Effect) => e.type === 'arsenal' || e.type === 'workshop' || e.type === 'shipyard' || e.type === 'infrastructure' || e.type === 'forts' || e.type === 'level';

/**
 * Where a decision's building goes, or null for nowhere. Factories go to the capital's state, or with
 * no room there (or no coast, for a Shipyard) to the country's state with most room. Levels are raised
 * in the capital's state; coastal forts, with the capital inland, on its first coast with room.
 */
function siteFor(state: GameState, land: LandData, country: CountryId, effect: Effect): StateId | null {
  const capital = land.state[state.countries[country]!.capital]!;
  const coastal = (id: StateId) => (land.provincesOfState[id] ?? []).some((p) => land.seaOf[p]! > 0);
  const mine = () => sortedIds(state.states).filter((id) => state.states[id]!.owner === country && !enemyHeld(state, id));
  const under5 = (id: StateId, key: 'infrastructure' | 'forts' | 'antiAir' | 'radar' | 'coastalForts' | 'refineries') => (state.states[id]![key] ?? 0) < 5;
  switch (effect.type) {
    case 'arsenal': case 'workshop': case 'shipyard': {
      const fits = (id: StateId) => freeSlots(state, id) > 0 && (effect.type !== 'shipyard' || coastal(id));
      if (fits(capital)) return capital;
      // Sorted by ID first, so equal room goes to the lowest.
      return mine().filter(fits).sort((a, b) => freeSlots(state, b) - freeSlots(state, a))[0] ?? null;
    }
    case 'infrastructure': return under5(capital, 'infrastructure') ? capital : null;
    case 'forts': {
      const named = (effect.states ?? []).filter((id) => state.states[id]?.owner === country);
      return (named.length > 0 ? named.sort() : [capital]).find((id) => under5(id, 'forts')) ?? null;
    }
    case 'level': {
      if (effect.building !== 'coastalForts') return under5(capital, effect.building) ? capital : null;
      const fits = (id: StateId) => coastal(id) && under5(id, 'coastalForts');
      return fits(capital) ? capital : mine().find(fits) ?? null;
    }
    default: return null;
  }
}

/** Takes a decision the caller has checked. */
export function takeDecision(state: GameState, land: LandData, country: CountryId, rule: DecisionRule, rules?: EconomyRules): void {
  const c = state.countries[country]!;
  c.mandateMilli -= rule.costMilli;
  (state.events ??= empty()).decisions[`${country}|${rule.id}`] = state.hour;
  const region = state.states[land.state[c.capital]!]!;
  const ctx: EffectContext = { land, rules, conditions: land.events?.conditions };
  for (const effect of rule.effects) {
    const site = isBuilding(effect) ? siteFor(state, land, country, effect) : null;
    switch (effect.type) {
      case 'arsenal':
        if (site) state.states[site]!.arsenals += 1;
        break;
      case 'workshop':
        if (site) state.states[site]!.workshops += 1;
        break;
      case 'shipyard':
        if (site) state.states[site]!.shipyards = (state.states[site]!.shipyards ?? 0) + 1;
        break;
      case 'infrastructure':
        region.infrastructure = Math.min(5, region.infrastructure + 1);
        break;
      case 'forts': {
        const named = (effect.states ?? []).filter((id) => state.states[id]?.owner === country).sort();
        for (const r of named.length > 0 ? named.map((id) => state.states[id]!) : [region]) r.forts = Math.min(5, (r.forts ?? 0) + 1);
        break;
      }
      case 'level': {
        const at = site ? state.states[site] : undefined;
        if (at) at[effect.building] = Math.min(5, (at[effect.building] ?? 0) + 1);
        break;
      }
      default:
        applyWorldEffect(state, ctx, country, effect);
    }
  }
}

/** Mandate as whole points, for messages. */
export const mandatePoints = (milli: number) => Math.floor(milli / MILLI);

export { demandEventId };

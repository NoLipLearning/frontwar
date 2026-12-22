/**
 * Agendas: each country's tree of national goals (the genre's "focus tree").
 *
 * A country works on one goal at a time. Each goal takes a set number of days, needs the
 * goals above it, may shut out a rival goal, and pays out when it completes: buildings,
 * raw materials, equipment, Mandate, land, or a Condition (a lasting national modifier).
 *
 * The trees themselves are data (`data/agendas/*.json`), loaded once and handed to the
 * simulation on the rules object (`EconomyRules.agendas`). Only the progress of each country
 * lives in `GameState.agendas`, and Conditions carry a copy of their modifiers so the economy
 * and combat read them without the trees.
 */

import { HOURS_PER_DAY, dateFromHour } from './calendar';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { applyWorldEffect, type EffectContext, type WorldEffect } from './effects';
import { freeSlots, type Building, type EquipmentId, type ResourceId } from './economy';
import { leaveAllWars } from './wars';
import { logEvent, logLand } from './politics';
import { aiLuck } from './strategy';
import { addResearchBoost } from './research';

// ---------------------------------------------------------------------------------------------
// Data: the trees as loaded from data/agendas

/** Ongoing effects a Condition can carry. All in thousandths, added to the normal value. */
export const MODIFIERS = [
  /** Construction speed. 100 means 10% faster building. */
  'constructionSpeedMilli',
  /** Arsenal output. 100 means 10% more equipment. */
  'productionOutputMilli',
  /** Share of Workshops busy with the population's needs. -50 frees 5 points of every 100. */
  'civilianNeedsMilli',
  /** Extra Mandate a day, in thousandths of a point. */
  'dailyMandateMilli',
  /** Strength of the country's formations when attacking and defending. */
  'attackMilli',
  'defenceMilli',
  /** Moves the country's surrender line: 100 means it gives up only once 10 points more of its worth is lost. */
  'surrenderLineMilli',
  /** Above 0: the country joins no faction and is drawn into no new war (an armistice government). */
  'neutralityMilli',
] as const;
export type Modifier = (typeof MODIFIERS)[number];
/** The most (or least) the Conditions of one country may add up to for one modifier that is a share: 50%. */
export const MODIFIER_CAP_MILLI = 500;
/** The cap is on shares of a normal value; extra Mandate a day is a flat amount and has none. */
const CAPPED = (key: Modifier) => key !== 'dailyMandateMilli';
export type Modifiers = Partial<Record<Modifier, number>>;

/** A test on the world, used for when a goal can be taken, or skipped. */
export type AgendaCheck =
  | { type: 'atWar' }
  | { type: 'atPeace' }
  /** The country exists: it owns at least one state. */
  | { type: 'exists'; country: CountryId }
  | { type: 'gone'; country: CountryId }
  | { type: 'owns'; state: StateId }
  | { type: 'ownedBy'; state: StateId; country: CountryId }
  | { type: 'fromYear'; year: number }
  | { type: 'workshopsAtLeast'; count: number }
  /** At war with this country. */
  | { type: 'atWarWith'; country: CountryId }
  /** In the same faction as this country. */
  | { type: 'allied'; country: CountryId }
  /** In no faction at all. */
  | { type: 'noFaction' }
  /** World Alarm at least this, in thousandths. */
  | { type: 'alarmAtLeast'; milli: number }
  /** The government has one of these ideologies. */
  | { type: 'ideology'; ideologies: string[] };

/** Where buildings or raw materials go. Named states first, in the order given, then the fallback. */
export interface Placement {
  states?: StateId[];
  /** capital: the capital's state. roomiest: the states with most free room. lowest: the lowest infrastructure. */
  fallback?: 'capital' | 'roomiest' | 'lowest' | 'none';
}

export type AgendaEffect =
  | { type: 'mandate'; amount: number }
  | ({ type: 'build'; building: Building; count: number } & Placement)
  /** More room for Workshops and Arsenals. */
  | ({ type: 'slots'; count: number } & Placement)
  /** More raw material from one state, in thousand tonnes a year. */
  | ({ type: 'resource'; resource: ResourceId; amount: number } & Placement)
  | { type: 'equipment'; equipment: EquipmentId; amount: number }
  | { type: 'convoys'; amount: number }
  /** The next `uses` technologies started in a research branch go `milli` faster (thousandths, 500 = half as fast again). */
  | { type: 'researchBonus'; branch: string; milli: number; uses: number }
  /** More research slots for good, on top of those from industry. */
  | { type: 'researchSlot'; count: number }
  /** The country's own stability or war support moves for good, in thousandths (50 = 5 points). */
  | { type: 'stability'; milli: number }
  | { type: 'warSupport'; milli: number }
  /** Starts a Condition. `days` 0 means it lasts until removed. */
  | { type: 'condition'; condition: string; days: number }
  | { type: 'endCondition'; condition: string }
  /** The other country joins this one: its states, forces and stores. A placeholder until diplomacy lets it answer. */
  | { type: 'annex'; country: CountryId }
  /** These states change hands, from whoever owns them now. A placeholder until diplomacy lets the owner answer. */
  | { type: 'takeStates'; states: StateId[] }
  /** Treaties, guarantees, factions, war goals, wars, demands and the rest shared with events: see effects.ts. */
  | Exclude<WorldEffect, { type: 'mandate' | 'equipment' | 'convoys' | 'stability' | 'warSupport' | 'condition' | 'endCondition' | 'transferStates' | 'annexedBy' | 'resource' }>;

export interface AgendaGoal {
  id: string;
  /** Place in the tree drawing: column and row. */
  x: number;
  y: number;
  days: number;
  /** Every group must be met; a group is met by any one goal in it. */
  requires?: string[][];
  /** Goals that shut this one out, and are shut out by it. */
  exclusive?: string[];
  /** All must hold to start it. */
  available?: AgendaCheck[];
  /** If all hold when it would start, it completes at once with no reward: history already happened. */
  bypass?: AgendaCheck[];
  effects: AgendaEffect[];
  /** How keen the computer is on it. 0 means never. */
  ai: number;
}

export interface AgendaTree {
  id: string;
  goals: AgendaGoal[];
}

export interface AgendaBook {
  /** Tree for each country that has its own. Everybody else uses `generic`. */
  countries: Record<CountryId, string>;
  trees: Record<string, AgendaTree>;
  conditions: Record<string, Modifiers>;
  /** `maxLevels`: the most of each levelled building a state can hold, from the economy rules. Absent means 5. */
  rules: {
    maxQueue: number;
    maxConditions: number;
    maxLevels?: Partial<Record<Building, number>>;
    /**
     * The game rule "free Agendas": the computer's weight for a goal is raised to at least `floor`
     * (a weight of 0 stays never) and multiplied by 1 to 1 + luckMilli/1000, by its luck.
     */
    free?: { floor: number; luckMilli: number };
  };
}

// ---------------------------------------------------------------------------------------------
// State: what each country has done

export interface ActiveCondition {
  id: string;
  /** Day it ends (days since 1 January 1936), or -1 for until removed. */
  untilDay: number;
  /** Copied from the book, so a save carries what the Condition does. */
  modifiers: Modifiers;
}

export interface AgendaState {
  /** Goal being worked on, or ''. */
  current: string;
  daysDone: number;
  /** Goals to start next, in order. Capped by `rules.maxQueue`. */
  queue: string[];
  /** Goals completed or skipped. Bounded by the size of the tree. */
  done: string[];
  conditions: ActiveCondition[];
  /** Queued goals dropped because their conditions did not hold when their turn came: the latest few. */
  skipped?: { goal: string; day: number }[];
}

const MAX_SKIPPED = 3;

/** The conditions of a goal that do not hold now: it can be queued, but is dropped if they still fail when it would start. */
export function unmetChecks(state: GameState, country: CountryId, goal: AgendaGoal): AgendaCheck[] {
  if ((goal.bypass?.length ?? 0) > 0 && allHold(state, country, goal.bypass)) return [];
  return (goal.available ?? []).filter((c) => !checkHolds(state, country, c));
}

export function treeOf(book: AgendaBook, country: CountryId): AgendaTree | undefined {
  return book.trees[book.countries[country] ?? 'generic'];
}

export function goalOf(book: AgendaBook, country: CountryId, goal: string): AgendaGoal | undefined {
  return treeOf(book, country)?.goals.find((g) => g.id === goal);
}

export function agendaOf(state: GameState, country: CountryId): AgendaState {
  return state.agendas[country] ?? { current: '', daysDone: 0, queue: [], done: [], conditions: [] };
}

function ensureAgenda(state: GameState, country: CountryId): AgendaState {
  return (state.agendas[country] ??= { current: '', daysDone: 0, queue: [], done: [], conditions: [] });
}

/** Starts (or restarts) a Condition on a country. `untilDay` -1 means until ended. The oldest goes if there is no room. */
export function startCondition(state: GameState, country: CountryId, id: string, modifiers: Modifiers, untilDay: number, max: number): void {
  const agenda = ensureAgenda(state, country);
  agenda.conditions = agenda.conditions.filter((x) => x.id !== id);
  if (agenda.conditions.length >= max) agenda.conditions.shift();
  agenda.conditions.push({ id, untilDay, modifiers: { ...modifiers } });
}

/** Sum of one modifier over a country's Conditions. Cheap: a handful of Conditions at most. */
export function modifierOf(state: GameState, country: CountryId, key: Modifier): number {
  const handicap = state.handicaps?.[country]?.modifiers[key] ?? 0;
  const agenda = state.agendas[country];
  if (!agenda) return handicap;
  let sum = 0;
  for (const c of agenda.conditions) sum += c.modifiers[key] ?? 0;
  // Conditions pile up, so their sum stops at half the normal value either way; difficulty is added on top.
  return (CAPPED(key) ? Math.max(-MODIFIER_CAP_MILLI, Math.min(MODIFIER_CAP_MILLI, sum)) : sum) + handicap;
}

/** True when the Conditions' sum for a modifier is cut short by the cap (for tooltips). */
export function modifierCapped(state: GameState, country: CountryId, key: Modifier): boolean {
  let sum = 0;
  for (const c of state.agendas[country]?.conditions ?? []) sum += c.modifiers[key] ?? 0;
  return CAPPED(key) && Math.abs(sum) > MODIFIER_CAP_MILLI;
}

/** Each Condition's share of one modifier, for tooltips. */
export function modifierSources(state: GameState, country: CountryId, key: Modifier): { condition: string; milli: number }[] {
  return (state.agendas[country]?.conditions ?? []).filter((c) => c.modifiers[key]).map((c) => ({ condition: c.id, milli: c.modifiers[key]! }));
}

// ---------------------------------------------------------------------------------------------
// Checks

function today(state: GameState): number {
  return Math.floor(state.hour / HOURS_PER_DAY);
}

function ownsAny(state: GameState, country: CountryId): boolean {
  for (const id in state.states) if (state.states[id]!.owner === country) return true;
  return false;
}

export function checkHolds(state: GameState, country: CountryId, check: AgendaCheck): boolean {
  switch (check.type) {
    case 'atWar':
      return state.wars.some((w) => w.split('|').includes(country));
    case 'atPeace':
      return !state.wars.some((w) => w.split('|').includes(country));
    case 'exists':
      return ownsAny(state, check.country);
    case 'gone':
      return !ownsAny(state, check.country);
    case 'owns':
      return state.states[check.state]?.owner === country;
    case 'ownedBy':
      return state.states[check.state]?.owner === check.country;
    case 'fromYear':
      return dateFromHour(state.hour).year >= check.year;
    case 'workshopsAtLeast': {
      let n = 0;
      for (const id in state.states) if (state.states[id]!.owner === country) n += state.states[id]!.workshops;
      return n >= check.count;
    }
    case 'atWarWith':
      return state.wars.includes(country < check.country ? `${country}|${check.country}` : `${check.country}|${country}`);
    case 'allied':
      return Object.values(state.diplomacy?.factions ?? {}).some((f) => f.members.includes(country) && f.members.includes(check.country));
    case 'noFaction':
      return !Object.values(state.diplomacy?.factions ?? {}).some((f) => f.members.includes(country));
    case 'alarmAtLeast':
      return (state.diplomacy?.alarmMilli ?? 0) >= check.milli;
    case 'ideology':
      return check.ideologies.includes(state.politics[country]?.ideology ?? '');
  }
}

function allHold(state: GameState, country: CountryId, checks: ReadonlyArray<AgendaCheck> | undefined): boolean {
  return (checks ?? []).every((c) => checkHolds(state, country, c));
}

/** True when history has already settled a goal: it has a bypass and every part of it holds. */
function bypassed(state: GameState, country: CountryId, goal: AgendaGoal): boolean {
  return (goal.bypass?.length ?? 0) > 0 && allHold(state, country, goal.bypass);
}

/** Why a goal cannot be picked now, or '' if it can. `ahead` are goals already done, under way or queued. */
export function goalBlocker(state: GameState, book: AgendaBook, country: CountryId, goalId: string): string {
  const goal = goalOf(book, country, goalId);
  if (!goal) return 'unknown';
  const agenda = agendaOf(state, country);
  if (agenda.done.includes(goalId)) return 'done';
  if (agenda.current === goalId || agenda.queue.includes(goalId)) return 'queued';
  const ahead = new Set([...agenda.done, agenda.current, ...agenda.queue]);
  for (const group of goal.requires ?? []) if (!group.some((g) => ahead.has(g))) return 'requires';
  for (const other of goal.exclusive ?? []) if (ahead.has(other)) return 'exclusive';
  // Conditions are tested when the goal starts. A goal queued behind others is tested again then.
  const startsNow = agenda.current === '' && agenda.queue.length === 0;
  if (startsNow && !allHold(state, country, goal.available) && !bypassed(state, country, goal)) return 'unavailable';
  return '';
}

// ---------------------------------------------------------------------------------------------
// Commands

export type AgendaCommandResult = { ok: true } | { ok: false; reason: string };

export function validatePick(state: GameState, book: AgendaBook | undefined, country: CountryId, goal: string): AgendaCommandResult {
  if (!book) return { ok: false, reason: 'There are no agendas in this game' };
  const agenda = agendaOf(state, country);
  if (agenda.current !== '' && agenda.queue.length >= book.rules.maxQueue) return { ok: false, reason: 'The agenda queue is full' };
  const why = goalBlocker(state, book, country, goal);
  const reasons: Record<string, string> = {
    unknown: 'No such goal in this agenda',
    done: 'That goal is already complete',
    queued: 'That goal is already under way or queued',
    requires: 'The goals above it are not done or queued',
    exclusive: 'A rival goal has been chosen',
    unavailable: 'The conditions for that goal are not met',
  };
  return why === '' ? { ok: true } : { ok: false, reason: reasons[why] ?? why };
}

/** Picks a goal: starts it if nothing is under way, otherwise queues it. Assumes `validatePick` passed. */
export function pickGoal(state: GameState, book: AgendaBook, country: CountryId, goal: string): void {
  const agenda = ensureAgenda(state, country);
  if (agenda.current === '') startGoal(state, book, country, agenda, goal);
  else agenda.queue.push(goal);
}

export function validateDrop(state: GameState, country: CountryId, index: number): AgendaCommandResult {
  const agenda = agendaOf(state, country);
  if (!Number.isInteger(index)) return { ok: false, reason: 'No such goal' };
  if (index === -1 ? agenda.current === '' : !agenda.queue[index]) return { ok: false, reason: 'No such goal' };
  return { ok: true };
}

/**
 * Drops the goal under way (index -1, its progress is lost) or one in the queue. Goals queued
 * after it that needed it are dropped too.
 */
export function dropGoal(state: GameState, book: AgendaBook | undefined, country: CountryId, index: number): void {
  const agenda = ensureAgenda(state, country);
  if (index === -1) {
    agenda.current = '';
    agenda.daysDone = 0;
  } else {
    agenda.queue.splice(index, 1);
  }
  if (book) pruneQueue(state, book, country, agenda);
  if (agenda.current === '' && book) startNext(state, book, country, agenda);
}

/** Removes queued goals whose requirements are no longer met by what is done, under way or ahead of them. */
function pruneQueue(state: GameState, book: AgendaBook, country: CountryId, agenda: AgendaState): void {
  const ahead = new Set([...agenda.done, agenda.current]);
  const kept: string[] = [];
  for (const id of agenda.queue) {
    const goal = goalOf(book, country, id);
    if (goal && (goal.requires ?? []).every((group) => group.some((g) => ahead.has(g)))) {
      kept.push(id);
      ahead.add(id);
    }
  }
  agenda.queue = kept;
}

function startGoal(state: GameState, book: AgendaBook, country: CountryId, agenda: AgendaState, goalId: string): void {
  const goal = goalOf(book, country, goalId);
  if (!goal) return;
  if (bypassed(state, country, goal)) {
    // History has moved past it: done at once, nothing paid out.
    agenda.done.push(goalId);
    return;
  }
  agenda.current = goalId;
  agenda.daysDone = 0;
}

/** Starts the first goal in the queue that can still be taken. Goals that no longer can are dropped. */
function startNext(state: GameState, book: AgendaBook, country: CountryId, agenda: AgendaState): void {
  while (agenda.current === '' && agenda.queue.length > 0) {
    const next = agenda.queue.shift()!;
    const goal = goalOf(book, country, next);
    if (!goal || agenda.done.includes(next)) continue;
    const ahead = new Set(agenda.done);
    if (!(goal.requires ?? []).every((group) => group.some((g) => ahead.has(g)))) continue;
    if ((goal.exclusive ?? []).some((g) => ahead.has(g))) continue;
    if (!allHold(state, country, goal.available) && !bypassed(state, country, goal)) {
      agenda.skipped = [...(agenda.skipped ?? []), { goal: next, day: today(state) }].slice(-MAX_SKIPPED);
      continue;
    }
    startGoal(state, book, country, agenda, next);
  }
  pruneQueue(state, book, country, agenda);
}

// ---------------------------------------------------------------------------------------------
// The daily round

/** Advances every country's agenda by a day, pays out finished goals and ends expired Conditions. */
export function dailyAgendas(state: GameState, book: AgendaBook | undefined, map?: AgendaMap, ids: string[] = sortedIds(state.countries), ctx?: EffectContext): void {
  if (!book) return;
  const day = today(state);
  for (const id of ids) {
    const agenda = state.agendas[id];
    if (!agenda) continue;
    if (agenda.conditions.some((c) => c.untilDay >= 0 && c.untilDay <= day)) agenda.conditions = agenda.conditions.filter((c) => c.untilDay < 0 || c.untilDay > day);
    if (agenda.current === '') continue;
    const goal = goalOf(book, id, agenda.current);
    if (!goal) {
      agenda.current = '';
      continue;
    }
    agenda.daysDone += 1;
    if (agenda.daysDone < goal.days) continue;
    agenda.done.push(goal.id);
    agenda.current = '';
    agenda.daysDone = 0;
    for (const effect of goal.effects) applyEffect(state, book, map, id, effect, day, ctx);
    startNext(state, book, id, agenda);
  }
}

// ---------------------------------------------------------------------------------------------
// Rewards

/** Research slots Agenda goals can add to one country, in all. */
export const MAX_AGENDA_SLOTS = 3;

function freeRoom(state: GameState, id: StateId): number {
  // Sites already being built count as taken, or the state would end up with more factories than room.
  return freeSlots(state, id);
}

/** States of a country, best first for the given fallback. Ties go by state ID. */
function placeStates(state: GameState, map: AgendaMap | undefined, country: CountryId, place: Placement, fit: (id: StateId) => boolean): StateId[] {
  const named = (place.states ?? []).filter((id) => state.states[id]?.owner === country && fit(id));
  const fallback = place.fallback ?? 'roomiest';
  if (fallback === 'none') return named;
  let rest = sortedIds(state.states).filter((id) => state.states[id]!.owner === country && !named.includes(id) && fit(id));
  if (fallback === 'capital') {
    const capitalState = capitalStateOf(state, map, country);
    rest = capitalState && rest.includes(capitalState) ? [capitalState, ...rest.filter((id) => id !== capitalState)] : rest;
  } else if (fallback === 'roomiest') {
    rest.sort((a, b) => freeRoom(state, b) - freeRoom(state, a) || (a < b ? -1 : 1));
  } else {
    rest.sort((a, b) => state.states[a]!.infrastructure - state.states[b]!.infrastructure || (a < b ? -1 : 1));
  }
  return [...named, ...rest];
}

/** The map as far as agendas need it: the state of each province. Without it, nothing is placed by the capital. */
export interface AgendaMap {
  state: string[];
}

function capitalStateOf(state: GameState, map: AgendaMap | undefined, country: CountryId): StateId | undefined {
  const capital = state.countries[country]?.capital ?? 0;
  return capital > 0 ? map?.state[capital] : undefined;
}

/** Buildings counted in levels on the state, and the field that holds them. */
const LEVELLED: Partial<Record<Building, 'forts' | 'antiAir' | 'coastalForts' | 'radar' | 'refineries'>> = {
  fort: 'forts',
  antiAir: 'antiAir',
  coastalFort: 'coastalForts',
  radar: 'radar',
  refinery: 'refineries',
};

function applyEffect(state: GameState, book: AgendaBook, map: AgendaMap | undefined, country: CountryId, effect: AgendaEffect, day: number, ctx?: EffectContext): void {
  const c = state.countries[country]!;
  switch (effect.type) {
    case 'mandate':
      c.mandateMilli = Math.max(0, c.mandateMilli + effect.amount * MILLI);
      break;
    case 'build': {
      let left = effect.count;
      if (effect.building === 'infrastructure') {
        // One level per state, so the effect spreads over several states.
        for (const id of placeStates(state, map, country, effect, (s) => state.states[s]!.infrastructure < 5)) {
          if (left <= 0) break;
          state.states[id]!.infrastructure += 1;
          left -= 1;
        }
        break;
      }
      if (effect.building === 'airfield') {
        const cap = book.rules.maxLevels?.airfield || 10;
        while (left > 0) {
          const target = placeStates(state, map, country, effect, (s) => (state.airfields[s] ?? 0) < cap)[0];
          if (!target) break;
          state.airfields[target] = (state.airfields[target] ?? 0) + 1;
          left -= 1;
        }
        break;
      }
      // Naval bases need the coast, which Agendas do not see: a goal grants them through events or not at all.
      if (effect.building === 'navalBase') break;
      const levelled = LEVELLED[effect.building];
      if (levelled) {
        // Forts, radar and the like: one level at a time, named states first, never past the most a state can hold.
        const cap = book.rules.maxLevels?.[effect.building] || 5;
        while (left > 0) {
          const target = placeStates(state, map, country, effect, (s) => (state.states[s]![levelled] ?? 0) < cap)[0];
          if (!target) break;
          state.states[target]![levelled] = (state.states[target]![levelled] ?? 0) + 1;
          left -= 1;
        }
        break;
      }
      while (left > 0) {
        const target = placeStates(state, map, country, effect, (s) => freeRoom(state, s) > 0)[0];
        if (!target) break;
        if (effect.building === 'workshop') state.states[target]!.workshops += 1;
        else if (effect.building === 'shipyard') state.states[target]!.shipyards = (state.states[target]!.shipyards ?? 0) + 1;
        else state.states[target]!.arsenals += 1;
        left -= 1;
      }
      break;
    }
    case 'slots': {
      // Spread over the named states if any are still held, otherwise over the fallback.
      const named = (effect.states ?? []).filter((id) => state.states[id]?.owner === country);
      const targets = named.length > 0 ? named : placeStates(state, map, country, { fallback: effect.fallback }, () => true);
      for (let i = 0; i < effect.count && targets.length > 0; i++) state.states[targets[i % targets.length]!]!.slots += 1;
      break;
    }
    case 'resource': {
      const target = placeStates(state, map, country, effect, () => true)[0];
      if (!target) break;
      const res = state.states[target]!.resources;
      res[effect.resource] = Math.max(0, (res[effect.resource] ?? 0) + effect.amount);
      break;
    }
    case 'equipment':
      c.stockpile[effect.equipment] = Math.max(0, (c.stockpile[effect.equipment] ?? 0) + effect.amount);
      break;
    case 'convoys':
      c.convoys = Math.max(0, c.convoys + effect.amount);
      break;
    case 'researchBonus':
      addResearchBoost(c.research, effect.branch, effect.milli, effect.uses);
      break;
    case 'researchSlot': {
      const slots = Math.min(MAX_AGENDA_SLOTS, Math.max(0, (c.research.extraSlots ?? 0) + effect.count));
      if (slots > 0) c.research.extraSlots = slots;
      else delete c.research.extraSlots;
      break;
    }
    case 'stability': {
      const p = state.politics[country];
      if (p) p.stabilityBaseMilli = Math.min(MILLI, Math.max(0, p.stabilityBaseMilli + effect.milli));
      break;
    }
    case 'warSupport': {
      const p = state.politics[country];
      if (p) p.warSupportBaseMilli = Math.min(MILLI, Math.max(0, p.warSupportBaseMilli + effect.milli));
      break;
    }
    case 'condition': {
      const modifiers = book.conditions[effect.condition];
      if (!modifiers) break;
      startCondition(state, country, effect.condition, modifiers, effect.days > 0 ? day + effect.days : -1, book.rules.maxConditions);
      break;
    }
    case 'endCondition': {
      const agenda = ensureAgenda(state, country);
      agenda.conditions = agenda.conditions.filter((x) => x.id !== effect.condition);
      break;
    }
    case 'annex':
      if (Object.values(state.states).some((r) => r.owner === effect.country)) {
        annexCountry(state, country, effect.country, map);
        logEvent(state, 'annexed', effect.country, country);
      }
      break;
    case 'takeStates':
      {
        const taken: Record<CountryId, StateId[]> = {};
        for (const id of effect.states) { const from = state.states[id]?.owner; if (from && from !== country) (taken[from] ??= []).push(id); }
        for (const id of effect.states) transferState(state, map, id, country);
        for (const from of sortedIds(taken)) logLand(state, from, country, taken[from]!);
      }
      break;
    default:
      applyWorldEffect(state, ctx ?? {}, country, effect);
  }
}

/** Hands one state to a new owner. Provinces the new owner occupied there are simply its own again. */
export function transferState(state: GameState, map: AgendaMap | undefined, id: StateId, to: CountryId): void {
  const s = state.states[id];
  if (!s || s.owner === to) return;
  const from = s.owner;
  s.owner = to;
  // Building sites there are lost to the old owner.
  const old = state.countries[from];
  if (old) old.construction = old.construction.filter((p) => p.state !== id);
  for (const p of Object.keys(state.control)) if (state.control[Number(p)] === to && map?.state[Number(p)] === id) delete state.control[Number(p)];
}

/** The whole of `target` joins `country`: its states, formations, fleets, air wings and stores. */
export function annexCountry(state: GameState, country: CountryId, target: CountryId, map?: AgendaMap): void {
  const into = state.countries[country];
  const gone = state.countries[target];
  if (!into || !gone || country === target) return;
  for (const id of sortedIds(state.states)) if (state.states[id]!.owner === target) state.states[id]!.owner = country;
  for (const id of sortedIds(state.units)) if (state.units[id]!.owner === target) state.units[id]!.owner = country;
  // The formations serve their new country outside any army; the old armies are stood down.
  for (const id of sortedIds(state.armies)) if (state.armies[id]!.owner === target) delete state.armies[id];
  for (const id of sortedIds(state.fleets)) if (state.fleets[id]!.owner === target) state.fleets[id]!.owner = country;
  for (const id of sortedIds(state.wings)) if (state.wings[id]!.owner === target) state.wings[id]!.owner = country;
  for (const p of Object.keys(state.control)) {
    const holder = state.control[Number(p)];
    if (holder === target) state.control[Number(p)] = country;
    // Ground the new owner had already taken in the war is simply its own now.
    if (state.control[Number(p)] === country && state.states[map?.state[Number(p)] ?? '']?.owner === country) delete state.control[Number(p)];
  }
  for (const key of sortedIds(gone.stockpile)) into.stockpile[key] = (into.stockpile[key] ?? 0) + gone.stockpile[key]!;
  for (const key of sortedIds(gone.resourceStock)) into.resourceStock[key] = (into.resourceStock[key] ?? 0) + gone.resourceStock[key]!;
  into.convoys += gone.convoys;
  gone.stockpile = {};
  gone.resourceStock = {};
  gone.convoys = 0;
  gone.construction = [];
  gone.production = [];
  // Its wars end with it.
  leaveAllWars(state, target);
  delete state.agendas[target];
}

// ---------------------------------------------------------------------------------------------
// The computer's choice

/**
 * The goal the computer queues next for a country, or '' for none. It plans one goal ahead,
 * so a new goal starts the day the last one ends. It takes the open goal with the highest
 * weight whose conditions hold today; ties go to the goal listed first. With the game rule
 * "free Agendas" its luck (fixed for a month and a game seed) reweighs the open goals.
 */
export function planAgendaPick(state: GameState, book: AgendaBook | undefined, country: CountryId): string {
  if (!book) return '';
  const agenda = agendaOf(state, country);
  if (agenda.queue.length > 0) return '';
  const tree = treeOf(book, country);
  if (!tree) return '';
  const ahead = new Set([...agenda.done, agenda.current]);
  let best = '';
  let bestWeight = 0;
  const free = state.options?.agendas === 'free' || state.options?.computer === 'free' ? book.rules.free : undefined;
  for (const goal of tree.goals) {
    const weight = free && goal.ai > 0 ? Math.floor((Math.max(goal.ai, free.floor) * (MILLI + aiLuck(state, country, `goal:${goal.id}`, free.luckMilli + 1))) / MILLI) : goal.ai;
    if (weight <= bestWeight || ahead.has(goal.id)) continue;
    if (!(goal.requires ?? []).every((group) => group.some((g) => ahead.has(g)))) continue;
    if ((goal.exclusive ?? []).some((g) => ahead.has(g))) continue;
    if (!allHold(state, country, goal.available) && !bypassed(state, country, goal)) continue;
    best = goal.id;
    bestWeight = weight;
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Loading and checking the data

/** Puts the book together from data/agendas/index.json and the tree files. */
export function assembleAgendaBook(index: Omit<AgendaBook, 'trees'>, trees: ReadonlyArray<AgendaTree>, maxLevels?: Partial<Record<Building, number>>): AgendaBook {
  const book: AgendaBook = { countries: { ...index.countries }, conditions: { ...index.conditions }, rules: { ...index.rules }, trees: {} };
  if (maxLevels) book.rules.maxLevels = { ...maxLevels };
  for (const tree of trees) book.trees[tree.id] = tree;
  return book;
}

/** Mistakes in the data, as plain sentences. Empty when all is well. `stateIds` lets it check named states. */
export function checkAgendaBook(book: AgendaBook, stateIds?: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  if (!book.trees['generic']) problems.push('There is no generic tree');
  for (const [country, tree] of Object.entries(book.countries)) if (!book.trees[tree]) problems.push(`${country} uses missing tree ${tree}`);
  const allIds = new Set<string>();
  for (const tree of Object.values(book.trees)) {
    const ids = new Set(tree.goals.map((g) => g.id));
    const spots = new Set<string>();
    for (const goal of tree.goals) {
      const at = `${goal.id} in ${tree.id}`;
      if (allIds.has(goal.id)) problems.push(`Goal ID used twice: ${at}`);
      allIds.add(goal.id);
      const spot = `${goal.x},${goal.y}`;
      if (spots.has(spot)) problems.push(`Two goals share a place in the drawing: ${at}`);
      spots.add(spot);
      if (!Number.isInteger(goal.days) || goal.days < 7) problems.push(`A goal must take a whole number of days, at least 7: ${at}`);
      if (!Number.isInteger(goal.ai) || goal.ai < 0) problems.push(`Computer weight must be a whole number, 0 or more: ${at}`);
      for (const group of goal.requires ?? []) {
        if (group.length === 0) problems.push(`Empty requirement group: ${at}`);
        for (const g of group) {
          if (!ids.has(g)) problems.push(`Requires unknown goal ${g}: ${at}`);
          else if (tree.goals.find((x) => x.id === g)!.y >= goal.y) problems.push(`Required goal ${g} must sit above it: ${at}`);
        }
      }
      for (const g of goal.exclusive ?? []) {
        const other = tree.goals.find((x) => x.id === g);
        if (!other) problems.push(`Shuts out unknown goal ${g}: ${at}`);
        else if (!(other.exclusive ?? []).includes(goal.id)) problems.push(`Rival goals must name each other: ${at} and ${g}`);
      }
      for (const effect of goal.effects) {
        if (effect.type === 'researchBonus' && (!Number.isInteger(effect.milli) || effect.milli <= 0 || !Number.isInteger(effect.uses) || effect.uses < 1)) problems.push(`A research bonus needs a whole milli above 0 and at least one use: ${at}`);
        if (effect.type === 'researchSlot' && (!Number.isInteger(effect.count) || effect.count < 1)) problems.push(`A research slot reward needs a whole count of 1 or more: ${at}`);
        if ((effect.type === 'condition' || effect.type === 'endCondition') && !book.conditions[effect.condition]) problems.push(`Unknown Condition ${effect.condition}: ${at}`);
        const named = effect.type === 'takeStates' ? effect.states : 'states' in effect ? effect.states ?? [] : [];
        if (stateIds) for (const s of named) if (!stateIds.has(s)) problems.push(`Unknown state ${s}: ${at}`);
      }
    }
  }
  for (const [id, mods] of Object.entries(book.conditions)) {
    for (const key of Object.keys(mods)) if (!(MODIFIERS as ReadonlyArray<string>).includes(key)) problems.push(`Condition ${id} has unknown modifier ${key}`);
  }
  return problems;
}

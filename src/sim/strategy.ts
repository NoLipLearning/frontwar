// The computer's strategy: what each country it plays is trying to do this month, and the
// country's standing wishes (its strategy file in data/ai/). Once a month the computer weighs up
// its situation and settles on a posture (build, prepare, war, defend) and a rival. The posture is
// stored in the game state through an `ai.plan` command, so every machine in a multiplayer game
// and every replay sees the same plan; the economy, ship, treaty and decision planners read it.
//
// Nothing here changes the world: it only produces Commands (architecture rule 3).

import type { PincerHabit } from './pincer-ai';
import { HOURS_PER_DAY, dayFromText } from './calendar';
import type { Command } from './commands';
import { atWar } from './land';
import { factionOf, type PoliticsRules } from './politics';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { underTreaty } from './treaties';
import { decisionCheck } from './events';
import { leverShare, type AnchorLevers } from './anchors';
import type { LandData } from './land';
import type { Campaign, CampaignBook, TheatreArea } from './ai';
import { note, noting, type DiaryData } from './diary';

/** A design the computer draws up for itself: found again by its name, used in place of `replaces`. */
export interface AiDesign {
  name: string;
  replaces: string;
  /** Technologies needed beyond those of its parts, such as the tank its equipment needs. */
  needs?: string[];
  battalions: Record<string, number>;
  support: Record<string, number>;
}

/** What the country is doing this month. */
export type Posture = 'build' | 'prepare' | 'war' | 'defend';
export const POSTURES: readonly Posture[] = ['build', 'prepare', 'war', 'defend'];

/** A country's standing wishes. Shares are weights: they need not add up to anything. */
export interface Strategy {
  /** How the Arsenals are shared out between kinds of equipment, in peace (build, prepare) and in war (war, defend). */
  production: { peace: Record<string, number>; war: Record<string, number> };
  /** A kind it cannot build yet hands its share to this kind (heavy to medium to light tanks). Absent: the share is spread over the rest. */
  productionFallback?: Record<string, string>;
  /**
   * Designs of its own the computer draws up once it has every technology they need, each
   * replacing a standard design when it trains (signals and hospitals in the infantry, tank
   * destroyers and self-propelled guns with the tanks). Absent: standard designs only.
   */
  designs?: AiDesign[];
  /** Weights of ship kinds the shipyards build once there are `minConvoys` merchant convoys. */
  ships: Record<string, number>;
  minConvoys: number;
  /** Share of new building sites that are Arsenals, in thousandths, by posture. */
  arsenalShareMilli: Record<Posture, number>;
  /** World Alarm, in thousandths, at which the country starts preparing for war. */
  prepareAtAlarmMilli: number;
  /** How the country feels about others: below 0 a rival to prepare against, above 0 a friend. */
  attitudes: Record<CountryId, number>;
  /** Non-aggression treaties it seeks, from a date. */
  treaties: { with: CountryId; from: string }[];
  /** Decisions it takes in a month at most. */
  decisionsPerMonth: number;
  /** How its armies go on the attack. */
  offensive: OffensiveStyle;
  /**
   * Historical play only: the day (YYYY-MM-DD) before which it takes no offensive into an enemy's ground, by enemy (France
   * and Britain waited behind their lines in 1939-40). It still takes back its own ground and defends. Free play ignores it.
   */
  holdUntil?: Record<CountryId, string>;
  /** Historical play only: the day before which it sends no whole army over the sea against an enemy (`landings.ai.force`), by enemy; single formations still land. */
  forcesFrom?: Record<CountryId, string>;
  /** Fewest warships (any ship that fights) a fleet must have to put to sea in wartime. */
  minFleetWarships: number;
  /** Smaller habits of the computer's play. Absent in a hand-made strategy: none of them apply. */
  habits?: Habits;
  /** Not in any file: today's pressure from the Timeline layer on each enemy, and the levers, put in by the session each day (src/sim/anchors.ts). */
  steer?: { pressure: Record<CountryId, number>; levers: AnchorLevers };
}

/** Smaller habits of the computer's play, in thousandths unless said otherwise. */
export interface Habits {
  /**
   * Luck in close choices: how far the computer's own sense of good enough odds wanders from
   * month to month (up or down by this share), and how much a technology's place in the queue
   * may shift (in thousandths of a year). Different seeds then give different games.
   */
  luckMilli: number;
  researchLuckMilli: number;
  /**
   * Research by posture: branches in the order the country puts them first, and how much a
   * step down that list is worth against a technology's year (thousandths of a year).
   */
  researchBranches: Record<Posture, string[]>;
  researchStepMilli: number;
  /**
   * Counter-intelligence: raised one level a month towards the strongest bureau among its
   * enemies, the countries with a war goal on it and its rival, while it has this much Mandate.
   */
  counterIntelMinMandateMilli: number;
  /**
   * Border watch: at peace, the formations it keeps facing a neighbour that holds a war goal on
   * it (or is justifying one), against that neighbour's formations. Most of the army, as a rule.
   */
  borderWatchMilli: number;
  /** Armies left facing a country the war with which is over give that front up, and at peace ride home (`planHomecoming`). */
  homecoming?: boolean;
  /**
   * Rival watch: at peace, against a neighbour it counts a strong rival (an attitude of
   * `rivalWatchAttitude` or below in its strategy file), the formations it keeps facing that
   * neighbour, against the neighbour's formations (France manned its German border for years
   * before 1939). Absent or 0: none.
   */
  rivalWatchMilli?: number;
  rivalWatchAttitude?: number;
  /**
   * Threat: at peace, the army it wants is at least this share of the formations of the
   * countries that threaten it (a war goal or one being justified on it, and its rival when they
   * share a border), whatever the size of its industry, within its manpower.
   */
  threatShareMilli: number;
  /**
   * Store glut: a kind of equipment a standard division needs, whose store is worth this many
   * divisions (thousandths) or more, gets no new Arsenals; they go to the kind in shortest supply.
   * Absent or 0: no limit.
   */
  storeGlutMilli?: number;
  /**
   * Stockpiling raw materials it must import: in these postures the computer buys beyond its daily
   * shortfall until it holds this many days of it in store, filling the gap over `stockpileFillDays`
   * (Germany's Four Year Plan laid in ores before 1939). Absent: it buys only the shortfall, once
   * under two months are left.
   */
  stockpileDays?: Partial<Record<Posture, number>>;
  stockpileFillDays?: number;
  /**
   * Levy saving: at war, with fewer men in the pool than this share (thousandths) of its recruitable
   * men, the computer holds back decisions until it has the Mandate for a harsher conscription law.
   * Absent or 0: never.
   */
  levySavingMilli?: number;
  /** True: armour and motorised formations gather in one army of the main effort, so it can lead a spearhead. */
  armourSpearhead?: boolean;
  /** An army that brings this many times (thousandths) the odds it needs attacks without waiting for its plan; 0 never. */
  rushOddsMilli: number;
  /**
   * Counter-attack (defence plans): an army that only holds goes over to the attack to take back its
   * own ground next to it when the enemy facing it is worn below counterWornMilli of its
   * organisation and the army brings counterOddsMilli of the odds it needs. Absent or 0: never.
   */
  counterWornMilli?: number;
  counterOddsMilli?: number;
  /** Share of new infantry formations trained with anti-tank guns once an enemy or rival fields armour. */
  antiTankShareMilli: number;
  /** Share of new infantry trained as marines, in thousandths (countries that plan landings). Absent: none. */
  marineShareMilli?: number;
  /**
   * Air: a wing worn down below restWingBelowMilli of its full size is rested, and flies again
   * once replacements bring it to flyWingAboveMilli (or at once, above the lower mark, when
   * there are no aircraft in store to wait for). Absent: wings fly to the last aircraft.
   */
  restWingBelowMilli?: number;
  flyWingAboveMilli?: number;
  /**
   * Worn wings beyond the few being refilled fly for the main effort all the same while they keep
   * at least this share of their aircraft. Absent: they wait on the ground, however long it takes.
   */
  wornFlyMilli?: number;
  /**
   * Fleets: a fleet runs for port from enemies in its waters with more than this many
   * thousandths of the strength its side has there, and stays in port while its home waters
   * are held by that much (a fleet in being). Absent: 2000.
   */
  fleetRunOddsMilli?: number;
  /**
   * Changing idle Workshops into Arsenals, at war with no room left for a new factory: it always keeps this
   * many idle for other building, and changes none while its industry has less than this share
   * (thousandths) of the coal and steel it needs, for Arsenals burn both. Absent: never.
   */
  convert?: { keepIdle: number; minIndustryMilli: number };
  /**
   * Roads for the army: each month the computer raises the roads of its own states whose armies need more
   * than this share (thousandths) of what the state can feed, the worst fed first, with at most this many
   * such sites under way; then those on the border of a campaign's enemies from its `roads` day, up to
   * `borderLevel`. Absent: never.
   */
  armyRoads?: { fillMilli: number; atOnce: number; borderLevel?: number };
  /** Home defence: one fighter wing in this many flies interception over its country's raided industry and ports before any front. Absent: fronts first. */
  homeDefenceEvery?: number;
  /** Share of its fighter wings, in thousandths, a country keeps at home on interception over its richest industry, whatever the fronts need. Absent: none. */
  homeFightersMilli?: number;
}

/**
 * The computer's luck: a whole number from 0 up to `bound`, fixed for a country, a key and a
 * month, and different from one game seed to the next. Worked out from the game's seed, so it
 * never draws from the simulation's generator and every machine gets the same answer.
 */
export function aiLuck(state: GameState, country: CountryId, key: string, bound: number): number {
  if (state.aiSeed === undefined || bound <= 1) return 0;
  const month = Math.floor(state.hour / (HOURS_PER_DAY * 30));
  const text = `${country}|${key}|${month}`;
  let h = (state.aiSeed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) % bound;
}

/** When the computer's armies attack, in thousandths. */
export interface OffensiveStyle {
  /** Share of the full planning bonus an army must have built before it attacks. */
  planningMilli: number;
  /** Strength it must bring against what faces it before it attacks. */
  oddsMilli: number;
  /** The same when the enemy holds most of the sky over the front (under `skyMilli` of it ours). */
  oddsUnderEnemySkyMilli: number;
  skyMilli: number;
  /** Strength it keeps facing an enemy that is not its main effort, against that enemy's, so it can hold. */
  holdMilli: number;
  /** Days it leaves a target alone after an attack on it broke down or a landing went in. */
  cooldownDays: number;
  /** Below this share of its recruitable men left to call up, it only defends. */
  minManpowerMilli: number;
  /** Formations in one of its armies (at most the rules' cap): smaller armies share out between fronts more finely. */
  armyUnits: number;
  /**
   * Formations the main effort wants, against the enemy's there. While it has fewer, theatres
   * that only hold send it what they have beyond their `holdMilli` share, a few a day.
   */
  mainWantMilli?: number;
  /**
   * An army goes when it has the odds at its best point (one enemy province, with the formations
   * that can reach it), not against everything that stands next to it: a front is broken at one
   * point. Each attack is still weighed on its own before it goes in. Absent: against all of it.
   */
  pointOdds?: boolean;
  /** Only the nearest army turns back to clear a pocket or a landing on the country's own ground. Absent: every army does. */
  clearNearest?: boolean;
  /**
   * Momentum: an army that fought within this many days and has reached its target gets the next
   * one and goes on the same day, without building its plan up again. Absent: it stops to plan.
   */
  momentumDays?: number;
  /** Pincers: pairs of armies sent out to close a ring round enemy armies (src/sim/pincer-ai.ts). Absent: none. */
  pincers?: PincerHabit;
}

/** The default strategy and each country's own (only what differs from the default). */
export interface StrategyBook {
  default: Strategy;
  countries: Record<CountryId, Partial<Strategy>>;
  /** Theatres of war drawn as map areas (`data/ai/theatres.json`); absent = theatres follow the border alone. */
  theatres?: TheatreArea[];
  /** Campaign plans of the great powers in Historical play (`data/ai/campaigns.json`); absent = none. */
  campaigns?: Omit<CampaignBook, 'list'> & { countries: Record<CountryId, Campaign[]> };
}

/** The plan in force for a country the computer plays. */
export interface StrategicPlan {
  posture: Posture;
  /** The country it fears or means to fight most, or '' for none. */
  rival: CountryId;
  /** Day the posture was taken up. */
  since: number;
  /**
   * Targets the computer leaves alone for a while after an attack on them broke down or a landing
   * went in: state ID to the last day of the wait. Absent when there are none; at most `MAX_COOLDOWNS`.
   */
  cooldowns?: Record<string, number>;
  /**
   * Campaign support from the Timeline layer's last resort: extra attack (thousandths) for the
   * country's formations fighting that enemy, while a historical anchor is far behind schedule.
   * Absent when there is none; at most `MAX_CAMPAIGNS` enemies.
   */
  campaign?: Record<CountryId, number>;
  /**
   * The theatre of the land war's main effort (a theatre ID from planOperations: an area of
   * `data/ai/theatres.json`, or an enemy's ID), kept so the plan stays put until there is a reason
   * to change it. Absent before the first war plan.
   */
  main?: string;
}

/** The most targets a country's computer remembers waiting on. */
export const MAX_COOLDOWNS = 32;
export const MAX_CAMPAIGNS = 8;

export type StrategyCommand =
  | { type: 'ai.plan'; country: CountryId; posture: Posture; rival: CountryId }
  | { type: 'ai.cooldown'; country: CountryId; target: string; days: number }
  | { type: 'ai.campaign'; country: CountryId; enemy: CountryId; attackMilli: number }
  | { type: 'ai.main'; country: CountryId; theatre: string };

export function isStrategyCommand(command: Command): command is StrategyCommand {
  return command.type === 'ai.plan' || command.type === 'ai.cooldown' || command.type === 'ai.campaign' || command.type === 'ai.main';
}

/** Whether the computer is still waiting before it tries this state again. */
export function coolingDown(state: GameState, country: CountryId, target: string): boolean {
  const until = state.strategy?.[country]?.cooldowns?.[target];
  return until !== undefined && until >= Math.floor(state.hour / HOURS_PER_DAY);
}

/** The country's strategy: its own file over the default. */
export function strategyOf(book: StrategyBook, country: CountryId): Strategy {
  const own = book.countries[country];
  if (!own) return book.default;
  const habits = book.default.habits || own.habits ? ({ ...book.default.habits, ...own.habits } as Habits) : undefined;
  return { ...book.default, ...own, offensive: { ...offensiveOf(book.default), ...(own.offensive ?? {}) }, habits };
}

/** Used when a strategy has no `offensive` (a test's hand-made strategy). Matches default.json. */
export const STANDARD_OFFENSIVE: OffensiveStyle = { planningMilli: 667, oddsMilli: 350, oddsUnderEnemySkyMilli: 500, skyMilli: 300, holdMilli: 600, cooldownDays: 30, minManpowerMilli: 100, armyUnits: 24 };

export const offensiveOf = (strategy: Strategy | undefined): OffensiveStyle => strategy?.offensive ?? STANDARD_OFFENSIVE;

/**
 * The style an army uses against one enemy (or, with no enemy named, the strongest pressure on any):
 * the country's own, made bolder by the pressure from anchors that are behind schedule. No pressure:
 * the style unchanged.
 */
/**
 * The strategy with the waiting years (`holdUntil`) of the country's overlord and faction leader added under its own:
 * India, Algeria or Canada strike into Germany no sooner than Britain or France does.
 */
export function withLeadersHold(state: GameState, book: StrategyBook, country: CountryId, strategy: Strategy): Strategy {
  const leaders = [state.countries[country]?.overlord ?? '', factionOf(state, country)?.leader ?? ''].filter((c) => c !== '' && c !== country);
  let hold: Record<CountryId, string> | undefined;
  for (const leader of leaders) {
    const theirs = strategyOf(book, leader).holdUntil;
    if (theirs) hold = { ...theirs, ...hold };
  }
  return hold ? { ...strategy, holdUntil: { ...hold, ...strategy.holdUntil } } : strategy;
}

/** Whether the strategy's `holdUntil` still keeps the country from striking into `enemy`'s ground today. */
export function heldBack(state: GameState, strategy: Strategy | undefined, enemy: CountryId): boolean {
  return before(state, strategy?.holdUntil?.[enemy]);
}

/** Whether the strategy's `forcesFrom` still keeps the country from sending a whole army over the sea against `enemy`. */
export function forcesHeldBack(state: GameState, strategy: Strategy | undefined, enemy: CountryId): boolean {
  return before(state, strategy?.forcesFrom?.[enemy]);
}

/** Whether today comes before a day (YYYY-MM-DD) history sets; never in Free play. */
function before(state: GameState, until: string | undefined): boolean {
  if (!until || state.options?.computer === 'free') return false;
  const day = dayFromText(until);
  return day >= 0 && Math.floor(state.hour / HOURS_PER_DAY) < day;
}

export function steeredOffensive(strategy: Strategy | undefined, enemy?: CountryId): OffensiveStyle {
  const style = offensiveOf(strategy);
  const steer = strategy?.steer;
  if (!steer) return style;
  const pressure = enemy !== undefined ? steer.pressure[enemy] ?? 0 : Math.max(0, ...Object.values(steer.pressure));
  if (pressure <= 0) return style;
  const l = steer.levers;
  return {
    ...style,
    oddsMilli: style.oddsMilli - leverShare(Math.trunc((style.oddsMilli * l.oddsCutMilli) / MILLI), pressure),
    oddsUnderEnemySkyMilli: style.oddsUnderEnemySkyMilli - leverShare(Math.trunc((style.oddsUnderEnemySkyMilli * l.oddsCutMilli) / MILLI), pressure),
    planningMilli: style.planningMilli - leverShare(Math.trunc((style.planningMilli * l.planningCutMilli) / MILLI), pressure),
    holdMilli: style.holdMilli - leverShare(Math.trunc((style.holdMilli * l.holdCutMilli) / MILLI), pressure),
    mainWantMilli: style.mainWantMilli === undefined ? style.mainWantMilli : style.mainWantMilli + leverShare(l.mainWantAddMilli, pressure),
  };
}

/** True when a country has so few men left to call up that the computer only defends. */
export function shortOfMen(state: GameState, country: CountryId, strategy: Strategy | undefined): boolean {
  const own = state.countries[country];
  if (!own || !strategy || own.recruitable <= 0) return false;
  return own.manpower * MILLI < own.recruitable * offensiveOf(strategy).minManpowerMilli;
}

/** The extra attack (thousandths) a country's formations have against these enemies from the Timeline layer's last resort: the largest that applies. */
export function campaignAttack(state: GameState, country: CountryId, enemies: ReadonlySet<CountryId>): number {
  const campaign = state.strategy?.[country]?.campaign;
  if (!campaign) return 0;
  let best = 0;
  for (const enemy of enemies) best = Math.max(best, campaign[enemy] ?? 0);
  return best;
}

export function planOf(state: GameState, country: CountryId): StrategicPlan | undefined {
  return state.strategy?.[country];
}

/** The posture in force: 'build' when the computer has made no plan. */
export function postureOf(state: GameState, country: CountryId): Posture {
  return state.strategy?.[country]?.posture ?? 'build';
}

export function validateStrategyCommand(state: GameState, command: StrategyCommand): { ok: true } | { ok: false; reason: string } {
  if (!state.countries[command.country]) return { ok: false, reason: 'Unknown country' };
  if (command.type === 'ai.campaign') {
    if (!state.countries[command.enemy] || command.enemy === command.country) return { ok: false, reason: 'Unknown enemy' };
    if (!Number.isInteger(command.attackMilli) || command.attackMilli < 0 || command.attackMilli > 1000) return { ok: false, reason: 'Support is 0 to 1000' };
    return { ok: true };
  }
  if (command.type === 'ai.main') {
    if (typeof command.theatre !== 'string' || command.theatre.length === 0 || command.theatre.length > 40) return { ok: false, reason: 'A theatre is a name of 1 to 40 letters' };
    return { ok: true };
  }
  if (command.type === 'ai.cooldown') {
    if (!state.states[command.target]) return { ok: false, reason: 'Unknown state' };
    if (!Number.isInteger(command.days) || command.days < 1 || command.days > 365) return { ok: false, reason: 'A wait is 1 to 365 days' };
    return { ok: true };
  }
  if (!POSTURES.includes(command.posture)) return { ok: false, reason: 'Unknown posture' };
  if (command.rival !== '' && (!state.countries[command.rival] || command.rival === command.country)) return { ok: false, reason: 'Unknown rival' };
  return { ok: true };
}

export function applyStrategyCommand(state: GameState, command: StrategyCommand): void {
  const plans = (state.strategy ??= {});
  const before = plans[command.country];
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  if (command.type === 'ai.campaign') {
    const plan = (plans[command.country] ??= { posture: 'build', rival: '', since: day });
    const next: Record<string, number> = { ...(plan.campaign ?? {}) };
    if (command.attackMilli === 0) delete next[command.enemy]; else next[command.enemy] = command.attackMilli;
    const kept = Object.keys(next).sort().slice(0, MAX_CAMPAIGNS);
    if (kept.length === 0) delete plan.campaign;
    else plan.campaign = Object.fromEntries(kept.map((id) => [id, next[id]!]));
    return;
  }
  if (command.type === 'ai.main') {
    const plan = (plans[command.country] ??= { posture: 'build', rival: '', since: day });
    plan.main = command.theatre;
    return;
  }
  if (command.type === 'ai.cooldown') {
    const plan = (plans[command.country] ??= { posture: 'build', rival: '', since: day });
    const waits: Record<string, number> = { ...(plan.cooldowns ?? {}), [command.target]: day + command.days };
    // Waits that are over are forgotten, and only the longest-running are kept past the cap.
    const kept = Object.keys(waits).filter((id) => waits[id]! >= day).sort((a, b) => waits[b]! - waits[a]! || (a < b ? -1 : 1)).slice(0, MAX_COOLDOWNS);
    if (kept.length === 0) delete plan.cooldowns;
    else plan.cooldowns = Object.fromEntries(kept.sort().map((id) => [id, waits[id]!]));
    return;
  }
  const keep = { ...(before?.cooldowns ? { cooldowns: before.cooldowns } : {}), ...(before?.campaign ? { campaign: before.campaign } : {}), ...(before?.main ? { main: before.main } : {}) };
  plans[command.country] = { posture: command.posture, rival: command.rival, since: before && before.posture === command.posture ? before.since : day, ...keep };
  // Plans of countries that are gone are dropped, so the table never outgrows the living countries.
  for (const id of Object.keys(plans)) if (!state.countries[id]) delete plans[id];
}

/** Formations of each country. */
export function formationCounts(state: GameState): Record<CountryId, number> {
  const counts: Record<CountryId, number> = {};
  for (const id in state.units) {
    const owner = state.units[id]!.owner;
    counts[owner] = (counts[owner] ?? 0) + 1;
  }
  return counts;
}

/** Thousandths: a side counts as losing when the enemy has this much of its strength or more. */
const DEFEND_RATIO_MILLI = 1500;
/** Thousandths: a side already defending goes on doing so until the enemy has less than this much of its strength. */
const DEFEND_LEAVE_MILLI = 1200;
/** Days ahead the computer looks for a war it means to start. */
const AMBITION_LEAD_DAYS = 365;

/**
 * The plan the country should have now.
 * - At war: `war`, or `defend` when the enemies together have half as many formations again as the country and its faction; the rival is the strongest enemy.
 * - At peace: `prepare` when the world is alarmed enough, a country holds a war goal on it, or it means to start a war within a year; otherwise `build`.
 *   The rival is the country with a war goal on it, else the target of its own coming war, else the rival it fears most (attitude times strength).
 */
export function planStrategy(state: GameState, book: StrategyBook, country: CountryId, strength: Record<CountryId, number>, politics?: PoliticsRules, borders?: ReadonlyMap<CountryId, ReadonlySet<CountryId>>, why?: DiaryData): StrategicPlan {
  const strategy = strategyOf(book, country);
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const ids = sortedIds(state.countries);
  const enemies = ids.filter((id) => id !== country && atWar(state, country, id));
  const keep = (posture: Posture, rival: CountryId): StrategicPlan => {
    const before = state.strategy?.[country];
    return { posture, rival, since: before && before.posture === posture ? before.since : day };
  };
  if (enemies.length > 0) {
    const friends = factionOf(state, country)?.members ?? [country];
    const ours = friends.reduce((n, id) => n + (strength[id] ?? 0), 0);
    // Only enemies that can reach the country or its friends overland count against it, unless it has no land neighbours (an island): a far-off colony's garrison is no threat to its homeland.
    const near = new Set<CountryId>();
    for (const id of friends) for (const n of borders?.get(id) ?? []) near.add(n);
    const reach = borders && (borders.get(country)?.size ?? 0) > 0 ? enemies.filter((id) => near.has(id)) : enemies;
    const theirs = reach.reduce((n, id) => n + (strength[id] ?? 0), 0);
    let rival = enemies[0]!;
    for (const id of enemies) if ((strength[id] ?? 0) > (strength[rival] ?? 0)) rival = id;
    // Once defending, it takes a clear turn before it goes back to war: the posture does not flip every look.
    const bar = state.strategy?.[country]?.posture === 'defend' ? DEFEND_LEAVE_MILLI : DEFEND_RATIO_MILLI;
    const outnumbered = theirs * 1000 >= ours * bar, short = shortOfMen(state, country, strategy);
    if (why) Object.assign(why, { why: outnumbered ? 'outnumbered by enemies within reach' : short ? 'short of men' : 'at war', ours, theirs, enemies: enemies.join('+') });
    return keep(outnumbered || short ? 'defend' : 'war', rival);
  }
  // Someone holds a war goal on us.
  const threat = ids.find((id) => id !== country && (state.politics[id]?.warGoals ?? []).some((g) => g.target === country));
  if (threat) {
    if (why) Object.assign(why, { why: `${threat} holds a war goal on it` });
    return keep('prepare', threat);
  }
  // A war we mean to start within the year.
  const ambition = state.options?.computer === 'free' ? undefined : (politics?.ai?.ambitions ?? []).find((a) => a.country === country && state.countries[a.target] && day + AMBITION_LEAD_DAYS >= dayFromText(a.notBefore));
  if (ambition) {
    if (why) Object.assign(why, { why: `means to start a war on ${ambition.target} (not before ${ambition.notBefore})` });
    return keep('prepare', ambition.target);
  }
  let rival: CountryId = '', worst = 0;
  for (const id of Object.keys(strategy.attitudes).sort()) {
    const attitude = strategy.attitudes[id]!;
    if (attitude >= 0 || !state.countries[id]) continue;
    const fear = -attitude * (strength[id] ?? 0);
    if (fear > worst) { worst = fear; rival = id; }
  }
  const alarm = state.diplomacy?.alarmMilli ?? 0;
  if (why) Object.assign(why, { why: alarm >= strategy.prepareAtAlarmMilli ? `world alarm ${alarm} at or above ${strategy.prepareAtAlarmMilli}` : 'at peace', rival: rival || 'nobody' });
  return keep(alarm >= strategy.prepareAtAlarmMilli ? 'prepare' : 'build', rival);
}

/** The `ai.plan` command, if the plan has changed. */
export function planStrategyOrders(state: GameState, book: StrategyBook, country: CountryId, strength: Record<CountryId, number>, politics?: PoliticsRules, borders?: ReadonlyMap<CountryId, ReadonlySet<CountryId>>): Command[] {
  const why: DiaryData | undefined = noting() ? {} : undefined;
  const plan = planStrategy(state, book, country, strength, politics, borders, why);
  const now = state.strategy?.[country];
  if (now && now.posture === plan.posture && now.rival === plan.rival) return [];
  if (why) note(state.hour, country, '', 'plan.aims', { posture: plan.posture, rival: plan.rival || 'nobody', was: now ? `${now.posture} against ${now.rival || 'nobody'}` : 'none', ...why });
  return [{ type: 'ai.plan', country, posture: plan.posture, rival: plan.rival }];
}

/**
 * Arsenals each kind of equipment should have under the strategy, out of `total`: shared by
 * weight, the rest of the rounding to the heaviest weights first (ties by ID).
 */
export function productionTargets(strategy: Strategy, posture: Posture, total: number, allowed: (equipment: string) => boolean): Record<string, number> {
  const wished = posture === 'war' || posture === 'defend' ? strategy.production.war : strategy.production.peace;
  // A kind not yet allowed passes its share down its fallback chain to the first kind that is.
  const mix: Record<string, number> = {};
  for (const k of Object.keys(wished).sort()) {
    let kind = k;
    for (let hops = 0; !allowed(kind) && strategy.productionFallback?.[kind] && hops < 8; hops++) kind = strategy.productionFallback[kind]!;
    mix[kind] = (mix[kind] ?? 0) + wished[k]!;
  }
  const kinds = Object.keys(mix).filter((k) => mix[k]! > 0 && allowed(k)).sort();
  const weight = kinds.reduce((n, k) => n + mix[k]!, 0);
  const out: Record<string, number> = {};
  if (weight === 0 || total <= 0) return out;
  let given = 0;
  for (const k of kinds) given += out[k] = Math.floor((total * mix[k]!) / weight);
  const byWeight = [...kinds].sort((a, b) => mix[b]! - mix[a]! || (a < b ? -1 : 1));
  for (let i = 0; given < total; i++, given++) out[byWeight[i % byWeight.length]!]!++;
  return out;
}

/**
 * Production lines moved toward the strategy's share, a few Arsenals a month so lines keep most
 * of their efficiency: spare Arsenals go to the kind furthest below its share; otherwise up to a
 * tenth of all Arsenals move from the line furthest above its share to the kind furthest below.
 */
export function mixOrders(state: GameState, country: CountryId, targets: Record<string, number>, total: number, maxLines: number, switchable = false): Command[] {
  const own = state.countries[country];
  if (!own) return [];
  const kinds = Object.keys(targets).sort();
  if (kinds.length === 0) return [];
  const lineOf = (kind: string) => own.production.findIndex((l) => l.equipment === kind);
  const has = (kind: string) => own.production.filter((l) => l.equipment === kind).reduce((n, l) => n + l.arsenals, 0);
  const gap = (kind: string) => (targets[kind] ?? 0) - has(kind);
  let short = '';
  for (const kind of kinds) if (gap(kind) > 0 && (short === '' || gap(kind) > gap(short))) short = kind;
  const used = own.production.reduce((n, l) => n + l.arsenals, 0);
  const add = (kind: string, arsenals: number): Command[] => {
    const index = lineOf(kind);
    if (index >= 0) return [{ type: 'production.setArsenals', country, index, arsenals: own.production[index]!.arsenals + arsenals }];
    if (own.production.length >= maxLines) {
      // No room for a line: an idle line switches over, keeping part of what its Arsenals learned.
      const idle = own.production.findIndex((l) => l.arsenals === 0);
      if (idle < 0 || !switchable) return [];
      return [{ type: 'production.switchLine', country, index: idle, equipment: kind }, { type: 'production.setArsenals', country, index: idle, arsenals }];
    }
    return [{ type: 'production.addLine', country, equipment: kind }, { type: 'production.setArsenals', country, index: own.production.length, arsenals }];
  };
  if (used < total) {
    const kind = short || [...kinds].sort((a, b) => (targets[b] ?? 0) - (targets[a] ?? 0) || (a < b ? -1 : 1))[0]!;
    const commands = add(kind, total - used);
    if (commands.length > 0) return commands;
    if (own.production.length > 0) return [{ type: 'production.setArsenals', country, index: 0, arsenals: own.production[0]!.arsenals + total - used }];
    return [];
  }
  if (short === '') return [];
  // The line furthest above its share gives (a kind outside the mix is entirely above it).
  let donor = -1, over = 0;
  own.production.forEach((line, i) => {
    const excess = line.arsenals - Math.max(0, (targets[line.equipment] ?? 0) - (has(line.equipment) - line.arsenals));
    if (line.arsenals > 0 && excess > over) { over = excess; donor = i; }
  });
  if (donor < 0) return [];
  const move = Math.min(over, gap(short), Math.max(1, Math.floor(total / 10)));
  const index = lineOf(short);
  if (index < 0 && own.production.length >= maxLines) {
    // No room for a line: a line making something outside the mix switches over whole.
    const line = own.production[donor]!;
    if (!switchable || (targets[line.equipment] ?? 0) > 0) return [];
    return [{ type: 'production.switchLine', country, index: donor, equipment: short }];
  }
  const commands: Command[] = [{ type: 'production.setArsenals', country, index: donor, arsenals: own.production[donor]!.arsenals - move }];
  return commands.concat(add(short, move));
}

/** How many of `wanted` new sites should be Arsenals, given what is already queued. */
export function arsenalSites(state: GameState, country: CountryId, strategy: Strategy, posture: Posture, wanted: number): number {
  const queue = state.countries[country]?.construction ?? [];
  const queuedArsenals = queue.filter((p) => p.building === 'arsenal' && !p.convert).length;
  const factories = queue.filter((p) => !p.convert && (p.building === 'arsenal' || p.building === 'workshop')).length + wanted;
  const target = Math.floor((factories * strategy.arsenalShareMilli[posture] + 999) / 1000);
  return Math.max(0, Math.min(wanted, target - queuedArsenals));
}

/** The next ship kind for an empty shipyard queue: convoys first, then the strategy's mix in turn, month by month. */
export function nextShip(state: GameState, country: CountryId, strategy: Strategy, known: (kind: string) => boolean, queued = 0): string {
  const own = state.countries[country];
  if (!own || own.convoys < strategy.minConvoys) return 'convoy';
  const kinds = Object.keys(strategy.ships).filter((k) => strategy.ships[k]! > 0 && (k === 'convoy' || known(k))).sort();
  const weight = kinds.reduce((n, k) => n + strategy.ships[k]!, 0);
  if (weight === 0) return 'convoy';
  let at = (Math.floor(state.hour / (HOURS_PER_DAY * 30)) + queued) % weight;
  for (const k of kinds) {
    if (at < strategy.ships[k]!) return k;
    at -= strategy.ships[k]!;
  }
  return kinds[0]!;
}

/** The strategy seeks a treaty with `other`, and its date has come. */
export function seeksTreaty(state: GameState, strategy: Strategy, other: CountryId): boolean {
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  return strategy.treaties.some((t) => t.with === other && day >= dayFromText(t.from));
}

/** Treaties the strategy seeks that are due, and in `defend` one with the strongest rival not already at war with it, so it fights on one front. */
export function treatyOfferOrders(state: GameState, strategy: Strategy, country: CountryId, strength: Record<CountryId, number>): Command[] {
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const offered = (target: CountryId) => (state.diplomacy?.treatyOffers ?? []).some((o) => (o.from === country && o.to === target) || (o.from === target && o.to === country));
  const can = (target: CountryId) => target !== country && !!state.countries[target] && !underTreaty(state, country, target) && !atWar(state, country, target) && !offered(target);
  const commands: Command[] = [];
  for (const wish of strategy.treaties) {
    if (day >= dayFromText(wish.from) && can(wish.with)) commands.push({ type: 'treaty.offer', country, target: wish.with });
  }
  if (postureOf(state, country) === 'defend') {
    let best = '';
    for (const id of Object.keys(strategy.attitudes).sort()) {
      if (strategy.attitudes[id]! >= 0 || !can(id) || commands.some((c) => c.type === 'treaty.offer' && c.target === id)) continue;
      if (best === '' || (strength[id] ?? 0) > (strength[best] ?? 0)) best = id;
    }
    if (best !== '') commands.push({ type: 'treaty.offer', country, target: best });
  }
  return commands;
}

/**
 * Decisions the computer takes this month: the ones open to it with the highest `ai` weight
 * (ties by ID), as long as Mandate stays above `reserveMilli` afterwards. Decisions without a
 * weight are left to players.
 */
export function decisionOrders(state: GameState, land: LandData, strategy: Strategy, country: CountryId, reserveMilli: number): Command[] {
  const decisions = land.events?.decisions ?? [];
  const own = state.countries[country];
  if (!own || decisions.length === 0 || strategy.decisionsPerMonth <= 0) return [];
  const ranked = decisions.filter((d) => (d.ai ?? 0) > 0).sort((a, b) => b.ai! - a.ai! || (a.id < b.id ? -1 : 1));
  const commands: Command[] = [];
  let mandate = own.mandateMilli;
  for (const rule of ranked) {
    if (commands.length >= strategy.decisionsPerMonth) break;
    if (mandate - rule.costMilli < reserveMilli) continue;
    if (!decisionCheck(state, land, country, rule.id).ok) continue;
    commands.push({ type: 'decision.take', country, decision: rule.id });
    mandate -= rule.costMilli;
  }
  return commands;
}

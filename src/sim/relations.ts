import { HOURS_PER_DAY } from './calendar';
import { annex, makeDemand, ownsLand } from './effects';
import { setMarching, unitCount, type LandData } from './land';
import { releaseUnits } from './operations';
import { whitePeace } from './peace';
import {
  areAllied,
  atWarAtAll,
  enemiesOf,
  factionOf,
  guarantees,
  hasPact,
  hasWarGoal,
  isAtWar,
  isJustifying,
  logEvent,
  mandateGainOf,
  overlordOf,
  shiftPopularity,
  type Breakdown,
  type BreakdownPart,
  type DiplomacyAiRules,
  type PoliticsRules,
} from './politics';
import { factoryTotals } from './research';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { hasEmbargo } from './traderelations';
import { underTreaty } from './treaties';
import { conflictsOf, sideOf } from './wars';

/**
 * Diplomacy in depth: what countries think of each other and the things that move it.
 *
 * - Opinion: how one country sees another, -100 to +100 (stored as thousandths, -100000 to
 *   100000). It is never stored whole: `opinionOf` adds up its causes (governments, factions,
 *   promises, wars, occupied home ground, trade, risings backed) plus a remembered part kept in
 *   `diplomacy.opinion` ("FROM>TO"), which improving relations raises and insults (demands,
 *   being thrown out of a faction) lower, and which fades back towards nothing every day.
 * - Improving relations: a standing order that costs Mandate every day (`diplomacy.improving`).
 * - Factions: the leader can throw a member out or hand the leadership to another member.
 * - Territorial demands from the Diplomacy screen, put to the owner as the same demand event the
 *   Agenda goals use (effects.ts `makeDemand`).
 * - White peace by offer: the other side accepts or refuses (`diplomacy.peaceOffers`).
 * - Subjects' autonomy, 0 to 1000 (`diplomacy.autonomy`, absent = the starting value): it drifts
 *   towards a target worked out from its causes; its band sets the Mandate and men the subject
 *   pays its overlord. The overlord can tighten its grip, integrate a subject that is ruled
 *   directly, or set it free; a subject whose autonomy reaches 1000 goes free on its own.
 * - Expeditionary forces: formations lent to an ally fighting the same enemy. They serve under it
 *   (`volunteerOf` with `expedition`) and come home when called or when the two no longer share a war.
 * - Backing a rising: Mandate every day to raise support for one's own ideology in another
 *   country and wear down its stability, until it splits in a civil war (civilwar.ts) or changes
 *   government (`diplomacy.risings`, "BACKER>TARGET").
 *
 * Rules in data/rules/politics.json (`relations`). Without them none of this is in the game.
 */

export interface AutonomyBand {
  id: string;
  /** The band starts at this autonomy (thousandths). */
  fromMilli: number;
  /** Share of the subject's daily Mandate gain paid to its overlord, in thousandths. */
  mandateShareMilli: number;
  /** Share of the subject's men ready for service handed to its overlord each week, in thousandths. */
  manpowerWeeklyMilli: number;
}

export interface RelationsRules {
  /** Opinion from each cause, in thousandths of a point. */
  causes: {
    /** Opinion per thousandth of affinity above (or below) `ideologyPivotMilli` between the two governments, in thousandths. */
    ideologyScaleMilli: number;
    ideologyPivotMilli: number;
    faction: number;
    pact: number;
    /** They promise to fight for us. */
    guaranteesUs: number;
    /** We promise to fight for them. */
    weGuarantee: number;
    treaty: number;
    atWar: number;
    /** They prepare a war goal on us, or hold one. */
    threatens: number;
    /** They hold home ground of ours (by core) in a war. */
    occupiesCore: number;
    /** We answer to them. */
    overlord: number;
    /** They answer to us. */
    subject: number;
    /** They back a rising against our government. */
    rising: number;
    /** They refuse to trade with us. */
    embargo: number;
    /** We buy raw materials from them: per deal, up to `tradeMax`. */
    tradePerDeal: number;
    tradeMax: number;
  };
  /** Remembered opinion fades towards nothing by this much every day (thousandths of a point). */
  memoryDecayDailyMilli: number;
  /** The remembered part stays between these. */
  memoryMinMilli: number;
  memoryMaxMilli: number;
  improve: { dailyCostMilli: number; dailyGainMilli: number; maxAtOnce: number };
  /** Remembered opinion an insult costs, by kind (thousandths of a point). */
  insults: { demand: number; kicked: number; peaceRefused: number; tightened: number };
  /** A favour remembered by the new leader of a faction (thousandths of a point). */
  handOverMilli: number;
  faction: { kickCostMilli: number };
  demand: { costMilli: number; alarmMilli: number; maxStates: number; /** Alarm a government of each ideology needs before it makes demands. */ minAlarmMilli: Record<string, number> };
  peace: { offerDays: number; maxOffers: number; /** No offer in a war's first days. */ minWarDays: number };
  rising: { dailyCostMilli: number; monthlyPopularityMilli: number; monthlyStabilityMilli: number; maxAtOnce: number; minTargetStates: number };
  autonomy: {
    startMilli: number;
    bands: AutonomyBand[];
    /** Autonomy moves towards its target by this much a day. */
    driftDailyMilli: number;
    /** The most Mandate an overlord takes from all its subjects together in a day, in thousandths. Absent: no limit. */
    tributeCapDailyMilli?: number;
    /** The target: a base, plus a share for the subject's industry against its overlord's. */
    targetBaseMilli: number;
    /** Added per thousandth of the overlord's industry the subject has, in thousandths. */
    targetIndustryScaleMilli: number;
    /** Added while the overlord is at war and the subject is not. */
    targetOverlordAtWarMilli: number;
    tightenCostMilli: number;
    tightenMilli: number;
    integrateCostMilli: number;
    /** Integration only below this autonomy. */
    integrateBelowMilli: number;
  };
  expedition: { /** Share of its formations a country may lend out, in thousandths. */ maxShareMilli: number };
}

export type RelationsCommand =
  /** Start or stop spending Mandate every day to make `target` think better of us. */
  | { type: 'relations.improve'; country: CountryId; target: CountryId; on: boolean }
  /** Demand states from `target` (ours by right, or on our border): it gives them up, or we get a war goal. */
  | { type: 'relations.demand'; country: CountryId; target: CountryId; states: StateId[] }
  /** Offer `target` a white peace. It may accept or refuse. */
  | { type: 'relations.offerPeace'; country: CountryId; target: CountryId }
  | { type: 'relations.answerPeace'; country: CountryId; from: CountryId; accept: boolean }
  /** The faction's leader throws a member out. */
  | { type: 'faction.kick'; country: CountryId; target: CountryId }
  /** The faction's leader hands the leadership to another member. */
  | { type: 'faction.handOver'; country: CountryId; target: CountryId }
  /** An overlord tightens its grip on a subject: autonomy falls. */
  | { type: 'subject.tighten'; country: CountryId; target: CountryId }
  /** An overlord makes a subject that it rules directly part of itself. */
  | { type: 'subject.integrate'; country: CountryId; target: CountryId }
  /** An overlord sets a subject free. */
  | { type: 'subject.release'; country: CountryId; target: CountryId }
  /** Lend formations to an ally fighting the same enemy. They come back with `volunteers.recall`. */
  | { type: 'expedition.send'; country: CountryId; target: CountryId; units: string[] }
  /** Start or stop backing a rising of our own ideology in another country. */
  | { type: 'rising.back'; country: CountryId; target: CountryId; on: boolean };

const TYPES = new Set(['relations.improve', 'relations.demand', 'relations.offerPeace', 'relations.answerPeace', 'faction.kick', 'faction.handOver', 'subject.tighten', 'subject.integrate', 'subject.release', 'expedition.send', 'rising.back']);

export function isRelationsCommand(command: { type: string }): command is RelationsCommand {
  return TYPES.has(command.type);
}

/** A white peace offered and not yet answered. */
export interface PeaceOffer {
  from: CountryId;
  to: CountryId;
  untilDay: number;
}

type Result = { ok: true } | { ok: false; reason: string };
const ok: Result = { ok: true };
const no = (reason: string): Result => ({ ok: false, reason });
const today = (state: GameState) => Math.floor(state.hour / HOURS_PER_DAY);
const pairKey = (from: CountryId, to: CountryId) => `${from}>${to}`;
const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : n);

export const OPINION_MAX_MILLI = 100000;

// ---------------------------------------------------------------- opinion

/** The remembered part of what `from` thinks of `to`. */
export function rememberedOpinion(state: GameState, from: CountryId, to: CountryId): number {
  return state.diplomacy.opinion?.[pairKey(from, to)] ?? 0;
}

/** Changes what `from` remembers of `to`, within the rules' bounds. */
export function remember(state: GameState, rules: RelationsRules, from: CountryId, to: CountryId, milli: number): void {
  if (from === to || !state.countries[from] || !state.countries[to] || milli === 0) return;
  const key = pairKey(from, to);
  const memory = (state.diplomacy.opinion ??= {});
  const next = clamp((memory[key] ?? 0) + milli, rules.memoryMinMilli, rules.memoryMaxMilli);
  if (next === 0) delete memory[key];
  else memory[key] = next;
}

export function isImproving(state: GameState, from: CountryId, to: CountryId): boolean {
  return state.diplomacy.improving?.includes(pairKey(from, to)) ?? false;
}

export function isBackingRising(state: GameState, backer: CountryId, target: CountryId): boolean {
  return state.diplomacy.risings?.includes(pairKey(backer, target)) ?? false;
}

/** Does `holder` hold, in a war, home ground of `country`'s? */
function holdsCoreOf(state: GameState, land: LandData | undefined, holder: CountryId, country: CountryId): boolean {
  if (!land || !isAtWar(state, holder, country)) return false;
  for (const p in state.control) {
    if (state.control[Number(p)] !== holder) continue;
    if (state.states[land.state[Number(p)] ?? '']?.core === country) return true;
  }
  return false;
}

/**
 * What `from` thinks of `to`, with its causes. The total is kept between -100 and +100 points
 * (thousandths). `ai` gives the affinity between governments; `land` lets occupied home ground count.
 */
export function opinionOf(state: GameState, rules: RelationsRules, from: CountryId, to: CountryId, ai?: DiplomacyAiRules, land?: LandData): Breakdown {
  const parts: BreakdownPart[] = [];
  const add = (key: string, milli: number, detail?: string) => { if (milli !== 0) parts.push(detail ? { key: `opinion.cause.${key}`, milli, detail } : { key: `opinion.cause.${key}`, milli }); };
  if (from === to || !state.countries[from] || !state.countries[to]) return { totalMilli: 0, parts };
  const c = rules.causes;
  const mine = state.politics[from]?.ideology;
  const theirs = state.politics[to]?.ideology;
  if (mine && theirs && ai) {
    const affinity = ai.affinityMilli[mine]?.[theirs] ?? 0;
    add('ideology', Math.trunc(((affinity - c.ideologyPivotMilli) * c.ideologyScaleMilli) / MILLI), theirs);
  }
  if (factionOf(state, from)?.members.includes(to)) add('faction', c.faction);
  if (hasPact(state, from, to)) add('pact', c.pact);
  if (guarantees(state, to, from)) add('guaranteesUs', c.guaranteesUs);
  if (guarantees(state, from, to)) add('weGuarantee', c.weGuarantee);
  if (underTreaty(state, from, to)) add('treaty', c.treaty);
  if (overlordOf(state, from) === to) add('overlord', c.overlord);
  if (overlordOf(state, to) === from) add('subject', c.subject);
  if (isAtWar(state, from, to)) add('atWar', c.atWar);
  if (hasWarGoal(state, to, from) || isJustifying(state, to, from)) add('threatens', c.threatens);
  if (holdsCoreOf(state, land, to, from)) add('occupiesCore', c.occupiesCore);
  if (isBackingRising(state, to, from)) add('rising', c.rising);
  if (hasEmbargo(state, to, from)) add('embargo', c.embargo);
  const deals = (state.countries[from]!.trades ?? []).filter((d) => d.seller === to).length;
  if (deals > 0) add('trade', Math.min(c.tradeMax, deals * c.tradePerDeal));
  add('memory', rememberedOpinion(state, from, to));
  let total = 0;
  for (const p of parts) total += p.milli;
  return { totalMilli: clamp(total, -OPINION_MAX_MILLI, OPINION_MAX_MILLI), parts };
}

/**
 * The part of opinion the computer's old rules do not already weigh: what is remembered, risings
 * backed, embargoes and trade. The computer adds it to its judgement of offers and calls, so a
 * player's diplomacy has weight without upsetting how history-minded the computer is.
 */
export function earnedOpinion(state: GameState, rules: RelationsRules, from: CountryId, to: CountryId): number {
  const c = rules.causes;
  let total = rememberedOpinion(state, from, to);
  if (isBackingRising(state, to, from)) total += c.rising;
  if (hasEmbargo(state, to, from)) total += c.embargo;
  const deals = (state.countries[from]?.trades ?? []).filter((d) => d.seller === to).length;
  total += Math.min(c.tradeMax, deals * c.tradePerDeal);
  return clamp(total, -OPINION_MAX_MILLI, OPINION_MAX_MILLI);
}

// ---------------------------------------------------------------- autonomy

export function autonomyOf(state: GameState, rules: RelationsRules, subject: CountryId): number {
  return state.diplomacy.autonomy?.[subject] ?? rules.autonomy.startMilli;
}

export function autonomyBand(rules: RelationsRules, milli: number): AutonomyBand {
  let band = rules.autonomy.bands[0]!;
  for (const b of rules.autonomy.bands) if (milli >= b.fromMilli) band = b;
  return band;
}

/** Where a subject's autonomy is heading, with its causes. */
export function autonomyTarget(state: GameState, rules: RelationsRules, subject: CountryId, totals?: Record<CountryId, number>): Breakdown {
  const a = rules.autonomy;
  const overlord = overlordOf(state, subject);
  const parts: BreakdownPart[] = [{ key: 'autonomy.cause.base', milli: a.targetBaseMilli }];
  if (!overlord) return { totalMilli: a.targetBaseMilli, parts };
  const t = totals ?? factoryTotals(state);
  const mine = t[subject] ?? 0, theirs = t[overlord] ?? 0;
  const ratio = theirs > 0 ? Math.min(MILLI, Math.floor((mine * MILLI) / theirs)) : MILLI;
  const industry = Math.floor((ratio * a.targetIndustryScaleMilli) / MILLI);
  if (industry > 0) parts.push({ key: 'autonomy.cause.industry', milli: industry });
  if (atWarAtAll(state, overlord) && !atWarAtAll(state, subject)) parts.push({ key: 'autonomy.cause.overlordAtWar', milli: a.targetOverlordAtWarMilli });
  let total = 0;
  for (const p of parts) total += p.milli;
  return { totalMilli: clamp(total, 0, MILLI), parts };
}

function setAutonomy(state: GameState, subject: CountryId, milli: number): void {
  (state.diplomacy.autonomy ??= {})[subject] = clamp(milli, 0, MILLI);
}

function freeSubject(state: GameState, subject: CountryId): void {
  const overlord = overlordOf(state, subject);
  const c = state.countries[subject];
  if (!c || !overlord) return;
  c.overlord = '';
  if (state.diplomacy.autonomy) {
    delete state.diplomacy.autonomy[subject];
    if (Object.keys(state.diplomacy.autonomy).length === 0) delete state.diplomacy.autonomy;
  }
  logEvent(state, 'subjectFreed', subject, overlord);
}

// ---------------------------------------------------------------- expeditions

/** Formations of `country` that it could lend: its own, at home, not in an army. */
export function lendableUnits(state: GameState, country: CountryId): string[] {
  const inArmy = new Set<string>();
  for (const id in state.armies) for (const u of state.armies[id]!.units) inArmy.add(u);
  return sortedIds(state.units).filter((id) => { const u = state.units[id]!; return u.owner === country && !u.volunteerOf && !u.exileOf && !inArmy.has(id); });
}

/** Formations `country` has lent out, and how many it may lend in all. */
export function expeditionLimits(state: GameState, rules: RelationsRules, country: CountryId): { lent: number; limit: number } {
  let lent = 0;
  for (const id in state.units) { const u = state.units[id]!; if (u.volunteerOf === country && u.expedition) lent++; }
  return { lent, limit: Math.floor(((unitCount(state, country) + lent) * rules.expedition.maxShareMilli) / MILLI) };
}

/** Do the two fight a common enemy? */
export function shareAnEnemy(state: GameState, a: CountryId, b: CountryId): boolean {
  const theirs = new Set(enemiesOf(state, b));
  return enemiesOf(state, a).some((e) => theirs.has(e));
}

// ---------------------------------------------------------------- peace offers

/** Provinces of `owner`'s side's ground held by `holder`. */
function provincesHeld(state: GameState, land: LandData, holder: CountryId, owner: CountryId): number {
  let n = 0;
  for (const p in state.control) {
    if (state.control[Number(p)] !== holder) continue;
    if (state.states[land.state[Number(p)] ?? '']?.owner === owner) n++;
  }
  return n;
}

/** The war between the two (a war key), and the day it began. */
function warDays(state: GameState, a: CountryId, b: CountryId): number {
  let since = Infinity;
  for (const c of conflictsOf(state, a)) {
    const sa = sideOf(c, a), sb = sideOf(c, b);
    if (sa && sb && sa !== sb) since = Math.min(since, c.sinceDay);
  }
  return since === Infinity ? 0 : today(state) - since;
}

/**
 * Would `country` take a white peace offered by `from`? Not while it is winning on the map:
 * only if it holds no more of the other's ground than the other holds of its own. A country
 * that started the war wants to be plainly losing; a better opinion of the other side helps.
 */
export function wouldAcceptPeace(state: GameState, land: LandData, rules: RelationsRules, country: CountryId, from: CountryId): boolean {
  if (warDays(state, country, from) < rules.peace.minWarDays) return false;
  const ours = provincesHeld(state, land, country, from);
  const theirs = provincesHeld(state, land, from, country);
  const started = Object.entries(state.diplomacy.warStarters).some(([key, who]) => who === country && key.split('|').includes(from));
  const earned = earnedOpinion(state, rules, country, from);
  if (started) return theirs > ours * 2 && theirs > 0;
  return ours <= theirs || (earned > 0 && ours === 0);
}

// ---------------------------------------------------------------- demands

/** States of `target` that `country` may demand: home ground of its own, or on its border. */
export function demandableStates(state: GameState, land: LandData, country: CountryId, target: CountryId): StateId[] {
  const mine = new Set<number>();
  for (const id in state.states) if (state.states[id]!.owner === country) { const i = land.stateIndex[id]; if (i !== undefined) mine.add(i); }
  const out: StateId[] = [];
  for (const id of sortedIds(state.states)) {
    const s = state.states[id]!;
    if (s.owner !== target) continue;
    const i = land.stateIndex[id];
    if (s.core === country || (i !== undefined && land.stateNeighbours[i]!.some((n) => mine.has(n)))) out.push(id);
  }
  return out;
}

// ---------------------------------------------------------------- commands

export function validateRelationsCommand(state: GameState, politics: PoliticsRules | undefined, command: RelationsCommand, land: LandData | undefined): Result {
  const rules = politics?.relations;
  if (!rules || !politics) return no('This is not in the game');
  const me = command.country;
  const country = state.countries[me];
  if (!country || !state.politics[me]) return no(`Unknown country ${me}`);
  if (command.type === 'relations.answerPeace') {
    return state.diplomacy.peaceOffers?.some((o) => o.from === command.from && o.to === me) ? ok : no('No such offer');
  }
  const t = command.target;
  if (!state.countries[t] || t === me) return no('No such country');
  const mandate = country.mandateMilli;
  const subject = country.overlord !== '';
  switch (command.type) {
    case 'relations.improve': {
      if (!command.on) return isImproving(state, me, t) ? ok : no('Not improving relations with that country');
      if (isImproving(state, me, t)) return no('Already improving relations');
      if (isAtWar(state, me, t)) return no('You are at war with that country');
      if ((state.diplomacy.improving ?? []).filter((k) => k.startsWith(`${me}>`)).length >= rules.improve.maxAtOnce) return no(`You can improve relations with ${rules.improve.maxAtOnce} countries at once`);
      if (mandate < rules.improve.dailyCostMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'relations.demand': {
      if (!land) return no('This is not in the game');
      if (subject) return no('A country that answers to an overlord has no foreign policy of its own');
      if (isAtWar(state, me, t)) return no('Already at war');
      if (overlordOf(state, t)) return no('That country answers to an overlord: make demands of the overlord');
      if (areAllied(state, me, t)) return no('You are allied with that country');
      if (!ownsLand(state, me)) return no('You hold no land');
      const ideology = state.politics[me]!.ideology;
      const need = rules.demand.minAlarmMilli[ideology] ?? 0;
      if (state.diplomacy.alarmMilli < need) return no(`Your government needs Alarm of ${need / 10}% to make demands`);
      if (state.events?.pending.some((p) => p.event === `demand.${me}`)) return no('A demand of yours is already waiting for an answer');
      if (!Array.isArray(command.states) || command.states.length === 0) return no('Choose the states to demand');
      if (command.states.length > rules.demand.maxStates) return no(`At most ${rules.demand.maxStates} states at once`);
      if (new Set(command.states).size !== command.states.length) return no('A state is listed twice');
      const allowed = new Set(demandableStates(state, land, me, t));
      if (!command.states.every((s) => allowed.has(s))) return no('You can demand only their states on your border or your own home ground');
      if (mandate < rules.demand.costMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'relations.offerPeace': {
      if (!land) return no('This is not in the game');
      if (!isAtWar(state, me, t)) return no('Not at war with that country');
      if (subject || overlordOf(state, t)) return no('Peace is made by the overlords');
      if (warDays(state, me, t) < rules.peace.minWarDays) return no(`No talks in a war's first ${rules.peace.minWarDays} days`);
      if (state.diplomacy.peaceOffers?.some((o) => (o.from === me && o.to === t) || (o.from === t && o.to === me))) return no('An offer is already on the table');
      if ((state.diplomacy.peaceOffers?.length ?? 0) >= rules.peace.maxOffers) return no('Too many offers on the table');
      return ok;
    }
    case 'faction.kick':
    case 'faction.handOver': {
      const f = factionOf(state, me);
      if (!f || f.leader !== me) return no('Only the leader of a faction can do this');
      if (!f.members.includes(t)) return no('That country is not in your faction');
      if (command.type === 'faction.kick' && mandate < rules.faction.kickCostMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'subject.tighten':
    case 'subject.integrate':
    case 'subject.release': {
      if (overlordOf(state, t) !== me) return no('That country is not your subject');
      if (command.type === 'subject.release') return ok;
      const autonomy = autonomyOf(state, rules, t);
      if (command.type === 'subject.tighten') {
        if (autonomy <= 0) return no('It has no autonomy left');
        return mandate >= rules.autonomy.tightenCostMilli ? ok : no('Not enough Mandate');
      }
      if (!land) return no('This is not in the game');
      if (autonomy >= rules.autonomy.integrateBelowMilli) return no(`Only a subject with autonomy below ${rules.autonomy.integrateBelowMilli / 10}% can be integrated`);
      if (atWarAtAll(state, t) || atWarAtAll(state, me)) return no('Not in wartime');
      return mandate >= rules.autonomy.integrateCostMilli ? ok : no('Not enough Mandate');
    }
    case 'expedition.send': {
      if (!land) return no('This is not in the game');
      if (subject) return no('A country that answers to an overlord follows it');
      if (!areAllied(state, me, t)) return no('You can lend formations only to an ally');
      if (!shareAnEnemy(state, me, t)) return no('You must be fighting the same enemy');
      if (!Array.isArray(command.units) || command.units.length === 0) return no('No formations chosen');
      if (new Set(command.units).size !== command.units.length) return no('A formation is listed twice');
      const free = new Set(lendableUnits(state, me));
      if (!command.units.every((u) => free.has(u))) return no('Only your own formations outside any army can be lent');
      const { lent, limit } = expeditionLimits(state, rules, me);
      if (lent + command.units.length > limit) return no(`You can lend ${Math.max(0, limit - lent)} more formations`);
      if (unitCount(state, t) + command.units.length > land.rules.maxUnitsPerCountry) return no('That country cannot take more formations');
      return ok;
    }
    case 'rising.back': {
      if (!command.on) return isBackingRising(state, me, t) ? ok : no('Not backing a rising there');
      if (isBackingRising(state, me, t)) return no('Already backing a rising there');
      if (subject) return no('A country that answers to an overlord has no foreign policy of its own');
      const theirs = state.politics[t];
      if (!theirs) return no('That country has no politics to stir');
      if (theirs.ideology === state.politics[me]!.ideology) return no('They already share your government\'s ideology');
      if (overlordOf(state, t)) return no('That country answers to an overlord');
      let states = 0;
      for (const id in state.states) if (state.states[id]!.owner === t) states++;
      if (states < rules.rising.minTargetStates) return no(`Too small for a civil war: it needs ${rules.rising.minTargetStates} states`);
      if ((state.diplomacy.risings ?? []).filter((k) => k.startsWith(`${me}>`)).length >= rules.rising.maxAtOnce) return no(`You can back ${rules.rising.maxAtOnce} risings at once`);
      if (mandate < rules.rising.dailyCostMilli) return no('Not enough Mandate');
      return ok;
    }
  }
}

function toggle(list: string[] | undefined, key: string, on: boolean): string[] | undefined {
  const set = new Set(list ?? []);
  if (on) set.add(key);
  else set.delete(key);
  return set.size > 0 ? [...set].sort() : undefined;
}

export function applyRelationsCommand(state: GameState, politics: PoliticsRules, command: RelationsCommand, land: LandData | undefined): void {
  const rules = politics.relations!;
  const me = command.country;
  const country = state.countries[me]!;
  const d = state.diplomacy;
  switch (command.type) {
    case 'relations.improve': {
      d.improving = toggle(d.improving, pairKey(me, command.target), command.on);
      if (!d.improving) delete d.improving;
      break;
    }
    case 'relations.demand': {
      country.mandateMilli -= rules.demand.costMilli;
      d.alarmMilli = Math.min(MILLI, d.alarmMilli + rules.demand.alarmMilli);
      makeDemand(state, me, [...command.states].sort());
      remember(state, rules, command.target, me, rules.insults.demand);
      break;
    }
    case 'relations.offerPeace': {
      (d.peaceOffers ??= []).push({ from: me, to: command.target, untilDay: today(state) + rules.peace.offerDays });
      logEvent(state, 'peaceOffered', me, command.target);
      break;
    }
    case 'relations.answerPeace': {
      d.peaceOffers = d.peaceOffers!.filter((o) => !(o.from === command.from && o.to === me));
      if (d.peaceOffers.length === 0) delete d.peaceOffers;
      if (command.accept) {
        whitePeace(state, land, command.from, me);
        logEvent(state, 'whitePeace', command.from, me);
      } else {
        remember(state, rules, command.from, me, rules.insults.peaceRefused);
        logEvent(state, 'peaceRefused', me, command.from);
      }
      break;
    }
    case 'faction.kick': {
      const f = factionOf(state, me)!;
      country.mandateMilli -= rules.faction.kickCostMilli;
      f.members = f.members.filter((m) => m !== command.target);
      d.offers = d.offers.filter((o) => !(o.faction === f.id && (o.to === command.target || o.from === command.target)));
      d.leftFaction = { ...(d.leftFaction ?? {}), [command.target]: today(state) };
      remember(state, rules, command.target, me, rules.insults.kicked);
      logEvent(state, 'factionKicked', command.target, me, f.name);
      break;
    }
    case 'faction.handOver': {
      const f = factionOf(state, me)!;
      f.leader = command.target;
      d.offers = d.offers.filter((o) => o.faction !== f.id || o.kind === 'callToArms');
      remember(state, rules, command.target, me, rules.handOverMilli);
      logEvent(state, 'factionLeader', command.target, me, f.name);
      break;
    }
    case 'subject.tighten': {
      country.mandateMilli -= rules.autonomy.tightenCostMilli;
      setAutonomy(state, command.target, autonomyOf(state, rules, command.target) - rules.autonomy.tightenMilli);
      remember(state, rules, command.target, me, rules.insults.tightened);
      break;
    }
    case 'subject.integrate': {
      country.mandateMilli -= rules.autonomy.integrateCostMilli;
      logEvent(state, 'subjectIntegrated', command.target, me);
      if (d.autonomy) { delete d.autonomy[command.target]; if (Object.keys(d.autonomy).length === 0) delete d.autonomy; }
      annex(state, land!, command.target, me);
      break;
    }
    case 'subject.release':
      freeSubject(state, command.target);
      break;
    case 'expedition.send': {
      releaseUnits(state, command.units);
      for (const id of [...command.units].sort()) {
        const unit = state.units[id]!;
        if (state.landings) state.landings = state.landings.filter((l) => l.unit !== id);
        unit.owner = command.target;
        unit.volunteerOf = me;
        unit.expedition = true;
      }
      logEvent(state, 'expedition', me, command.target, String(command.units.length));
      break;
    }
    case 'rising.back': {
      d.risings = toggle(d.risings, pairKey(me, command.target), command.on);
      if (!d.risings) delete d.risings;
      if (command.on) logEvent(state, 'risingBacked', me, command.target);
      break;
    }
  }
}

// ---------------------------------------------------------------- the daily round

/**
 * Once a day: remembered opinion fades, improving relations and backing risings are paid for
 * (and stop when the Mandate runs out), subjects pay their overlords and their autonomy drifts,
 * old peace offers lapse. Risings work monthly, tribute in men weekly.
 */
export function dailyRelations(state: GameState, politics: PoliticsRules | undefined, land: LandData): void {
  const rules = politics?.relations;
  if (!rules || !politics) return;
  const d = state.diplomacy;
  const day = today(state);

  if (d.opinion) {
    for (const key of Object.keys(d.opinion).sort()) {
      const [from, to] = key.split('>') as [string, string];
      const v = d.opinion[key]!;
      const next = v > 0 ? Math.max(0, v - rules.memoryDecayDailyMilli) : Math.min(0, v + rules.memoryDecayDailyMilli);
      if (next === 0 || !state.countries[from] || !state.countries[to]) delete d.opinion[key];
      else d.opinion[key] = next;
    }
    if (Object.keys(d.opinion).length === 0) delete d.opinion;
  }

  if (d.improving) {
    const still: string[] = [];
    for (const key of d.improving) {
      const [from, to] = key.split('>') as [string, string];
      const c = state.countries[from];
      if (!c || !state.countries[to] || isAtWar(state, from, to) || c.mandateMilli < rules.improve.dailyCostMilli) continue;
      c.mandateMilli -= rules.improve.dailyCostMilli;
      remember(state, rules, to, from, rules.improve.dailyGainMilli);
      still.push(key);
    }
    if (still.length > 0) d.improving = still;
    else delete d.improving;
  }

  if (d.risings) {
    const still: string[] = [];
    const monthly = day % 30 === 0;
    for (const key of d.risings) {
      const [backer, target] = key.split('>') as [string, string];
      const c = state.countries[backer];
      const mine = state.politics[backer], theirs = state.politics[target];
      if (!c || !mine || !theirs || !ownsLand(state, target) || theirs.ideology === mine.ideology || c.mandateMilli < rules.rising.dailyCostMilli) continue;
      // Once the country has split, the rising is out in the open: backing it is over.
      if (state.civilWars?.some((w) => w.parent === target)) continue;
      c.mandateMilli -= rules.rising.dailyCostMilli;
      if (monthly) {
        shiftPopularity(theirs.popularity, politics.ideologies, mine.ideology, rules.rising.monthlyPopularityMilli);
        theirs.stabilityBaseMilli = Math.max(0, theirs.stabilityBaseMilli - rules.rising.monthlyStabilityMilli);
      }
      still.push(key);
    }
    if (still.length > 0) d.risings = still;
    else delete d.risings;
  }

  if (d.peaceOffers) {
    d.peaceOffers = d.peaceOffers.filter((o) => o.untilDay >= day && isAtWar(state, o.from, o.to));
    if (d.peaceOffers.length === 0) delete d.peaceOffers;
  }

  // Subjects: tribute, autonomy drifting towards its target, freedom at full autonomy.
  let totals: Record<CountryId, number> | undefined;
  const weekly = day % 7 === 5;
  const tributeCap = rules.autonomy.tributeCapDailyMilli;
  const tributeToday: Record<CountryId, number> = {};
  for (const id of sortedIds(state.countries)) {
    const sub = state.countries[id]!;
    const overlord = sub.overlord;
    if (!overlord || !state.politics[id]) continue;
    const lord = state.countries[overlord];
    if (!lord) continue;
    totals ??= factoryTotals(state);
    const now = autonomyOf(state, rules, id);
    const target = autonomyTarget(state, rules, id, totals).totalMilli;
    const next = now < target ? Math.min(target, now + rules.autonomy.driftDailyMilli) : Math.max(target, now - rules.autonomy.driftDailyMilli);
    if (next !== now || d.autonomy?.[id] !== undefined) setAutonomy(state, id, next);
    if (next >= MILLI) { freeSubject(state, id); continue; }
    const band = autonomyBand(rules, next);
    if (band.mandateShareMilli > 0) {
      const gain = Math.max(0, mandateGainOf(state, politics, id).totalMilli);
      // An empire of many small colonies pays its overlord no more than a few large ones would.
      const room = tributeCap === undefined ? Number.MAX_SAFE_INTEGER : tributeCap - (tributeToday[overlord] ?? 0);
      const paid = Math.min(sub.mandateMilli, Math.floor((gain * band.mandateShareMilli) / MILLI), room);
      if (paid > 0) {
        tributeToday[overlord] = (tributeToday[overlord] ?? 0) + paid;
        sub.mandateMilli -= paid;
        lord.mandateMilli = Math.min(politics.mandate.capMilli, lord.mandateMilli + paid);
      }
    }
    if (weekly && band.manpowerWeeklyMilli > 0 && sub.manpower > 0) {
      // The lord takes men only up to its own call-up total; the subject keeps the rest.
      const room = Math.max(0, lord.recruitable - lord.manpower);
      const men = Math.min(Math.floor((sub.manpower * band.manpowerWeeklyMilli) / MILLI), room);
      sub.manpower -= men;
      lord.manpower += men;
    }
  }
  if (d.autonomy) {
    for (const id of Object.keys(d.autonomy)) if (!state.countries[id] || !overlordOf(state, id)) delete d.autonomy[id];
    if (Object.keys(d.autonomy).length === 0) delete d.autonomy;
  }

  // Expeditionary forces come home once the two no longer fight a common enemy.
  if (day % 7 === 3) {
    for (const id of sortedIds(state.units)) {
      const unit = state.units[id]!;
      if (!unit.expedition || !unit.volunteerOf) continue;
      const home = unit.volunteerOf;
      if (state.countries[home] && ownsLand(state, home) && areAllied(state, home, unit.owner) && shareAnEnemy(state, home, unit.owner)) continue;
      recallExpedition(state, id, home);
    }
  }
}

/** Sends a lent formation back to its country (to its capital), or lets it stay if that country is gone. */
export function recallExpedition(state: GameState, id: string, home: CountryId): void {
  const unit = state.units[id]!;
  delete unit.expedition;
  if (!state.countries[home] || !ownsLand(state, home)) { delete unit.volunteerOf; return; }
  releaseUnits(state, [id]);
  if (state.landings) state.landings = state.landings.filter((l) => l.unit !== id);
  unit.owner = home;
  delete unit.volunteerOf;
  setMarching(state, id, false);
  unit.province = state.countries[home]!.capital;
  unit.path = [];
  unit.progressMilli = 0;
  delete unit.dugInMilli;
}

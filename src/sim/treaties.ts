import { HOURS_PER_DAY } from './calendar';
import { atWarAtAll, factionOf, isAtWar, logEvent, overlordOf, tellDecline, tellNoAnswer, type PoliticsRules } from './politics';
import { isPlayer } from './options';
import { MILLI, type CountryId, type GameState } from './state';

/**
 * Non-aggression treaties: two countries promise not to attack each other for a number of
 * years. While one holds, neither may declare war on the other; a country that wants to must
 * first break it in public, which costs Mandate and stability at home and raises Alarm abroad.
 *
 * A treaty is offered (by a player, the computer, an Agenda goal or an event) and the other
 * side answers within `offerDays`. Treaties and open offers live in `GameState.diplomacy`
 * (`treaties`, `treatyOffers`), both optional so older saves load unchanged. Rules are the
 * `treaty` block of data/rules/politics.json; without it nobody can sign one.
 */

export interface TreatyRules {
  /** How long a treaty runs, in days. */
  days: number;
  /** Days the other side has to answer an offer. */
  offerDays: number;
  /** At most this many open offers in the world at once. */
  maxOffers: number;
  /** Mandate it costs to offer one. */
  offerCostMilli: number;
  /** What breaking one costs the country that breaks it. */
  breakMandateMilli: number;
  breakStabilityMilli: number;
  breakAlarmMilli: number;
  /** A treaty cannot be broken in its first this many days. Absent = it can be broken at once. */
  minBreakDays?: number;
  /** What a computer country must think of a person's country (opinion, thousandths) to sign what that person proposes. */
  playerMinOpinionMilli?: number;
}

export interface TreatyOffer {
  from: CountryId;
  to: CountryId;
  untilDay: number;
  /** How long the treaty would run, when not the rules' length. */
  days?: number;
}

/** Another country's goal or event asks a person for a guarantee: `from` is who would be protected, `to` who would promise. */
export interface GuaranteeOffer {
  from: CountryId;
  to: CountryId;
  untilDay: number;
}

export type TreatyCommand =
  /** Answer a request from `from` for a guarantee. */
  | { type: 'treaty.answerGuarantee'; country: CountryId; from: CountryId; accept: boolean }
  /** Offer a non-aggression treaty to another country. */
  | { type: 'treaty.offer'; country: CountryId; target: CountryId }
  /** Answer an offer from `from`. */
  | { type: 'treaty.answer'; country: CountryId; from: CountryId; accept: boolean; /** Why the computer declined, for the news (`TreatyDoubt`). */ why?: string }
  /** Tear up the treaty with `target`, so war becomes possible. */
  | { type: 'treaty.break'; country: CountryId; target: CountryId };

export function isTreatyCommand(command: { type: string }): command is TreatyCommand {
  return command.type.startsWith('treaty.');
}

const pair = (a: CountryId, b: CountryId) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const today = (state: GameState) => Math.floor(state.hour / HOURS_PER_DAY);

/** The day a treaty between the two runs out, or -1 if none holds. */
export function treatyUntil(state: GameState, a: CountryId, b: CountryId): number {
  const until = state.diplomacy?.treaties?.[pair(a, b)];
  return until !== undefined && today(state) < until ? until : -1;
}

/** True while a non-aggression treaty holds between the two. */
export function underTreaty(state: GameState, a: CountryId, b: CountryId): boolean {
  return treatyUntil(state, a, b) >= 0;
}

/** Days until a treaty between the two may be broken: 0 when it can be now (or when none holds). */
export function treatyBreakWait(state: GameState, rules: TreatyRules | undefined, a: CountryId, b: CountryId): number {
  const signed = state.diplomacy?.treatySigned?.[pair(a, b)];
  if (signed === undefined || !rules?.minBreakDays || !underTreaty(state, a, b)) return 0;
  return Math.max(0, signed + rules.minBreakDays - today(state));
}

/** Every country `country` has a treaty with, in ID order. */
export function treatyPartners(state: GameState, country: CountryId): CountryId[] {
  const out: CountryId[] = [];
  const day = today(state);
  for (const [key, until] of Object.entries(state.diplomacy?.treaties ?? {})) {
    if (until <= day) continue;
    const [a, b] = key.split('|') as [string, string];
    if (a === country) out.push(b);
    else if (b === country) out.push(a);
  }
  return out.sort();
}

/** Signs a treaty for `days` (rules' length if not given). Used by answers, events and Agenda goals. */
export function signTreaty(state: GameState, a: CountryId, b: CountryId, days: number): void {
  if (a === b || !state.countries[a] || !state.countries[b] || isAtWar(state, a, b)) return;
  const d = state.diplomacy;
  d.treaties = { ...(d.treaties ?? {}), [pair(a, b)]: today(state) + days };
  d.treatySigned = { ...(d.treatySigned ?? {}), [pair(a, b)]: today(state) };
  d.treatyOffers = (d.treatyOffers ?? []).filter((o) => pair(o.from, o.to) !== pair(a, b));
  if (d.treatyOffers.length === 0) delete d.treatyOffers;
  logEvent(state, 'treaty', a, b);
}

/**
 * The two agree on a treaty through an event or an Agenda goal of `self`'s. A person on the other side is asked:
 * the treaty becomes an open offer. Anyone else signs at once.
 */
export function agreeTreaty(state: GameState, self: CountryId, a: CountryId, b: CountryId, days: number, offerDays: number): void {
  const asked = [a, b].find((c) => c !== self && isPlayer(state, c));
  if (!asked) return signTreaty(state, a, b, days);
  const from = asked === a ? b : a;
  if (from === asked || isAtWar(state, a, b)) return;
  const offers = state.diplomacy.treatyOffers ?? [];
  if (!offers.some((o) => pair(o.from, o.to) === pair(a, b))) state.diplomacy.treatyOffers = [...offers, { from, to: asked, untilDay: today(state) + offerDays, days }];
}

/** Asks a person who plays `by` to guarantee `of`: nothing is promised until they accept. One request per pair. */
export function askGuarantee(state: GameState, by: CountryId, of: CountryId, offerDays: number): void {
  const offers = state.diplomacy.guaranteeOffers ?? [];
  if (!offers.some((o) => o.from === of && o.to === by)) state.diplomacy.guaranteeOffers = [...offers, { from: of, to: by, untilDay: today(state) + offerDays }];
}

export function dropGuaranteeOffer(state: GameState, by: CountryId, of: CountryId): void {
  const d = state.diplomacy;
  if (!d.guaranteeOffers) return;
  d.guaranteeOffers = d.guaranteeOffers.filter((o) => !(o.from === of && o.to === by));
  if (d.guaranteeOffers.length === 0) delete d.guaranteeOffers;
}

/** Ends the treaty between the two. `by` pays for it if rules are given; an event or a war may end one for free. */
export function breakTreaty(state: GameState, rules: TreatyRules | undefined, by: CountryId, other: CountryId): void {
  const d = state.diplomacy;
  if (!d.treaties?.[pair(by, other)]) return;
  const { [pair(by, other)]: _gone, ...rest } = d.treaties;
  void _gone;
  if (Object.keys(rest).length === 0) delete d.treaties;
  else d.treaties = rest;
  if (d.treatySigned) {
    const { [pair(by, other)]: _day, ...signed } = d.treatySigned;
    void _day;
    if (Object.keys(signed).length === 0) delete d.treatySigned;
    else d.treatySigned = signed;
  }
  if (rules) {
    const c = state.countries[by]!;
    c.mandateMilli = Math.max(0, c.mandateMilli - rules.breakMandateMilli);
    const p = state.politics[by];
    if (p) p.stabilityBaseMilli = Math.max(0, p.stabilityBaseMilli + rules.breakStabilityMilli);
    d.alarmMilli = Math.min(MILLI, d.alarmMilli + rules.breakAlarmMilli);
  }
  logEvent(state, 'treatyBroken', by, other);
}

type Result = { ok: true } | { ok: false; reason: string };
const ok: Result = { ok: true };
const no = (reason: string): Result => ({ ok: false, reason });

export function validateTreatyCommand(state: GameState, rules: PoliticsRules | undefined, command: TreatyCommand): Result {
  const r = rules?.treaty;
  if (!r || !state.diplomacy) return no('Treaties are not in this game');
  const me = command.country;
  const country = state.countries[me];
  if (!country) return no(`Unknown country ${me}`);
  switch (command.type) {
    case 'treaty.answerGuarantee':
      if (!(state.diplomacy.guaranteeOffers ?? []).some((o) => o.from === command.from && o.to === me)) return no('No such offer');
      if (command.accept && isAtWar(state, me, command.from)) return no('You are at war with that country');
      return ok;
    case 'treaty.offer': {
      const t = command.target;
      if (!state.countries[t] || t === me) return no('No such country');
      if (overlordOf(state, me)) return no('A country that answers to an overlord has no foreign policy of its own');
      if (overlordOf(state, t)) return no('That country answers to an overlord');
      if (isAtWar(state, me, t)) return no('You are at war with that country');
      if (underTreaty(state, me, t)) return no('A treaty already holds');
      if (factionOf(state, me) && factionOf(state, me) === factionOf(state, t)) return no('You are allies already');
      const offers = state.diplomacy.treatyOffers ?? [];
      if (offers.some((o) => pair(o.from, o.to) === pair(me, t))) return no('Already offered');
      if (offers.length >= r.maxOffers) return no('Too many open offers');
      if (country.mandateMilli < r.offerCostMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'treaty.answer': {
      const offer = (state.diplomacy.treatyOffers ?? []).find((o) => o.from === command.from && o.to === me);
      if (!offer) return no('No such offer');
      if (command.accept && isAtWar(state, me, command.from)) return no('You are at war with that country');
      return ok;
    }
    case 'treaty.break': {
      if (!underTreaty(state, me, command.target)) return no('No treaty with that country');
      const wait = treatyBreakWait(state, r, me, command.target);
      return wait > 0 ? no(`A treaty cannot be broken in its first year: ${wait} more days`) : ok;
    }
  }
}

export function applyTreatyCommand(state: GameState, rules: PoliticsRules, command: TreatyCommand): void {
  const r = rules.treaty!;
  const d = state.diplomacy;
  switch (command.type) {
    case 'treaty.answerGuarantee': {
      dropGuaranteeOffer(state, command.country, command.from);
      const key = `${command.country}>${command.from}`;
      if (command.accept && !d.guarantees.includes(key)) {
        d.guarantees = [...d.guarantees, key].sort();
        logEvent(state, 'guarantee', command.country, command.from);
      }
      break;
    }
    case 'treaty.offer':
      state.countries[command.country]!.mandateMilli -= r.offerCostMilli;
      d.treatyOffers = [...(d.treatyOffers ?? []), { from: command.country, to: command.target, untilDay: today(state) + r.offerDays }];
      break;
    case 'treaty.answer': {
      const offer = (d.treatyOffers ?? []).find((o) => o.from === command.from && o.to === command.country);
      d.treatyOffers = (d.treatyOffers ?? []).filter((o) => !(o.from === command.from && o.to === command.country));
      if (d.treatyOffers.length === 0) delete d.treatyOffers;
      if (command.accept) signTreaty(state, command.from, command.country, offer?.days ?? r.days);
      else tellDecline(state, command.country, command.from, 'treaty', command.why);
      break;
    }
    case 'treaty.break':
      breakTreaty(state, r, command.country, command.target);
      break;
  }
}

/** Once a day: offers past their day lapse, treaties past their day end. */
export function dailyTreaties(state: GameState): void {
  const d = state.diplomacy;
  if (!d || (!d.treaties && !d.treatyOffers && !d.treatySigned && !d.guaranteeOffers)) return;
  const day = today(state);
  if (d.guaranteeOffers) {
    // Unanswered, or overtaken by war: no guarantee.
    d.guaranteeOffers = d.guaranteeOffers.filter((o) => o.untilDay > day && state.countries[o.from] && state.countries[o.to] && !isAtWar(state, o.from, o.to));
    if (d.guaranteeOffers.length === 0) delete d.guaranteeOffers;
  }
  if (d.treatyOffers) {
    for (const o of d.treatyOffers) if (o.untilDay <= day && state.countries[o.to]) tellNoAnswer(state, o.to, o.from, 'treaty');
    d.treatyOffers = d.treatyOffers.filter((o) => o.untilDay > day && state.countries[o.from] && state.countries[o.to]);
    if (d.treatyOffers.length === 0) delete d.treatyOffers;
  }
  if (d.treaties || d.treatySigned) {
    const kept: Record<string, number> = {};
    const running = d.treaties ?? {};
    for (const key of Object.keys(running).sort()) {
      const [a, b] = key.split('|') as [string, string];
      // A treaty ends with its term, or when the two end up at war anyway (called in by an ally).
      if (running[key]! > day && !isAtWar(state, a, b)) kept[key] = running[key]!;
    }
    if (Object.keys(kept).length === 0) delete d.treaties;
    else d.treaties = kept;
    if (d.treatySigned) {
      const signed: Record<string, number> = {};
      for (const key of Object.keys(d.treatySigned).sort()) if (kept[key] !== undefined) signed[key] = d.treatySigned[key]!;
      if (Object.keys(signed).length === 0) delete d.treatySigned;
      else d.treatySigned = signed;
    }
  }
}

/**
 * Would the computer sign a treaty with `from`? It signs when it is not planning war on the
 * other side, is not at war with the other side's friends, and either fears it (the other has
 * the bigger army) or simply has its hands full elsewhere.
 */
export function wouldSignTreaty(state: GameState, country: CountryId, from: CountryId, armies: Record<CountryId, number>, wantsWarOn: (target: CountryId) => boolean): boolean {
  if (wantsWarOn(from)) return false;
  if (isAtWar(state, country, from)) return false;
  const mine = armies[country] ?? 0;
  const theirs = armies[from] ?? 0;
  return theirs * 2 >= mine || atWarAtAll(state, country);
}

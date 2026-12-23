import { HOURS_PER_DAY } from './calendar';
import type { Command } from './commands';
import type { EconomyRules } from './economy';
import type { WorldEffect } from './effects';
import { computerAnswer, eventRuleOf, type PendingEvent } from './events';
import type { LandData } from './land';
import { factionOf, guarantorsOf, isAtWar, subjectsOf, type PoliticsRules } from './politics';
import { autonomyBand, autonomyOf, earnedOpinion, rememberedOpinion, wouldAcceptPeace, isImproving } from './relations';
import { MILLI, type CountryId, type GameState } from './state';

/**
 * The computer's side of diplomacy in depth (relations.ts) and its judgement of events.
 *
 * Events: the computer used to take the historical choice every time. Now it scores each option
 * by what its effects would do to it (land, wars against stronger or weaker sides, stability,
 * Mandate, friends), and the historical choice gets a head start (`aiHistoryBonus` in the events
 * data), so it still follows history unless things have turned out plainly differently: a
 * country no longer outmatched refuses to give up land, one far weaker does not start a war.
 */

/** Formations on the map by country. */
function formations(state: GameState): Record<CountryId, number> {
  const out: Record<CountryId, number> = {};
  for (const id in state.units) { const o = state.units[id]!.owner; out[o] = (out[o] ?? 0) + 1; }
  return out;
}

/** A country with its subjects, faction and (for defence) those who guarantee it. */
function sideStrength(state: GameState, armies: Record<CountryId, number>, country: CountryId, defending: boolean): number {
  const all = new Set([country, ...subjectsOf(state, country), ...(factionOf(state, country)?.members ?? []), ...(defending ? guarantorsOf(state, country) : [])]);
  let n = 0;
  for (const c of all) n += armies[c] ?? 0;
  return n;
}

/** How many times stronger `a`'s side is than `b`'s, in thousandths, capped at ten to one. */
function ratio(state: GameState, armies: Record<CountryId, number>, a: CountryId, b: CountryId, aDefends: boolean): number {
  const ours = sideStrength(state, armies, a, aDefends);
  const theirs = sideStrength(state, armies, b, !aDefends);
  if (theirs === 0) return 10 * MILLI;
  return Math.min(10 * MILLI, Math.floor((ours * MILLI) / theirs));
}

/** Points an effect is worth to `self` (positive: good for it). */
export function effectScore(state: GameState, armies: Record<CountryId, number>, self: CountryId, e: WorldEffect, ai?: PoliticsRules['ai']): number {
  const who = (c: CountryId | undefined) => (c === undefined || c === '@' ? self : c);
  const ideology = state.politics[self]?.ideology;
  switch (e.type) {
    case 'stability':
    case 'warSupport':
      return who(e.country) === self ? e.milli : 0;
    case 'popularity':
      if (who(e.country) !== self) return 0;
      return e.ideology === ideology ? Math.floor(e.milli / 2) : -Math.floor(e.milli / 2);
    case 'mandate':
      return Math.floor(e.amountMilli / MILLI);
    case 'manpower': case 'equipment': case 'raise': case 'convoys': case 'command': case 'resource': case 'infrastructureIn':
      return 20;
    case 'give':
      return -30;
    case 'guarantee':
      return who(e.of) === self ? 100 : who(e.by) === self ? -20 : 0;
    case 'treaty':
      return who(e.a) === self || who(e.b) === self ? 30 : 0;
    case 'joinFactionOf': {
      if (who(e.country) !== self) return 0;
      const theirs = state.politics[who(e.of)]?.ideology;
      const affinity = ai && ideology && theirs ? ai.affinityMilli[ideology]?.[theirs] ?? 0 : 500;
      return affinity >= 600 ? 60 : -100;
    }
    case 'warGoal':
      // A war goal against us is a war to come: worse the stronger the one who holds it.
      if (who(e.on) === self) return -Math.floor((150 * ratio(state, armies, who(e.by), self, false)) / MILLI);
      return who(e.by) === self ? 30 : 0;
    case 'war': {
      const attacker = who(e.attacker), target = who(e.target);
      if (attacker === self) return ratio(state, armies, self, target, false) >= 1500 ? 100 : -300;
      if (target === self) {
        // A war against crushing odds ends with the country gone: no better than giving in.
        // Only its own side counts here, not those who guarantee it: a guarantee is a promise,
        // and in 1939 Prague's did not bring France or Britain (it would otherwise start a world war early).
        const own = sideStrength(state, armies, self, false);
        const odds = own === 0 ? 10 * MILLI : Math.min(10 * MILLI, Math.floor((sideStrength(state, armies, attacker, false) * MILLI) / own));
        return odds >= 3 * MILLI ? -3000 : -Math.floor((150 * odds) / MILLI) - 100;
      }
      return 0;
    }
    case 'peace':
      return who(e.a) === self || (e.b !== undefined && who(e.b) === self) ? 50 : 0;
    case 'transferStates': {
      const from = who(e.from), to = who(e.to);
      if (from === self) return -200 * e.states.filter((s) => state.states[s]?.owner === self).length;
      if (to === self) return 150 * e.states.filter((s) => state.states[s]?.owner === from).length;
      return 0;
    }
    case 'annexedBy':
      if (who(e.country) === self) return -3000;
      return who(e.to) === self ? 1000 : 0;
    case 'demand':
      return who(e.from) === self ? 20 : 0;
    default:
      return 0;
  }
}

/** Default head start for the historical choice, when the events data names none. */
const HISTORY_BONUS = 400;

/**
 * The option the computer picks for an event put to it: the best score, where the historical
 * option is given `aiHistoryBonus`; on a tie, history. Demands keep their own judgement (`wouldYield`).
 */
export function judgeEvent(state: GameState, land: LandData | undefined, rules: EconomyRules | undefined, waiting: PendingEvent): number {
  const rule = eventRuleOf(land, waiting);
  if (!rule || waiting.from !== undefined || rule.asks) return computerAnswer(state, land, waiting);
  // In Free play history gets no head start: the computer picks the option it likes best.
  const bonus = state.options?.computer === 'free' ? 0 : land?.events?.aiHistoryBonus ?? HISTORY_BONUS;
  // Where the country stood and fought in history (Poland, Finland, Greece, China), it does so
  // again: the judgement only lets it refuse to give in when it is no longer outmatched, or keep
  // out of a war it would start from weakness, never back down where history did not.
  const self = waiting.country;
  const historical = rule.options[rule.historical];
  if (historical?.effects.some((e) => e.type === 'war' && ((e as { target?: string }).target === '@' || (e as { target?: string }).target === self))) return rule.historical;
  const armies = formations(state);
  let best = rule.historical, bestScore = -Infinity;
  rule.options.forEach((option, i) => {
    let score = i === rule.historical ? bonus : 0;
    for (const e of option.effects) score += effectScore(state, armies, self, e as WorldEffect, rules?.politics?.ai);
    if (score > bestScore || (score === bestScore && i === rule.historical)) { best = i; bestScore = score; }
  });
  return best;
}

/**
 * The computer's diplomacy orders for one country. Daily: answers to white peace offered to it.
 * Monthly (`monthly`): it improves relations with friends it has fallen out with and stops once
 * they are mended, and tightens its grip on subjects that have drifted to the freer bands.
 */
export function planRelationsOrders(state: GameState, rules: PoliticsRules, land: LandData, country: CountryId, monthly: boolean): Command[] {
  const r = rules.relations;
  if (!r) return [];
  const out: Command[] = [];
  for (const o of state.diplomacy.peaceOffers ?? []) {
    if (o.to !== country) continue;
    out.push({ type: 'relations.answerPeace', country, from: o.from, accept: wouldAcceptPeace(state, land, r, country, o.from) });
  }
  if (!monthly) return out;
  const c = state.countries[country];
  if (!c || c.overlord) return out;
  const reserve = rules.ai?.mandateReserveMilli ?? 0;
  let mandate = c.mandateMilli;
  const friends = new Set<CountryId>([...(factionOf(state, country)?.members ?? []), ...guarantorsOf(state, country)]);
  friends.delete(country);
  let improving = (state.diplomacy.improving ?? []).filter((k) => k.startsWith(`${country}>`)).length;
  for (const f of [...friends].sort()) {
    const mended = rememberedOpinion(state, f, country) >= 0 && earnedOpinion(state, r, f, country) >= 0;
    if (isImproving(state, country, f)) {
      if (mended) { out.push({ type: 'relations.improve', country, target: f, on: false }); improving--; }
      continue;
    }
    if (mended || improving >= r.improve.maxAtOnce || mandate < reserve + r.improve.dailyCostMilli * 30 || isAtWar(state, country, f)) continue;
    out.push({ type: 'relations.improve', country, target: f, on: true });
    improving++;
  }
  for (const sub of subjectsOf(state, country)) {
    if (!state.politics[sub]) continue;
    const band = autonomyBand(r, autonomyOf(state, r, sub));
    if (band.mandateShareMilli > 0 || mandate < reserve + r.autonomy.tightenCostMilli) continue;
    out.push({ type: 'subject.tighten', country, target: sub });
    mandate -= r.autonomy.tightenCostMilli;
  }
  return out;
}

/** Days into the month on which the computer looks at its relations. */
export const RELATIONS_AI_DAY = 11;
export const relationsMonthly = (hour: number) => Math.floor(hour / HOURS_PER_DAY) % 30 === RELATIONS_AI_DAY;

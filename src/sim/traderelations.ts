import { foesOf, inAnyWar } from './warlist';
import type { Command } from './commands';
import type { EconomyRules, EquipmentId } from './economy';
import { warKey } from './land';
import { areAllied, guarantees, lawRule, overlordOf, sameFaction } from './politics';
import { isPlayer } from './options';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { postureOf, strategyOf, type StrategyBook } from './strategy';

/**
 * Trade between nations beyond the raw materials themselves:
 *
 * - Export share. The trade law says what share of its raw materials a country lets others buy
 *   (`exportMilli` on each trade law; a closed economy sells nothing).
 * - Trade opinion. How willing a seller is to deal with a buyer: friends and like-minded
 *   governments first, a rival or a country at war with its close friends (faction, overlord or
 *   subject) not at all. A neutral with only a treaty or a guarantee still trades with both sides,
 *   as Portugal, Sweden, Turkey and the Soviet Union sold to Germany in 1939-41. A seller turns
 *   down deals and licences below the rule's minimum, and the computer buys from the best-liked
 *   seller that has enough.
 * - Embargoes. A country can refuse to sell anything to another ("BY>TARGET" in
 *   `diplomacy.embargoes`): no new deals or licences, and running ones end the next day.
 * - Licensed production. A country may make equipment it has not researched itself, under licence
 *   from a country that has, at a higher cost in work. The licence ends with war or an embargo
 *   between the two, or when the country researches the equipment itself (it then costs the normal amount).
 */

export interface TradeRelationsRules {
  opinion: {
    /** Parts of trade opinion, in thousandths. */
    factionMilli: number;
    alliedMilli: number;
    guaranteeMilli: number;
    /** Government affinity (diplomacy-ai.json `affinityMilli`) counts at this share. */
    ideologyShareMilli: number;
    rivalMilli: number;
    /** The buyer is at war with a friend of the seller. */
    enemyOfFriendMilli: number;
    embargoMilli: number;
    /** Below this a seller turns down deals; below `minToLicenseMilli` licences. */
    minToSellMilli: number;
    minToLicenseMilli: number;
  };
  licence: {
    /** Extra work each licensed item costs, in thousandths. */
    costMilli: number;
    maxPerCountry: number;
    /** What a person pays for one, in thousandths of Mandate. The computer's own deals are free. */
    mandateMilli?: number;
    /** A person is licensed only by a country with an arms industry: at least this many Arsenals, and factories in all. */
    minSellerArsenals?: number;
    minSellerFactories?: number;
  };
  /** Historical embargoes the computer imposes from a date (the United States on Japan, July 1941). */
  historical?: { country: CountryId; target: CountryId; from: string; note?: string }[];
}

export interface Licence {
  equipment: EquipmentId;
  /** The country that granted it. */
  from: CountryId;
}

export const embargoKey = (by: CountryId, target: CountryId) => `${by}>${target}`;

export function hasEmbargo(state: GameState, by: CountryId, target: CountryId): boolean {
  return listed(state.diplomacy.embargoes, embargoKey(by, target));
}

/** Whether a sorted list holds a key: in a world war there are thousands of embargoes, asked about for every pair of countries. */
function listed(list: readonly string[] | undefined, key: string): boolean {
  if (!list) return false;
  let from = 0, to = list.length;
  while (from < to) { const at = (from + to) >> 1; if (list[at]! < key) from = at + 1; else to = at; }
  return list[from] === key;
}

/** An embargo one way or the other between two countries. */
export function embargoBetween(state: GameState, a: CountryId, b: CountryId): boolean {
  const list = state.diplomacy.embargoes;
  return listed(list, embargoKey(a, b)) || listed(list, embargoKey(b, a));
}

/** Share of its raw materials a country lets others buy, in thousandths, from its trade law. */
export function exportShareMilli(state: GameState, rules: EconomyRules, country: CountryId): number {
  const politics = rules.politics;
  if (!politics) return MILLI;
  const law = state.politics[country]?.laws.trade;
  const rule = law ? lawRule(politics, 'trade', law) : politics.laws.trade[0];
  return rule?.exportMilli ?? MILLI;
}

export interface OpinionPart { key: string; milli: number }

/** How willing `seller` is to trade with `buyer`, with its causes. 0 is indifferent. */
export function tradeOpinion(state: GameState, rules: EconomyRules, seller: CountryId, buyer: CountryId): { totalMilli: number; parts: OpinionPart[] } {
  const r = rules.trade?.relations?.opinion;
  const parts: OpinionPart[] = [];
  if (!r || seller === buyer) return { totalMilli: 0, parts };
  if (embargoBetween(state, seller, buyer)) parts.push({ key: 'embargo', milli: r.embargoMilli });
  if (sameFaction(state, seller, buyer)) parts.push({ key: 'faction', milli: r.factionMilli });
  else if (areAllied(state, seller, buyer)) parts.push({ key: 'allied', milli: r.alliedMilli });
  if (guarantees(state, seller, buyer)) parts.push({ key: 'guarantee', milli: r.guaranteeMilli });
  const a = state.politics[seller]?.ideology, b = state.politics[buyer]?.ideology;
  const affinity = a && b ? rules.politics?.ai?.affinityMilli[a]?.[b] ?? 0 : 0;
  const ideology = Math.trunc((affinity * r.ideologyShareMilli) / MILLI);
  if (ideology !== 0) parts.push({ key: 'ideology', milli: ideology });
  if (state.strategy?.[seller]?.rival === buyer) parts.push({ key: 'rival', milli: r.rivalMilli });
  // At war with one of the seller's close friends.
  for (const foe of foesOf(state, buyer)) {
    if (foe !== seller && closeFriends(state, seller, foe)) { parts.push({ key: 'enemyOfFriend', milli: r.enemyOfFriendMilli }); break; }
  }
  return { totalMilli: parts.reduce((s, p) => s + p.milli, 0), parts };
}

/** Bound closely enough to cut trade with each other's enemies: one faction, or overlord and subject. */
export function closeFriends(state: GameState, a: CountryId, b: CountryId): boolean {
  return sameFaction(state, a, b) || overlordOf(state, a) === b || overlordOf(state, b) === a;
}

/** Why `seller` will not sell to `buyer`, or '' when it will. */
export function refusesToSell(state: GameState, rules: EconomyRules, seller: CountryId, buyer: CountryId): string {
  const r = rules.trade?.relations?.opinion;
  if (hasEmbargo(state, seller, buyer)) return 'They have an embargo on you';
  if (!r) return '';
  return tradeOpinion(state, rules, seller, buyer).totalMilli < r.minToSellMilli ? 'They will not trade with you' : '';
}

/** The licence a country holds for an equipment, if any. */
export function licenceFor(state: GameState, country: CountryId, equipment: EquipmentId): Licence | undefined {
  return state.countries[country]?.licences?.find((l) => l.equipment === equipment);
}

/** Whether a country may make an equipment: no research needed, researched, or under licence. */
export function canProduce(state: GameState, rules: EconomyRules, country: CountryId, equipment: EquipmentId): boolean {
  const rule = rules.equipment[equipment];
  if (!rule) return false;
  if (!rule.requires || state.countries[country]?.research.done.includes(rule.requires)) return true;
  return !!licenceFor(state, country, equipment);
}

/** Extra cost of an equipment made under licence, in thousandths (0 when the country researched it). */
export function licenceCostMilli(state: GameState, rules: EconomyRules, country: CountryId, equipment: EquipmentId): number {
  const rule = rules.equipment[equipment];
  if (!rule?.requires || state.countries[country]?.research.done.includes(rule.requires)) return 0;
  return licenceFor(state, country, equipment) ? rules.trade?.relations?.licence.costMilli ?? 0 : 0;
}

/** Whether a country has an arms industry worth learning from, by the licence rules. */
export function armsMaker(state: GameState, rules: EconomyRules, country: CountryId): boolean {
  const r = rules.trade?.relations?.licence;
  let arsenals = 0, factories = 0;
  for (const id in state.states) {
    const s = state.states[id]!;
    if (s.owner !== country) continue;
    arsenals += s.arsenals;
    factories += s.arsenals + s.workshops;
  }
  return arsenals >= (r?.minSellerArsenals ?? 0) && factories >= (r?.minSellerFactories ?? 0);
}

/** What a licence costs `country` in Mandate, in thousandths: nothing for the computer. */
export function licencePriceMilli(state: GameState, rules: EconomyRules, country: CountryId): number {
  return isPlayer(state, country) ? rules.trade?.relations?.licence.mandateMilli ?? 0 : 0;
}

/** Checks a licence request (all but its price, `licencePriceMilli`). */
export function checkLicence(state: GameState, rules: EconomyRules, country: CountryId, from: CountryId, equipment: EquipmentId): string {
  const relations = rules.trade?.relations;
  if (!relations) return 'Licences are not in these rules';
  const rule = rules.equipment[equipment];
  if (!rule) return 'Unknown equipment';
  if (!rule.requires) return 'Anyone can make that without a licence';
  const own = state.countries[country]!;
  if (own.research.done.includes(rule.requires)) return 'You can already make it yourself';
  if (from === country || !state.countries[from]) return 'Unknown country';
  if (!state.countries[from]!.research.done.includes(rule.requires)) return 'They cannot make it either';
  if (isPlayer(state, country) && !armsMaker(state, rules, from)) return 'They have no arms industry to learn from';
  if (licenceFor(state, country, equipment)) return 'You already hold a licence for it';
  if ((own.licences?.length ?? 0) >= relations.licence.maxPerCountry) return 'You hold too many licences';
  if (foesOf(state, country).has(from)) return 'You are at war with them';
  if (embargoBetween(state, country, from)) return 'There is an embargo between you';
  if (tradeOpinion(state, rules, from, country).totalMilli < relations.opinion.minToLicenseMilli) return 'They will not license it to you';
  return '';
}

/** Licences and embargoes that no longer hold: war ends a licence, as does an embargo; a licence for something researched since is dropped. */
export function dailyTradeRelations(state: GameState, rules: EconomyRules, ids: string[] = sortedIds(state.countries)): void {
  for (const id of ids) {
    const own = state.countries[id]!;
    // An embargo by the seller ends a running deal, whichever way the goods travel.
    if (own.trades && state.diplomacy.embargoes && own.trades.some((d) => hasEmbargo(state, d.seller, id))) {
      own.trades = own.trades.filter((d) => !hasEmbargo(state, d.seller, id));
      if (own.trades.length === 0) delete own.trades;
    }
    if (!own.licences) continue;
    own.licences = own.licences.filter((l) => {
      const requires = rules.equipment[l.equipment]?.requires;
      return state.countries[l.from] && !foesOf(state, id).has(l.from) && !embargoBetween(state, id, l.from) && !!requires && !own.research.done.includes(requires);
    });
    if (own.licences.length === 0) delete own.licences;
  }
  // Embargoes by or on a country that no longer exists are dropped.
  const list = state.diplomacy.embargoes;
  if (list) {
    const kept = list.filter((k) => { const [a, b] = k.split('>') as [string, string]; return !!state.countries[a] && !!state.countries[b]; });
    if (kept.length !== list.length) state.diplomacy.embargoes = kept;
    if (kept.length === 0) delete state.diplomacy.embargoes;
  }
}

export function addEmbargo(state: GameState, by: CountryId, target: CountryId): void {
  const list = (state.diplomacy.embargoes ??= []);
  const key = embargoKey(by, target);
  if (!list.includes(key)) { list.push(key); list.sort(); }
}

export function liftEmbargo(state: GameState, by: CountryId, target: CountryId): void {
  const list = state.diplomacy.embargoes;
  if (!list) return;
  state.diplomacy.embargoes = list.filter((k) => k !== embargoKey(by, target));
  if (state.diplomacy.embargoes.length === 0) delete state.diplomacy.embargoes;
}

/**
 * The computer's trade diplomacy, once a month:
 * - Licences for equipment its strategy wants and it cannot make, from the best-liked country that can.
 * - Embargoes from history once their date comes, and on any country at war with one of its close
 *   friends, faction or overlord or subject (lifted when that war ends). A pact or a guarantee alone
 *   does not: neutrals sold to both sides.
 */
export function planTradeRelationsOrders(state: GameState, rules: EconomyRules, country: CountryId, today: string): Command[] {
  const relations = rules.trade?.relations;
  const own = state.countries[country];
  if (!relations || !own) return [];
  const commands: Command[] = [];
  const book: StrategyBook | undefined = rules.strategy;
  if (book && (own.licences?.length ?? 0) < relations.licence.maxPerCountry) {
    const strategy = strategyOf(book, country);
    const posture = postureOf(state, country);
    const wished = posture === 'war' || posture === 'defend' ? strategy.production.war : strategy.production.peace;
    for (const equipment of Object.keys(wished).sort()) {
      if (!(wished[equipment]! > 0) || canProduce(state, rules, country, equipment)) continue;
      let best = '', bestOpinion = 0;
      for (const id of sortedIds(state.countries)) {
        if (checkLicence(state, rules, country, id, equipment) !== '') continue;
        const opinion = tradeOpinion(state, rules, id, country).totalMilli;
        if (best === '' || opinion > bestOpinion) { best = id; bestOpinion = opinion; }
      }
      if (best !== '') { commands.push({ type: 'production.licence', country, from: best, equipment }); break; }
    }
  }
  // Embargoes: history first, then the friends' wars.
  const wanted = new Set<CountryId>();
  for (const h of relations.historical ?? []) if (h.country === country && today >= h.from && state.countries[h.target]) wanted.add(h.target);
  // Kept through the country's own wars too, so joining a war does not lift and re-impose them.
  for (const friend in state.countries) {
    if (friend === country || !inAnyWar(state, friend) || !closeFriends(state, country, friend)) continue;
    // A close friend's enemy: the side that is not the friend, when only one side is a friend.
    for (const foe of foesOf(state, friend)) if (foe !== country && !closeFriends(state, country, foe)) wanted.add(foe);
  }
  for (const target of [...wanted].sort()) if (!hasEmbargo(state, country, target)) commands.push({ type: 'trade.embargo', country, target, on: true });
  for (const key of state.diplomacy.embargoes ?? []) {
    const [by, target] = key.split('>') as [string, string];
    if (by === country && !wanted.has(target)) commands.push({ type: 'trade.embargo', country, target, on: false });
  }
  return commands;
}

/**
 * Where a country's figures come from, for the interface: each raw material and each day's Mandate,
 * cause by cause, exactly as the daily rules will take them. Pure: nothing here changes the state.
 */
import { modifierSources } from './agenda';
import { resourceLedger, type EconomyRules, type ResourceId } from './economy';
import { intelCostMilli, type IntelRules } from './intel';
import { isAtWar, mandateGainOf, type PoliticsRules } from './politics';
import { autonomyBand, autonomyOf } from './relations';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import type { LandData } from './land';
import { dealWorkshops, fuelBurn } from './trade';

export interface ResourceFlow {
  resource: ResourceId;
  /** Tonnes a day from the country's own states. */
  outputDaily: number;
  /** Used by factories, and by production lines and shipyards. */
  needDaily: number;
  linesDaily: number;
  /** Burnt as fuel today by formations, aircraft and fleets (oil only). */
  fuelDaily: number;
  /** Arriving from trade deals and lend-lease. */
  boughtDaily: number;
  lendInDaily: number;
  /** Leaving for buyers and lend-lease. */
  soldDaily: number;
  lendOutDaily: number;
  /** Everything in less everything out. */
  netDaily: number;
  stock: number;
  factories: number;
}

/** Every raw material's comings and goings today, trade included. */
export function resourceFlows(state: GameState, rules: EconomyRules, country: CountryId, land?: LandData): ResourceFlow[] {
  const ledger = resourceLedger(state, rules, country);
  const bought: Record<string, number> = {}, sold: Record<string, number> = {}, lendIn: Record<string, number> = {}, lendOut: Record<string, number> = {};
  const add = (to: Record<string, number>, key: string, n: number) => { to[key] = (to[key] ?? 0) + n; };
  for (const id of sortedIds(state.countries)) {
    const other = state.countries[id]!;
    for (const deal of other.trades ?? []) {
      // What arrived yesterday says what will today: a seller short of it, or a convoy lost, sends less.
      const arrives = Math.round((deal.tonnesDaily * (deal.arrivedMilli ?? MILLI)) / MILLI);
      if (id === country) add(bought, deal.resource, arrives);
      // What sinks on the way has still left the seller.
      if (deal.seller === country) add(sold, deal.resource, deal.link === 'sea' ? deal.tonnesDaily : arrives);
    }
    for (const s of other.lendLease ?? []) {
      if (!s.raw || s.left <= 0) continue;
      const daily = Math.min(s.daily, s.left);
      if (id === country) add(lendOut, s.equipment, daily);
      if (s.to === country) add(lendIn, s.equipment, Math.round((daily * (s.arrivedMilli ?? MILLI)) / MILLI));
    }
  }
  const fuel = land ? fuelBurn(state, land)[country] ?? 0 : 0;
  return ledger.map((r) => {
    const fuelDaily = r.resource === 'oil' ? fuel : 0;
    const boughtDaily = bought[r.resource] ?? 0, soldDaily = sold[r.resource] ?? 0, lendInDaily = lendIn[r.resource] ?? 0, lendOutDaily = lendOut[r.resource] ?? 0;
    return {
      resource: r.resource, outputDaily: r.outputDaily, needDaily: r.needDaily, linesDaily: r.linesDaily, fuelDaily,
      boughtDaily, lendInDaily, soldDaily, lendOutDaily,
      netDaily: r.outputDaily + boughtDaily + lendInDaily - r.needDaily - fuelDaily - soldDaily - lendOutDaily,
      stock: r.stock, factories: r.factories,
    };
  });
}

/** Who buys from a country, deal by deal, and the Workshops each buyer pays. */
export function buyersOf(state: GameState, rules: EconomyRules, seller: CountryId): { buyer: CountryId; resource: ResourceId; tonnesDaily: number; workshops: number }[] {
  const out: { buyer: CountryId; resource: ResourceId; tonnesDaily: number; workshops: number }[] = [];
  if (!rules.trade) return out;
  for (const buyer of sortedIds(state.countries)) {
    for (const deal of state.countries[buyer]!.trades ?? []) {
      if (deal.seller === seller) out.push({ buyer, resource: deal.resource, tonnesDaily: deal.tonnesDaily, workshops: dealWorkshops(rules.trade, deal) });
    }
  }
  return out;
}

export interface MandatePart {
  /** 'base', 'advisor' and 'stability' from the law of gain; 'condition', 'intel', 'improve', 'rising', 'tribute', 'tributePaid'. */
  key: string;
  milli: number;
  /** An advisor, a Condition or a country. */
  detail?: string;
}

/** The Mandate a country will gain or lose today, net, cause by cause. */
export function mandateFlow(state: GameState, politics: PoliticsRules, intel: IntelRules | undefined, country: CountryId): { totalMilli: number; parts: MandatePart[] } {
  const me = state.countries[country];
  const parts: MandatePart[] = mandateGainOf(state, politics, country).parts.map((p) => ({ key: p.key, milli: p.milli, ...(p.detail ? { detail: p.detail } : {}) }));
  if (!me) return { totalMilli: 0, parts: [] };
  const push = (key: string, milli: number, detail?: string) => { if (milli !== 0) parts.push({ key, milli, ...(detail ? { detail } : {}) }); };
  for (const s of modifierSources(state, country, 'dailyMandateMilli')) push('condition', s.milli, s.condition);
  push('difficulty', state.handicaps?.[country]?.modifiers.dailyMandateMilli ?? 0);
  if (intel) push('intel', -intelCostMilli(intel, me.intelBureau, me.intelCounter));
  const relations = politics.relations;
  if (relations) {
    for (const key of state.diplomacy.improving ?? []) {
      const [from, to] = key.split('>') as [string, string];
      if (from === country && state.countries[to] && !isAtWar(state, from, to)) push('improve', -relations.improve.dailyCostMilli, to);
    }
    for (const key of state.diplomacy.risings ?? []) {
      const [from, to] = key.split('>') as [string, string];
      if (from === country && state.countries[to]) push('rising', -relations.rising.dailyCostMilli, to);
    }
    // Tribute, as the daily round of relations pays it: subjects in ID order, up to the cap for one overlord.
    const cap = relations.autonomy.tributeCapDailyMilli ?? Number.MAX_SAFE_INTEGER;
    const paidTo: Record<CountryId, number> = {};
    for (const id of sortedIds(state.countries)) {
      const sub = state.countries[id]!;
      if (!sub.overlord || !state.politics[id] || !state.countries[sub.overlord]) continue;
      if (id !== country && sub.overlord !== country) continue;
      const share = autonomyBand(relations, autonomyOf(state, relations, id)).mandateShareMilli;
      if (share <= 0) continue;
      const gain = Math.max(0, mandateGainOf(state, politics, id).totalMilli);
      const paid = Math.min(sub.mandateMilli, Math.floor((gain * share) / MILLI), cap - (paidTo[sub.overlord] ?? 0));
      if (paid <= 0) continue;
      paidTo[sub.overlord] = (paidTo[sub.overlord] ?? 0) + paid;
      if (id === country) push('tributePaid', -paid, sub.overlord);
      else push('tribute', paid, id);
    }
  }
  return { totalMilli: parts.reduce((s, p) => s + p.milli, 0), parts };
}


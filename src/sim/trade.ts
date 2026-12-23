import { foesOf } from './warlist';
import { nextShip, postureOf, strategyOf } from './strategy';
import { HOURS_PER_DAY } from './calendar';
import { afterBombing, materialNeeds, resourcePlants, resourceLedger, resourceTotals, tonnesPerUnit, type EconomyRules, type ResourceId, type ResourceTotals } from './economy';
import type { Command } from './commands';
import { warKey, type LandData } from './land';
import { addShips, baseHolder, finishRefit, fleetFuel, fleetId, newFleet, shipFit } from './navy';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { formationRule } from './formations';
import { wayHolders, planWay, type ShippingRules, type ShippingWay } from './shipping';
import { stabilityEffect } from './politics';
import { techBonus, withBonus } from './research';
import { exportShareMilli, hasEmbargo, refusesToSell, tradeOpinion, type TradeRelationsRules } from './traderelations';

/**
 * The war economy: buying raw materials from other countries, building ships, and fuel.
 *
 * - Trade. A country short of coal, steel or oil buys a daily amount from another country,
 *   paying with Workshops: they work for the seller instead of for the buyer. Each day the
 *   seller hands over what it has in store, up to the amount agreed. War ends a deal.
 * - Shortages. When a country's store of a raw material its industry uses runs dry, its
 *   Arsenals turn out less, down to a floor.
 * - Shipyards. A building of their own. They work through the country's ship queue, one
 *   ship at a time; a finished warship joins a fleet in port, a finished convoy joins the merchant fleet.
 * - Fuel. Oil is fuel. Tanks and lorries burn it on the march and in battle, aircraft on missions.
 *   With the store empty, armoured and motorised formations fight at half strength and air support halves.
 */

export interface TradeRules {
  /** Tonnes a day of each raw material one Workshop buys. */
  tonnesPerWorkshop: Record<ResourceId, number>;
  maxDealsPerCountry: number;
  /** Lowest share of output Arsenals keep when raw materials run out, in thousandths. */
  shortageFloorMilli: number;
  /** Work one shipyard does a day, in thousandths. */
  shipyardOutputDailyMilli: number;
  maxShipQueue: number;
  /** Ships the yards build at once, each with its own yards. Absent: one at a time. */
  maxParallelShips?: number;
  /** The most yards that can work on one ship. Absent: no limit. */
  maxYardsPerShip?: number;
  /** Each yard after the first on one ship does this much less of its work, in thousandths, never below `yardFloorMilli`. */
  yardFalloffMilli?: number;
  yardFloorMilli?: number;
  /**
   * Yards learn each kind of ship as Arsenals learn a product: a kind the country has never built starts
   * at startMilli and moves gainMilli of the way to capMilli each day the yards work on it. Work is scaled
   * so that at capMilli it is the full shipyardOutputDailyMilli. Absent: full output from the first day.
   */
  yardEfficiency?: { startMilli: number; capMilli: number; gainMilli: number };
  /** Work for each kind of ship, in thousandths. `convoy` is a merchant convoy. */
  ships: Record<string, { costMilli: number; /** Raw materials each yard working on it uses a day, in thousandths of a tonne (armour plate needs chromium). */ materialsMilli?: Record<ResourceId, number> }>;
  /** Trade travels by convoy where there is no way overland (src/sim/shipping.ts). Absent = goods arrive at once. */
  shipping?: ShippingRules;
  /** Trade opinion, licences and embargoes (src/sim/traderelations.ts). Absent: anyone sells to anyone, no licences. */
  relations?: TradeRelationsRules;
}

/** A purchase. The way it travels (`link`, `route`, `convoys`) is planned by the daily shipping round. */
export interface TradeDeal extends ShippingWay {
  resource: ResourceId;
  seller: CountryId;
  tonnesDaily: number;
}

/** What a deal costs the buyer in Workshops. */
export function dealWorkshops(rules: TradeRules, deal: { resource: ResourceId; tonnesDaily: number }): number {
  const per = rules.tonnesPerWorkshop[deal.resource] ?? 0;
  return per > 0 ? Math.ceil(deal.tonnesDaily / per) : 0;
}

/** Workshops each country gains (sellers) or gives up (buyers) to trade, worked out in one pass. */
export function tradeWorkshops(state: GameState, rules: EconomyRules): Record<CountryId, number> {
  const net: Record<CountryId, number> = {};
  const trade = rules.trade;
  if (!trade) return net;
  for (const id of sortedIds(state.countries)) {
    for (const deal of state.countries[id]!.trades ?? []) {
      const w = dealWorkshops(trade, deal);
      net[id] = (net[id] ?? 0) - w;
      net[deal.seller] = (net[deal.seller] ?? 0) + w;
    }
  }
  return net;
}

/** Tonnes a day each country has to spare of each traded resource: output less its own industry's need and what it already sells. One pass. */
export function spareTable(state: GameState, rules: EconomyRules): Record<CountryId, Record<ResourceId, number>> {
  const resources = Object.keys(rules.trade?.tonnesPerWorkshop ?? {}).sort();
  const spare: Record<CountryId, Record<ResourceId, number>> = {};
  const factories: Record<CountryId, number> = {};
  const output: Record<CountryId, Record<ResourceId, number>> = {};
  const yards: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    factories[s.owner] = (factories[s.owner] ?? 0) + resourcePlants(s, rules.resourceUsers);
    if (s.shipyards) yards[s.owner] = (yards[s.owner] ?? 0) + afterBombing(s.shipyards, s.bombedMilli);
    for (const r of resources) if (s.resources[r]) (output[s.owner] ??= {})[r] = (output[s.owner]![r] ?? 0) + s.resources[r]!;
  }
  const units = resources.map((r) => tonnesPerUnit(rules, r));
  for (const id of sortedIds(state.countries)) {
    const mine: Record<ResourceId, number> = {};
    // What its own production lines and shipyards use is not for sale either.
    const lines = state.countries[id]!.production.length > 0 || state.countries[id]!.shipQueue ? materialNeeds(state, rules, id, yards[id] ?? 0) : {};
    // The trade law caps what share of its output a country lets others buy.
    const exportMilli = exportShareMilli(state, rules, id);
    resources.forEach((r, i) => {
      const daily = Math.floor(((output[id]?.[r] ?? 0) * units[i]!) / 365);
      const left = daily - (factories[id] ?? 0) * (rules.resources[r]?.needPerFactoryDailyTonnes ?? 0) - (lines[r] ?? 0);
      mine[r] = Math.min(left, Math.floor((daily * exportMilli) / MILLI));
    });
    spare[id] = mine;
  }
  for (const id of sortedIds(state.countries)) for (const deal of state.countries[id]!.trades ?? []) {
    const seller = spare[deal.seller];
    if (seller) seller[deal.resource] = (seller[deal.resource] ?? 0) - deal.tonnesDaily;
  }
  for (const id in spare) for (const r of resources) spare[id]![r] = Math.max(0, spare[id]![r]!);
  return spare;
}

/** Tonnes a day one country has to spare of one resource. */
export function spareDaily(state: GameState, rules: EconomyRules, seller: CountryId, resource: ResourceId): number {
  return spareTable(state, rules)[seller]?.[resource] ?? 0;
}

/** Checks a purchase: a known resource, a seller at peace with the buyer with enough to spare, and Workshops to pay. */
export function checkDeal(state: GameState, rules: EconomyRules, buyer: CountryId, deal: TradeDeal): string | null {
  const trade = rules.trade;
  if (!trade || !trade.tonnesPerWorkshop[deal.resource]) return 'That cannot be traded';
  if (!Number.isInteger(deal.tonnesDaily) || deal.tonnesDaily <= 0) return 'Amount must be a positive whole number';
  if (deal.seller === buyer || !state.countries[deal.seller]) return 'Unknown seller';
  if (foesOf(state, buyer).has(deal.seller)) return 'You are at war with them';
  const refusal = refusesToSell(state, rules, deal.seller, buyer);
  if (refusal) return refusal;
  const deals = state.countries[buyer]!.trades ?? [];
  if (deals.length >= trade.maxDealsPerCountry && !deals.some((d) => d.resource === deal.resource && d.seller === deal.seller)) return 'Too many trade deals';
  if (spareDaily(state, rules, deal.seller, deal.resource) < deal.tonnesDaily) return 'They do not have that much to spare';
  return null;
}

/**
 * The seller of a resource `buyer` would go to, or '' for none: of those that will sell to it, the one
 * with most to spare, counted up or down by its trade opinion of the buyer (a friend with a little
 * less beats a stranger with a little more).
 */
export function bestSeller(state: GameState, rules: EconomyRules, buyer: CountryId, resource: ResourceId, table = spareTable(state, rules), ids: readonly string[] = sortedIds(state.countries), reachable?: (seller: CountryId) => boolean): { seller: CountryId; spare: number } {
  let best = { seller: '', spare: 0 }, bestScore = 0;
  const min = rules.trade?.relations?.opinion.minToSellMilli;
  for (const id of ids) {
    if (id === buyer || foesOf(state, buyer).has(id)) continue;
    const spare = table[id]?.[resource] ?? 0;
    if (spare <= 0 || hasEmbargo(state, id, buyer)) continue;
    let score = spare;
    if (min !== undefined) {
      const opinion = tradeOpinion(state, rules, id, buyer).totalMilli;
      if (opinion < min) continue;
      score = Math.floor((spare * Math.max(1, MILLI + opinion)) / MILLI);
    }
    if (score > bestScore && (!reachable || reachable(id))) { best = { seller: id, spare }; bestScore = score; }
  }
  return best;
}

/** Once a day, after extraction: sellers hand over what was agreed, as far as their store allows. Deals with enemies end. */
export function dailyTrade(state: GameState, ids: string[] = sortedIds(state.countries)): void {
  for (const id of ids) {
    const buyer = state.countries[id]!;
    if (!buyer.trades?.length) continue;
    // War ends a deal, and so does an embargo by the seller.
    buyer.trades = buyer.trades.filter((d) => state.countries[d.seller] && !foesOf(state, id).has(d.seller) && !hasEmbargo(state, d.seller, id));
    for (const deal of buyer.trades) {
      const store = state.countries[deal.seller]!.resourceStock;
      const sent = Math.min(deal.tonnesDaily, store[deal.resource] ?? 0);
      if (sent <= 0) continue;
      store[deal.resource] = (store[deal.resource] ?? 0) - sent;
      buyer.resourceStock[deal.resource] = (buyer.resourceStock[deal.resource] ?? 0) + sent;
    }
    if (buyer.trades.length === 0) delete buyer.trades;
  }
}

/**
 * Once a week, after trade: how well each country's industry is supplied. With what is in
 * store plus a day's output of every needed material above a day's need it works at full
 * output; otherwise at the share of the scarcest one, but never under the floor.
 */
const neededCache = new WeakMap<EconomyRules, { resource: ResourceId; need: number }[]>();

export function dailyShortages(state: GameState, rules: EconomyRules, ids: string[] = sortedIds(state.countries)): void {
  const trade = rules.trade;
  if (!trade) return;
  let resources = neededCache.get(rules);
  if (!resources) {
    resources = Object.keys(rules.resources).sort().map((r) => ({ resource: r, need: rules.resources[r]!.needPerFactoryDailyTonnes })).filter((r) => r.need > 0);
    neededCache.set(rules, resources);
  }
  // What arrives each day counts as well as what is in store: a store that the industry empties
  // every evening still feeds it every morning. Without this a country mining three quarters of
  // its need ran at the floor (a quarter), not at three quarters.
  const all = Object.keys(rules.resources).sort();
  const totals = resourceTotals(state, all, rules.buildings.refinery?.yieldsYearly, rules.resourceUsers);
  const daily = (id: CountryId, r: ResourceId): number => {
    const yearly = totals.output.get(id)?.[all.indexOf(r)] ?? 0;
    if (!yearly) return 0;
    return Math.floor((withBonus(yearly, techBonus(state, id, `industry.resource.${r}`)) * tonnesPerUnit(rules, r)) / 365);
  };
  const factories = new Map<CountryId, number>();
  for (const id in state.states) {
    const s = state.states[id]!;
    factories.set(s.owner, (factories.get(s.owner) ?? 0) + resourcePlants(s, rules.resourceUsers));
  }
  for (const id of ids) {
    const country = state.countries[id]!;
    const n = factories.get(id) ?? 0;
    let share = MILLI;
    if (n > 0) {
      for (const { resource: r, need: each } of resources) {
        const need = n * each;
        const have = (country.resourceStock[r] ?? 0) + daily(id, r);
        if (have < need) share = Math.min(share, Math.floor((have * MILLI) / need));
      }
    }
    share = Math.max(trade.shortageFloorMilli, share);
    if (share >= MILLI) { if (country.industryMilli !== undefined) delete country.industryMilli; }
    else if (country.industryMilli !== share) country.industryMilli = share;
  }
}

/** Shipyards a country has across its states. */
export function shipyardCount(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id in state.states) if (state.states[id]!.owner === country) n += state.states[id]!.shipyards ?? 0;
  return n;
}

/** Share of its work one yard does when `yards` yards share a ship, in thousandths. */
export function yardEfficiencyMilli(rules: TradeRules, yards: number): number {
  if (yards <= 1) return MILLI;
  return Math.max(rules.yardFloorMilli ?? MILLI, MILLI - (rules.yardFalloffMilli ?? 0) * (yards - 1));
}

/**
 * How a country's yards are shared among the ships being built: the front ships get the yards
 * evenly, `maxParallelShips` ships at most and `maxYardsPerShip` yards to a ship. Yards beyond that stand idle.
 */
export function yardSlots(rules: TradeRules, yards: number, ships: number): number[] {
  const slots = Math.min(Math.max(1, rules.maxParallelShips ?? 1), ships);
  if (slots <= 0 || yards <= 0) return [];
  const cap = rules.maxYardsPerShip ?? Infinity;
  const out: number[] = [];
  for (let i = 0; i < slots; i++) out.push(Math.min(cap, Math.floor(yards / slots) + (i < yards % slots ? 1 : 0)));
  return out;
}

/** Work a day, in thousandths, that `yards` yards put into one ship. */
export function shipWorkDaily(rules: TradeRules, yards: number, industryMilli = MILLI): number {
  return Math.floor((Math.floor((yards * rules.shipyardOutputDailyMilli * yardEfficiencyMilli(rules, yards)) / MILLI) * industryMilli) / MILLI);
}

/** How well a country's yards build a kind of ship, in thousandths (see TradeRules.yardEfficiency). */
export function yardEfficiency(state: GameState, rules: TradeRules, country: CountryId, kind: string): number {
  const learning = rules.yardEfficiency;
  if (!learning) return MILLI;
  return state.countries[country]?.yardEfficiency?.[kind] ?? learning.startMilli;
}

/** Once a day: shipyards work on the ship queue, a few ships at a time, front first. */
export function dailyShipyards(state: GameState, rules: EconomyRules, land?: LandData, ids: string[] = sortedIds(state.countries)): void {
  const trade = rules.trade;
  if (!trade) return;
  let yards: Record<CountryId, number> | undefined;
  for (const id of ids) {
    const country = state.countries[id]!;
    const queue = country.shipQueue;
    if (!queue?.length) continue;
    if (!yards) {
      yards = {};
      // Bombed shipyards work as bombed factories do (src/sim/air.ts).
      for (const s in state.states) { const r = state.states[s]!; if (r.shipyards) yards[r.owner] = (yards[r.owner] ?? 0) + afterBombing(r.shipyards, r.bombedMilli); }
    }
    // A refit's work was worked out when it was ordered; a ship's comes from its kind.
    const cost = (item: { kind: string; costMilli?: number }) => item.costMilli ?? trade.ships[item.kind]?.costMilli ?? 0;
    const done = new Set<number>();
    // Ships finished but waiting for a naval base to go to try again; they do not hold a berth.
    queue.forEach((item, i) => { if (item.progressMilli >= cost(item) && launch(state, land, id, item)) done.add(i); });
    const building = queue.map((_, i) => i).filter((i) => !done.has(i) && queue[i]!.progressMilli < cost(queue[i]!));
    const slots = yardSlots(trade, yards[id] ?? 0, building.length);
    const learning = trade.yardEfficiency;
    const stability = stabilityEffect(state, rules.politics, id, 'outputMilli');
    const worked = new Set<string>();
    slots.forEach((n, k) => {
      const i = building[k]!, item = queue[i]!;
      let work = shipWorkDaily(trade, n, country.industryMilli ?? MILLI);
      // Yards learn each kind of new ship; a refit is work on ships they know, done at full speed.
      // Unrest slows the yards as it slows the Arsenals; a settled country works them harder.
      if (stability) work = withBonus(work, stability);
      // Warships need their own materials; short of them the yards work at the share in store, front ship first.
      const materials = yardMaterialShare(state, trade, id, item.kind, n);
      if (materials < MILLI) work = Math.floor((work * materials) / MILLI);
      if (learning && n > 0 && item.kind !== REFIT) {
        work = Math.floor((work * yardEfficiency(state, trade, id, item.kind)) / learning.capMilli);
        worked.add(item.kind);
      }
      item.progressMilli = Math.min(cost(item), item.progressMilli + work);
      if (item.progressMilli >= cost(item) && launch(state, land, id, item)) done.add(i);
    });
    // The yards get better at every kind they worked on today.
    if (learning) {
      for (const kind of [...worked].sort()) {
        const now = yardEfficiency(state, trade, id, kind);
        const gap = learning.capMilli - now;
        (country.yardEfficiency ??= {})[kind] = gap > 0 ? now + Math.max(1, Math.floor((gap * learning.gainMilli) / MILLI)) : now;
      }
    }
    if (done.size > 0) country.shipQueue = queue.filter((_, i) => !done.has(i));
    if (country.shipQueue!.length === 0) delete country.shipQueue;
  }
}

/**
 * Share of the materials `yards` yards building one ship of `kind` need today that the country has
 * in store, in thousandths (never under the shortage floor), taking what they use from store.
 */
function yardMaterialShare(state: GameState, trade: TradeRules, country: CountryId, kind: string, yards: number): number {
  const per = trade.ships[kind]?.materialsMilli;
  if (!per || yards <= 0) return MILLI;
  const store = state.countries[country]!.resourceStock;
  let share = MILLI;
  const kinds = Object.keys(per).sort();
  for (const r of kinds) {
    const need = yards * per[r]!;
    const have = (store[r] ?? 0) * 1000;
    if (need > 0 && have < need) share = Math.min(share, Math.floor((have * MILLI) / need));
  }
  const working = Math.max(trade.shortageFloorMilli, share);
  for (const r of kinds) {
    const used = Math.ceil((yards * per[r]! * Math.min(working, share)) / (MILLI * 1000));
    if (used > 0) store[r] = Math.max(0, (store[r] ?? 0) - used);
  }
  return working;
}

/** The kind of a ship queue item that refits a fleet (`fleet` names it) rather than building a ship. */
export const REFIT = 'refit';

/** Puts a finished ship to use, or ends a refit. False if a warship has no naval base to go to yet. */
function launch(state: GameState, land: LandData | undefined, country: CountryId, item: { kind: string; fleet?: string }): boolean {
  const kind = item.kind;
  if (kind === REFIT) {
    // A fleet sunk or handed over while in the yards: the work is lost.
    const fleet = item.fleet ? state.fleets[item.fleet] : undefined;
    if (fleet && fleet.owner === country) finishRefit(state, fleet);
    return true;
  }
  if (kind === 'convoy') {
    state.countries[country]!.convoys += 1;
    return true;
  }
  if (!land) return false;
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.owner === country && fleet.sea === 0 && fleet.path.length === 0 && !fleet.refitting && baseHolder(state, land.state, fleet.base) === country) {
      addShips(fleet, kind, 1, land.navy?.refit ? shipFit(state, country, kind) : undefined);
      return true;
    }
  }
  const base = Object.keys(state.navalBases).map(Number).sort((a, b) => a - b).find((p) => baseHolder(state, land.state, p) === country);
  const owned = Object.values(state.fleets).filter((f) => f.owner === country).length;
  if (base === undefined || owned >= (land.navy?.maxFleetsPerCountry ?? 0)) return false;
  state.nextFleetId += 1;
  const id = fleetId(state.nextFleetId);
  state.fleets[id] = newFleet(id, country, base, { [kind]: 1 });
  if (land.navy?.refit) state.fleets[id]!.fitted = { [kind]: shipFit(state, country, kind) };
  return true;
}

/** Whether a country's fuel store is empty. */
export const outOfFuel = (state: GameState, country: CountryId) => (state.countries[country]?.resourceStock.oil ?? 0) <= 0;

/** Oil each country's formations, aircraft and fleets burn today, in tonnes: only what is moving, fighting, flying a mission or at sea. */
export function fuelBurn(state: GameState, land: LandData): Record<CountryId, number> {
  const burn: Record<CountryId, number> = {};
  const since = state.hour - HOURS_PER_DAY;
  for (const id in state.units) {
    const unit = state.units[id]!;
    const per = formationRule(state, land, unit.formation)?.fuelDailyTonnes ?? 0;
    if (per === 0) continue;
    if (unit.path.length > 0 || unit.lastCombatHour >= since) burn[unit.owner] = (burn[unit.owner] ?? 0) + per;
  }
  const perWing = land.rules.supply.wingFuelDailyTonnes ?? 0;
  if (perWing > 0) for (const id in state.wings) {
    const wing = state.wings[id]!;
    if (wing.target) burn[wing.owner] = (burn[wing.owner] ?? 0) + perWing;
  }
  if (land.navy) for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    if (fleet.sea === 0) continue;
    const per = fleetFuel(land.navy, fleet);
    if (per > 0) burn[fleet.owner] = (burn[fleet.owner] ?? 0) + per;
  }
  return burn;
}

/** Once a day: tanks, lorries and aircraft in use burn oil, and so do ships at sea. */
export function dailyFuel(state: GameState, land: LandData): void {
  const burn = fuelBurn(state, land);
  for (const id of Object.keys(burn).sort()) {
    const store = state.countries[id]?.resourceStock;
    if (store) store.oil = Math.max(0, (store.oil ?? 0) - burn[id]!);
  }
}

/**
 * The computer's war economy, once a month: buy what its industry is short of from whoever has
 * most to spare, and keep its shipyards busy with convoys and escorts.
 */
/**
 * Figures the computer's countries share within one monthly round, so 200 countries do not each
 * count every state again. `table` is dropped by the caller whenever a deal is struck.
 */
export interface TradeRound {
  totals?: ResourceTotals;
  table?: ReturnType<typeof spareTable>;
  yards?: Record<CountryId, number>;
  fuel?: Record<CountryId, number>;
  /** Country IDs in order, shared by the round. */
  ids?: string[];
}

export function planTradeOrders(state: GameState, rules: EconomyRules, country: CountryId, land?: LandData, round: TradeRound = {}): Command[] {
  const trade = rules.trade;
  const own = state.countries[country];
  if (!trade || !own) return [];
  const commands: Command[] = [];
  let deals = own.trades?.length ?? 0;
  // With shipping rules, only sellers the goods can reach from (src/sim/shipping.ts).
  const ways = new Map<CountryId, boolean>();
  let held: string[] | undefined;
  const reachable = land && trade.shipping ? (seller: CountryId) => {
    let ok = ways.get(seller);
    if (ok === undefined) ways.set(seller, (ok = planWay(state, land, seller, country, (held ??= wayHolders(state, land))).link !== 'none'));
    return ok;
  } : undefined;
  round.totals ??= resourceTotals(state, Object.keys(rules.resources).sort(), rules.buildings.refinery?.yieldsYearly, rules.resourceUsers);
  const habits = rules.strategy ? strategyOf(rules.strategy, country).habits : undefined;
  const keepDays = habits?.stockpileDays?.[postureOf(state, country)] ?? 0;
  const ledger = resourceLedger(state, rules, country, round.totals);
  // A stockpile filled: the deal bought beyond the daily shortfall ends (one a month), so the store stops growing.
  if (keepDays > 0) for (const line of ledger) {
    const short = -line.balanceDaily;
    const mine = (own.trades ?? []).map((d, index) => ({ d, index })).filter((x) => x.d.resource === line.resource);
    const buying = mine.reduce((sum, x) => sum + x.d.tonnesDaily, 0);
    if (mine.length === 0 || line.stock < Math.max(0, short) * keepDays || buying <= Math.max(0, short)) continue;
    commands.push({ type: 'trade.cancel', country, index: mine[mine.length - 1]!.index });
    deals--;
    break;
  }
  for (const line of ledger) {
    if (deals >= trade.maxDealsPerCountry) break;
    const per = trade.tonnesPerWorkshop[line.resource] ?? 0;
    // Short each day, with under two months in store (or under the stockpile its strategy keeps).
    const short = -line.balanceDaily;
    if (per === 0 || short <= 0 || line.stock > short * Math.max(60, keepDays)) continue;
    const fill = keepDays > 0 ? Math.max(0, Math.ceil((short * keepDays - line.stock) / Math.max(1, habits?.stockpileFillDays ?? 365))) : 0;
    const want = short + fill - (own.trades ?? []).filter((d) => d.resource === line.resource).reduce((s, d) => s + d.tonnesDaily, 0);
    if (want <= 0) continue;
    round.table ??= spareTable(state, rules);
    const { seller, spare } = bestSeller(state, rules, country, line.resource, round.table, (round.ids ??= sortedIds(state.countries)), reachable);
    const amount = Math.min(want, spare);
    if (seller === '' || amount <= 0) continue;
    commands.push({ type: 'trade.buy', country, resource: line.resource, seller, tonnesDaily: amount });
    // More from a seller already selling it adds to that deal and takes no new place.
    if (!(own.trades ?? []).some((d) => d.resource === line.resource && d.seller === seller)) deals++;
  }
  // Fuel: enough oil coming in to run every tank, lorry and wing for three months.
  if (land && deals < trade.maxDealsPerCountry && (trade.tonnesPerWorkshop.oil ?? 0) > 0) {
    if (!round.fuel) {
      round.fuel = {};
      for (const id in state.units) round.fuel[state.units[id]!.owner] = (round.fuel[state.units[id]!.owner] ?? 0) + (formationRule(state, land, state.units[id]!.formation)?.fuelDailyTonnes ?? 0);
    }
    const burn = round.fuel[country] ?? 0;
    const buying = (own.trades ?? []).filter((d) => d.resource === 'oil').reduce((sum, d) => sum + d.tonnesDaily, 0);
    if (burn > 0 && buying === 0 && (own.resourceStock.oil ?? 0) < burn * 90) {
      round.table ??= spareTable(state, rules);
      const { seller, spare } = bestSeller(state, rules, country, 'oil', round.table, (round.ids ??= sortedIds(state.countries)), reachable);
      if (seller !== '' && spare > 0) commands.push({ type: 'trade.buy', country, resource: 'oil', seller, tonnesDaily: Math.min(burn, spare) });
    }
  }
  if (!round.yards) {
    round.yards = {};
    for (const id in state.states) if (state.states[id]!.shipyards) round.yards[state.states[id]!.owner] = (round.yards[state.states[id]!.owner] ?? 0) + state.states[id]!.shipyards!;
  }
  // Enough ships queued to keep every yard busy: no more than `maxYardsPerShip` yards work on one hull, so a big yard needs several at once.
  const wantedShips = Math.min(Math.max(1, trade.maxParallelShips ?? 1), Math.ceil((round.yards[country] ?? 0) / Math.max(1, trade.maxYardsPerShip ?? 1e9)));
  if ((round.yards[country] ?? 0) > 0 && (own.shipQueue?.length ?? 0) < wantedShips) {
    const month = Math.floor(state.hour / (HOURS_PER_DAY * 30)) + (own.shipQueue?.length ?? 0);
    // With a strategy file, its ship mix (src/sim/strategy.ts); otherwise convoys, destroyers and submarines in turn.
    const kind = rules.strategy && land?.navy
      ? nextShip(state, country, strategyOf(rules.strategy, country), (k) => !!land.navy!.classes[k] && !!trade.ships[k], own.shipQueue?.length ?? 0)
      : own.convoys < 20 || month % 3 === 0 ? 'convoy' : month % 3 === 1 ? 'destroyer' : 'submarine';
    commands.push({ type: 'shipyard.queue', country, kind });
  }
  return commands;
}

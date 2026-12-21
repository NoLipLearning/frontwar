/**
 * Shipping: how traded raw materials and lend-lease arms travel from one country to another.
 *
 * - The way. Overland when the two countries' ground joins up through states held by countries
 *   at war with neither; otherwise by sea, from the nearest port the sender holds to the nearest
 *   port the receiver holds. With neither, nothing gets through. The way is planned when a deal
 *   or shipment starts and looked at again every `refreshDays`.
 * - Convoys. A sea way ties up merchant convoys: the buyer's for trade (the importer ships it),
 *   the sender's for lend-lease. Armies overseas take their convoys first (src/sim/land.ts); what
 *   is left is shared by all of a country's sea shipments, and with too few each carries less.
 * - Raiders. On the way, enemy warships at sea in each zone of the route sink convoys exactly as
 *   on army supply routes, less the escort of the shipper's own screens there. The goods on board
 *   a sunk share are lost: a shipment through a contested sea arrives short.
 * - Lend-lease is a stream: a shipment of N items leaves the sender's store a little each day over
 *   `streamDays`, and stops when the receiver is no longer at war, or goes to war with the sender.
 */

import { HOURS_PER_DAY } from './calendar';
import type { EconomyRules, EquipmentId, ResourceId } from './economy';
import { atWar, raidTable, routeLossMilli, seaDistances, sinkConvoys, type LandData, type RaidTable, type SupplyLine } from './land';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import type { SeaId } from './world';

export interface ShippingRules {
  /** Convoys one Workshop's worth of trade ties up on a sea way, in thousandths. */
  convoysPerWorkshopMilli: number;
  /** More convoys for each 1,000 km of sea, as thousandths of the above. */
  per1000KmMilli: number;
  /** Days between looks at the way each deal and shipment takes. */
  refreshDays: number;
}

export interface LendLeaseStreamRules {
  /** Days a shipment takes to leave the sender's store in full. */
  streamDays: number;
  /** Items a day one convoy carries on a sea way. */
  itemsPerConvoyDaily: number;
  /** Most shipments one country can have under way. */
  maxShipments: number;
}

export type ShippingLink = 'land' | 'sea' | 'none';

/** How a deal or shipment travels, as last planned. Stored on the deal so the interface and the daily round agree. */
export interface ShippingWay {
  link?: ShippingLink;
  /** Sea zones from the sender's port to the receiver's, for a sea link. */
  route?: SeaId[];
  /** Kilometres of sea on the way. */
  km?: number;
  /** Convoys the way needs a day. */
  convoys?: number;
  /** Share of yesterday's goods that arrived, in thousandths. Absent before the first day. */
  arrivedMilli?: number;
}

/** Equipment, or a raw material, on its way to a country at war: a stream, not a single delivery. */
export interface LendLeaseShipment extends ShippingWay {
  to: CountryId;
  /** What is sent: an equipment ID, or a raw material ID when `raw` is set. */
  equipment: EquipmentId;
  /** A raw material (tonnes from and to the resource store), not equipment. Absent: equipment. */
  raw?: boolean;
  /** Items still to leave the sender's store. */
  left: number;
  /** Items to send each day. */
  daily: number;
  /** Items that arrived, and items lost at sea, so far. */
  delivered: number;
  lost: number;
}

/** Who holds each province, by province ID (entry 0 unused). */
function holders(state: GameState, land: LandData): string[] {
  const held = new Array<string>(land.state.length).fill('');
  for (let p = 1; p < land.state.length; p++) held[p] = state.control[p] ?? state.states[land.state[p] ?? '']?.owner ?? '';
  return held;
}

/** Whether a country is in any war. */
function inAnyWar(state: GameState, country: CountryId): boolean {
  for (const w of state.wars) if (w.split('|').includes(country)) return true;
  return false;
}

const componentCache = new WeakMap<string[], Map<string, Set<number>>>();

/** Which land components each country holds ground in, shared by every lookup on one holders array. */
function componentsOf(land: LandData, held: string[]): Map<string, Set<number>> {
  let reach = componentCache.get(held);
  if (reach) return reach;
  const comp = components(land, held);
  reach = new Map();
  for (let p = 1; p < held.length; p++) {
    const h = held[p]!;
    if (h === '') continue;
    let set = reach.get(h);
    if (!set) reach.set(h, (set = new Set()));
    set.add(comp[p]!);
  }
  componentCache.set(held, reach);
  return reach;
}

/** Connected components of held provinces (0 for unheld), shared by every lookup on one holders array. */
function components(land: LandData, held: string[]): Int32Array {
  const n = held.length;
  const comp = new Int32Array(n);
  let next = 0;
  const stack: number[] = [];
  for (let p = 1; p < n; p++) {
    if (comp[p] || held[p] === '') continue;
    comp[p] = ++next;
    stack.push(p);
    while (stack.length > 0) {
      const at = stack.pop()!;
      for (const nb of land.neighbours[at] ?? []) if (!comp[nb] && held[nb] !== '') { comp[nb] = next; stack.push(nb); }
    }
  }
  return comp;
}

/**
 * Whether goods can go overland from one country's ground to another's: province by province,
 * through ground held by either, or by any country at war with neither of them.
 */
export function overland(state: GameState, land: LandData, from: CountryId, to: CountryId, held: string[] = holders(state, land)): boolean {
  if (from === to) return true;
  // Passable ground is a subset of held ground, so no shared land component means no way.
  const reach = componentsOf(land, held);
  const mine = reach.get(from);
  const theirs = reach.get(to);
  if (!mine || !theirs) return false;
  let shared = false;
  for (const c of mine) if (theirs.has(c)) { shared = true; break; }
  if (!shared) return false;
  // Neither at war with anyone: every held province is passable, so sharing a component is the answer.
  if (!inAnyWar(state, from) && !inAnyWar(state, to)) return true;
  const n = held.length;
  const seen = new Uint8Array(n);
  const queue: number[] = [];
  for (let p = 1; p < n; p++) if (held[p] === from) { seen[p] = 1; queue.push(p); }
  const verdict = new Map<string, boolean>();
  const open = (h: string) => {
    if (h === '') return false;
    if (h === from || h === to) return true;
    let ok = verdict.get(h);
    if (ok === undefined) verdict.set(h, (ok = !atWar(state, h, from) && !atWar(state, h, to)));
    return ok;
  };
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q]!;
    if (held[at] === to) return true;
    for (const next of land.neighbours[at] ?? []) {
      if (seen[next]) continue;
      seen[next] = 1;
      if (open(held[next]!)) queue.push(next);
    }
  }
  return false;
}

/** Sea zones of the ports a country holds, in number order. */
function portZones(state: GameState, land: LandData, country: CountryId): number[] {
  const zones = new Set<number>();
  for (const p of state.ports) {
    const zone = land.seaOf[p] ?? 0;
    if (zone > 0 && (state.control[p] ?? state.states[land.state[p] ?? '']?.owner) === country) zones.add(zone);
  }
  return [...zones].sort((a, b) => a - b);
}

/** The shortest sea way from any port of `from` to any port of `to`, or null. Zones run from the sender's end. */
export function seaWay(state: GameState, land: LandData, from: CountryId, to: CountryId): { route: SeaId[]; km: number } | null {
  if (!land.navy) return null;
  const mine = portZones(state, land, from);
  const theirs = portZones(state, land, to);
  if (mine.length === 0 || theirs.length === 0) return null;
  let best: { start: number; end: number; km: number } | null = null;
  for (const end of theirs) {
    const { dist } = seaDistances(land, end);
    for (const start of mine) {
      const d = dist[start]!;
      if (d >= 0 && (!best || d < best.km)) best = { start, end, km: d };
    }
  }
  if (!best) return null;
  // Distances were measured from the receiver's end, so following `prev` from the sender's port walks towards it.
  const { prev } = seaDistances(land, best.end);
  const route: SeaId[] = [];
  for (let z = best.start; z !== 0 && route.length <= land.seaNeighbours.length; z = z === best.end ? 0 : prev[z]!) route.push(z);
  return { route, km: best.km };
}

/** Plans the way from `from` to `to`: overland first, then by sea. */
export function planWay(state: GameState, land: LandData, from: CountryId, to: CountryId, held?: string[]): { link: ShippingLink; route: SeaId[]; km: number } {
  if (overland(state, land, from, to, held)) return { link: 'land', route: [], km: 0 };
  const sea = seaWay(state, land, from, to);
  return sea ? { link: 'sea', ...sea } : { link: 'none', route: [], km: 0 };
}

/** Convoys a trade deal costing `workshops` needs over `km` of sea. */
export function tradeConvoys(rules: ShippingRules, workshops: number, km: number): number {
  const per = rules.convoysPerWorkshopMilli * workshops;
  return Math.ceil((per * (MILLI + Math.floor((km * rules.per1000KmMilli) / 1000))) / (MILLI * MILLI));
}

/** Convoys a lend-lease stream of `daily` items needs over `km` of sea. */
export function lendLeaseConvoys(stream: LendLeaseStreamRules, shipping: ShippingRules | undefined, daily: number, km: number): number {
  const base = Math.ceil(daily / Math.max(1, stream.itemsPerConvoyDaily));
  return Math.ceil((base * (MILLI + Math.floor((km * (shipping?.per1000KmMilli ?? 0)) / 1000))) / MILLI);
}

/** Convoys each country's armies overseas are using today. */
function convoysForArmies(supply: Map<string, SupplyLine> | undefined): Map<CountryId, number> {
  const used = new Map<CountryId, number>();
  if (supply) for (const line of supply.values()) if (line.link === 'sea' && line.convoys > 0) used.set(line.country, (used.get(line.country) ?? 0) + line.convoys);
  return used;
}

/** Convoys each country has free for trade and lend-lease today, after its armies overseas. */
export function freeConvoys(state: GameState, supply: Map<string, SupplyLine> | undefined, country: CountryId): number {
  return Math.max(0, (state.countries[country]?.convoys ?? 0) - (convoysForArmies(supply).get(country) ?? 0));
}

/** Whether a lend-lease shipment can still go on: the receiver is at war, and not with the sender. */
export function shipmentOpen(state: GameState, sender: CountryId, to: CountryId): boolean {
  if (!state.countries[to] || atWar(state, sender, to)) return false;
  return state.wars.some((w) => w.split('|').includes(to));
}

/**
 * The day's shipping, after army supply has taken its convoys. Plans ways that are new or due a
 * look, shares each country's free convoys between its sea shipments, and moves the goods:
 * raw materials from seller to buyer, then lend-lease from sender to receiver. Deals with enemies,
 * and shipments that can no longer go, end.
 */
export function dailyShipping(state: GameState, rules: EconomyRules, land: LandData, supply: Map<string, SupplyLine> | undefined, ids: string[] = sortedIds(state.countries), raidToday?: RaidTable): void {
  const shipping = rules.trade?.shipping;
  const stream = rules.politics?.lendLease?.stream;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const due = shipping ? day % Math.max(1, shipping.refreshDays) === 0 : false;
  let held: string[] | undefined;
  const ways = new Map<string, ReturnType<typeof planWay>>();
  const way = (from: CountryId, to: CountryId) => {
    const key = `${from}>${to}`;
    let found = ways.get(key);
    if (!found) ways.set(key, (found = planWay(state, land, from, to, (held ??= holders(state, land)))));
    return found;
  };
  // Need for convoys, by the country whose convoys sail.
  const need = new Map<CountryId, number>();
  for (const id of ids) {
    const country = state.countries[id]!;
    if (country.trades?.length) {
      country.trades = country.trades.filter((d) => state.countries[d.seller] && !atWar(state, id, d.seller));
      if (country.trades.length === 0) delete country.trades;
    }
    if (country.lendLease?.length) {
      country.lendLease = country.lendLease.filter((s) => s.left > 0 && shipmentOpen(state, id, s.to));
      if (country.lendLease.length === 0) delete country.lendLease;
    }
    if (shipping) for (const deal of country.trades ?? []) {
      if (due || deal.link === undefined) {
        const w = way(deal.seller, id);
        deal.link = w.link;
        deal.route = w.route;
        deal.km = w.km;
        deal.convoys = w.link === 'sea' ? tradeConvoys(shipping, dealWorkshopsOf(rules, deal), w.km) : 0;
      }
      if (deal.link === 'sea') need.set(id, (need.get(id) ?? 0) + (deal.convoys ?? 0));
    }
    if (stream) for (const shipment of country.lendLease ?? []) {
      if (due || shipment.link === undefined) {
        const w = way(id, shipment.to);
        shipment.link = w.link;
        shipment.route = w.route;
        shipment.km = w.km;
        // Raw materials take convoys as trade does, by the Workshops' worth of goods a day.
        shipment.convoys = w.link !== 'sea' ? 0 : shipment.raw && shipping
          ? tradeConvoys(shipping, dealWorkshopsOf(rules, { resource: shipment.equipment, tonnesDaily: shipment.daily }), w.km)
          : lendLeaseConvoys(stream, shipping, shipment.daily, w.km);
      }
      if (shipment.link === 'sea') need.set(id, (need.get(id) ?? 0) + (shipment.convoys ?? 0));
    }
  }
  const armies = convoysForArmies(supply);
  const share = (country: CountryId) => {
    const wanted = need.get(country) ?? 0;
    if (wanted === 0) return MILLI;
    const free = Math.max(0, (state.countries[country]?.convoys ?? 0) - (armies.get(country) ?? 0));
    return free >= wanted ? MILLI : Math.floor((free * MILLI) / wanted);
  };
  const shares = new Map<CountryId, number>();
  for (const id of need.keys()) shares.set(id, share(id));
  let raid: RaidTable | undefined = raidToday;
  /** Sends `amount` along a way; returns what arrives, sinking the shipper's convoys on the way. */
  const ship = (shipper: CountryId, w: ShippingWay, amount: number): { sent: number; arrived: number } => {
    if (w.link === 'none' || amount <= 0) return { sent: 0, arrived: 0 };
    if (w.link !== 'sea') return { sent: amount, arrived: amount };
    const shareMilli = shares.get(shipper) ?? MILLI;
    const sent = Math.floor((amount * shareMilli) / MILLI);
    const sailing = Math.ceil(((w.convoys ?? 0) * shareMilli) / MILLI);
    if (sent <= 0 || sailing <= 0 || state.wars.length === 0) return { sent, arrived: sent };
    raid ??= raidTable(state, land);
    const loss = routeLossMilli(state, raid, shipper, w.route ?? [], sailing, land.rules.convoys.maxDailyShareMilli);
    if (loss <= 0) return { sent, arrived: sent };
    sinkConvoys(state, shipper, loss);
    return { sent, arrived: sent - Math.floor((sent * loss) / (sailing * MILLI)) };
  };
  for (const id of ids) {
    const buyer = state.countries[id]!;
    for (const deal of buyer.trades ?? []) {
      const store = state.countries[deal.seller]!.resourceStock;
      const ready = Math.min(deal.tonnesDaily, store[deal.resource] ?? 0);
      const { sent, arrived } = shipping ? ship(id, deal, ready) : { sent: ready, arrived: ready };
      if (shipping) deal.arrivedMilli = deal.tonnesDaily > 0 ? Math.floor((arrived * MILLI) / deal.tonnesDaily) : 0;
      if (sent <= 0) continue;
      store[deal.resource] = (store[deal.resource] ?? 0) - sent;
      buyer.resourceStock[deal.resource] = (buyer.resourceStock[deal.resource] ?? 0) + arrived;
    }
  }
  if (!stream) return;
  for (const id of ids) {
    const sender = state.countries[id]!;
    if (!sender.lendLease) continue;
    for (const shipment of sender.lendLease) {
      const from = shipment.raw ? sender.resourceStock : sender.stockpile;
      const ready = Math.min(shipment.daily, shipment.left, from[shipment.equipment] ?? 0);
      const { sent, arrived } = ship(id, shipment, ready);
      shipment.arrivedMilli = ready > 0 ? Math.floor((arrived * MILLI) / ready) : 0;
      if (sent <= 0) continue;
      from[shipment.equipment] = (from[shipment.equipment] ?? 0) - sent;
      const to = shipment.raw ? state.countries[shipment.to]!.resourceStock : state.countries[shipment.to]!.stockpile;
      to[shipment.equipment] = (to[shipment.equipment] ?? 0) + arrived;
      shipment.left -= sent;
      shipment.delivered += arrived;
      shipment.lost += sent - arrived;
    }
    sender.lendLease = sender.lendLease.filter((s) => s.left > 0);
    if (sender.lendLease.length === 0) delete sender.lendLease;
  }
}

/** Workshops a deal costs, without importing trade.ts (which imports this file). */
function dealWorkshopsOf(rules: EconomyRules, deal: { resource: ResourceId; tonnesDaily: number }): number {
  const per = rules.trade?.tonnesPerWorkshop[deal.resource] ?? 0;
  return per > 0 ? Math.ceil(deal.tonnesDaily / per) : 0;
}

/** Starts or adds to a lend-lease stream. Returns false when the sender has too many under way. */
export function startShipment(state: GameState, stream: LendLeaseStreamRules, sender: CountryId, to: CountryId, equipment: EquipmentId, amount: number, raw = false): boolean {
  const country = state.countries[sender]!;
  const list = (country.lendLease ??= []);
  const same = list.find((s) => s.to === to && s.equipment === equipment && !!s.raw === raw);
  const days = Math.max(1, stream.streamDays);
  if (same) {
    same.left += amount;
    same.daily = Math.max(same.daily, Math.ceil(same.left / days));
    delete same.link; // the convoys it needs change with the daily amount
    return true;
  }
  if (list.length >= stream.maxShipments) {
    if (list.length === 0) delete country.lendLease;
    return false;
  }
  list.push({ to, equipment, ...(raw ? { raw: true } : {}), left: amount, daily: Math.ceil(amount / days), delivered: 0, lost: 0 });
  return true;
}

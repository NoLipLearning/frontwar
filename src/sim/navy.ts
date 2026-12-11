/**
 * Navies: fleets of ships kept as counts by class, the naval bases they lie at, the sea
 * zones they sail through and fight in, and each country's merchant convoys.
 */

import { tally } from './ledger';
import { HOURS_PER_DAY, dateFromHour } from './calendar';
import { atWar, type LandData } from './land';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { randomInt } from './rng';
import { techBonus, withBonus } from './research';
import type { ProvinceId, SeaId } from './world';
import { admiralBonus, damageWithDefence, goHome, submarineHiddenMilli, type Admiral, type AdmiralRules, type MineRules, type MissionRules, type NavalMission } from './missions';

export type ShipClassId = string;
export type FleetId = string;

export interface ShipClassRule {
  /** Capital ships do the heavy fighting, screens protect them, submarines hunt convoys. */
  role: 'capital' | 'screen' | 'submarine';
  /** Cruising speed. A fleet sails at the speed of its slowest ship. */
  speedKmPerDay: number;
  /** Damage dealt in a day of battle, before the daily share is taken. */
  attack: number;
  /** Damage that sinks one ship. */
  hull: number;
  /** Oil one ship burns for each day at sea, in tonnes. In port it burns none. */
  fuelDailyTonnes?: number;
  /** Anti-aircraft guns: shoots down attacking aircraft and spoils their aim (src/sim/air.ts strikes, carrier strikes). */
  antiAir?: number;
}

/** The aircraft carriers take to sea: a whole air group per carrier, no plane designer. */
export interface CarrierAirRules {
  /** Ground support points and air attack one full carrier's aircraft give over a coastal state. */
  supportPoints: number;
  airAttack: number;
  /** Aircraft aboard one carrier at full strength. */
  planesPerCarrier?: number;
  /** Strike points one full carrier's aircraft give in a sea battle. Absent = carriers fight with their guns only. */
  naval?: number;
  /** The equipment lost aircraft are made good from, and how much of a full air group comes back each day in port, in thousandths. */
  equipment?: string;
  refillDailyMilli?: number;
}

export interface NavyRules {
  /** Cap on fleets per country (architecture rule 9). */
  maxFleetsPerCountry: number;
  /** Longest route a fleet may be given, in sea zones. */
  maxSeaPathLength: number;
  classes: Record<ShipClassId, ShipClassRule>;
  battle: {
    /** Share of a side's attack that lands as damage each day, in thousandths. */
    dailyHitsMilli: number;
    /** Which ships are hit first. Screens stand in front of the capital ships. */
    targetOrder: ShipClassId[];
    /** Luck: each day a side's hits are moved up or down by a random share up to this, in thousandths. Absent: none. */
    luckMilli?: number;
    /** Share of the enemy's hits that land on a side whose fleets in the zone are all making for port, in thousandths. Absent: all of them. */
    breakOffMilli?: number;
    /**
     * Contact: hostile fleets in one zone only fight on a day they find each other, with this chance
     * in thousandths; huntingMilli when a fleet in the zone is on patrol or a strike-force mission; at most
     * breakingOffMilli when one side is all making for port. Absent: always.
     */
    contact?: { dailyMilli: number; huntingMilli: number; breakingOffMilli?: number };
    /** After a day of battle, a side whose enemies there have more than this many times its attack (thousandths) turns for home. Absent: fleets fight on until ordered away. */
    retreatOddsMilli?: number;
  };
  /** Level of a naval base by its kind in the historical list. */
  baseLevels: Record<string, number>;
  /** Aircraft of carriers lying off a coast join land battles in the states on that coast, and strike in sea battles. */
  carrierAir?: CarrierAirRules;
  /** Air strikes on ships: share of strike points that land as damage, more on ships caught in port, and aircraft lost to anti-air. */
  airStrike?: {
    hitMilli: number;
    inPortMilli: number;
    /** Aircraft shot down for every 1,000 points of anti-air (ships' guns, and the state's anti-air level in port). */
    planesLostPer1000AntiAir: number;
    /** Each point of anti-air spoils this many thousandths of the strike, up to maxSpoilMilli. */
    spoilPerAntiAirMilli: number;
    maxSpoilMilli: number;
    /** Anti-air points of each level of a state's anti-air guns, defending its ports. */
    antiAirPerStateLevel: number;
    /** Anti-air points of each level of the naval base the struck ships lie at. Absent: none. */
    antiAirPerBaseLevel?: number;
    /** Which ships aircraft go for first in port; at sea the screens still stand in front. */
    inPortTargetOrder: ShipClassId[];
  };
  /** Repair in port: a fleet lying at a base its country holds gets back this share of its damage a day for each level of the base, in thousandths. Absent: no repair. */
  repairPerLevelMilli?: number;
  /** With its country's oil gone, a fleet at sea fights and sails at this share, in thousandths. */
  outOfFuelMilli?: number;
  /** Naval missions (src/sim/missions.ts). Absent: fleets only sail where they are sent. */
  missions?: MissionRules;
  /** Mines. Absent: nobody lays any. */
  mines?: MineRules;
  /** Admirals' skill and traits. Absent: admirals add nothing. */
  admirals?: AdmiralRules;
  /** Weather at sea. Absent: always calm. */
  weather?: SeaWeatherRules;
  /** Refits in the shipyards. Absent: ships cannot be refitted and every ship has the country's latest research. */
  refit?: RefitRules;
}

export type SeaWeather = 'calm' | 'rough' | 'storm';

/**
 * Weather at sea, never stored: it follows from the date, the zone's latitude and the game's seed.
 * Each band covers latitudes from `fromDegrees` up to the next band's, either side of the equator,
 * and gives for each month (as the northern half of the world has them) the chance, in thousandths,
 * that a period of `periodDays` is stormy, and the chance that it is rough.
 */
export interface SeaWeatherRules {
  periodDays: number;
  bands: { fromDegrees: number; storm: number[]; rough: number[] }[];
  /** What bad weather does, in thousandths added: to the hits of ships' guns, to aircraft over the sea (carrier strikes, naval strikes) and to raiders on convoy routes. */
  effects: Record<'rough' | 'storm', { gunneryMilli: number; airMilli: number; raidMilli: number }>;
  /** Sea landings into a stormy zone wait this many hours and try again. */
  landingDelayHours: number;
}

/** Refits: a fleet in a big enough base is brought up to the country's latest research in the shipyards. */
export interface RefitRules {
  /** Work a refit takes, as a share of building the ships new, in thousandths. */
  costMilli: number;
  /** Lowest level of naval base a fleet can be refitted at. */
  minBaseLevel: number;
  /** The computer refits a fleet whose ships fall this far behind, in thousandths of attack bonus, while it is not at war. */
  aiGapMilli: number;
}

/** A fleet: ships by class, in port at a naval base or out in a sea zone. */
export interface FleetState {
  id: FleetId;
  owner: CountryId;
  /** Province of the fleet's naval base: where it lies when in port, its home when at sea. */
  base: ProvinceId;
  /** How many ships of each class. Classes with none are left out. */
  ships: Record<ShipClassId, number>;
  /** The sea zone the fleet is in, or 0 when it is in port. */
  sea: SeaId;
  /** Sea zones still to sail through, nearest first. Empty when not under way. */
  path: SeaId[];
  /** Hours sailed towards the next zone, in thousandths. */
  progressMilli: number;
  /** A naval base to enter at the end of the route, or 0 to stay at sea. */
  dockAt: ProvinceId;
  /** Damage taken that has not yet sunk a ship. */
  damage: number;
  /** Carrier aircraft missing from the fleet's air groups. Absent = every carrier's air group is full. */
  planesLost?: number;
  /** The fleet's mission and the sea zones it covers (src/sim/missions.ts). Absent = no mission. */
  mission?: NavalMission;
  area?: SeaId[];
  /** After breaking off from a stronger enemy: the day the mission is taken up again. */
  restUntilDay?: number;
  /** The admiral leading the fleet. Absent = an unnamed officer who adds nothing. */
  admiral?: Admiral;
  /**
   * The research bonus to attack (thousandths) the fleet's ships of each class were built or last
   * refitted with. Ships only get later research once refitted. A class missing from it is
   * stamped with the country's bonus of the day by `dailyFits`.
   */
  fitted?: Record<ShipClassId, number>;
  /** True while the fleet is in the shipyards for a refit: it cannot sail or be given a mission. */
  refitting?: boolean;
}

export interface StartingFleet {
  owner: CountryId;
  base: ProvinceId;
  ships: Record<ShipClassId, number>;
}

export const fleetId = (n: number): FleetId => `F${String(n).padStart(6, '0')}`;

export function newFleet(id: FleetId, owner: CountryId, base: ProvinceId, ships: Record<ShipClassId, number>): FleetState {
  return { id, owner, base, ships: { ...ships }, sea: 0, path: [], progressMilli: 0, dockAt: 0, damage: 0 };
}

/** Who holds a naval base: the occupier of its province, or the owner of its state. Needs the state of each province. */
export function baseHolder(state: GameState, stateOfProvince: ReadonlyArray<string>, province: ProvinceId): CountryId | undefined {
  return state.control[province] ?? state.states[stateOfProvince[province]!]?.owner;
}

/** A country's ships of every class, over all its fleets. */
export function shipTotals(state: GameState, country: CountryId): Record<ShipClassId, number> {
  const totals: Record<ShipClassId, number> = {};
  for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    if (fleet.owner !== country) continue;
    for (const kind in fleet.ships) totals[kind] = (totals[kind] ?? 0) + fleet.ships[kind]!;
  }
  return totals;
}

export function fleetSize(fleet: FleetState): number {
  let n = 0;
  for (const kind in fleet.ships) n += fleet.ships[kind]!;
  return n;
}

export function fleetCount(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id in state.fleets) if (state.fleets[id]!.owner === country) n++;
  return n;
}

/** The zone a fleet is in, counting a fleet in port as in the waters off its base. */
export function fleetSea(land: LandData, fleet: FleetState): SeaId {
  return fleet.sea || land.seaOf[fleet.base] || 0;
}

/** A fleet sails at the cruising speed of its slowest ship. */
export function fleetSpeed(rules: NavyRules, fleet: FleetState): number {
  let speed = 0;
  for (const kind in fleet.ships) {
    const s = rules.classes[kind]?.speedKmPerDay ?? 0;
    if (fleet.ships[kind]! > 0 && s > 0 && (speed === 0 || s < speed)) speed = s;
  }
  return speed;
}

/** Whether a fleet at sea has no oil to burn: its country's store is empty and its ships need some. */
export function fleetDry(rules: NavyRules, fleet: FleetState, state: GameState): boolean {
  if (fleet.sea === 0 || rules.outOfFuelMilli === undefined || (state.countries[fleet.owner]?.resourceStock.oil ?? 0) > 0) return false;
  return fleetFuel(rules, fleet) > 0;
}

/** Oil a fleet burns for each day at sea, in tonnes. */
export function fleetFuel(rules: NavyRules, fleet: FleetState): number {
  let fuel = 0;
  for (const kind in fleet.ships) fuel += fleet.ships[kind]! * (rules.classes[kind]?.fuelDailyTonnes ?? 0);
  return fuel;
}

/** A fleet's attack. With `state`, its country's research bonuses count and so does an empty oil store. */
export function fleetAttack(rules: NavyRules, fleet: FleetState, state?: GameState): number {
  let attack = 0;
  const all = state ? techBonus(state, fleet.owner, 'navy.all.attack') : 0;
  for (const kind in fleet.ships) {
    let bonus = state ? all + techBonus(state, fleet.owner, `navy.${kind}.attack`) : 0;
    // Ships carry the research they were built or refitted with, never more than the country has.
    const fit = fleet.fitted?.[kind];
    if (state && rules.refit && fit !== undefined && fit < bonus) bonus = fit;
    attack += withBonus(fleet.ships[kind]! * (rules.classes[kind]?.attack ?? 0), bonus);
  }
  if (state && fleetDry(rules, fleet, state)) attack = Math.floor((attack * rules.outOfFuelMilli!) / MILLI);
  if (state && fleet.admiral) attack = withBonus(attack, admiralBonus(rules, fleet, 'attack'));
  return attack;
}

/** The research bonus to attack a country's new ships of a class get today, in thousandths. */
export function shipFit(state: GameState, country: CountryId, kind: ShipClassId): number {
  return techBonus(state, country, 'navy.all.attack') + techBonus(state, country, `navy.${kind}.attack`);
}

/** How far a fleet's ships of each class lag behind the country's research, in thousandths of attack bonus. Only classes that lag are listed. */
export function fitGaps(state: GameState, fleet: FleetState): Record<ShipClassId, number> {
  const gaps: Record<ShipClassId, number> = {};
  for (const kind of Object.keys(fleet.ships).sort()) {
    const fit = fleet.fitted?.[kind];
    if (fit === undefined) continue;
    const gap = shipFit(state, fleet.owner, kind) - fit;
    if (gap > 0) gaps[kind] = gap;
  }
  return gaps;
}

/** The largest lag of any class in a fleet, in thousandths. */
export function fitGap(state: GameState, fleet: FleetState): number {
  let most = 0;
  for (const gap of Object.values(fitGaps(state, fleet))) if (gap > most) most = gap;
  return most;
}

/**
 * Adds `n` ships of a class to a fleet that carry research bonus `fit`; the class's fit becomes
 * the average over its ships, rounded down. Used for new ships, merges and splits.
 */
export function addShips(fleet: FleetState, kind: ShipClassId, n: number, fit: number | undefined): void {
  if (n <= 0) return;
  const had = fleet.ships[kind] ?? 0;
  const old = fleet.fitted?.[kind];
  fleet.ships[kind] = had + n;
  if (fit === undefined && old === undefined) return;
  const a = old ?? fit!, b = fit ?? old!;
  (fleet.fitted ??= {})[kind] = Math.floor((a * had + b * n) / (had + n));
}

/** Once a day: ships of a class no fit is kept for yet take the country's research of the day. */
export function dailyFits(state: GameState, land: LandData): void {
  if (!land.navy?.refit) return;
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    for (const kind of Object.keys(fleet.ships).sort()) {
      if (fleet.fitted?.[kind] !== undefined) continue;
      (fleet.fitted ??= {})[kind] = shipFit(state, fleet.owner, kind);
    }
    if (fleet.fitted) for (const kind of Object.keys(fleet.fitted)) if (!fleet.ships[kind]) delete fleet.fitted[kind];
  }
}

/** Shipyard work a refit of a fleet takes, in thousandths, from each class's cost to build. */
export function refitCost(rules: NavyRules, shipCost: (kind: ShipClassId) => number, fleet: FleetState): number {
  if (!rules.refit) return 0;
  let cost = 0;
  for (const kind of Object.keys(fleet.ships).sort()) cost += Math.floor((shipCost(kind) * rules.refit.costMilli) / MILLI) * fleet.ships[kind]!;
  return cost;
}

/** Why a fleet cannot be refitted now, or ''. */
export function checkRefit(state: GameState, land: LandData, fleet: FleetState): string {
  const rules = land.navy?.refit;
  if (!rules) return 'Refits are not in this game';
  if (fleet.refitting) return 'The fleet is already in the yards';
  if (fleet.sea !== 0 || fleet.path.length > 0) return 'The fleet must be in port';
  if (baseHolder(state, land.state, fleet.base) !== fleet.owner) return 'The fleet must lie at a base its country holds';
  if ((state.navalBases[fleet.base] ?? 0) < rules.minBaseLevel) return `Refits need a naval base of level ${rules.minBaseLevel} or more`;
  if (fitGap(state, fleet) <= 0) return 'The ships already have your latest research';
  return '';
}

/** Brings a fleet back from the yards with the country's research of the day. */
export function finishRefit(state: GameState, fleet: FleetState): void {
  delete fleet.refitting;
  fleet.fitted = {};
  for (const kind of Object.keys(fleet.ships).sort()) fleet.fitted[kind] = shipFit(state, fleet.owner, kind);
}

/** A 32-bit hash of whole numbers, for weather that every machine works out the same. */
function hashInts(a: number, b: number, c: number): number {
  let h = (a ^ 0x811c9dc5) >>> 0;
  h = Math.imul(h ^ b, 0x01000193) >>> 0;
  h = Math.imul(h ^ c, 0x01000193) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

/** The weather in a sea zone now. Never stored: it follows from the date, the zone and the game's seed. */
export function seaWeather(state: GameState, land: LandData, sea: SeaId): SeaWeather {
  const rules = land.navy?.weather;
  if (!rules || sea <= 0) return 'calm';
  const lat = land.seaLat?.[sea] ?? 0;
  const degrees = Math.floor(Math.abs(lat) / 100);
  let band: SeaWeatherRules['bands'][number] | undefined;
  for (const b of rules.bands) if (degrees >= b.fromDegrees && (!band || b.fromDegrees > band.fromDegrees)) band = b;
  if (!band) return 'calm';
  const month = dateFromHour(state.hour).month;
  const northern = lat >= 0 ? month : ((month + 5) % 12) + 1;
  const period = Math.floor(state.hour / (HOURS_PER_DAY * Math.max(1, rules.periodDays)));
  const roll = hashInts(state.aiSeed ?? 0, period, sea) % MILLI;
  const storm = band.storm[northern - 1] ?? 0;
  if (roll < storm) return 'storm';
  return roll < storm + (band.rough[northern - 1] ?? 0) ? 'rough' : 'calm';
}

/** What the weather in a zone does to one effect ('gunneryMilli', 'airMilli' or 'raidMilli'), in thousandths added. */
export function seaWeatherMilli(state: GameState, land: LandData, sea: SeaId, effect: 'gunneryMilli' | 'airMilli' | 'raidMilli'): number {
  const weather = seaWeather(state, land, sea);
  return weather === 'calm' ? 0 : land.navy!.weather!.effects[weather][effect];
}

/** `value` changed by a weather effect in thousandths, never below nothing. */
export function weathered(value: number, milli: number): number {
  return milli === 0 ? value : Math.max(0, Math.floor((value * (MILLI + milli)) / MILLI));
}

/** Aircraft a fleet's carriers hold at full strength. */
export function carrierCapacity(rules: NavyRules, fleet: FleetState): number {
  return (fleet.ships.carrier ?? 0) * (rules.carrierAir?.planesPerCarrier ?? 0);
}

/** Aircraft aboard a fleet's carriers now. */
export function carrierPlanes(rules: NavyRules, fleet: FleetState): number {
  return Math.max(0, carrierCapacity(rules, fleet) - (fleet.planesLost ?? 0));
}

/**
 * A fleet's carriers as full air groups, in thousandths: 2 carriers with half their aircraft are 1,000.
 * Without planes per carrier in the rules, every carrier counts as full.
 */
export function carrierAirMilli(rules: NavyRules, fleet: FleetState): number {
  const carriers = fleet.ships.carrier ?? 0;
  const cap = carrierCapacity(rules, fleet);
  if (carriers <= 0) return 0;
  if (cap <= 0) return carriers * MILLI;
  return Math.floor((carrierPlanes(rules, fleet) * carriers * MILLI) / cap);
}

/** Anti-air points of a fleet's ships. */
export function fleetAntiAir(rules: NavyRules, fleet: FleetState): number {
  let aa = 0;
  for (const kind in fleet.ships) aa += fleet.ships[kind]! * (rules.classes[kind]?.antiAir ?? 0);
  return aa;
}

/** Takes carrier aircraft off a fleet, never more than it has aboard. */
export function loseCarrierPlanes(rules: NavyRules, fleet: FleetState, planes: number): number {
  const lost = Math.min(planes, carrierPlanes(rules, fleet));
  if (lost > 0) fleet.planesLost = (fleet.planesLost ?? 0) + lost;
  return lost;
}

/**
 * Once a day: carriers in port take on aircraft from their country's store to make up losses,
 * and a fleet that lost carriers no longer counts their missing aircraft.
 */
export function dailyCarrierAir(state: GameState, land: LandData): void {
  const rules = land.navy;
  const air = rules?.carrierAir;
  if (!rules || !air) return;
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.planesLost === undefined) continue;
    const cap = carrierCapacity(rules, fleet);
    if (fleet.planesLost > cap) fleet.planesLost = cap;
    if (fleet.sea === 0 && air.equipment && fleet.planesLost > 0) {
      const stock = state.countries[fleet.owner]?.stockpile;
      const have = stock?.[air.equipment] ?? 0;
      const add = Math.min(have, fleet.planesLost, Math.max(1, Math.floor((cap * (air.refillDailyMilli ?? 0)) / MILLI)));
      if (stock && add > 0) {
        stock[air.equipment] = have - add;
        fleet.planesLost -= add;
      }
    }
    if (fleet.planesLost <= 0) delete fleet.planesLost;
  }
}

/** Hours, in thousandths, to sail from one sea zone to a neighbouring one. Null when they do not touch. */
export function sailHoursMilli(land: LandData, fleet: FleetState, from: SeaId, to: SeaId): number | null {
  const i = land.seaNeighbours[from]?.indexOf(to) ?? -1;
  const speed = land.navy ? fleetSpeed(land.navy, fleet) : 0;
  if (i < 0 || speed <= 0) return null;
  return Math.max(MILLI, Math.floor((land.seaKm[from]![i]! * HOURS_PER_DAY * MILLI) / speed));
}

/** The shortest way by sea, as the zones to sail through after `from`. Empty when already there, null when there is no way. */
export function findSeaPath(land: LandData, from: SeaId, to: SeaId): SeaId[] | null {
  const count = land.seaNeighbours.length;
  if (from <= 0 || to <= 0 || from >= count || to >= count) return null;
  if (from === to) return [];
  const dist = new Array<number>(count).fill(-1), prev = new Array<number>(count).fill(0), done = new Array<boolean>(count).fill(false);
  dist[from] = 0;
  for (;;) {
    // The nearest zone not yet settled; the lower ID wins a tie, so every machine picks the same route.
    let at = 0;
    for (let i = 1; i < count; i++) if (!done[i] && dist[i]! >= 0 && (at === 0 || dist[i]! < dist[at]!)) at = i;
    if (at === 0) return null;
    if (at === to) break;
    done[at] = true;
    const next = land.seaNeighbours[at]!;
    for (let k = 0; k < next.length; k++) {
      const n = next[k]!, d = dist[at]! + land.seaKm[at]![k]!;
      if (dist[n]! < 0 || d < dist[n]!) { dist[n] = d; prev[n] = at; }
    }
  }
  const path: SeaId[] = [];
  for (let at = to; at !== from; at = prev[at]!) path.unshift(at);
  return path;
}

/** Hours until a fleet under way reaches the end of its route. */
export function hoursToPort(land: LandData, fleet: FleetState): number {
  let at = fleet.sea, total = 0;
  fleet.path.forEach((next, i) => {
    const step = sailHoursMilli(land, fleet, at, next) ?? 0;
    total += Math.ceil((step - (i === 0 ? fleet.progressMilli : 0)) / MILLI);
    at = next;
  });
  return Math.max(0, total);
}

/** One hour of sailing for every fleet under way. */
export function hourlySailing(state: GameState, land: LandData): void {
  for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    if (fleet.path.length === 0) continue;
    const need = sailHoursMilli(land, fleet, fleet.sea, fleet.path[0]!);
    if (need === null) { fleet.path = []; fleet.progressMilli = 0; fleet.dockAt = 0; continue; }
    fleet.progressMilli += land.navy && fleetDry(land.navy, fleet, state) ? land.navy.outOfFuelMilli! : MILLI;
    if (fleet.progressMilli < need) continue;
    fleet.sea = fleet.path.shift()!;
    fleet.progressMilli = 0;
    if (fleet.path.length === 0) enterPort(state, land, fleet);
  }
}

/** At the end of its route a fleet enters the base it was sent to, if its country still holds it. */
export function enterPort(state: GameState, land: LandData, fleet: FleetState): void {
  const base = fleet.dockAt;
  fleet.dockAt = 0;
  if (base === 0 || land.seaOf[base] !== fleet.sea) return;
  if (state.navalBases[base] === undefined || baseHolder(state, land.state, base) !== fleet.owner) return;
  fleet.base = base;
  fleet.sea = 0;
}

/** One side of a sea battle: one country's fleets in the zone. */
export interface SeaBattleSide {
  country: CountryId;
  fleets: FleetId[];
  ships: number;
  attack: number;
  /** Damage this side deals in a day. */
  hits: number;
  /** The countries present that it is at war with. */
  enemies: CountryId[];
  /** Carrier air groups present, in thousandths of a full one, and their air attack. */
  carrierMilli?: number;
  carrierAirAttack?: number;
  /** Anti-air of the side's ships. */
  antiAir?: number;
  /** Of `hits`, the part flown by carrier aircraft. */
  airHits?: number;
}

export interface SeaBattle {
  sea: SeaId;
  sides: SeaBattleSide[];
}

/** Sea battles as they stand: every zone where fleets at sea belong to countries at war. Fleets in port are out of reach. */
export function currentSeaBattles(state: GameState, land: LandData): SeaBattle[] {
  const rules = land.navy;
  if (!rules || state.wars.length === 0) return [];
  const bySea = new Map<SeaId, Map<CountryId, SeaBattleSide>>();
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.sea === 0) continue;
    let zone = bySea.get(fleet.sea);
    if (!zone) bySea.set(fleet.sea, (zone = new Map()));
    let side = zone.get(fleet.owner);
    if (!side) zone.set(fleet.owner, (side = { country: fleet.owner, fleets: [], ships: 0, attack: 0, hits: 0, enemies: [] }));
    side.fleets.push(id);
    side.ships += fleetSize(fleet);
    side.attack += fleetAttack(rules, fleet, state);
    const decks = carrierAirMilli(rules, fleet);
    if (decks > 0) side.carrierMilli = (side.carrierMilli ?? 0) + decks;
    const aa = fleetAntiAir(rules, fleet);
    if (aa > 0) side.antiAir = (side.antiAir ?? 0) + aa;
  }
  const battles: SeaBattle[] = [];
  for (const sea of [...bySea.keys()].sort((a, b) => a - b)) {
    const zone = bySea.get(sea)!;
    if (zone.size < 2) continue;
    const countries = [...zone.keys()].sort();
    const sides: SeaBattleSide[] = [];
    const gunnery = rules.weather ? seaWeatherMilli(state, land, sea, 'gunneryMilli') : 0;
    const flying = rules.weather ? seaWeatherMilli(state, land, sea, 'airMilli') : 0;
    for (const c of countries) {
      const side = zone.get(c)!;
      side.enemies = countries.filter((other) => other !== c && atWar(state, c, other));
      // Heavy seas spoil the gunnery of both sides alike.
      side.hits = weathered(Math.floor((side.attack * rules.battle.dailyHitsMilli) / MILLI), gunnery);
      if (side.enemies.length > 0) sides.push(side);
    }
    // Carrier strikes: the aircraft fly at the enemy's ships, their share of the sky against the
    // enemy's carrier fighters, spoilt by the enemy's anti-air guns.
    const air = rules.carrierAir, strike = rules.airStrike;
    if (air?.naval && strike) for (const side of sides) {
      if (!side.carrierMilli) continue;
      side.carrierAirAttack = Math.floor((side.carrierMilli * air.airAttack) / MILLI);
      let theirAir = 0, theirAa = 0;
      for (const other of sides) if (side.enemies.includes(other.country)) {
        theirAir += Math.floor(((other.carrierMilli ?? 0) * air.airAttack) / MILLI);
        theirAa += other.antiAir ?? 0;
      }
      const share = theirAir === 0 ? MILLI : Math.floor((side.carrierAirAttack * MILLI) / (side.carrierAirAttack + theirAir));
      const spoil = Math.min(strike.maxSpoilMilli, theirAa * strike.spoilPerAntiAirMilli);
      const points = Math.floor((Math.floor((side.carrierMilli * air.naval) / MILLI) * share) / MILLI);
      side.airHits = weathered(Math.floor((Math.floor((points * strike.hitMilli) / MILLI) * (MILLI - spoil)) / MILLI), flying);
      side.hits += side.airHits;
    }
    if (sides.length >= 2) battles.push({ sea, sides });
  }
  return battles;
}

/** What sank a ship, for the ledger only (`ships.sunkBy.`). */
export type SinkCause = 'battle' | 'air' | 'port' | 'mines';

/** Deals damage to a fleet, sinking ships in the rules' target order (or `order`). Returns the damage left over once the fleet is gone. */
export function damageFleet(rules: NavyRules, fleet: FleetState, hits: number, order: ReadonlyArray<ShipClassId> = rules.battle.targetOrder, cause: SinkCause = 'battle'): number {
  fleet.damage += hits;
  for (const kind of order) {
    const hull = rules.classes[kind]?.hull ?? 0;
    while (hull > 0 && (fleet.ships[kind] ?? 0) > 0 && fleet.damage >= hull) {
      fleet.damage -= hull;
      fleet.ships[kind]! -= 1;
      tally(`ships.sunk.${kind}`, fleet.owner, 1);
      tally(`ships.sunkBy.${cause}`, fleet.owner, 1);
      if (fleet.ships[kind] === 0) delete fleet.ships[kind];
    }
    // Ships behind the first class still afloat are not reached.
    if ((fleet.ships[kind] ?? 0) > 0) return 0;
  }
  const left = fleet.damage;
  fleet.damage = 0;
  return left;
}

/**
 * A day of fighting at sea. Each side's damage is worked out from the ships it had at the
 * start of the day, shared equally among its enemies present, and lands on their fleets in
 * ID order. A fleet with no ships left is struck off.
 */
export function dailySeaBattles(state: GameState, land: LandData): Set<FleetId> {
  const rules = land.navy;
  const fought = new Set<FleetId>();
  if (!rules) return fought;
  const strike = rules.airStrike;
  const perAttack = land.air?.combat.planesLostPer1000Attack ?? 0;
  const contact = rules.battle.contact;
  for (const battle of currentSeaBattles(state, land)) {
    // The sea is wide: fleets in one zone fight only on a day they find each other. Fleets out looking find them more often.
    if (contact) {
      const hunting = battle.sides.some((side) => side.fleets.some((id) => { const m = state.fleets[id]!.mission; return m === 'patrol' || m === 'strike'; }));
      let chance = hunting ? contact.huntingMilli : contact.dailyMilli;
      if (contact.breakingOffMilli !== undefined && battle.sides.some((side) => side.fleets.every((id) => state.fleets[id]!.dockAt !== 0))) chance = Math.min(chance, contact.breakingOffMilli);
      if (randomInt(state, MILLI) >= chance) continue;
    }
    // Carrier aircraft lost to the enemy's guns and carrier fighters, before any ship goes down.
    if (strike) for (const side of battle.sides) {
      if (!side.carrierMilli) continue;
      let aa = 0, fighters = 0;
      for (const other of battle.sides) if (side.enemies.includes(other.country)) { aa += other.antiAir ?? 0; fighters += other.carrierAirAttack ?? 0; }
      let lost = Math.floor((aa * strike.planesLostPer1000AntiAir) / 1000) + Math.floor((fighters * perAttack) / 1000);
      for (const id of side.fleets) {
        if (lost <= 0) break;
        lost -= loseCarrierPlanes(rules, state.fleets[id]!, lost);
      }
    }
    const incoming = new Map<CountryId, number>();
    const luck = rules.battle.luckMilli ?? 0;
    for (const side of battle.sides) {
      // Fog, smoke and the fall of shot: a good or bad day's gunnery, drawn for each side in country order.
      const hits = luck > 0 ? Math.floor((side.hits * (MILLI - luck + randomInt(state, 2 * luck + 1))) / MILLI) : side.hits;
      const share = Math.floor(hits / side.enemies.length);
      for (const enemy of side.enemies) incoming.set(enemy, (incoming.get(enemy) ?? 0) + share);
    }
    for (const side of battle.sides) {
      for (const id of side.fleets) fought.add(id);
      let hits = incoming.get(side.country) ?? 0;
      // Submarines alone are hard to find: only part of the fire reaches them.
      const hidden = submarineHiddenMilli(state, land, battle.sea, side.fleets.map((id) => state.fleets[id]!), side.enemies);
      if (hidden > 0) hits = Math.floor((hits * (MILLI - hidden)) / MILLI);
      // A side breaking off (every fleet making for port) is only caught by part of the enemy's fire.
      if (rules.battle.breakOffMilli !== undefined && side.fleets.every((id) => state.fleets[id]!.dockAt !== 0)) hits = Math.floor((hits * rules.battle.breakOffMilli) / MILLI);
      for (const id of side.fleets) {
        if (hits <= 0) break;
        const fleet = state.fleets[id]!;
        hits = damageWithDefence(rules, fleet, hits);
        if (fleetSize(fleet) === 0) delete state.fleets[id];
      }
    }
    // A side that has had the worst of a day against a much stronger enemy turns for home, as fleets did once the odds were plain.
    const retreat = rules.battle.retreatOddsMilli;
    if (retreat !== undefined) for (const side of battle.sides) {
      let enemy = 0;
      for (const other of battle.sides) if (side.enemies.includes(other.country)) enemy += other.attack;
      if (enemy * MILLI <= side.attack * retreat) continue;
      for (const id of side.fleets) {
        const fleet = state.fleets[id];
        if (!fleet || fleet.sea === 0 || fleet.dockAt !== 0) continue;
        goHome(state, land, fleet);
        if ((fleet.mission ?? 'none') !== 'none' && rules.missions) fleet.restUntilDay = Math.floor(state.hour / HOURS_PER_DAY) + rules.missions.restDays;
      }
    }
  }
  return fought;
}

/** Share of its damage a fleet gets back in a day at a base of this level, in thousandths. */
export function repairMilli(rules: NavyRules, level: number): number {
  return Math.min(MILLI, (rules.repairPerLevelMilli ?? 0) * level);
}

/**
 * Once a day: fleets lying in a port their country holds mend. Each gets back a share of its
 * damage for every level of the base (at least one point while any is left). Fleets at sea do not mend.
 */
export function dailyRepair(state: GameState, land: LandData): void {
  const rules = land.navy;
  if (!rules?.repairPerLevelMilli) return;
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.sea !== 0 || fleet.damage <= 0 || baseHolder(state, land.state, fleet.base) !== fleet.owner) continue;
    const share = repairMilli(rules, state.navalBases[fleet.base] ?? 0);
    if (share <= 0) continue;
    fleet.damage -= Math.min(fleet.damage, Math.max(1, Math.floor((fleet.damage * share) / MILLI)));
  }
}

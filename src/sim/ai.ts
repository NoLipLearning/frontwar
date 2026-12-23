import { foesOf, inAnyWar } from './warlist';
import { aiLuck, arsenalSites, coolingDown, heldBack, mixOrders, campaignAttack, offensiveOf, steeredOffensive, postureOf, productionTargets, shortOfMen, type AiDesign, type Habits, type Posture, type Strategy } from './strategy';
import { airSupport, airfieldCapacity, airfieldLoad, checkAtomicStrike, checkMissileLaunch, checkWingForm, deployDaysLeft, kmBetween, kmSquaredBetween, wingCount, wingsByTarget, withinKm, type Mission, type WingState } from './air';
import { buildBlock, validateCommand, type Command } from './commands';
import { arsenalTotals, convertible, economyLedger, freeSlots, type Building, type EconomyRules } from './economy';
import { canProduce } from './traderelations';
import { HOURS_PER_DAY, dayFromText } from './calendar';
import { atWar, canEnter, controllerOf, findPath, railStepsOf, friendsOf, supplyCapacityMilli, supplyTable, warKey, type LandData, type UnitId, type UnitState } from './land';
import { baseHolder, checkRefit, findSeaPath, fitGap, fleetAttack, fleetSea, fleetSize, type FleetState, type NavyRules } from './navy';
import { enemyMines, freeAdmirals, landingZones, samePlace, type NavalMission } from './missions';
import { planPincers } from './pincer-ai';
import { landWorth, type PopulationRules } from './population';
import { enemyHeld, sortedIds, type CountryId, type GameState } from './state';
import { availableTechs, chosenPath, researchSlots, type ResearchRules, type TechRule } from './research';
import { alliedContacts, armyOfUnits, contactsOf, estimatePower, holders, planningMaxMilli, targetHopsOf, type Aggression, type ArmyState, type Contact } from './operations';
import type { ProvinceId } from './world';
import { equippedMilli, formationRule, lackingTechnology, missingTechnology, musterGround } from './formations';
import { checkLanding, closedStrait, convoysInLandings, hasNavalSuperiority } from './landings';
import { MILLI } from './state';
import { note, noting } from './diary';
import { unitPower } from './power';
import { intelCostMilli } from './intel';

/**
 * The computer's handling of armies. It only ever produces commands, the same ones a
 * player gives, so it cannot do anything a player could not, and a recorded game
 * replays without running it again.
 */

/** How far, in provinces, a formation looks for somewhere to fight. */
const SEARCH_DEPTH = 14;
/** A formation rests until it has this much organisation back. */
export const READY_ORGANISATION_MILLI = 600;
/** Attackers wanted for each defender before an attack goes in. */
const ODDS = 2;

/**
 * What the computer's daily round of war orders works out once for every country, instead of once
 * per country: who holds each province, each country's formations, where formations stand and who
 * is at war with whom. Orders given during the round set marches and armies only; they never move a
 * formation to another province, change who holds ground or start a war, so none of this goes stale.
 * (An atomic strike can remove formations: the session starts a new round after one.)
 */
export interface AiRound {
  hour: number;
  held: CountryId[];
  /** Each country's formations, in ID order. */
  unitsOf: Map<CountryId, UnitId[]>;
  /** Every formation by the province it stands in, in ID order. */
  unitsAt: Map<ProvinceId, UnitId[]>;
  /** Provinces each country holds, in province order. */
  provincesOf: Map<CountryId, ProvinceId[]>;
  /** Who each country is at war with. */
  enemies: Map<CountryId, Set<CountryId>>;
  /** The ports each country guards, worked out when first asked. */
  guarded: Map<CountryId, ProvinceId[]>;
  /** Enemies behind each country's lines, worked out when first asked (`rearThreats`). */
  rear: Map<CountryId, RearThreats>;
  /** The formations kept on rear duty (no more than each post asks for), worked out when first asked. */
  rearKept: Map<CountryId, Set<UnitId>>;
  /** Air wings on a mission, by the state they fly over (when there are air rules). */
  wings?: Map<string, WingState[]>;
  /** Each formation's fighting power, worked out when first asked. */
  power?: Map<UnitId, number>;
}

/** A formation's fighting power this round (src/sim/power.ts). */
function powerOf(state: GameState, land: LandData, round: AiRound, id: UnitId): number {
  const cache = (round.power ??= new Map());
  let n = cache.get(id);
  if (n === undefined) {
    const u = state.units[id];
    cache.set(id, (n = u ? unitPower(state, land, u) : 0));
  }
  return n;
}

/**
 * A campaign plan (`data/ai/campaigns.json`): the enemies it is fought against, its chains of
 * objectives (north to south) and the day from which armies gather on the border before the war.
 */
export interface Campaign {
  id: string;
  enemies: CountryId[];
  axes?: string[][];
  /** The axis of the main thrust (index into `axes`): its army is the spearhead and gets the armour first. */
  main?: number;
  /** Pairs of armies this campaign sends out to close rings, instead of `offensive.pincers.most`. */
  pincers?: number;
  /** Allies whose ground the campaign's armies move up onto once the enemy attacks them. */
  forward?: CountryId[];
  /** At most this share (thousandths) of the country's formations fights in the campaign's theatres on allies' ground (Britain's expeditionary force). */
  expeditionMilli?: number;
  buildUp?: string;
  /** The last day of the build-up: after it the border is no longer a war to come (the Winter War ended in March 1940). */
  buildUpEnd?: string;
  /** From this day the roads and railways of its own states on these enemies' border are raised, ahead of the armies (`habits.armyRoads.borderLevel`). */
  roads?: string;
}

/** True while a campaign's armies gather on its enemies' border: from `buildUp` to `buildUpEnd`. */
export function buildingUpOn(campaign: Campaign, today: number): boolean {
  return campaign.buildUp !== undefined && today >= dayOf(campaign.buildUp) && (campaign.buildUpEnd === undefined || today <= dayOf(campaign.buildUpEnd));
}

/** The campaigns a country follows today, and how strongly a border is held while armies gather there. */
export interface CampaignBook {
  list: readonly Campaign[];
  buildUpMilli: number;
  /**
   * A campaign building up is the main effort already before its war, when no enemy at war stands
   * with as much as this share (thousandths) of the power it gathers against. Absent: never while any
   * enemy at war is worth a main effort.
   */
  leadMilli?: number;
  /**
   * While the main effort is short of formations, an army that only holds keeps this share
   * (thousandths) of what its theatre needs to hold, and gives up the rest. Absent: a full army each.
   */
  holdKeepMilli?: number;
  /** Every stretch of the main effort's front in its campaign is fought as one theatre. Absent: each stretch by itself, and only one attacks. */
  wholeFront?: boolean;
  /** The armies of a theatre stand along the border in the order their campaign's objectives lie. Absent: in the order they happen to stand. */
  axisSectors?: boolean;
}

/**
 * A theatre drawn in the data (`data/ai/theatres.json`): the states whose ID starts with one of its
 * map-country prefixes and whose centre lies within its box (hundredths of a degree; either bound
 * may be left out). The first area that fits a state takes it.
 */
export interface TheatreArea {
  id: string;
  prefixes: string[];
  lat?: [number | null, number | null];
  lon?: [number | null, number | null];
}

const DAYS_OF_TEXT = new Map<string, number>();
/** The game day of a 'YYYY-MM-DD' date in the data, worked out once. */
function dayOf(text: string): number {
  let day = DAYS_OF_TEXT.get(text);
  if (day === undefined) DAYS_OF_TEXT.set(text, (day = dayFromText(text)));
  return day;
}

const AREA_INDEX = new WeakMap<LandData, WeakMap<readonly TheatreArea[], Map<string, string>>>();

/** Which theatre area each state lies in. */
export function areaIndex(land: LandData, areas: readonly TheatreArea[]): Map<string, string> {
  let byAreas = AREA_INDEX.get(land);
  if (!byAreas) AREA_INDEX.set(land, (byAreas = new WeakMap()));
  let index = byAreas.get(areas);
  if (index) return index;
  index = new Map();
  const within = (v: number, range?: [number | null, number | null]) => !range || ((range[0] === null || v >= range[0]) && (range[1] === null || v < range[1]));
  for (const id of land.stateIds) {
    const prefix = id.split('-')[0]!, at = land.stateIndex[id]!;
    const lat = land.stateLat[at] ?? 0, lon = land.stateLon[at] ?? 0;
    const area = areas.find((a) => a.prefixes.includes(prefix) && within(lat, a.lat) && within(lon, a.lon));
    if (area) index.set(id, area.id);
  }
  byAreas.set(areas, index);
  return index;
}

/** The IDs of a record's entries that pass `keep`, in ID order: sorts only the ones kept. */
function idsWhere<T>(record: Record<string, T>, keep: (value: T, id: string) => boolean): string[] {
  const out: string[] = [];
  for (const id in record) if (keep(record[id]!, id)) out.push(id);
  return out.sort();
}

/** The countries at war with `country` (that still exist), in ID order, read off the list of wars. */
function warEnemies(state: GameState, country: CountryId): CountryId[] {
  const out: CountryId[] = [];
  for (const other of foesOf(state, country)) if (other !== country && state.countries[other]) out.push(other);
  return out.sort();
}

const NO_ENEMIES: ReadonlySet<CountryId> = new Set();

export function aiRound(state: GameState, land: LandData): AiRound {
  const held = holders(state, land);
  const unitsOf = new Map<CountryId, UnitId[]>(), unitsAt = new Map<ProvinceId, UnitId[]>(), provincesOf = new Map<CountryId, ProvinceId[]>();
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    const mine = unitsOf.get(u.owner);
    if (mine) mine.push(id); else unitsOf.set(u.owner, [id]);
    const here = unitsAt.get(u.province);
    if (here) here.push(id); else unitsAt.set(u.province, [id]);
  }
  for (let p = 1; p < held.length; p++) {
    const h = held[p]!;
    if (h === '') continue;
    const list = provincesOf.get(h);
    if (list) list.push(p); else provincesOf.set(h, [p]);
  }
  const enemies = new Map<CountryId, Set<CountryId>>();
  for (const key of state.wars) {
    const [a, b] = key.split('|') as [CountryId, CountryId];
    let sa = enemies.get(a), sb = enemies.get(b);
    if (!sa) enemies.set(a, (sa = new Set()));
    if (!sb) enemies.set(b, (sb = new Set()));
    sa.add(b);
    sb.add(a);
  }
  return { hour: state.hour, held, unitsOf, unitsAt, provincesOf, enemies, guarded: new Map(), rear: new Map(), rearKept: new Map(), wings: land.air ? wingsByTarget(state) : undefined };
}

/** The round to use: the one given if it is for this hour, else a new one. */
export function roundFor(state: GameState, land: LandData, round?: AiRound): AiRound {
  return round && round.hour === state.hour ? round : aiRound(state, land);
}

const enemiesOf = (round: AiRound, country: CountryId): ReadonlySet<CountryId> => round.enemies.get(country) ?? NO_ENEMIES;

/** A country's own formations that still exist, in ID order. */
function ownUnits(state: GameState, round: AiRound, country: CountryId): UnitState[] {
  const out: UnitState[] = [];
  for (const id of round.unitsOf.get(country) ?? []) {
    const u = state.units[id];
    if (u && u.owner === country) out.push(u);
  }
  return out;
}

/** The army each of a country's formations belongs to. */
export function ownArmyOf(state: GameState, country: CountryId): Map<UnitId, ArmyState> {
  const map = new Map<UnitId, ArmyState>();
  for (const id of sortedIds(state.armies)) {
    const army = state.armies[id]!;
    if (army.owner !== country) continue;
    for (const u of army.units) map.set(u, army);
  }
  return map;
}

/**
 * The nearest province held by an enemy, and the province from which it would be entered.
 * Of the enemy provinces equally near, it picks the one in the state worth most (people,
 * industry, raw materials), so armies head for land worth taking. Ties go to the first found.
 */
function nearestEnemyGround(state: GameState, land: LandData, unit: UnitState, worth?: (province: ProvinceId) => number, given?: AiRound): { target: ProvinceId; from: ProvinceId } | null {
  const round = roundFor(state, land, given);
  const held = round.held, foes = enemiesOf(round, unit.owner);
  // Nothing to look for with no enemy: most formations of a country at war with someone far away.
  if (foes.size === 0) return null;
  const access = state.diplomacy?.access;
  const enter = (p: ProvinceId) => {
    const h = held[p]!;
    return h !== '' && (h === unit.owner || foes.has(h) || access?.[`${unit.owner}>${h}`] === 1);
  };
  const seen = new Set<ProvinceId>([unit.province]);
  let frontier = [unit.province];
  for (let depth = 0; depth < SEARCH_DEPTH && frontier.length > 0; depth++) {
    const next: ProvinceId[] = [];
    let best: { target: ProvinceId; from: ProvinceId; worth: number } | null = null;
    for (const at of frontier) {
      // Neighbour lists are in ID order, so the first find is the same on every machine.
      for (const n of land.neighbours[at]!) {
        if (seen.has(n) || !enter(n)) continue;
        seen.add(n);
        // Enemy ground is what it looks for; ground it only has the right to cross is marched through.
        if (foes.has(held[n]!)) {
          if (!worth) return { target: n, from: at };
          const w = worth(n);
          if (!best || w > best.worth) best = { target: n, from: at, worth: w };
          continue;
        }
        next.push(n);
      }
    }
    if (best) return { target: best.target, from: best.from };
    frontier = next;
  }
  return null;
}

/** Orders for one country's idle formations for the coming day. Empty when it is at peace. */
export function planArmyOrders(state: GameState, land: LandData, country: CountryId, worthRules?: PopulationRules, given?: AiRound): Command[] {
  if (!inAnyWar(state, country)) return [];
  const round = roundFor(state, land, given);
  const foes = enemiesOf(round, country);
  const worthOfState = new Map<string, number>();
  const worth = worthRules
    ? (province: ProvinceId) => {
        const id = land.state[province] ?? '';
        let w = worthOfState.get(id);
        if (w === undefined) worthOfState.set(id, (w = state.states[id] ? landWorth(state.states[id]!, worthRules) : 0));
        return w;
      }
    : undefined;
  const mine = ownUnits(state, round, country);
  const committed = new Map<ProvinceId, number>();
  for (const unit of mine) {
    const goal = unit.path[unit.path.length - 1];
    if (goal !== undefined) committed.set(goal, (committed.get(goal) ?? 0) + 1);
  }
  const enemyCount = new Map<ProvinceId, number>();
  const enemiesAt = (p: ProvinceId) => {
    let n = enemyCount.get(p);
    if (n === undefined) {
      n = 0;
      for (const id of round.unitsAt.get(p) ?? []) if (foes.has(state.units[id]?.owner ?? '')) n++;
      enemyCount.set(p, n);
    }
    return n;
  };
  const commands: Command[] = [];
  // Formations waiting next to a defended province, by that province, so they can go in together.
  const waiting = new Map<ProvinceId, UnitState[]>();
  // Formations in an army follow its plan; only those outside one are moved here.
  const inArmy = ownArmyOf(state, country);
  const guards = new Set(portGuards(state, land, country, inArmy, round).values());
  for (const unit of mine) {
    if (unit.path.length > 0 || unit.organisationMilli < READY_ORGANISATION_MILLI || inArmy.has(unit.id) || guards.has(unit.id) || onRearDuty(state, land, unit, round)) continue;
    const found = nearestEnemyGround(state, land, unit, worth, round);
    if (!found) continue;
    const defenders = enemiesAt(found.target);
    if (found.from !== unit.province) {
      // Not at the front yet: march up to it.
      const path = findPath(state, land, country, unit.formation, unit.province, found.from);
      if (path && path.length > 0) commands.push({ type: 'unit.move', country, unit: unit.id, path });
    } else if (defenders === 0) {
      commands.push({ type: 'unit.move', country, unit: unit.id, path: [found.target] });
    } else {
      const list = waiting.get(found.target);
      if (list) list.push(unit);
      else waiting.set(found.target, [unit]);
    }
  }
  for (const target of [...waiting.keys()].sort((a, b) => a - b)) {
    const ready = waiting.get(target)!;
    if (ready.length + (committed.get(target) ?? 0) < ODDS * enemiesAt(target)) continue;
    for (const unit of ready) commands.push({ type: 'unit.move', country, unit: unit.id, path: [target] });
  }
  return commands;
}

/** Formations outside an army join one within this many kilometres; further off, this many or more form an army of their own. */
const LOOSE_NEAR_KM = 800;
const LOOSE_ARMY_LEAST = 6;
/** Formations are dealt out again between a theatre's armies when it saves them this many kilometres of walking together. */
const EXCHANGE_KM = 150;
/** A sector is drawn afresh once it is shorter or longer than these shares of an even one. */
const SECTOR_LEAST_MILLI = 400;
const SECTOR_MOST_MILLI = 1800;
/** Enemy-held places on its own ground the computer clears at once, and how far it looks for formations to send. */
const REAR_TARGETS = 8;
const REAR_SEARCH_DEPTH = 12;
/** A patch of enemy ground inside its own states with no more enemy formations than this is cleared by the rear. */
const REAR_MAX_RAIDERS = 3;
/**
 * Outside its own states (land it occupies), a pocket of enemy ground cut off from the rest of the
 * enemy's, of at most this many provinces and with few formations, held by a country that does not
 * own that land (an ally of the beaten owner, or a landing), is a raid for the rear too.
 */
const POCKET_MAX_PROVINCES = 8;
/** Enemy ground or formations this many provinces from the capital, or nearer, are met whatever their numbers. */
const CAPITAL_ALERT_HOPS = 3;
/**
 * At most this share of a country's formations block the road to its capital. Without a cap a
 * capital near the front (the Spanish rebels' Burgos) kept nearly the whole army standing in its
 * way, with nothing left to attack.
 */
const CAPITAL_BLOCK_SHARE_MILLI = 500;

/**
 * Daily at war: enemies behind the lines. Ground in the country's own states that a few enemy
 * formations raid or hold (a stray division, ground left empty) gets the nearest formations
 * standing idle on home ground: two for each enemy formation there, one for empty ground. An enemy
 * within a few provinces of the capital, whatever its numbers, is blocked instead: formations take
 * up the ground between it and the capital. Formations sent leave their army, so its plan does not
 * call them straight back; once the danger has passed, the armies take them in again.
 */
export interface RearThreats {
  /** Own provinces to hold between an enemy and the capital, nearest the capital first. */
  blocks: ProvinceId[];
  /** Raided or empty ground behind the lines to clear, in province order. */
  targets: ProvinceId[];
  /** Formations wanted at each of those. */
  need: Map<ProvinceId, number>;
  /** All of them: a formation outside an army bound for or standing at one is on duty there. */
  posts: Set<ProvinceId>;
  /** Enemy-held provinces of every small patch on its own soil (raids, near the capital or not): no theatre of war of their own. */
  raided: Set<ProvinceId>;
}

/** Whether a formation outside an army is on duty behind the lines (see `planRearOrders`). */
export function onRearDuty(state: GameState, land: LandData, unit: UnitState, round: AiRound): boolean {
  return rearKept(state, land, unit.owner, round).has(unit.id);
}

/**
 * The formations outside an army that stay on rear duty: at each post no more than it asks for
 * (`need`), in ID order. The rest are released, so a capital the enemy is near does not hold the
 * whole reserve for ever.
 */
function rearKept(state: GameState, land: LandData, country: CountryId, round: AiRound): Set<UnitId> {
  const known = round.rearKept.get(country);
  if (known) return known;
  const kept = new Set<UnitId>();
  const { posts, need } = rearThreats(state, land, country, round);
  if (posts.size > 0) {
    const inArmy = ownArmyOf(state, country);
    const taken = new Map<ProvinceId, number>();
    for (const u of ownUnits(state, round, country)) {
      if (inArmy.has(u.id)) continue;
      const at = u.path.length > 0 ? u.path[u.path.length - 1]! : u.province;
      if (!posts.has(at)) continue;
      const n = taken.get(at) ?? 0;
      if (n >= (need.get(at) ?? 1)) continue;
      taken.set(at, n + 1);
      kept.add(u.id);
    }
  }
  round.rearKept.set(country, kept);
  return kept;
}

function rearThreats(state: GameState, land: LandData, country: CountryId, round: AiRound): RearThreats {
  const known = round.rear.get(country);
  if (known) return known;
  const found = rearThreatsNow(state, land, country, round);
  round.rear.set(country, found);
  return found;
}

function rearThreatsNow(state: GameState, land: LandData, country: CountryId, round: AiRound): RearThreats {
  const none: RearThreats = { blocks: [], targets: [], need: new Map(), posts: new Set(), raided: new Set() };
  const foes = enemiesOf(round, country);
  if (foes.size === 0) return none;
  const held = round.held;
  const foesAt = (p: ProvinceId) => {
    const here = round.unitsAt.get(p);
    if (here === undefined) return 0;
    let n = 0;
    for (let i = 0; i < here.length; i++) if (foes.has(state.units[here[i]!]?.owner ?? '')) n++;
    return n;
  };
  // Enemy ground or enemy formations inside its own states, in patches of touching provinces. A
  // patch with only a few enemy formations in it is a raid (or ground left empty) to clear; a larger
  // one is an invasion, which the armies' fronts deal with.
  const isTarget = (p: ProvinceId) => {
    const h = held[p]!;
    // Most of its own ground is its own: no need to look the holder up among the enemies.
    return (h !== country && foes.has(h)) || foesAt(p) > 0;
  };
  const statesOwned: string[] = [];
  for (const id in state.states) if (state.states[id]!.owner === country) statesOwned.push(id);
  statesOwned.sort();
  const home = new Set(statesOwned);
  const seenPatch = new Set<ProvinceId>();
  const targets: ProvinceId[] = [];
  // Hops from the capital, a few out: an enemy this close is met whatever its numbers.
  const capital = state.countries[country]?.capital ?? 0;
  const nearCapital = new Map<ProvinceId, number>();
  if (capital !== 0) {
    nearCapital.set(capital, 0);
    let ring = [capital];
    for (let hop = 1; hop <= CAPITAL_ALERT_HOPS; hop++) {
      const next: ProvinceId[] = [];
      for (const at of ring) for (const n of land.neighbours[at]!) if (!nearCapital.has(n)) { nearCapital.set(n, hop); next.push(n); }
      ring = next;
    }
  }
  const alerts: ProvinceId[] = [];
  const raided = new Set<ProvinceId>();
  // Whether a patch opens onto the enemy's own country, or onto more enemy-held ground than a pocket has.
  const joinedToFront = (patch: readonly ProvinceId[]) => {
    const seen = new Set(patch), queue = [...patch];
    for (let i = 0; i < queue.length; i++) for (const n of land.neighbours[queue[i]!]!) {
      if (seen.has(n) || !foes.has(held[n]!)) continue;
      if (state.states[land.state[n]!]?.owner === held[n] || seen.size - patch.length >= POCKET_MAX_PROVINCES) return true;
      seen.add(n);
      queue.push(n);
    }
    return false;
  };
  for (const id of statesOwned) {
    for (const start of land.provincesOfState[id] ?? []) {
      if (!isTarget(start) || seenPatch.has(start)) continue;
      const patch: ProvinceId[] = [start];
      seenPatch.add(start);
      let raiders = 0;
      for (let i = 0; i < patch.length; i++) {
        raiders += foesAt(patch[i]!);
        for (const n of land.neighbours[patch[i]!]!) {
          if (seenPatch.has(n) || !home.has(land.state[n]!) || !isTarget(n)) continue;
          seenPatch.add(n);
          patch.push(n);
        }
      }
      // Ground the enemy took from the front inwards, still joined to its own, is the front: its armies'
      // business. (Before, a corner of a home state lost to three formations or fewer counted as a raid:
      // the front lost those provinces and fell apart into pieces, and formations were taken out of the
      // armies all along it to walk up to a dozen provinces to that one place and back.)
      const raid = raiders <= REAR_MAX_RAIDERS && !joinedToFront(patch);
      if (raid) for (const p of patch) raided.add(p);
      if (patch.some((p) => nearCapital.has(p))) alerts.push(...patch);
      else if (raid) targets.push(...patch);
    }
  }
  // Pockets in land it holds beyond its own states (occupied land): a few enemy formations left
  // behind, or landed, holding a corner. Followed across states over enemy ground; ground that runs
  // on past POCKET_MAX_PROVINCES is the enemy's own front, not a pocket.
  const seenPocket = new Set<ProvinceId>();
  for (const p of round.provincesOf.get(country) ?? []) {
    for (const start of land.neighbours[p]!) {
      if (seenPocket.has(start) || seenPatch.has(start) || home.has(land.state[start]!) || !foes.has(held[start]!)) continue;
      const pocket: ProvinceId[] = [start];
      seenPocket.add(start);
      let raiders = 0;
      for (let i = 0; i < pocket.length && pocket.length <= POCKET_MAX_PROVINCES; i++) {
        raiders += foesAt(pocket[i]!);
        for (const n of land.neighbours[pocket[i]!]!) {
          if (seenPocket.has(n) || !foes.has(held[n]!)) continue;
          seenPocket.add(n);
          pocket.push(n);
        }
      }
      // Its holder's own land (a cut-off corner of the country it is at war with) is a front, not a raid.
      if (pocket.length > POCKET_MAX_PROVINCES || raiders > REAR_MAX_RAIDERS || pocket.some((q) => home.has(land.state[q]!) || state.states[land.state[q]!]?.owner === held[q])) continue;
      for (const q of pocket) raided.add(q);
      targets.push(...pocket);
    }
  }
  if (targets.length === 0 && alerts.length === 0) return { ...none, raided };
  // An enemy near the capital is not attacked (defending is far stronger): the country's own
  // provinces between it and the capital are held, a formation for each enemy formation next door
  // (at least one), and the capital itself, nearest the capital first.
  const threat = new Set(alerts);
  const need = new Map<ProvinceId, number>();
  const blocks: ProvinceId[] = [];
  if (threat.size > 0) {
    for (const p of [...nearCapital.keys()].sort((a, b) => nearCapital.get(a)! - nearCapital.get(b)! || a - b)) {
      if (held[p] !== country || threat.has(p)) continue;
      let foesNext = 0, touches = false;
      for (const n of land.neighbours[p]!) if (threat.has(n)) { touches = true; foesNext += foesAt(n); }
      if (!touches && p !== capital) continue;
      blocks.push(p);
      need.set(p, Math.max(1, foesNext));
    }
    let budget = Math.max(1, Math.floor((ownUnits(state, round, country).length * CAPITAL_BLOCK_SHARE_MILLI) / MILLI));
    let kept = 0;
    for (; kept < blocks.length && budget > 0; kept++) {
      const p = blocks[kept]!;
      // No more than fit without crowding: past that each one weakens the rest.
      const n = Math.min(need.get(p)!, budget, land.rules.combat.stacking?.freeFormations ?? budget);
      need.set(p, n);
      budget -= n;
    }
    for (const p of blocks.splice(kept)) need.delete(p);
  }
  targets.sort((a, b) => a - b);
  for (const p of targets) need.set(p, Math.max(1, 2 * foesAt(p)));
  return { blocks, targets, need, posts: new Set([...blocks, ...targets]), raided };
}

export function planRearOrders(state: GameState, land: LandData, country: CountryId, given?: AiRound): Command[] {
  const round = roundFor(state, land, given);
  const { blocks, targets, need } = rearThreats(state, land, country, round);
  if (blocks.length === 0 && targets.length === 0) return [];
  const held = round.held;
  const order = [...blocks, ...targets];
  const mine = ownUnits(state, round, country);
  const inArmy = ownArmyOf(state, country);
  // Formations outside an army already bound for a post, or holding one, count and stay. Those in
  // an army do not count: its plan may send them elsewhere at any hour.
  const going = new Map<ProvinceId, number>();
  const kept = rearKept(state, land, country, round);
  const busy = new Set<UnitId>(portGuards(state, land, country, inArmy, round).values());
  for (const l of state.landings ?? []) busy.add(l.unit);
  for (const u of mine) {
    if (inArmy.has(u.id) || busy.has(u.id)) continue;
    const goal = u.path[u.path.length - 1];
    if (goal !== undefined) {
      if (kept.has(u.id) || !order.includes(goal)) going.set(goal, (going.get(goal) ?? 0) + 1);
    } else if (blocks.includes(u.province) && kept.has(u.id)) {
      going.set(u.province, (going.get(u.province) ?? 0) + 1);
      busy.add(u.id);
    }
  }
  const idleAt = new Map<ProvinceId, UnitState[]>();
  for (const u of mine) {
    if (u.path.length > 0 || busy.has(u.id) || u.organisationMilli < READY_ORGANISATION_MILLI) continue;
    const list = idleAt.get(u.province);
    if (list) list.push(u); else idleAt.set(u.province, [u]);
  }
  const commands: Command[] = [];
  for (const target of order.slice(0, REAR_TARGETS)) {
    let wanted = need.get(target)! - (going.get(target) ?? 0);
    if (wanted <= 0) continue;
    // Nearest first, over home ground, a ring at a time.
    const seen = new Set<ProvinceId>([target]);
    let ring = [target];
    for (let depth = 0; depth <= REAR_SEARCH_DEPTH && wanted > 0 && ring.length > 0; depth++) {
      const next: ProvinceId[] = [];
      for (const at of ring) {
        for (const u of idleAt.get(at) ?? []) {
          if (wanted <= 0 || busy.has(u.id)) continue;
          const path = u.province === target ? [] : findPath(state, land, country, u.formation, u.province, target, blocks.includes(target));
          if (!path || path.length > land.rules.maxPathLength) continue;
          // One of an army's formations already standing there is taken out of the army to stay.
          if (path.length === 0 && !inArmy.has(u.id)) continue;
          if (inArmy.has(u.id)) commands.push({ type: 'army.release', country, units: [u.id] });
          if (path.length > 0) commands.push({ type: 'unit.move', country, unit: u.id, path });
          busy.add(u.id);
          wanted--;
        }
        for (const n of land.neighbours[at]!) {
          if (seen.has(n) || held[n] !== country) continue;
          seen.add(n);
          next.push(n);
        }
      }
      ring = next;
    }
  }
  return commands;
}

/**
 * Keeps a country's lines in step with what its standard division is made of (`needs`: pieces of
 * each kind in one division). New Arsenals go to the kind it has the fewest divisions' worth of;
 * with none new, one Arsenal a month moves there from the kind it has far more of. Without this
 * a country piles up rifles while its new divisions wait for ever for their guns.
 */
function balanceLines(own: GameState['countries'][string], country: CountryId, spare: number, needs: Record<string, number>, maxLines: number): Command[] {
  const kinds = Object.keys(needs).filter((k) => needs[k]! > 0).sort();
  if (kinds.length === 0) return [];
  const worth = (kind: string) => Math.floor(((own.stockpile[kind] ?? 0) * MILLI) / needs[kind]!);
  const lineOf = (kind: string) => own.production.findIndex((l) => l.equipment === kind);
  let scarce = kinds[0]!;
  for (const kind of kinds) if (worth(kind) < worth(scarce)) scarce = kind;
  const index = lineOf(scarce);
  const room = own.production.length < maxLines;
  if (spare > 0) {
    if (index >= 0) return [{ type: 'production.setArsenals', country, index, arsenals: own.production[index]!.arsenals + spare }];
    if (room) return [{ type: 'production.addLine', country, equipment: scarce }, { type: 'production.setArsenals', country, index: own.production.length, arsenals: spare }];
    return [{ type: 'production.setArsenals', country, index: 0, arsenals: own.production[0]!.arsenals + spare }];
  }
  if (index < 0 && !room) return [];
  let donor = -1, donorWorth = 0;
  for (const kind of kinds) {
    const line = lineOf(kind);
    if (kind === scarce || line < 0 || own.production[line]!.arsenals < 1) continue;
    // The richest kind gives; of two as rich, the line with more Arsenals.
    if (donor < 0 || worth(kind) > donorWorth || (worth(kind) === donorWorth && own.production[line]!.arsenals > own.production[donor]!.arsenals)) { donor = line; donorWorth = worth(kind); }
  }
  if (donor < 0 || donorWorth < 2 * worth(scarce) + 2 * MILLI) return [];
  const commands: Command[] = [{ type: 'production.setArsenals', country, index: donor, arsenals: own.production[donor]!.arsenals - 1 }];
  if (index >= 0) commands.push({ type: 'production.setArsenals', country, index, arsenals: own.production[index]!.arsenals + 1 });
  else commands.push({ type: 'production.addLine', country, equipment: scarce }, { type: 'production.setArsenals', country, index: own.production.length, arsenals: 1 });
  return commands;
}

/**
 * A strategy's mix is a share of Arsenals, but divisions are trained from whole sets of equipment.
 * When one kind the standard division needs runs far behind the others (a small industry gives a
 * small share no Arsenal at all), a tenth of the Arsenals (at least one) moves from the kind with
 * the most divisions' worth in store to the scarce one, until the store catches up. With
 * `current` (the Arsenals on each kind now), Arsenals already moved stay until the store has caught up.
 */
export function leanToScarce(targets: Record<string, number>, stockpile: Record<string, number>, needs: Record<string, number>, total: number, glutMilli = 0, current?: Record<string, number>): void {
  const kinds = Object.keys(needs).filter((k) => needs[k]! > 0).sort();
  if (kinds.length < 2) return;
  const worth = (kind: string) => Math.floor(((stockpile[kind] ?? 0) * MILLI) / needs[kind]!);
  // A line given extra Arsenals keeps them until its store has caught up with the others' (worth
  // at least their mean): worked out afresh from the plain share each month, the lines swung back
  // and forth (Japan's artillery and support lines), losing their efficiency at every swing.
  if (current) {
    for (const kind of kinds) {
      const extra = (current[kind] ?? 0) - (targets[kind] ?? 0);
      if (extra <= 0) continue;
      const others = kinds.filter((k) => k !== kind);
      const mean = Math.floor(others.reduce((n, k) => n + worth(k), 0) / others.length);
      if (worth(kind) >= mean) continue;
      let rich = '';
      for (const k of others) if ((targets[k] ?? 0) > 1 && worth(k) > worth(kind) && (rich === '' || worth(k) > worth(rich))) rich = k;
      if (rich === '') continue;
      const move = Math.min(extra, targets[rich]! - 1);
      targets[rich] = targets[rich]! - move;
      targets[kind] = (targets[kind] ?? 0) + move;
    }
  }
  let scarce = kinds[0]!, rich = '';
  for (const kind of kinds) if (worth(kind) < worth(scarce)) scarce = kind;
  for (const kind of kinds) if ((targets[kind] ?? 0) > 1 && kind !== scarce && (rich === '' || worth(kind) > worth(rich))) rich = kind;
  // A glut (a line whose store is worth more than glutMilli divisions) gives up Arsenals to a kind that is short, however far apart the two are.
  const glut = glutMilli > 0 && rich !== '' && worth(rich) >= glutMilli && worth(scarce) < glutMilli && worth(rich) > worth(scarce);
  if (rich === '' || (!glut && worth(rich) < 2 * worth(scarce) + 2 * MILLI)) return;
  // The shift grows with the gap (a tenth of the Arsenals as a floor, a third of the gap's share at most): the mix is worked out afresh every month, so a flat tenth could never close a gap of ten divisions' worth.
  const gap = Math.floor(((worth(rich) - worth(scarce)) * MILLI) / Math.max(1, worth(rich) + worth(scarce)));
  const move = Math.min(Math.max(1, Math.floor(total / 10), Math.floor((total * gap) / (3 * MILLI))), targets[rich]! - 1);
  targets[rich] = targets[rich]! - move;
  targets[scarce] = (targets[scarce] ?? 0) + move;
}

/** Arsenals a country needs before the computer spares some for atomic bombs. */
const ATOMIC_MIN_ARSENALS = 20;
/** Share of its Arsenals, in thousandths, the computer puts on atomic bombs. */
const ATOMIC_ARSENAL_SHARE_MILLI = 100;

/**
 * The computer's handling of industry, for now only this:
 * - Arsenals that make nothing are put to work on what its standard divisions are made of
 *   (infantry equipment, artillery and support equipment), so its armies can be rebuilt and new ones trained.
 * - A country that has researched a weapon needing research (the atomic bomb) and has the industry
 *   to spare moves a tenth of its first line's Arsenals onto making it.
 */
export function planEconomyOrders(state: GameState, country: CountryId, arsenals: Record<CountryId, number> = arsenalTotals(state), rules?: EconomyRules, needs?: Record<string, number>, plan?: { strategy: Strategy; posture: Posture }): Command[] {
  const own = state.countries[country];
  const total = arsenals[country] ?? 0;
  if (!own || total === 0) return [];
  const commands: Command[] = [];
  if (plan && rules) {
    // With a strategy file, the lines follow its share for the posture in force (src/sim/strategy.ts).
    const allowed = (id: string) => canProduce(state, rules, country, id);
    const targets = productionTargets(plan.strategy, plan.posture, total, allowed);
    if (needs) {
      const current: Record<string, number> = {};
      for (const line of own.production) current[line.equipment] = (current[line.equipment] ?? 0) + line.arsenals;
      leanToScarce(targets, own.stockpile, needs, total, plan.strategy.habits?.storeGlutMilli ?? 0, current);
    }
    return mixOrders(state, country, targets, total, rules.maxProductionLines, !!rules.lineSwitch);
  } else if (own.production.length === 0) {
    const artillery = Math.floor((total * 25) / 100), support = Math.floor((total * 10) / 100);
    const lines: Array<[string, number]> = [['infantry_kit', total - artillery - support], ['artillery', artillery], ['support_kit', support]];
    for (const [equipment, count] of lines) {
      if (count <= 0) continue;
      const index = commands.length / 2;
      commands.push({ type: 'production.addLine', country, equipment });
      commands.push({ type: 'production.setArsenals', country, index, arsenals: count });
    }
    return commands;
  }
  const used = own.production.reduce((n, l) => n + l.arsenals, 0);
  if (needs) {
    const balance = balanceLines(own, country, total - used, needs, rules?.maxProductionLines ?? 99);
    if (balance.length > 0) return balance;
  } else if (used < total) {
    // New Arsenals join the first line; nothing else moves, so the other lines keep their efficiency.
    return [{ type: 'production.setArsenals', country, index: 0, arsenals: own.production[0]!.arsenals + total - used }];
  }
  if (rules && total >= ATOMIC_MIN_ARSENALS && own.production.length < rules.maxProductionLines) {
    for (const id of Object.keys(rules.equipment).sort()) {
      const needs = rules.equipment[id]!.requires;
      if (!needs || !own.research.done.includes(needs) || own.production.some((l) => l.equipment === id)) continue;
      const first = own.production[0]!;
      const share = Math.floor((total * ATOMIC_ARSENAL_SHARE_MILLI) / 1000);
      if (share <= 0 || first.arsenals < share) break;
      const index = own.production.length;
      commands.push({ type: 'production.setArsenals', country, index: 0, arsenals: first.arsenals - share });
      commands.push({ type: 'production.addLine', country, equipment: id });
      commands.push({ type: 'production.setArsenals', country, index, arsenals: share });
      break;
    }
  }
  return commands;
}

/**
 * The computer's building. Once a month it queues enough sites to keep every free Workshop
 * busy (each site takes at most `maxWorkshopsPerProject`). It builds Workshops early, to
 * grow, and Arsenals from `aiArsenalsFromDay` or once at war, the way a country rearms.
 * Sites go to the states with the best roads first (they build faster), ties by ID.
 * With no free slot anywhere it improves roads instead.
 */
/** The computer builds refineries, radar and coastal forts only with this many Workshops, and a refinery only with less oil in store than this. */
const AI_SPECIAL_MIN_WORKSHOPS = 25;
const AI_OIL_RESERVE_TONNES = 200_000;

export function planConstructionOrders(state: GameState, rules: EconomyRules, country: CountryId, totals?: Record<CountryId, number>, round: { traded?: Record<CountryId, number>; statesOf?: Map<CountryId, string[]>; land?: LandData; plan?: { strategy: Strategy; posture: Posture }; campaigns?: readonly Campaign[] } = {}): Command[] {
  const own = state.countries[country];
  if (!own) return [];
  const ledger = economyLedger(state, rules, country, totals, round.traded);
  let wanted = Math.min(rules.maxQueueLength - own.construction.length, Math.ceil(ledger.idle / rules.maxWorkshopsPerProject));
  if (wanted <= 0) return [];
  const atWarNow = inAnyWar(state, country);
  const building: Building = atWarNow || state.hour >= (rules.aiArsenalsFromDay ?? Infinity) * HOURS_PER_DAY ? 'arsenal' : 'workshop';
  // `round` carries what a whole round of countries shares, so it is worked out once.
  const mine = (round.statesOf ? [...(round.statesOf.get(country) ?? [])] : sortedIds(state.states).filter((id) => state.states[id]!.owner === country))
    .sort((a, b) => state.states[b]!.infrastructure - state.states[a]!.infrastructure || (a < b ? -1 : 1));
  const commands: Command[] = [];
  // Roads where the army stands and goes hungry, then where its next campaign will gather, before anything else.
  const army = round.plan?.strategy.habits?.armyRoads;
  if (army && round.land) {
    const today = Math.floor(state.hour / HOURS_PER_DAY);
    const next = (round.campaigns ?? []).filter((c) => c.roads !== undefined && today >= dayOf(c.roads)).flatMap((c) => c.enemies);
    const wants = [...new Set([...hungryStates(state, rules, round.land, country, army.fillMilli), ...borderStates(state, rules, round.land, country, next, army.borderLevel ?? 0)])];
    for (const id of wants.slice(0, Math.max(0, army.atOnce - own.construction.filter((p) => p.building === 'infrastructure').length))) {
      if (wanted <= 0) break;
      commands.push({ type: 'construction.add', country, state: id, building: 'infrastructure' });
      wanted--;
    }
  }
  // One special site a month at most, for a country with industry to spare: a refinery when oil
  // runs short, and in wartime radar over the capital and coastal forts at its ports.
  if (wanted > 1 && ledger.workshops >= AI_SPECIAL_MIN_WORKSHOPS && !own.construction.some((p) => p.building === 'refinery' || p.building === 'radar' || p.building === 'coastalFort' || p.building === 'airfield')) {
    const tries: { state: string; building: Building }[] = [];
    // An airfield with more aircraft than room gets another level.
    const air = round.land?.air;
    if (air && rules.buildings.airfield) {
      for (const id of sortedIds(state.airfields)) {
        if (state.states[id]?.owner === country && airfieldLoad(state, id) > airfieldCapacity(state, air, id)) tries.push({ state: id, building: 'airfield' });
      }
      // Aircraft wait in store for a wing that no airfield has room for (a wing is only formed where
      // there is room, so no field ever overfills): the fullest field gets another level, or the
      // capital's state when the country has none.
      if (wingCount(state, country) < air.maxWingsPerCountry && Object.keys(air.planes).some((p) => (own.stockpile[p] ?? 0) >= air.wingSize)) {
        const fields = sortedIds(state.airfields).filter((id) => state.states[id]?.owner === country && !state.occupation[id]);
        if (!fields.some((id) => airfieldLoad(state, id) + air.wingSize <= airfieldCapacity(state, air, id))) {
          const fullest = [...fields].sort((a, b) => airfieldLoad(state, b) - airfieldLoad(state, a) || (a < b ? -1 : 1));
          const capital = round.land?.state[own.capital];
          for (const id of fullest.length > 0 ? fullest : capital ? [capital] : []) tries.push({ state: id, building: 'airfield' });
        }
      }
    }
    const byWorks = [...mine].sort((a, b) => state.states[b]!.workshops - state.states[a]!.workshops || (a < b ? -1 : 1));
    if ((own.resourceStock.oil ?? 0) < AI_OIL_RESERVE_TONNES) for (const id of byWorks.slice(0, 3)) tries.push({ state: id, building: 'refinery' });
    if (atWarNow && round.land) {
      const capital = round.land.state[own.capital];
      if (capital && (state.states[capital]?.radar ?? 0) < 2) tries.push({ state: capital, building: 'radar' });
      for (const port of state.ports) {
        const id = round.land.state[port];
        if (id && state.states[id]?.owner === country && (state.states[id]!.coastalForts ?? 0) < 2) tries.push({ state: id, building: 'coastalFort' });
      }
    }
    for (const t of tries) {
      const command: Command = { type: 'construction.add', country, state: t.state, building: t.building };
      if (!validateCommand(state, command, rules, round.land).ok) continue;
      commands.push(command);
      wanted--;
      break;
    }
  }
  // Only where the rules let it build: not where an enemy holds ground, nor on land won at a peace
  // that has not settled yet. Such a state still has room and may have the best roads, and one that
  // came first in the list took every order and had them all refused: a country that had won land
  // built no factory again.
  for (let i = mine.length - 1; i >= 0; i--) if (buildBlock(state, round.land, country, mine[i]!)) mine.splice(i, 1);
  const slots = new Map(mine.map((id) => [id, freeSlots(state, id)]));
  // With a strategy file, the posture in force sets how many of the new sites are Arsenals.
  let arsenalsLeft = round.plan ? arsenalSites(state, country, round.plan.strategy, round.plan.posture, wanted) : 0;
  for (const id of mine) {
    while (wanted > 0 && slots.get(id)! > 0) {
      const kind: Building = round.plan ? (arsenalsLeft-- > 0 ? 'arsenal' : 'workshop') : building;
      commands.push({ type: 'construction.add', country, state: id, building: kind });
      slots.set(id, slots.get(id)! - 1);
      wanted--;
    }
  }
  // At war with no room left and Workshops still idle: change some of them into Arsenals, up to the
  // share of Arsenals its strategy wants for the posture in force.
  const change = round.plan?.strategy.habits?.convert;
  if (change && wanted > 0 && (round.plan!.posture === 'war' || round.plan!.posture === 'defend') && (own.industryMilli ?? MILLI) >= change.minIndustryMilli) {
    const underway = own.construction.filter((p) => p.convert).length;
    let works = 0, arms = 0;
    for (const id of mine) { works += state.states[id]!.workshops; arms += state.states[id]!.arsenals; }
    const share = Math.floor(((works + arms) * round.plan!.strategy.arsenalShareMilli[round.plan!.posture]) / MILLI);
    let count = Math.min(wanted, ledger.idle - change.keepIdle - underway, share - arms - underway);
    for (const id of mine) {
      for (let n = convertible(state, rules, id, 'arsenal'); n > 0 && count > 0; n--) {
        commands.push({ type: 'construction.add', country, state: id, building: 'arsenal', convert: true });
        count--;
        wanted--;
      }
    }
  }
  // No room left for factories: better roads in the states with the most industry.
  const maxRoads = rules.buildings.infrastructure.maxLevel;
  const queuedRoads = new Set(own.construction.filter((p) => p.building === 'infrastructure').map((p) => p.state));
  const byIndustry = [...mine].sort((a, b) => {
    const x = state.states[a]!, y = state.states[b]!;
    return y.workshops + y.arsenals - (x.workshops + x.arsenals) || (a < b ? -1 : 1);
  });
  for (const id of byIndustry) {
    if (wanted <= 0) break;
    if (queuedRoads.has(id) || state.states[id]!.infrastructure >= maxRoads) continue;
    commands.push({ type: 'construction.add', country, state: id, building: 'infrastructure' });
    wanted--;
  }
  // Never an order the rules would turn down: each is checked against the queue as it will
  // stand with the orders before it, so no two ask for the same slot, level or place in the queue.
  return withoutRefused(state, rules, commands, round.land);
}

/** A country's own states whose roads can still be raised and cannot feed the formations in them, the largest shortfall first. */
function hungryStates(state: GameState, rules: EconomyRules, land: LandData, country: CountryId, fillMilli: number): string[] {
  const queued = new Set(state.countries[country]!.construction.filter((p) => p.building === 'infrastructure').map((p) => p.state));
  const short: { id: string; by: number }[] = [];
  for (const line of supplyTable(state, land, new Set([country])).values()) {
    const by = line.demandMilli - Math.floor((line.capacityMilli * fillMilli) / MILLI);
    if (by <= 0 || line.foreign || line.pocket || line.infrastructure >= rules.buildings.infrastructure.maxLevel || queued.has(line.state) || short.some((s) => s.id === line.state)) continue;
    if (buildBlock(state, land, country, line.state, rules.buildings.infrastructure.onUnsettled) === '') short.push({ id: line.state, by });
  }
  return short.sort((a, b) => b.by - a.by || (a.id < b.id ? -1 : 1)).map((s) => s.id);
}

/** A country's own states on the border of these enemies whose roads are below `level`, the worst roads first. */
function borderStates(state: GameState, rules: EconomyRules, land: LandData, country: CountryId, enemies: readonly CountryId[], level: number): string[] {
  if (enemies.length === 0 || level <= 0) return [];
  const foes = new Set(enemies);
  const queued = new Set(state.countries[country]!.construction.filter((p) => p.building === 'infrastructure').map((p) => p.state));
  return sortedIds(state.states).filter((id) => state.states[id]!.owner === country && state.states[id]!.infrastructure < level && !queued.has(id)
      && (land.provincesOfState[id] ?? []).some((p) => land.neighbours[p]!.some((n) => foes.has(controllerOf(state, land, n) ?? '')))
      && buildBlock(state, land, country, id, rules.buildings.infrastructure.onUnsettled) === '')
    .sort((a, b) => state.states[a]!.infrastructure - state.states[b]!.infrastructure || (a < b ? -1 : 1));
}

/** The construction orders the rules accept, each checked as if those before it were already queued. */
function withoutRefused(state: GameState, rules: EconomyRules, commands: Command[], land?: LandData): Command[] {
  const queue = state.countries[commands[0]?.country ?? '']?.construction;
  if (!queue || commands.length === 0) return commands;
  const before = queue.length;
  const kept: Command[] = [];
  for (const command of commands) {
    if (command.type !== 'construction.add' || !validateCommand(state, command, rules, land).ok) continue;
    kept.push(command);
    queue.push({ state: command.state, building: command.building, progressMilli: 0, ...(command.convert ? { convert: true as const } : {}) });
  }
  queue.length = before;
  return kept;
}

/**
 * The computer's atomic strikes: with a bomb in store, at war, it sends the first carrier wing
 * in range against the enemy state with the most industry (Arsenals count double). One a day.
 */
export function planAtomicOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  const atomic = land.air?.atomic;
  if (!atomic || (state.countries[country]?.stockpile[atomic.equipment] ?? 0) < 1) return [];
  const enemies = warEnemies(state, country);
  if (enemies.length === 0) return [];
  const targets = sortedIds(state.states)
    .map((id) => state.states[id]!)
    .filter((s) => enemies.includes(s.owner) && s.workshops + s.arsenals > 0)
    .sort((a, b) => b.workshops + 2 * b.arsenals - (a.workshops + 2 * a.arsenals) || (a.id < b.id ? -1 : 1));
  const carriers = idsWhere(state.wings, (w) => w.owner === country && atomic.carriers.includes(w.type) && w.planes >= atomic.minPlanes).map((id) => state.wings[id]!);
  for (const target of targets) {
    for (const wing of carriers) {
      if (checkAtomicStrike(state, land, country, wing.id, target.id) === '') return [{ type: 'wing.atomicStrike', country, wing: wing.id, target: target.id }];
    }
  }
  return [];
}

/**
 * The computer's missiles: with some in store, at war, it fires a full launch at the richest enemy
 * industry within range that is not yet wrecked.
 */
export function planMissileOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  const rules = land.air?.missiles, bombing = land.air?.bombing;
  const stock = rules ? state.countries[country]?.stockpile[rules.equipment] ?? 0 : 0;
  if (!rules || !bombing || stock < 1) return [];
  const targets = sortedIds(state.states)
    .map((id) => state.states[id]!)
    .filter((s) => s.workshops + s.arsenals > 0 && (s.bombedMilli ?? 0) < bombing.maxDamageMilli && atWar(state, country, state.occupation[s.id]?.occupier ?? s.owner))
    .sort((a, b) => b.workshops + 2 * b.arsenals - (a.workshops + 2 * a.arsenals) || (a.id < b.id ? -1 : 1))
    .slice(0, 20);
  const count = Math.min(stock, rules.maxSalvo);
  for (const target of targets) {
    if (checkMissileLaunch(state, land, country, target.id, count) === '') return [{ type: 'missile.launch', country, target: target.id, count }];
  }
  return [];
}

/**
 * Where the computer has new formations take the field: its capital, unless the capital cannot
 * reach the country it fights or fears over land (Japan's islands and China). Then a home province
 * on the same land as that country, a step back from the border where there is one.
 */
export function musterPoint(state: GameState, land: LandData, country: CountryId): ProvinceId {
  const own = state.countries[country];
  if (!own || own.capital === 0) return 0;
  const enemies = warEnemies(state, country);
  const rival = state.strategy?.[country]?.rival ?? '';
  const foe = rival !== '' && (enemies.length === 0 || enemies.includes(rival)) ? rival : enemies[0];
  if (!foe || !state.countries[foe]) return own.capital;
  const held = holders(state, land);
  // A subject's ground counts as home: Japan musters its new divisions in Manchukuo.
  const ours = (c: CountryId | undefined) => c !== undefined && (c === country || state.countries[c]?.overlord === country);
  const home = (p: ProvinceId) => ours(held[p]) && ours(state.states[land.state[p] ?? '']?.owner);
  // Out from the foe's ground over the country's own, a ring at a time.
  const seen = new Uint8Array(held.length);
  let ring: ProvinceId[] = [];
  for (let p = 1; p < held.length; p++) if (held[p] === foe) { seen[p] = 1; ring.push(p); }
  let border = 0, behind = 0;
  for (let depth = 0; ring.length > 0 && depth < 400; depth++) {
    const next: ProvinceId[] = [];
    for (const at of ring) {
      for (const n of land.neighbours[at]!) {
        if (seen[n] || !ours(held[n])) continue;
        seen[n] = 1;
        next.push(n);
        if (n === own.capital) return own.capital;
        if (!home(n)) continue;
        if (depth === 0) { if (border === 0 || n < border) border = n; }
        else if (depth === 1 && (behind === 0 || n < behind)) behind = n;
      }
    }
    // Keep looking for the capital past the first two rings, but the muster point is settled.
    ring = next;
  }
  return behind || border || own.capital;
}

/** The computer musters in a state only up to this share of the formations it can feed: guests and armies passing through eat too. */
const MUSTER_FILL_MILLI = 800;

/**
 * Where `count` more formations can be fed: the muster point while its state still has room, else the
 * nearest province over its own ground (or a subject's) whose state has. Everything used to take the field in
 * one province, so the United States kept 53 divisions in a state that feeds 27 and Britain and the
 * Soviet Union did the same: half fed at home, and at war never rebuilt. With no room anywhere they go
 * where the most is left.
 */
export function musterWithRoom(state: GameState, land: LandData, country: CountryId, start: ProvinceId, count: number): ProvinceId {
  if (start === 0) return 0;
  // Formations standing in each state or on their way to it, and those in training for it.
  const load = new Map<string, number>();
  const add = (p: ProvinceId, n: number) => { const s = land.state[p]; if (s) load.set(s, (load.get(s) ?? 0) + n); };
  for (const id in state.units) {
    const u = state.units[id]!;
    if (u.owner === country) add(u.path.length > 0 ? u.path[u.path.length - 1]! : u.province, 1);
  }
  for (const order of state.countries[country]?.training ?? []) add(order.province, 1);
  const room = new Map<string, number>();
  const roomIn = (p: ProvinceId) => {
    const s = land.state[p]!;
    let left = room.get(s);
    if (left === undefined) room.set(s, (left = Math.floor((supplyCapacityMilli(state, land, country, s) * MUSTER_FILL_MILLI) / (MILLI * MILLI)) - (load.get(s) ?? 0)));
    return left;
  };
  // Out from the muster point over ground new formations may take the field on, nearest first.
  const seen = new Uint8Array(land.neighbours.length);
  const ring: ProvinceId[] = [start];
  seen[start] = 1;
  let best = start;
  for (let i = 0; i < ring.length; i++) {
    const at = ring[i]!, left = roomIn(at);
    if (left >= count) return at;
    if (left > roomIn(best)) best = at;
    for (const n of land.neighbours[at]!) {
      if (seen[n]) continue;
      seen[n] = 1;
      if (musterGround(state, land, country, n)) ring.push(n);
    }
  }
  return best;
}

/** Formations the theatres that only hold send the main effort in a day, when it is short. */
const MAIN_MOVES_A_DAY = 6;
/** An army that only holds a small front keeps at least this many formations (`holdKeepMilli`). */
const HOLDING_ARMY_LEAST = 6;
/** Fast formations an army that only holds gives back to the main effort in a day. */
const FAST_SWAPS_A_DAY = 3;
/** Fast formations each other army of the main effort sends the spearhead in a day: all of them, before the attack goes in. */
const FAST_GATHER_A_DAY = 24;

/** Formations the computer keeps in training at once while at war. */
const TRAINING_AT_WAR = 2;

/**
 * The computer's recruiting, once a month (weekly at war): at war, it keeps a couple of standard infantry
 * divisions in training at its capital while it has the men. At peace it trains nothing, so
 * a quiet world does not fill up with formations on the way to 2100.
 */
export function planTrainingOrders(state: GameState, land: LandData, country: CountryId, round: TrainingRound = {}): Command[] {
  // The country's own designs are looked up by name several times: list them once.
  const named = round.designs && round.designs.length > 0 ? ownDesignIndex(state, country) : undefined;
  return [...planDesignOrders(state, land, country, round.designs, named), ...trainingOrders(state, land, country, round, named)];
}

interface TrainingRound { factories?: number; army?: number; habits?: Habits; designs?: AiDesign[] }

/** The country's own designs by name: the first in ID order where two share a name. */
function ownDesignIndex(state: GameState, country: CountryId): Map<string, string> {
  const index = new Map<string, string>();
  for (const id in state.templates) {
    const t = state.templates[id]!;
    if (t.owner !== country) continue;
    const known = index.get(t.name);
    if (known === undefined || id < known) index.set(t.name, id);
  }
  return index;
}

/** The country's own design of that name, if it has one. */
function ownDesignNamed(state: GameState, country: CountryId, name: string, named?: ReadonlyMap<string, string>): string | undefined {
  if (named) return named.get(name);
  // The first in ID order: no need to sort them all to find it.
  let first: string | undefined;
  for (const id in state.templates) {
    const t = state.templates[id]!;
    if (t.owner === country && t.name === name && (first === undefined || id < first)) first = id;
  }
  return first;
}

/** The designs of its strategy file the computer can now draw up and has not yet: drawn up once, then trained from the next month. */
export function planDesignOrders(state: GameState, land: LandData, country: CountryId, designs: AiDesign[] | undefined, named?: ReadonlyMap<string, string>): Command[] {
  const orders: Command[] = [];
  for (const d of designs ?? []) {
    if (ownDesignNamed(state, country, d.name, named) !== undefined || lackingTechnology(state, land, country, d)) continue;
    const done = state.countries[country]?.research.done ?? [];
    if ((d.needs ?? []).some((tech) => !done.includes(tech))) continue;
    orders.push({ type: 'template.create', country, name: d.name, battalions: { ...d.battalions }, support: { ...d.support } });
  }
  return orders;
}

/** The design the computer trains in place of a standard one: its own, once drawn up and trainable; else the standard one. */
export function designFor(state: GameState, land: LandData, country: CountryId, standard: string, designs: AiDesign[] | undefined, named?: ReadonlyMap<string, string>): string {
  for (const d of designs ?? []) {
    if (d.replaces !== standard) continue;
    const id = ownDesignNamed(state, country, d.name, named);
    if (id !== undefined && !missingTechnology(state, land, country, id)) return id;
  }
  return standard;
}

function trainingOrders(state: GameState, land: LandData, country: CountryId, round: TrainingRound, named?: ReadonlyMap<string, string>): Command[] {
  const own = state.countries[country];
  if (!own || own.capital === 0) return [];
  const ai = land.rules.training.ai;
  const war = inAnyWar(state, country);
  const infantry = designFor(state, land, country, 'infantry', round.designs, named);
  const rule = formationRule(state, land, infantry);
  if (!rule) return [];
  if (!ai) {
    if (!war || own.training.length >= TRAINING_AT_WAR || own.manpower < rule.men * 2) return [];
    return [{ type: 'training.add', country, template: infantry, province: musterPoint(state, land, country), count: 1 }];
  }
  // At war every trained division still short of equipment goes to the front as it is (the last
  // first, so the places of the others in the queue do not move), and new ones take their places
  // the same month: deploying one and training none that month kept Germany at 126 formations in
  // May 1940, where it had about 155.
  const deploys: Command[] = [];
  if (war) {
    for (let i = own.training.length - 1; i >= 0; i--) {
      const order = own.training[i]!;
      const design = order.daysLeft === 0 ? formationRule(state, land, order.template) : undefined;
      if (design && equippedMilli(design, order) >= ai.deployEarlyMilli) deploys.push({ type: 'training.deploy', country, index: i });
    }
  }
  const queue = war ? ai.queueAtWar : postureOf(state, country) === 'prepare' ? ai.queueAtPrepare ?? ai.queueAtPeace : ai.queueAtPeace;
  const slots = Math.min(land.rules.training.maxPerOrder, queue - (own.training.length - deploys.length));
  if (slots < 1) return deploys;
  // What the divisions already in training still wait for.
  const waiting: Record<string, number> = {};
  for (const order of own.training) {
    const design = formationRule(state, land, order.template);
    if (design) for (const kind in design.equipment) waiting[kind] = (waiting[kind] ?? 0) + Math.max(0, design.equipment[kind]! - (order.equipment[kind] ?? 0));
  }
  // How many more formations the country wants (at peace) and has the men for.
  let room = slots, men = own.manpower - rule.men;
  if (!war) {
    // At peace: only once the world is uneasy enough for its kind of government (or someone
    // threatens it), never more divisions than its industry can keep or the threat calls for,
    // and never the men it would need in a war.
    const ideology = state.politics?.[country]?.ideology ?? 'default';
    const threat = round.habits ? threatAtPeace(state, country, round.habits) : 0;
    if (threat === 0 && (state.diplomacy?.alarmMilli ?? 0) < (ai.peaceMinAlarmMilli[ideology] ?? ai.peaceMinAlarmMilli.default ?? 0)) return [];
    const army = round.army ?? Object.keys(state.units).filter((id) => state.units[id]!.owner === country).length;
    room = Math.max(Math.floor(((round.factories ?? 0) * ai.peaceFormationsPerFactoryMilli) / MILLI), threat) - army - own.training.length;
    const reserve = ai.peaceReserveByPostureMilli?.[postureOf(state, country)] ?? ai.peaceManpowerReserveMilli;
    men = Math.min(men, Math.floor((own.recruitable * (MILLI - reserve)) / MILLI) - (army + own.training.length) * rule.men);
  }
  const where = musterWithRoom(state, land, country, musterPoint(state, land, country), slots);
  // Armour and motorised formations first, whenever the store holds everything one needs: the
  // tanks and lorries a country builds are for these, so they are trained even when the store is
  // short of rifles for the infantry.
  const mobile: Command[] = [];
  const spoken: Record<string, number> = { ...waiting };
  let mobileRoom = Math.min(slots, room);
  for (const standard of ai.mobileDesigns ?? []) {
    const id = designFor(state, land, country, standard, round.designs, named);
    const design = formationRule(state, land, id);
    if (!design || mobileRoom < 1 || missingTechnology(state, land, country, id)) continue;
    let n = Math.min(mobileRoom, ai.mobilePerMonth ?? 1, Math.floor(men / Math.max(1, design.men)));
    // It waits only for its key equipment (its tanks); the rest arrives while it trains.
    const key = ai.mobileKeyEquipment?.find((kind) => (design.equipment[kind] ?? 0) > 0);
    for (const kind in design.equipment) {
      const need = design.equipment[kind]!;
      const wait = kind === key ? Math.max(1, Math.floor((need * (ai.mobileKeyShareMilli ?? MILLI)) / MILLI)) : need;
      if (need > 0 && (key === undefined || kind === key)) n = Math.min(n, Math.floor(((own.stockpile[kind] ?? 0) - (spoken[kind] ?? 0)) / wait));
    }
    if (n < 1) continue;
    for (const kind in design.equipment) spoken[kind] = (spoken[kind] ?? 0) + design.equipment[kind]! * n;
    men -= design.men * n;
    mobileRoom -= n;
    room -= n;
    mobile.push({ type: 'training.add', country, template: id, province: where, count: n });
  }
  let count = Math.min(slots - (mobile.length > 0 ? mobile.reduce((s, c) => s + (c.type === 'training.add' ? c.count : 0), 0) : 0), room);
  if (count < 1) return [...deploys, ...mobile];
  // Only as many infantry as there is equipment for, after what the mobile formations took.
  for (const kind in rule.equipment) {
    const need = rule.equipment[kind]!;
    if (need > 0) count = Math.min(count, Math.floor(((own.stockpile[kind] ?? 0) - (spoken[kind] ?? 0)) / need) - (war ? 1 : 0));
  }
  count = Math.min(count, Math.floor(men / rule.men));
  if (count < 1) return [...deploys, ...mobile];
  // Some of the new infantry carries anti-tank guns, once the country has them and someone who
  // threatens it has armour.
  const anti = round.habits ? antiTankCount(state, land, country, count, round.habits) : 0;
  // Countries that plan landings train some of their new infantry as marines.
  const marineShare = (count - anti) * (round.habits?.marineShareMilli ?? 0);
  const marines = land.rules.standardFormations['marines'] ? Math.floor(marineShare / MILLI) + (aiLuck(state, country, 'marines', MILLI) < marineShare % MILLI ? 1 : 0) : 0;
  const orders: Command[] = mobile;
  if (anti > 0) orders.push({ type: 'training.add', country, template: designFor(state, land, country, 'infantry_at', round.designs, named), province: where, count: anti });
  if (marines > 0) orders.push({ type: 'training.add', country, template: 'marines', province: where, count: marines });
  if (count - anti - marines > 0) orders.push({ type: 'training.add', country, template: infantry, province: where, count: count - anti - marines });
  return [...deploys, ...orders];
}

/**
 * At peace, the army a country's threats call for: `threatShareMilli` of the formations of
 * those holding or justifying a war goal on it, and half that share of its rival's. 0 when
 * nobody threatens it.
 */
export function threatAtPeace(state: GameState, country: CountryId, habits: Habits): number {
  const threats = threatsTo(state, country);
  if (threats.length === 0) return 0;
  // Only the formations of those who threaten it are counted.
  const counts = new Map<CountryId, number>();
  for (const id of threats) counts.set(id, 0);
  for (const id in state.units) {
    const owner = state.units[id]!.owner;
    const n = counts.get(owner);
    if (n !== undefined) counts.set(owner, n + 1);
  }
  const rival = state.strategy?.[country]?.rival ?? '';
  let threat = 0;
  for (const id of threats) {
    const p = state.politics[id];
    const goal = p?.warGoals.some((g) => g.target === country) || p?.justifying.some((j) => j.target === country);
    const share = goal ? habits.threatShareMilli : id === rival ? Math.floor(habits.threatShareMilli / 2) : 0;
    threat += Math.floor((counts.get(id)! * share) / MILLI);
  }
  return threat;
}

/** How many of `count` new infantry formations to train with anti-tank guns. */
function antiTankCount(state: GameState, land: LandData, country: CountryId, count: number, habits: Habits): number {
  if (habits.antiTankShareMilli <= 0 || !land.rules.standardFormations['infantry_at']) return 0;
  if (!state.countries[country]!.research.done.includes('anti_tank_guns')) return 0;
  const foes = new Set(threatsTo(state, country));
  if (foes.size === 0) return 0;
  let armour = false;
  for (const id in state.units) {
    const u = state.units[id]!;
    if (foes.has(u.owner) && formationRule(state, land, u.formation)?.unitType === 'armour') { armour = true; break; }
  }
  if (!armour) return 0;
  // Rounded to the nearest whole formation, the rest by luck: one in four of a single new division.
  const share = count * habits.antiTankShareMilli;
  return Math.floor(share / MILLI) + (aiLuck(state, country, 'antiTank', MILLI) < share % MILLI ? 1 : 0);
}

/** True for a port in one of the country's own states that it still holds. */
function isHomePort(state: GameState, land: LandData, country: CountryId, province: ProvinceId): boolean {
  return state.states[land.state[province] ?? '']?.owner === country && controllerOf(state, land, province) === country;
}

/** The ports a country guards: its most industrial home ports (the capital's first), as many as a share of its army allows. */
function guardedPorts(state: GameState, land: LandData, country: CountryId, formations: number, round?: AiRound): ProvinceId[] {
  const known = round?.guarded.get(country);
  if (known) return known;
  const ports = guardedPortsNow(state, land, country, formations, round);
  round?.guarded.set(country, ports);
  return ports;
}

function guardedPortsNow(state: GameState, land: LandData, country: CountryId, formations: number, round?: AiRound): ProvinceId[] {
  const ai = land.rules.landings?.ai;
  if (!ai) return [];
  // Sea zones an enemy fleet is in or next to: a port on one of them could see a landing.
  const foes = round ? enemiesOf(round, country) : new Set(warEnemies(state, country));
  const danger = new Set<number>();
  if (foes.size > 0) {
    for (const id of sortedIds(state.fleets)) {
      const f = state.fleets[id]!;
      if (f.sea === 0 || !foes.has(f.owner)) continue;
      danger.add(f.sea);
      for (const n of land.seaNeighbours[f.sea] ?? []) danger.add(n);
    }
  }
  const capital = state.countries[country]?.capital ?? 0;
  const home = state.ports.filter((p) => isHomePort(state, land, country, p));
  // The capital always keeps a guard of its own, port or not, once the country has an army to spare one.
  const capitalPost = capital !== 0 && formations >= 3 && isHomePort(state, land, country, capital) ? [capital] : [];
  if (capitalPost.length > 0 && !home.includes(capital)) home.push(capital);
  const threatened = home.filter((p) => danger.has(land.seaOf[p] ?? 0)).length;
  // A share of the army, and never fewer than the ports enemy fleets lie off (up to half the army, and within the cap).
  const cap = Math.max(capitalPost.length, Math.min(ai.guardMax, Math.max(Math.min(threatened, Math.floor(formations / 2)), Math.floor((formations * ai.guardShareMilli) / MILLI))));
  if (cap <= 0) return [];
  const weight = (p: ProvinceId) => {
    const region = state.states[land.state[p]!]!;
    return (p === capital && capitalPost.length > 0 ? 10_000_000 : 0) + (danger.has(land.seaOf[p] ?? 0) ? 1_000_000 : 0) + region.workshops + region.arsenals + (land.state[p] === land.state[capital] ? 1000 : 0);
  };
  return home.sort((a, b) => weight(b) - weight(a) || a - b).slice(0, cap);
}

/**
 * The country's port guards: for each port it guards, the first formation outside any army
 * that stands there or is on its way there. Guards are left alone by the rest of the computer's play.
 */
export function portGuards(state: GameState, land: LandData, country: CountryId, inArmy: ReadonlyMap<string, unknown> = armyOfUnits(state), round?: AiRound): Map<ProvinceId, string> {
  const guards = new Map<ProvinceId, string>();
  if (!land.rules.landings?.ai) return guards;
  const own = round ? ownUnits(state, round, country) : Object.values(state.units).filter((u) => u.owner === country);
  const posts = new Set(guardedPorts(state, land, country, own.length, round));
  if (posts.size === 0) return guards;
  for (const unit of own) {
    const id = unit.id;
    if (inArmy.has(id)) continue;
    const at = unit.path.length > 0 ? unit.path[unit.path.length - 1]! : unit.province;
    if (!posts.has(at)) continue;
    // The lowest ID of those there, so the answer does not depend on the order formations are stored in.
    const guard = guards.get(at);
    if (guard === undefined || id < guard) guards.set(at, id);
  }
  return guards;
}

/** Every province joined by land to `start` over ground `over` accepts. */
function joinedTo(land: LandData, start: ProvinceId, over: (p: ProvinceId) => boolean): Set<ProvinceId> {
  const seen = new Set<ProvinceId>([start]);
  for (const at of seen) for (const n of land.neighbours[at]!) if (!seen.has(n) && over(n)) seen.add(n);
  return seen;
}

/**
 * The computer's port guards. A landing needs an empty target, so it keeps one formation in
 * each port it guards. A port without a guard gets the nearest formation standing still that can
 * walk there, taken out of its army; when there is none, the guard of a port that matters less.
 */
export function planGuardOrders(state: GameState, land: LandData, country: CountryId, given?: AiRound): Command[] {
  const ai = land.rules.landings?.ai;
  if (!ai) return [];
  const round = roundFor(state, land, given);
  const mine = ownUnits(state, round, country);
  const ports = guardedPorts(state, land, country, mine.length, round);
  if (ports.length === 0) return [];
  const inArmy = ownArmyOf(state, country);
  const guards = portGuards(state, land, country, inArmy, round);
  const taken = new Set(guards.values());
  for (const l of state.landings ?? []) taken.add(l.unit);
  const commands: Command[] = [];
  let left = ai.guardsPerRound;
  const place = (p: ProvinceId) => {
    const i = land.stateIndex[land.state[p]!];
    return i === undefined ? undefined : { lon: land.stateLon[i]!, lat: land.stateLat[i]! };
  };
  for (const port of ports) {
    if (left <= 0) break;
    if (guards.has(port)) continue;
    const here = place(port);
    if (!here) continue;
    // Only those joined to the port by land: a formation on another island is near on the map and never arrives.
    const joined = joinedTo(land, port, (p) => controllerOf(state, land, p) === country);
    // The guards of the ports after this one, which may move up to it.
    const lesser = new Set<string>();
    for (const p of ports.slice(ports.indexOf(port) + 1)) if (guards.has(p)) lesser.add(guards.get(p)!);
    // Nearest first, by map distance; formations outside an army before those in one, and lesser guards last.
    const near = mine
      .filter((u) => (!taken.has(u.id) || lesser.has(u.id)) && joined.has(u.province) && u.path.length === 0 && controllerOf(state, land, u.province) === country)
      .map((u) => {
        const at = place(u.province) ?? here;
        let lon = Math.abs(at.lon - here.lon);
        if (lon > 18000) lon = 36000 - lon;
        const lat = Math.abs(at.lat - here.lat);
        return { unit: u, far: lon * lon + lat * lat + (inArmy.has(u.id) ? 1 : 0) };
      })
      .sort((a, b) => Number(lesser.has(a.unit.id)) - Number(lesser.has(b.unit.id)) || a.far - b.far || (a.unit.id < b.unit.id ? -1 : 1))
      .slice(0, 3);
    for (const { unit } of near) {
      const path = unit.province === port ? [] : findPath(state, land, country, unit.formation, unit.province, port, true);
      if (!path || path.length > land.rules.maxPathLength) continue;
      if (inArmy.has(unit.id)) commands.push({ type: 'army.release', country, units: [unit.id] });
      if (path.length > 0) commands.push({ type: 'unit.move', country, unit: unit.id, path });
      taken.add(unit.id);
      // A guard that moved up has left its old port, which comes later in the list and looks for another.
      for (const [p, id] of guards) if (id === unit.id) guards.delete(p);
      left--;
      break;
    }
  }
  return commands;
}

/** The nearest port the country holds that a formation can march to over its own ground, or 0. */
function nearestOwnPort(state: GameState, land: LandData, unit: UnitState, ports: ReadonlySet<ProvinceId>): ProvinceId {
  const seen = new Set<ProvinceId>([unit.province]);
  let frontier = [unit.province];
  for (let depth = 0; depth < 3 * SEARCH_DEPTH && frontier.length > 0; depth++) {
    const next: ProvinceId[] = [];
    for (const at of frontier) {
      for (const n of land.neighbours[at]!) {
        if (seen.has(n) || controllerOf(state, land, n) !== unit.owner) continue;
        if (ports.has(n)) return n;
        seen.add(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return 0;
}

/**
 * The computer's landings from the sea, once a week while at war.
 * - Formations that stand idle with no enemy ground they can march to are the ones it uses.
 * - Those not at a port it holds are marched to the nearest one, a few each week.
 * - Those at a port are sent, while it has free convoys, to the nearest enemy port with no
 *   defenders and no stronger enemy fleet offshore. A port gives the landed troops supply.
 */
export function planLandingOrders(state: GameState, land: LandData, country: CountryId, given?: AiRound, strategy?: Strategy): Command[] {
  const rules = land.rules.landings, ai = rules?.ai, own = state.countries[country];
  if (!rules || !ai || !own) return [];
  const round = roundFor(state, land, given);
  const foes = enemiesOf(round, country);
  const preparing = (state.landings ?? []).filter((l) => state.units[l.unit]?.owner === country);
  let free = Math.min(ai.maxAtOnce - preparing.filter((l) => l.by === 'sea').length, Math.floor((own.convoys - convoysInLandings(state, land, country)) / Math.max(1, rules.convoysPerLanding)));
  if (free <= 0) {
    if (noting() && foes.size > 0) note(state.hour, country, '', 'plan.crossing', { why: preparing.length >= ai.maxAtOnce ? `${preparing.length} landings already preparing` : `too few free convoys (${own.convoys})` });
    return [];
  }
  const ports = new Set(state.ports);
  const busy = new Set(preparing.map((l) => l.unit));
  for (const guard of portGuards(state, land, country, ownArmyOf(state, country), round).values()) busy.add(guard);
  let reserved = 0;
  // A landing force (planInvasionOrders) keeps its formations and the transports they will need.
  for (const id in state.armies) {
    const army = state.armies[id]!;
    if (army.owner !== country || !army.invasion) continue;
    for (const u of army.units) if (!busy.has(u)) { busy.add(u); reserved++; }
  }
  if (reserved > 0) free = Math.min(free, Math.floor((own.convoys - convoysInLandings(state, land, country)) / Math.max(1, rules.convoysPerLanding)) - reserved);
  // Enemy ports with nobody in them, then the rest of the enemy's empty coast: a country that
  // guards every port can still be landed on beside one.
  const defended = (p: ProvinceId) => (round.unitsAt.get(p) ?? []).some((id) => foes.has(state.units[id]?.owner ?? ''));
  // Not yet on an enemy its strategy waits to strike (holdUntil): Britain landed nowhere in Germany before 1944.
  const fair = (foe: CountryId) => foes.has(foe) && !heldBack(state, strategy, foe);
  const open = [...state.ports].sort((a, b) => a - b).filter((p) => fair(round.held[p]!) && !defended(p) && land.seaOf[p] !== 0);
  const coast: ProvinceId[] = [];
  for (const foe of [...foes].sort()) if (fair(foe)) for (const p of round.provincesOf.get(foe) ?? []) if (land.seaOf[p] !== 0 && !ports.has(p) && !defended(p)) coast.push(p);
  open.push(...coast.sort((a, b) => a - b));
  if (open.length === 0) {
    if (noting() && foes.size > 0) note(state.hour, country, '', 'plan.crossing', { why: 'no enemy coast left unguarded' });
    return [];
  }
  const sent = new Map<ProvinceId, number>();
  for (const l of preparing) sent.set(l.target, (sent.get(l.target) ?? 0) + 1);
  const clear = new Map<number, boolean>();
  const seaClear = (sea: number) => {
    let ok = clear.get(sea);
    if (ok === undefined) clear.set(sea, (ok = hasNavalSuperiority(state, land, country, sea)));
    return ok;
  };
  const commands: Command[] = [];
  let gather = ai.gatherPerWeek;
  for (const id of Object.keys(state.units).sort()) {
    if (free <= 0 && gather <= 0) break;
    const unit = state.units[id]!;
    if (unit.owner !== country || unit.path.length > 0 || busy.has(id)) continue;
    if (unit.strengthMilli < ai.minStrengthMilli || unit.organisationMilli < READY_ORGANISATION_MILLI) continue;
    if (controllerOf(state, land, unit.province) !== country) continue;
    if (!ports.has(unit.province)) {
      if (gather <= 0 || nearestEnemyGround(state, land, unit, undefined, round)) continue;
      const port = nearestOwnPort(state, land, unit, ports);
      const path = port ? findPath(state, land, country, unit.formation, unit.province, port, true) : null;
      if (path && path.length > 0 && path.length <= land.rules.maxPathLength) {
        commands.push({ type: 'unit.move', country, unit: id, path });
        gather--;
      }
      continue;
    }
    if (free <= 0 || nearestEnemyGround(state, land, unit, undefined, round)) continue;
    const from = land.state[unit.province]!;
    let target = 0;
    for (const km of ai.searchKm) {
      for (const p of open) {
        const going = sent.get(p) ?? 0;
        // A coast a landing went in on lately is left alone for a while, unless one is on its way there now.
        if (going >= 2 || (going === 0 && coolingDown(state, country, land.state[p]!)) || !withinKm(land, from, land.state[p]!, km) || !seaClear(land.seaOf[p]!) || closedStrait(state, land, country, land.seaOf[unit.province] ?? 0, land.seaOf[p]!)) continue;
        target = p;
        break;
      }
      if (target) break;
    }
    if (!target) continue;
    commands.push({ type: 'unit.land', country, unit: id, target, by: 'sea' });
    if (noting()) note(state.hour, country, id, 'plan.landing', { unit: id, target, state: land.state[target] ?? '', enemy: round.held[target] ?? '', from: unit.province });
    // Should it fail, it is not tried again at once: the wait runs from the day it goes in.
    commands.push({ type: 'ai.cooldown', country, target: land.state[target]!, days: rules.seaPrepDays + offensiveOf(strategy).cooldownDays });
    sent.set(target, (sent.get(target) ?? 0) + 1);
    free--;
  }
  return commands;
}

/** Paratroopers the computer drops at once, at most. */
const MAX_DROPS_AT_ONCE = 2;

/**
 * The computer's paratroopers, weekly in wartime: one standing ready in a state of its own with an
 * airfield is dropped on an empty enemy province just behind the enemy's line, the one touching the
 * most enemy-held provinces with enemy formations in them (to cut them off), lowest ID on a tie. It
 * is taken out of its army first, or the army's plan would march it away while it waits to jump.
 */
export function planDropOrders(state: GameState, land: LandData, country: CountryId, given?: AiRound): Command[] {
  const rules = land.rules.landings, ai = rules?.ai;
  if (!rules || !ai || rules.paratroopers.length === 0) return [];
  const round = roundFor(state, land, given);
  const foes = enemiesOf(round, country);
  if (foes.size === 0) return [];
  const preparing = (state.landings ?? []).filter((l) => state.units[l.unit]?.owner === country && l.by === 'air');
  let free = MAX_DROPS_AT_ONCE - preparing.length;
  if (free <= 0) return [];
  const busy = new Set((state.landings ?? []).map((l) => l.unit));
  const chosen = new Set(preparing.map((l) => l.target));
  const held = round.held;
  const foesAt = (p: ProvinceId) => (round.unitsAt.get(p) ?? []).some((id) => foes.has(state.units[id]?.owner ?? ''));
  // Enemy provinces touching ours: the enemy's line. Behind it, the empty enemy provinces next to it.
  const line = new Set<ProvinceId>();
  for (const p of round.provincesOf.get(country) ?? []) for (const n of land.neighbours[p]!) if (foes.has(held[n]!)) line.add(n);
  const behind: { p: ProvinceId; score: number }[] = [];
  const seen = new Set<ProvinceId>();
  for (const p of [...line].sort((a, b) => a - b)) for (const n of land.neighbours[p]!) {
    if (seen.has(n) || line.has(n) || !foes.has(held[n]!) || foesAt(n)) continue;
    seen.add(n);
    let score = 0;
    for (const m of land.neighbours[n]!) if (line.has(m) && foesAt(m)) score++;
    if (score > 0) behind.push({ p: n, score });
  }
  if (behind.length === 0) return [];
  behind.sort((a, b) => b.score - a.score || a.p - b.p);
  const inArmy = ownArmyOf(state, country);
  const commands: Command[] = [];
  for (const u of ownUnits(state, round, country)) {
    if (free <= 0) break;
    if (!rules.paratroopers.includes(u.formation) || busy.has(u.id) || u.path.length > 0) continue;
    if (u.organisationMilli < READY_ORGANISATION_MILLI || u.strengthMilli < ai.minStrengthMilli) continue;
    const target = behind.find((b) => !chosen.has(b.p) && checkLanding(state, land, country, u.id, b.p, 'air') === null);
    if (!target) continue;
    if (inArmy.has(u.id)) commands.push({ type: 'army.release', country, units: [u.id] });
    commands.push({ type: 'unit.land', country, unit: u.id, target: target.p, by: 'air' });
    chosen.add(target.p);
    free--;
  }
  return commands;
}

/**
 * The computer's peace offers, once a month. A war that has run for the rules' stalemate time
 * with neither side holding any of the other's land ends in a peace that changes nothing, unless
 * it is part of a wider war whose other members still hold ground from each other.
 * Only wars between two computer countries end this way: a player decides for themselves.
 * `held` is `warsWithGroundHeld`, worked out once for the whole round.
 */
export function planPeaceOrders(state: GameState, land: LandData, country: CountryId, computer: ReadonlySet<CountryId>, held: ReadonlySet<string>): Command[] {
  const days = land.peace?.stalemate?.days, since = state.diplomacy?.warSince;
  if (!days || !since || state.countries[country]?.overlord !== '') return [];
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const commands: Command[] = [];
  if (!inAnyWar(state, country)) return [];
  for (const key of state.wars) {
    // The first-named country of each war speaks for it, so an offer is made once.
    if (!key.startsWith(`${country}|`)) continue;
    const other = key.slice(country.length + 1);
    if ( !computer.has(other) || state.countries[other]?.overlord !== '') continue;
    if (day - (since[key] ?? day) < days || held.has(key) || coalitionFighting(state, country, other, held)) continue;
    commands.push({ type: 'diplomacy.makePeace', country, target: other });
    if (noting()) note(state.hour, country, other, 'plan.peace', { target: other, days: day - (since[key] ?? day), why: 'stalemate: neither holds ground of the other' });
  }
  return commands;
}

/**
 * Two countries on opposite sides of a wider war whose other members still hold each other's
 * ground: Britain and Italy fought on while Germany held France, though neither took much from
 * the other for years. No stalemate peace between them.
 */
function coalitionFighting(state: GameState, a: CountryId, b: CountryId, held: ReadonlySet<string>): boolean {
  const top = (c: CountryId) => state.countries[c]?.overlord || c;
  for (const c of state.conflicts) {
    const mine = c.attackers.includes(a) && c.defenders.includes(b) ? [c.attackers, c.defenders] : c.defenders.includes(a) && c.attackers.includes(b) ? [c.defenders, c.attackers] : null;
    if (!mine) continue;
    for (const x of mine[0]!) for (const y of mine[1]!) if (held.has(warKey(top(x), top(y)))) return true;
  }
  return false;
}

/** Fewest warships a fleet needs to put to sea in wartime, when the strategy does not say. */
const MIN_FLEET_WARSHIPS = 3;
/** Fronts against the main effort's enemy weigh this many times more when wings pick where to fly. */
const MAIN_FRONT_AIR_WEIGHT = 3;
/** Each formation of ours attacking into a state counts this many times towards sending the air there. */
const ATTACK_AIR_WEIGHT = 4;
/** Wings a country moves to new airfields in one week, at most. */
const MAX_AIR_REBASES = 6;
/** Worn wings of one type that wait for replacements at a time, when the others may fly as they are (wornFlyMilli). */
const WINGS_REFILLING = 2;
/** How far submarines and escort groups look for convoy lanes from their home zone, in sea zones. */
const RAID_REACH = 5;
const ESCORT_REACH = 4;
/** A battle fleet with this many destroyers and light cruisers splits half of them off as escorts. */
const ESCORT_SPLIT_SCREENS = 8;
/** The computer leaves room in its ship queue (10 places) for ships before it orders a refit. */
const MAX_AI_SHIP_QUEUE = 8;

/** How many sea zones away a fleet at sea looks for an enemy fleet to attack. */
const FLEET_SEARCH_ZONES = 4;

/**
 * The computer's handling of fleets.
 * - At peace, fleets at sea go home.
 * - At war, fleets with fighting ships put to sea off their base, sail for the nearest
 *   enemy fleet they outgun within a few zones, and run for port from one that outguns them two to one.
 */
export function planFleetOrders(state: GameState, land: LandData, country: CountryId, strategy?: Strategy): Command[] {
  const rules = land.navy;
  if (!rules) return [];
  const commands: Command[] = [];
  const mine = idsWhere(state.fleets, (f) => f.owner === country).map((id) => state.fleets[id]!);
  if (mine.length === 0) return [];
  const enemies = warEnemies(state, country);
  const goHome = (fleet: FleetState) => {
    if (fleet.dockAt !== fleet.base && state.navalBases[fleet.base] !== undefined && baseHolder(state, land.state, fleet.base) === country) {
      commands.push({ type: 'fleet.rebase', country, fleet: fleet.id, base: fleet.base });
    }
  };
  commands.push(...planAdmirals(state, land, country, mine));
  if (enemies.length === 0) {
    for (const fleet of mine) {
      if (fleet.sea !== 0 && fleet.dockAt === 0) goHome(fleet);
      else if (fleet.sea === 0 && (fleet.mission ?? 'none') !== 'none') commands.push({ type: 'fleet.mission', country, fleet: fleet.id, mission: 'none', area: [] });
    }
    // In peace, one fleet at a time goes to the yards once its ships fall behind the country's research.
    const refit = rules.refit;
    if (refit && !(state.countries[country]?.shipQueue ?? []).some((q) => q.kind === 'refit') && (state.countries[country]?.shipQueue?.length ?? 0) < MAX_AI_SHIP_QUEUE) {
      let pick: FleetState | undefined, most = 0;
      for (const fleet of mine) {
        const gap = fitGap(state, fleet);
        if (gap >= refit.aiGapMilli && gap > most && checkRefit(state, land, fleet) === '') { most = gap; pick = fleet; }
      }
      if (pick) commands.push({ type: 'fleet.refit', country, fleet: pick.id });
    }
    return commands;
  }
  // Fleets in the yards wait for their refit.
  const ready = mine.filter((f) => !f.refitting);
  if (ready.length < mine.length) { mine.length = 0; mine.push(...ready); }
  // Landings on the way: the strongest main fleet in port covers them; with none due it goes back to hunting.
  const beaches = [...landingZones(state, land, country)].sort((a, b) => a - b);
  const covers = new Set<string>();
  if (rules.missions) {
    const covering = mine.filter((f) => f.mission === 'invasion');
    if (beaches.length === 0) for (const f of covering) commands.push({ type: 'fleet.mission', country, fleet: f.id, mission: 'none', area: [] });
    else if (covering.length === 0) {
      let pick: FleetState | undefined, best = 0;
      for (const f of mine) {
        if ((f.mission ?? 'none') !== 'none' || f.sea !== 0 || f.path.length > 0) continue;
        let warships = 0;
        for (const kind in f.ships) if ((rules.classes[kind]?.attack ?? 0) > 0 && rules.classes[kind]?.role !== 'submarine') warships += f.ships[kind]!;
        const attack = fleetAttack(rules, f, state);
        if (warships >= (strategy?.minFleetWarships ?? MIN_FLEET_WARSHIPS) && attack > best) { best = attack; pick = f; }
      }
      const from = pick ? fleetSea(land, pick) : 0;
      const area = beaches.filter((z) => from !== 0 && findSeaPath(land, from, z) !== null).slice(0, rules.missions.maxAreaZones);
      if (pick && area.length > 0) { commands.push({ type: 'fleet.mission', country, fleet: pick.id, mission: 'invasion', area }); covers.add(pick.id); }
    }
  }
  // Fleets lying idle in the same port join up, the weaker into the stronger: a squadron too small
  // to put to sea on its own adds its guns to a fleet that can.
  const merged = mergeIdleFleets(state, land, country, mine.filter((f) => !covers.has(f.id)));
  commands.push(...merged);
  const joining = new Set(merged.map((c) => (c.type === 'fleet.merge' ? c.fleet : '')));
  const missionOrders = planFleetMissions(state, land, country, mine.filter((f) => !joining.has(f.id)), enemies, strategy);
  commands.push(...missionOrders);
  const ordered = new Set(missionOrders.map((c) => ('fleet' in c ? c.fleet : '')));
  for (const id of covers) ordered.add(id);
  const runOdds = strategy?.habits?.fleetRunOddsMilli ?? 2 * MILLI;
  // Attack strength at sea by zone, mine and the enemy's.
  const friendly = new Map<number, number>(), hostile = new Map<number, number>();
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    if (f.sea === 0) continue;
    if (f.owner === country) friendly.set(f.sea, (friendly.get(f.sea) ?? 0) + fleetAttack(rules, f, state));
    else if (enemies.includes(f.owner)) hostile.set(f.sea, (hostile.get(f.sea) ?? 0) + fleetAttack(rules, f, state));
  }
  // Enemy strength at sea within two zones of a zone: what could be on a fleet there within a day or two.
  const nearCache = new Map<number, number>();
  const hostileNear = (zone: number): number => {
    let total = nearCache.get(zone);
    if (total !== undefined) return total;
    const seen = new Set<number>([zone]);
    let ring = [zone];
    total = hostile.get(zone) ?? 0;
    for (let depth = 0; depth < 2; depth++) {
      const next: number[] = [];
      for (const at of ring) for (const n of land.seaNeighbours[at] ?? []) if (!seen.has(n)) { seen.add(n); next.push(n); total += hostile.get(n) ?? 0; }
      ring = next;
    }
    nearCache.set(zone, total);
    return total;
  };
  for (const fleet of mine) {
    // Fleets on a mission are moved by the mission rule (src/sim/missions.ts).
    if ((fleet.mission ?? 'none') !== 'none' || ordered.has(fleet.id) || joining.has(fleet.id)) continue;
    const attack = fleetAttack(rules, fleet, state);
    if (attack === 0 || land.seaOf[fleet.base] === 0) continue;
    // Too small to fight on its own (fewer than three warships by default): it stays in port.
    let warships = 0;
    for (const kind in fleet.ships) if ((rules.classes[kind]?.attack ?? 0) > 0) warships += fleet.ships[kind]!;
    if (warships < (strategy?.minFleetWarships ?? MIN_FLEET_WARSHIPS)) {
      if (fleet.sea !== 0 && fleet.dockAt === 0) goHome(fleet);
      continue;
    }
    if (fleet.sea === 0) {
      // A fleet in being: it stays in port while the enemy holds its home waters in strength, or
      // could be there by tomorrow from the next zones (a fleet that puts out under the enemy's guns is lost).
      const home = land.seaOf[fleet.base]!;
      if (hostileNear(home) * MILLI > ((friendly.get(home) ?? 0) + attack) * runOdds) continue;
      commands.push({ type: 'fleet.sail', country, fleet: fleet.id, path: [] });
      continue;
    }
    const here = hostile.get(fleet.sea) ?? 0;
    if (here * MILLI > (friendly.get(fleet.sea) ?? 0) * runOdds) { goHome(fleet); continue; }
    if (here > 0 || fleet.path.length > 0) continue;
    // Look outwards zone by zone for an enemy this fleet outguns.
    const seen = new Set<number>([fleet.sea]);
    let frontier = [fleet.sea], target = 0;
    for (let depth = 0; depth < FLEET_SEARCH_ZONES && target === 0 && frontier.length > 0; depth++) {
      const next: number[] = [];
      for (const at of frontier) {
        for (const n of land.seaNeighbours[at] ?? []) {
          if (seen.has(n)) continue;
          seen.add(n);
          next.push(n);
          const there = hostile.get(n) ?? 0;
          if (target === 0 && there > 0 && there < attack + (friendly.get(n) ?? 0)) {
            // Not a small enemy with a stronger one a zone away: that is how fleets were drawn under the guns.
            if (hostileNear(n) * MILLI <= (attack + (friendly.get(n) ?? 0)) * runOdds) target = n;
          }
        }
      }
      frontier = next;
    }
    const path = target ? findSeaPath(land, fleet.sea, target) : null;
    if (path && path.length > 0) commands.push({ type: 'fleet.sail', country, fleet: fleet.id, path });
  }
  return commands;
}

/** At war, idle surface fleets in the same port join the strongest of them, one join a day per port. */
function mergeIdleFleets(state: GameState, land: LandData, country: CountryId, mine: FleetState[]): Command[] {
  const rules = land.navy!;
  // Submarines keep their own fleets: they raid apart from the surface ships.
  // Submarines keep their own fleets, and so do escort groups of light ships alone.
  const idle = mine.filter((f) => f.sea === 0 && f.path.length === 0 && f.dockAt === 0 && (f.mission ?? 'none') === 'none' && !(f.ships.submarine ?? 0) && !screensOnly(rules, f) && fleetAttack(rules, f, state) > 0);
  const commands: Command[] = [];
  const done = new Set<string>();
  for (const fleet of idle) {
    if (done.has(fleet.id)) continue;
    const together = idle.filter((f) => !done.has(f.id) && samePlace(f, fleet));
    if (together.length < 2) continue;
    together.sort((a, b) => fleetAttack(rules, b, state) - fleetAttack(rules, a, state) || (a.id < b.id ? -1 : 1));
    const into = together[0]!, weakest = together[together.length - 1]!;
    commands.push({ type: 'fleet.merge', country, fleet: weakest.id, into: into.id });
    for (const f of together) done.add(f.id);
  }
  return commands;
}

/**
 * Admirals: fleets without one get the next on record who is free, strongest fleet first.
 */
function planAdmirals(state: GameState, land: LandData, country: CountryId, mine: FleetState[]): Command[] {
  const rules = land.navy;
  if (!rules?.admirals) return [];
  const free = freeAdmirals(state, land, country);
  if (free.length === 0) return [];
  const leaderless = mine.filter((f) => !f.admiral && fleetSize(f) > 0)
    .map((f) => ({ f, attack: fleetAttack(rules, f, state) }))
    .filter((x) => x.attack > 0)
    .sort((a, b) => b.attack - a.attack || (a.f.id < b.f.id ? -1 : 1));
  const out: Command[] = [];
  for (let i = 0; i < leaderless.length && i < free.length; i++) out.push({ type: 'fleet.admiral', country, fleet: leaderless[i]!.f.id, name: free[i]!.name });
  return out;
}

/** A fleet of destroyers and light cruisers only: an escort group. */
function screensOnly(rules: NavyRules, fleet: FleetState): boolean {
  let any = false;
  for (const kind in fleet.ships) {
    if ((fleet.ships[kind] ?? 0) === 0) continue;
    if (rules.classes[kind]?.role !== 'screen') return false;
    any = true;
  }
  return any;
}

/**
 * Convoys of these countries sailing through each sea zone today: their supply lines by sea and
 * the trade and Lend-Lease they ship. Raiders hunt where it is thickest; escorts guard it.
 */
function convoyTraffic(state: GameState, land: LandData, of: CountryId[]): Map<number, number> {
  const traffic = new Map<number, number>();
  const add = (route: readonly number[] | undefined, convoys: number | undefined) => {
    if (!route || !convoys) return;
    for (const z of route) traffic.set(z, (traffic.get(z) ?? 0) + convoys);
  };
  const who = new Set(of);
  for (const line of supplyTable(state, land, who).values()) if (who.has(line.country) && line.link === 'sea') add(line.route, line.convoys);
  for (const id of [...who].sort()) {
    const c = state.countries[id];
    if (!c) continue;
    for (const deal of c.trades ?? []) if (deal.link === 'sea') add(deal.route, deal.convoys);
    for (const shipment of c.lendLease ?? []) if (shipment.link === 'sea') add(shipment.route, shipment.convoys);
  }
  return traffic;
}

/** The busiest zones among `zones` by `traffic`, up to `most`, in ID order; none when nothing sails there. */
function busiest(zones: number[], traffic: Map<number, number>, most: number): number[] {
  return zones.filter((z) => (traffic.get(z) ?? 0) > 0)
    .sort((a, b) => traffic.get(b)! - traffic.get(a)! || a - b)
    .slice(0, most).sort((a, b) => a - b);
}

/** Zones of the sea, nearest first, out to `depth` from `from`; ties by ID. */
function zonesNear(land: LandData, from: number, depth: number): number[] {
  const seen = new Set<number>([from]);
  const out = [from];
  let frontier = [from];
  for (let d = 0; d < depth; d++) {
    const next: number[] = [];
    for (const at of frontier) for (const n of [...(land.seaNeighbours[at] ?? [])].sort((a, b) => a - b)) {
      if (seen.has(n)) continue;
      seen.add(n);
      next.push(n);
      out.push(n);
    }
    frontier = next;
  }
  return out;
}

/**
 * Missions at war (src/sim/missions.ts):
 * - Submarines sailing with the battle fleet are split off into their own fleet in port.
 * - A fleet of submarines alone raids the busiest enemy convoy lanes within reach, else the zones
 *   near home that lie closest to the enemy's bases.
 * - While enemy submarines are at sea, a battle fleet in port with many light ships splits half of
 *   them off as an escort group (one fleet a week).
 * - An escort group (while enemy submarines are out, or once escorting), or a fleet too small for battle, escorts the busiest of its own convoy lanes
 *   near home (else its home waters), or sweeps them when the enemy has laid mines there.
 * - Raiding and escort areas are redrawn weekly.
 */
function planFleetMissions(state: GameState, land: LandData, country: CountryId, mine: FleetState[], enemies: CountryId[], strategy?: Strategy): Command[] {
  const rules = land.navy;
  const m = rules?.missions;
  if (!rules || !m || enemies.length === 0) return [];
  const out: Command[] = [];
  const minWar = strategy?.minFleetWarships ?? MIN_FLEET_WARSHIPS;
  // How far each zone is from the enemy's naval bases, by sea.
  let enemyDist: Map<number, number> | undefined;
  const distances = () => {
    if (enemyDist) return enemyDist;
    enemyDist = new Map();
    let frontier: number[] = [];
    for (const p of Object.keys(state.navalBases).map(Number).sort((a, b) => a - b)) {
      const holder = baseHolder(state, land.state, p);
      const zone = land.seaOf[p] ?? 0;
      if (!holder || !enemies.includes(holder) || zone === 0 || enemyDist.has(zone)) continue;
      enemyDist.set(zone, 0);
      frontier.push(zone);
    }
    for (let d = 1; frontier.length > 0 && d < 40; d++) {
      const next: number[] = [];
      for (const at of frontier) for (const n of land.seaNeighbours[at] ?? []) if (!enemyDist.has(n)) { enemyDist.set(n, d); next.push(n); }
      frontier = next;
    }
    return enemyDist;
  };
  let owned = mine.length;
  // Where convoys sail, worked out at most once a call and the areas redrawn weekly.
  let mineTraffic: Map<number, number> | undefined, enemyTraffic: Map<number, number> | undefined;
  const ownTraffic = () => (mineTraffic ??= convoyTraffic(state, land, [country]));
  const theirTraffic = () => (enemyTraffic ??= convoyTraffic(state, land, enemies));
  const refresh = Math.floor(state.hour / HOURS_PER_DAY) % 7 === 0;
  let raiders = false;
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    if ((f.ships.submarine ?? 0) > 0 && f.sea !== 0 && enemies.includes(f.owner)) { raiders = true; break; }
  }
  let split = false;
  for (const fleet of mine) {
    const home = land.seaOf[fleet.base] ?? 0;
    if (home === 0 || fleetSize(fleet) === 0) continue;
    let subs = 0, warships = 0, screens = 0, sweepers = 0;
    for (const kind in fleet.ships) {
      const n = fleet.ships[kind]!, c = rules.classes[kind];
      if (c?.role === 'submarine') subs += n;
      else if ((c?.attack ?? 0) > 0) warships += n;
      if (c?.role === 'screen') screens += n;
      if ((rules.mines?.sweepDaily[kind] ?? 0) > 0) sweepers += n;
    }
    const idleInPort = fleet.sea === 0 && fleet.path.length === 0 && fleet.dockAt === 0;
    if (subs >= 2 && warships >= minWar && idleInPort && owned < rules.maxFleetsPerCountry) {
      out.push({ type: 'fleet.split', country, fleet: fleet.id, ships: { submarine: subs } });
      owned++;
      continue;
    }
    const want = (mission: NavalMission, area: number[]) => {
      if (fleet.mission === mission && fleet.area && fleet.area.length === area.length && fleet.area.every((z, i) => z === area[i])) return;
      out.push({ type: 'fleet.mission', country, fleet: fleet.id, mission, area });
    };
    if (subs >= 2 && warships === 0) {
      // Submarines hunt where the enemy's convoys run thickest within reach, else near his bases.
      const reach = zonesNear(land, home, RAID_REACH);
      let area = refresh || !fleet.area?.length ? busiest(reach, theirTraffic(), m.maxAreaZones) : fleet.area;
      if (area.length === 0) {
        const dist = distances();
        const near = zonesNear(land, home, 4).filter((z) => dist.has(z));
        near.sort((a, b) => dist.get(a)! - dist.get(b)! || a - b);
        area = near.slice(0, m.maxAreaZones).sort((a, b) => a - b);
      }
      if (area.length > 0) want('raid', area);
      continue;
    }
    // A battle fleet in port with many light ships sends half of them to guard the convoys
    // while the enemy has submarines at sea, as the Royal Navy formed escort groups.
    if (refresh && idleInPort && screens >= ESCORT_SPLIT_SCREENS && warships > screens && raiders && owned < rules.maxFleetsPerCountry && !split) {
      const ships: Record<string, number> = {};
      for (const kind of Object.keys(fleet.ships).sort()) if (rules.classes[kind]?.role === 'screen' && fleet.ships[kind]! >= 2) ships[kind] = Math.floor(fleet.ships[kind]! / 2);
      if (Object.keys(ships).length > 0 && (busiest(zonesNear(land, home, ESCORT_REACH), ownTraffic(), 1).length > 0)) {
        out.push({ type: 'fleet.split', country, fleet: fleet.id, ships });
        owned++;
        split = true;
        continue;
      }
    }
    if (screens > 0 && ((screensOnly(rules, fleet) && (raiders || fleet.mission === 'escort')) || (warships > 0 && warships < minWar))) {
      // Escorts guard the busiest of their own convoy lanes near home, else home waters.
      let area = refresh || !fleet.area?.length ? busiest(zonesNear(land, home, ESCORT_REACH), ownTraffic(), Math.min(4, m.maxAreaZones)) : fleet.area;
      if (area.length === 0) area = zonesNear(land, home, 1).slice(0, Math.min(4, m.maxAreaZones)).sort((a, b) => a - b);
      const mined = sweepers > 0 && rules.mines ? area.some((z) => enemyMines(state, z, country) >= 100) : false;
      want(mined ? 'sweep' : 'escort', area);
    }
  }
  return out;
}

/**
 * The computer's handling of air wings.
 * - At peace, every wing rests.
 * - At war, each wing flies over the busiest state within its range where its country's formations
 *   and the enemy's are in contact: fighters for air superiority, the rest in support of the army.
 * - Bombers with no battle in reach bomb the richest enemy industry they can reach that is not yet wrecked.
 */
export function planAirOrders(state: GameState, land: LandData, country: CountryId, habits?: Habits): Command[] {
  const rules = land.air;
  if (!rules) return [];
  const mineIds: string[] = [];
  for (const id in state.wings) if (state.wings[id]!.owner === country) mineIds.push(id);
  const mine = mineIds.sort().map((id) => state.wings[id]!);
  const commands: Command[] = [];
  // Aircraft piling up in store make a new wing: at the first airfield with room, one wing a day.
  const stock = state.countries[country]?.stockpile;
  if (stock && mine.length < rules.maxWingsPerCountry) {
    forming: for (const plane of Object.keys(rules.planes).sort()) {
      if ((stock[plane] ?? 0) < rules.wingSize) continue;
      for (const base of sortedIds(state.airfields)) {
        if (checkWingForm(state, land, country, plane, base) === '') { commands.push({ type: 'wing.form', country, plane, base }); break forming; }
      }
    }
  }
  if (mine.length === 0) return commands;
  const enemies = warEnemies(state, country);
  if (enemies.length === 0) {
    for (const wing of mine) if (wing.mission !== 'rest') commands.push({ type: 'wing.mission', country, wing: wing.id, mission: 'rest', target: '' });
    return commands;
  }
  const own = land.stateIds.map(() => 0), hostile = land.stateIds.map(() => 0);
  for (const id of Object.keys(state.units)) {
    const unit = state.units[id]!;
    const at = land.stateIndex[land.state[unit.province]!]!;
    if (unit.owner === country) own[at]!++;
    else if (enemies.includes(unit.owner)) hostile[at]!++;
  }
  // Our formations on their way into enemy ground, by the state they attack: the air goes where the
  // army attacks (before, it went over the state with the most formations, often a quiet one).
  const pushing = land.stateIds.map(() => 0);
  for (const id of state.marching) {
    const unit = state.units[id];
    if (!unit || unit.owner !== country || unit.path.length === 0) continue;
    const to = unit.path[unit.path.length - 1]!;
    const holder = state.control[to] ?? state.states[land.state[to] ?? '']?.owner ?? '';
    if (enemies.includes(holder)) pushing[land.stateIndex[land.state[to]!]!]!++;
  }
  // States where the two armies touch, busiest first.
  const fronts: { id: string; score: number; main?: true }[] = [];
  land.stateIds.forEach((id, i) => {
    if (own[i] === 0 && hostile[i] === 0) return;
    const near = land.stateNeighbours[i]!;
    const contact = (own[i]! > 0 && (hostile[i]! > 0 || near.some((n) => hostile[n]! > 0))) || (hostile[i]! > 0 && near.some((n) => own[n]! > 0));
    if (contact) fronts.push({ id, score: own[i]! + hostile[i]! + pushing[i]! * ATTACK_AIR_WEIGHT });
  });
  // The front of the land war's main effort counts three times: the air goes where the plan attacks.
  const mainEnemy = (state.strategy?.[country]?.main ?? '').split(/[@#]/)[0] ?? '';
  if (mainEnemy !== '') {
    const onMain = new Set<number>();
    for (const id of Object.keys(state.units)) {
      const unit = state.units[id]!;
      if (unit.owner === mainEnemy) onMain.add(land.stateIndex[land.state[unit.province]!]!);
    }
    for (const f of fronts) {
      const i = land.stateIndex[f.id]!;
      if (onMain.has(i) || land.stateNeighbours[i]!.some((n) => onMain.has(n))) { f.score *= MAIN_FRONT_AIR_WEIGHT; f.main = true; }
    }
  }
  fronts.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  // Once a week ground-war wings that cannot reach the busiest front move to the nearest airfield
  // of ours with room that can (a wing formed at the first airfield in the list stayed there all war).
  const rebaseDay = Math.floor(state.hour / HOURS_PER_DAY) % 7 === 0;
  let fields: { id: string; room: number }[] | undefined;
  const ownFields = () => {
    if (fields) return fields;
    fields = [];
    for (const id of Object.keys(state.airfields).sort()) {
      // Conquered ground the country now owns has airfields too, unsettled or not; only an enemy standing on it shuts them.
      if (state.states[id]?.owner !== country || enemyHeld(state, id)) continue;
      fields.push({ id, room: airfieldCapacity(state, rules, id) - airfieldLoad(state, id) });
    }
    return fields;
  };
  let rebased = 0;
  // Enemy industry worth bombing, richest first: for bombers with no battle in reach.
  let works: { id: string; score: number }[] | undefined;
  const industry = () => {
    if (works) return works;
    works = [];
    for (const id of land.stateIds) {
      const region = state.states[id];
      if (!region || !enemies.includes(state.occupation[id]?.occupier ?? region.owner)) continue;
      const score = region.workshops + region.arsenals;
      if (score > 0) works.push({ id, score });
    }
    works.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    return works;
  };
  // Ships worth striking, biggest first: enemy fleets in port (by the base's state) and at sea (by a coastal state off them).
  let ships: { portStrike: { id: string; score: number }[]; navalStrike: { id: string; score: number }[] } | undefined;
  const targets = () => {
    if (ships) return ships;
    ships = { portStrike: [], navalStrike: [] };
    const port = new Map<string, number>(), sea = new Map<number, number>();
    for (const id in state.fleets) {
      const f = state.fleets[id]!;
      if (!enemies.includes(f.owner)) continue;
      const size = (f.ships.battleship ?? 0) * 4 + (f.ships.battlecruiser ?? 0) * 3 + (f.ships.carrier ?? 0) * 4 + (f.ships.heavy_cruiser ?? 0) * 2 + (f.ships.light_cruiser ?? 0) + (f.ships.destroyer ?? 0);
      if (size === 0) continue;
      if (f.sea === 0) port.set(land.state[f.base]!, (port.get(land.state[f.base]!) ?? 0) + size);
      else sea.set(f.sea, (sea.get(f.sea) ?? 0) + size);
    }
    for (const [id, score] of port) ships.portStrike.push({ id, score });
    if (sea.size > 0) for (const id of Object.keys(land.stateSeas).sort()) {
      let score = 0;
      for (const z of land.stateSeas[id]!) score += sea.get(z) ?? 0;
      if (score > 0) ships.navalStrike.push({ id, score });
    }
    for (const list of [ships.portStrike, ships.navalStrike]) list.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    return ships;
  };
  // Our own industry under enemy bombing, richest first: where interceptors go when no front needs them.
  let raided: { id: string; score: number }[] | undefined;
  const underRaid = () => {
    if (raided) return raided;
    const hit = new Set<string>();
    for (const id in state.wings) {
      const w = state.wings[id]!;
      if (enemies.includes(w.owner) && (w.mission === 'bombing' || w.mission === 'portStrike') && (state.states[w.target]?.owner === country)) hit.add(w.target);
    }
    raided = [...hit].map((id) => ({ id, score: state.states[id]!.workshops + state.states[id]!.arsenals + 1 })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    return raided;
  };
  // Cut-off formations that transports could feed, worst first, with the supply still to find (in thousandths of a formation).
  let lift: { id: string; need: number }[] | undefined;
  const cutOff = () => {
    if (lift) return lift;
    lift = [];
    const base = new Map<string, number>();
    for (const line of supplyTable(state, land, new Set([country])).values()) {
      if (line.country !== country || !(line.pocket || line.beachhead || line.link === 'none')) continue;
      const need = line.demandMilli - Math.floor((line.capacityMilli * line.linkMilli) / MILLI);
      if (need > 0) base.set(line.state, (base.get(line.state) ?? 0) + need);
    }
    for (const [id, need] of base) lift.push({ id, need });
    lift.sort((a, b) => b.need - a.need || (a.id < b.id ? -1 : 1));
    return lift;
  };
  const every = habits?.homeDefenceEvery ?? 0;
  let fighters = 0;
  /** Worn wings waiting on the ground for replacements, by type. */
  const refilling = new Map<string, number>();
  // Fighters kept at home whatever the fronts need (homeFightersMilli): Britain held most of Fighter
  // Command back from France in 1940. They wait on interception over the richest home industry.
  const homeShare = habits?.homeFightersMilli ?? 0;
  let keepHome = 0;
  let homeWorks: { id: string; score: number }[] | undefined;
  if (homeShare > 0) {
    let n = 0;
    for (const w of mine) if (rules.planes[w.type]?.missions.includes('interception')) n++;
    keepHome = Math.floor((n * homeShare) / MILLI);
  }
  for (const wing of mine) {
    const rule = rules.planes[wing.type];
    // Ground-war missions for the front; ship killers and transports have their own work.
    const mission = rule?.missions.find((m) => m === 'superiority' || m === 'support');
    const shipKiller = (rule?.naval ?? 0) >= 10;
    // A worn-down wing rests and takes in replacements; it flies again when it is back up to
    // strength, or above the lower mark when there is nothing in store to wait for.
    const restBelow = habits?.restWingBelowMilli ?? 0, flyAbove = habits?.flyWingAboveMilli ?? restBelow;
    const strength = wing.size > 0 ? Math.floor((wing.planes * MILLI) / wing.size) : MILLI;
    const worn = strength < restBelow || (wing.mission === 'rest' && strength < flyAbove && (stock?.[wing.type] ?? 0) > 0);
    // Replacements reach only a few wings at a time, so only the first worn ones of a type wait for
    // them. The rest would sit on the ground for good, and fly for the main effort as they are,
    // down to wornFlyMilli. (Before, three-quarters of the German aircraft stood parked at 39% of
    // strength all through the summer of 1941.)
    let spent = false;
    if (worn && habits?.wornFlyMilli !== undefined && strength >= habits.wornFlyMilli) {
      const waiting = refilling.get(wing.type) ?? 0;
      if (waiting < WINGS_REFILLING) refilling.set(wing.type, waiting + 1);
      else spent = true;
    }
    // A wing still deploying or ferrying to a new base cannot take a mission yet.
    const landed = !!rule && wing.planes > 0 && deployDaysLeft(state, wing) === 0;
    const ready = landed && !worn;
    const reach = (id: string) => withinKm(land, wing.base, id, rule!.rangeKm);
    const can = (m: Mission) => ready && rule!.missions.includes(m);
    if (keepHome > 0 && can('interception')) {
      homeWorks ??= land.stateIds.filter((id) => state.states[id]?.owner === country && !state.occupation[id]).map((id) => ({ id, score: state.states[id]!.workshops + state.states[id]!.arsenals })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
      const home = homeWorks.find((f) => reach(f.id));
      if (home) {
        keepHome--;
        if (wing.mission !== 'interception' || wing.target !== home.id) commands.push({ type: 'wing.mission', country, wing: wing.id, mission: 'interception', target: home.id });
        continue;
      }
    }
    // Home defence: one fighter wing in a few looks to its own country's raided industry and ports first.
    const guard = can('interception') && every > 0 && fighters++ % every === every - 1 ? underRaid().find((f) => reach(f.id)) : undefined;
    const front = !guard && !shipKiller && (ready || (spent && landed)) && mission ? fronts.find((f) => (ready || f.main) && reach(f.id)) : undefined;
    // Transports feed cut-off formations: stay on a target while it still needs the lift, and count what wings already on it carry.
    let airTarget: string | undefined;
    if (can('airSupply')) {
      const carry = (w: WingState) => w.planes * (rules.planes[w.type]?.airLiftMilli ?? 0);
      for (const t of cutOff()) {
        if (!reach(t.id)) continue;
        let left = t.need;
        for (const other of mine) if (other !== wing && other.mission === 'airSupply' && other.target === t.id) left -= carry(other);
        if (left > 0) { airTarget = t.id; break; }
      }
    }
    // With no battle in reach: defend industry under raids, strike ships in port, bomb industry, then strike ships at sea.
    const intercept = guard ?? (!front && can('interception') ? underRaid().find((f) => reach(f.id)) : undefined);
    const port = !front && !airTarget && can('portStrike') ? targets().portStrike.find((f) => reach(f.id)) : undefined;
    const raid = !front && !port && rules.bombing && can('bombing') ? industry().find((f) => (state.states[f.id]!.bombedMilli ?? 0) < rules.bombing!.maxDamageMilli && reach(f.id)) : undefined;
    const naval = !front && !airTarget && !port && !raid && can('navalStrike') ? targets().navalStrike.find((f) => reach(f.id)) : undefined;
    // A ground-war wing out of reach of the busiest front moves closer instead of flying elsewhere.
    const top = spent ? fronts.find((f) => f.main) : fronts[0];
    if (rebaseDay && (ready || (spent && landed)) && mission && !shipKiller && !guard && !airTarget && top && !reach(top.id) && rebased < MAX_AIR_REBASES) {
      let pick: { id: string; room: number } | undefined, best = 0;
      for (const f of ownFields()) {
        if (f.room < wing.size || f.id === wing.base || !withinKm(land, f.id, top.id, rule!.rangeKm)) continue;
        const km = kmBetween(land, f.id, top.id);
        if (!pick || km < best) { pick = f; best = km; }
      }
      if (pick) {
        pick.room -= wing.size;
        rebased++;
        commands.push({ type: 'wing.rebase', country, wing: wing.id, base: pick.id });
        if (noting()) note(state.hour, country, wing.id, 'air.rebase', { from: wing.base, to: pick.id, front: top.id });
        continue;
      }
    }
    const order = (m: Mission, target: string) => { if (wing.mission !== m || wing.target !== target) commands.push({ type: 'wing.mission', country, wing: wing.id, mission: m, target }); };
    // Ship killers with no ships in reach help the army instead, if it is fighting within reach.
    const help = shipKiller && !port && !naval && ready && rule!.missions.includes('support') ? fronts.find((f) => reach(f.id)) : undefined;
    if (airTarget) {
      order('airSupply', airTarget);
    } else if (front && mission) {
      order(mission, front.id);
    } else if (intercept) {
      order('interception', intercept.id);
    } else if (port) {
      order('portStrike', port.id);
    } else if (raid) {
      order('bombing', raid.id);
    } else if (naval) {
      order('navalStrike', naval.id);
    } else if (help) {
      order('support', help.id);
    } else if (wing.mission !== 'rest') {
      commands.push({ type: 'wing.mission', country, wing: wing.id, mission: 'rest', target: '' });
    }
  }
  return commands;
}

/**
 * The computer's intelligence service. In war it watches the first enemy in ID order and, with a
 * bureau, works to break that enemy's codes. At peace it keeps what it has. It never changes the
 * budget it started with.
 */
export function planIntelOrders(state: GameState, country: CountryId): Command[] {
  const me = state.countries[country];
  if (!me) return [];
  // The first enemy in ID order.
  const enemy = warEnemies(state, country)[0];
  if (!enemy) return [];
  const orders: Command[] = [];
  if (me.intelFocus !== enemy) orders.push({ type: 'intel.focus', country, target: enemy });
  if (me.intelBureau > 0 && me.decryptTarget === '' && (me.codesBroken[enemy] ?? 0) === 0) orders.push({ type: 'intel.decrypt', country, target: enemy });
  return orders;
}

/**
 * Countries that threaten this one: its enemies at war, those holding a war goal on it or
 * justifying one, and the rival in its strategic plan. Sorted by ID.
 */
export function threatsTo(state: GameState, country: CountryId): CountryId[] {
  const out = new Set<CountryId>();
  for (const id in state.countries) {
    if (id === country) continue;
    const p = state.politics[id];
    if (atWar(state, country, id) || p?.warGoals.some((g) => g.target === country) || p?.justifying.some((j) => j.target === country)) out.add(id);
  }
  const rival = state.strategy?.[country]?.rival ?? '';
  if (rival !== '' && state.countries[rival]) out.add(rival);
  return [...out].sort();
}

/**
 * The computer's counter-intelligence, once a month: raised a level towards the strongest
 * bureau among the countries that threaten it, while it has Mandate to spare. It never cuts its
 * own bureau to pay for it; a country that runs out of Mandate loses levels by the rules.
 */
export function planCounterIntelOrders(state: GameState, land: LandData, country: CountryId, habits?: Habits): Command[] {
  const me = state.countries[country];
  const rules = land.intel;
  if (!me || !rules || !habits) return [];
  let strongest = 0;
  for (const id of threatsTo(state, country)) strongest = Math.max(strongest, state.countries[id]?.intelBureau ?? 0);
  const wanted = Math.min(rules.maxLevel, strongest);
  if (me.intelCounter >= wanted) return [];
  // A month of the higher bill must leave the reserve untouched.
  const bill = 30 * intelCostMilli(rules, me.intelBureau, me.intelCounter + 1);
  if (me.mandateMilli < habits.counterIntelMinMandateMilli + bill) return [];
  return [{ type: 'intel.budget', country, bureau: me.intelBureau, counter: me.intelCounter + 1 }];
}

/**
 * Research for a country the computer plays: fill every free slot with the earliest technology
 * it can start, branches in the order the rules give, keeping to the doctrine paths set for the
 * country (the first path in the rules when none is set).
 */
export function planResearchOrders(state: GameState, rules: ResearchRules, country: CountryId, totals?: Record<CountryId, number>, habits?: Habits): Command[] {
  const research = state.countries[country]?.research;
  if (!research) return [];
  const free = researchSlots(state, rules, country, totals).total - research.active.length;
  if (free <= 0) return [];
  const wanted = rules.ai.paths[country] ?? {};
  const firstPath = (group: string) => rules.techs.find((t) => t.path?.group === group)?.path?.name ?? '';
  const commands: Command[] = [];
  // Technologies the rules ask this country to put first, in their order, then the rest.
  const first = rules.ai.priority?.[country] ?? [];
  const rank = (id: string) => (first.includes(id) ? first.indexOf(id) : first.length);
  let options = availableTechs(state, rules, country);
  if (habits) {
    // The posture decides which branches come first (building up in peace, weapons and doctrine
    // in war), worth `researchStepMilli` of a year a step; a little luck moves a technology up
    // or down the queue, so no two games research in quite the same order.
    const order = habits.researchBranches[postureOf(state, country)] ?? [];
    const step = (branch: string) => (order.includes(branch) ? order.indexOf(branch) : order.length);
    const key = new Map(options.map((t) => [t.id, t.year * MILLI + step(t.branch) * habits.researchStepMilli + aiLuck(state, country, `tech:${t.id}`, habits.researchLuckMilli)]));
    options = [...options].sort((a, b) => key.get(a.id)! - key.get(b.id)! || (a.id < b.id ? -1 : 1));
  }
  if (first.length > 0) options.sort((a, b) => rank(a.id) - rank(b.id));
  // A waiting research bonus from an Agenda goal is used first, on the earliest technology of its branch.
  if (research.boosts?.length) {
    const boosted = new Set(research.boosts.map((b) => b.branch));
    const picked = new Set<string>();
    const lead: TechRule[] = [];
    for (const tech of options) if (boosted.has(tech.branch) && !picked.has(tech.branch) && !tech.path) { lead.push(tech); picked.add(tech.branch); }
    if (lead.length > 0) options = [...lead, ...options.filter((t) => !lead.includes(t))];
  }
  for (const tech of options) {
    if (commands.length >= free) break;
    if (tech.path) {
      const group = tech.path.group;
      // Always the same path per group, so two picks in one round can never clash.
      if (tech.path.name !== (chosenPath(state, rules, country, group) || wanted[group] || firstPath(group))) continue;
    }
    commands.push({ type: 'research.start', country, tech: tech.id });
  }
  return commands;
}

/**
 * The states along a border in the order the line runs, with each one's place on it (hops from one
 * end) and the number of its provinces that face the enemy. The order is found by walking the line
 * itself. (Before, states were sorted west to east or north to south, whichever way the border was
 * longer: one bulge turned the order round, and every army was given strips from all over the front.)
 */
export function alongBorder(land: LandData, contacts: readonly { own: ProvinceId; foe: ProvinceId }[]): { state: string; place: number; length: number }[] {
  const foesOf = new Map<ProvinceId, ProvinceId[]>(), ownsOf = new Map<ProvinceId, ProvinceId[]>();
  for (const c of contacts) {
    const f = foesOf.get(c.own), o = ownsOf.get(c.foe);
    if (f) f.push(c.foe); else foesOf.set(c.own, [c.foe]);
    if (o) o.push(c.own); else ownsOf.set(c.foe, [c.own]);
  }
  const front = [...foesOf.keys()].sort((a, b) => a - b);
  // Hops along the line from one of its provinces: to a neighbour on the line, or one facing the same enemy province.
  const walk = (from: ProvinceId) => {
    const dist = new Map<ProvinceId, number>([[from, 0]]);
    const queue = [from];
    let last = from;
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!, d = dist.get(at)! + 1;
      const next = [...land.neighbours[at]!.filter((n) => foesOf.has(n)), ...foesOf.get(at)!.flatMap((f) => ownsOf.get(f)!)];
      for (const n of next) if (!dist.has(n)) { dist.set(n, d); queue.push(n); }
      if (dist.get(at)! > dist.get(last)! || (dist.get(at) === dist.get(last) && at < last)) last = at;
    }
    return { dist, last };
  };
  const seen = new Set<ProvinceId>();
  const pieces: Map<ProvinceId, number>[] = [];
  for (const p of front) {
    if (seen.has(p)) continue;
    const piece = walk(walk(p).last).dist;
    for (const q of piece.keys()) seen.add(q);
    pieces.push(piece);
  }
  pieces.sort((a, b) => b.size - a.size);
  const sums = new Map<string, { sum: number; length: number }>();
  const at = (id: string) => land.stateIndex[id]!;
  pieces.forEach((piece, k) => {
    // A stretch apart from the longest one (a pocket, a corner across a lake) takes the place of the state nearest to it there.
    const line = k === 0 ? [] : [...sums.keys()].sort();
    for (const [p, d] of piece) {
      const id = land.state[p]!;
      let place = d * MILLI;
      if (k > 0) {
        const far = (o: string) => Math.abs(land.stateLon[at(o)]! - land.stateLon[at(id)]!) + Math.abs(land.stateLat[at(o)]! - land.stateLat[at(id)]!);
        let near = line[0]!;
        for (const o of line) if (far(o) < far(near)) near = o;
        const n = sums.get(near)!;
        place = Math.floor(n.sum / n.length);
      }
      const sum = sums.get(id);
      if (sum) { sum.sum += place; sum.length++; }
      else sums.set(id, { sum: place, length: 1 });
    }
  });
  return [...sums].map(([state, v]) => ({ state, place: Math.floor(v.sum / v.length), length: v.length })).sort((a, b) => a.place - b.place || (a.state < b.state ? -1 : 1));
}

/** The place along a border nearest to a state: its own when it lies on it, else that of the border state nearest by position. */
function placeNear(land: LandData, border: readonly { state: string; place: number }[], id: string): number {
  const i = land.stateIndex[id];
  let best = 0, least = Number.MAX_SAFE_INTEGER;
  if (i === undefined) return 0;
  for (const b of border) {
    if (b.state === id) return b.place;
    const j = land.stateIndex[b.state]!;
    const d = Math.abs(land.stateLon[j]! - land.stateLon[i]!) + Math.abs(land.stateLat[j]! - land.stateLat[i]!);
    if (d < least) { least = d; best = b.place; }
  }
  return best;
}

/** The state in the middle of an army: that of its formation in the middle of the list by longitude, or of its sector while it is empty ('' without one). */
function midState(state: GameState, land: LandData, army: ArmyState): string {
  const at = army.units.filter((u) => state.units[u]).map((u) => land.state[state.units[u]!.province]!);
  if (at.length === 0) return army.sector[army.sector.length >> 1] ?? '';
  const lon = (id: string) => land.stateLon[land.stateIndex[id]!] ?? 0;
  at.sort((a, b) => lon(a) - lon(b) || (a < b ? -1 : 1));
  return at[at.length >> 1]!;
}

/** Where an army stands along a border: the average of its formations' places. */
function standingPlace(state: GameState, land: LandData, border: readonly { state: string; place: number }[], army: ArmyState): number {
  const units = army.units.filter((u) => state.units[u]);
  if (units.length === 0) return 0;
  const known = new Map<string, number>();
  let sum = 0;
  for (const u of units) {
    const id = land.state[state.units[u]!.province]!;
    let place = known.get(id);
    if (place === undefined) known.set(id, (place = placeNear(land, border, id)));
    sum += place;
  }
  return Math.floor(sum / units.length);
}

/**
 * Shares a border out between armies in the order they stand along it, each about the same length in provinces.
 * Every army gets at least one state while there are enough.
 */
export function cutBorder(border: readonly { state: string; length: number }[], armies: number): string[][] {
  const total = border.reduce((n, b) => n + b.length, 0);
  const out: string[][] = [];
  let at = 0, run = 0;
  for (let k = 1; k <= armies; k++) {
    const mine: string[] = [], last = border.length - (armies - k);
    while (at < last && (mine.length === 0 || k === armies || (2 * run + border[at]!.length) * armies <= 2 * k * total)) { run += border[at]!.length; mine.push(border[at++]!.state); }
    out.push(mine);
  }
  return out;
}

/**
 * The sectors of armies that already have theirs, brought up to date as the line moves: each keeps the
 * border states it holds, and a new state, or one two of them claim, goes to the army next to it. Null
 * when the border has to be shared out afresh: an army without a stretch, stretches run into each
 * other, or one with less than `leastMilli` or more than `mostMilli` of an even share.
 */
export function keepSectors(border: readonly { state: string; length: number }[], sectors: readonly (readonly string[])[], leastMilli: number, mostMilli: number): string[][] | null {
  const n = sectors.length;
  const claims = sectors.map((s) => new Set(s));
  const owner = border.map((b) => { const who: number[] = []; claims.forEach((c, i) => { if (c.has(b.state)) who.push(i); }); return who; });
  const length = sectors.map(() => 0);
  const given = border.map(() => -1);
  owner.forEach((who, k) => { if (who.length === 1) { given[k] = who[0]!; length[who[0]!]! += border[k]!.length; } });
  const give = (k: number, i: number) => { given[k] = i; length[i]! += border[k]!.length; };
  // Two claims, or none: the army holding the nearest state along the line that may have it (the one before on a tie).
  const nearest = (k: number, who: readonly number[] | null) => {
    for (let d = 1; d < border.length; d++) for (const j of [k - d, k + d]) {
      const i = given[j];
      if (i !== undefined && i >= 0 && owner[j]!.length === 1 && (who === null || who.includes(i))) return i;
    }
    return who === null ? -1 : who[0]!;
  };
  for (const disputed of [true, false]) for (let k = 0; k < border.length; k++) {
    if (given[k]! >= 0 || (owner[k]!.length > 1) !== disputed) continue;
    const i = nearest(k, disputed ? owner[k]! : null);
    if (i < 0) return null;
    give(k, i);
  }
  // Stretches that have run into each other are no stretches any more.
  for (let i = 0; i < n; i++) {
    let first = -1, last = -1, count = 0;
    given.forEach((g, k) => { if (g === i) { if (first < 0) first = k; last = k; count++; } });
    if (last - first + 1 > 2 * count + 1) return null;
  }
  const total = border.reduce((m, b) => m + b.length, 0);
  // (An even share of a short border may be less than a state: then one state is enough.)
  for (const l of length) if (l === 0 || (n > 1 && total > 2 * n && (l * n * MILLI < total * leastMilli || l * n * MILLI > total * mostMilli))) return null;
  return sectors.map((_, i) => border.filter((_b, k) => given[k] === i).map((b) => b.state));
}

/**
 * Stretches that no longer do (one scattered over the border, one with hardly any of it left) are mended by
 * moving as little as possible: the armies keep their order along the border (`places`: where one with nothing
 * left on it stands), and of all ways to cut it between them in that order into stretches of a fair length,
 * the one is taken that leaves most ground with the army already there; of equals, the more even one.
 * Null when there is no such way. (Before, one army's trouble had the whole border cut afresh: in the small
 * war that was where 19 of every 20 jumps of a front came from.)
 */
export function mendSectors(border: readonly { state: string; length: number }[], sectors: readonly (readonly string[])[], places: readonly number[], leastMilli: number, mostMilli: number): string[][] | null {
  const n = sectors.length, m = border.length;
  if (n === 0 || m < n) return null;
  const claims = sectors.map((s) => new Set(s));
  // An army's place in the line: the middle of its longest run along the border.
  const middle = claims.map((c, i) => {
    let best = 0, at = places[i]! * 2;
    for (let k = 0; k < m; k++) {
      if (!c.has(border[k]!.state)) continue;
      const from = k;
      let length = 0;
      while (k < m && c.has(border[k]!.state)) length += border[k++]!.length;
      if (length > best) { best = length; at = from + k - 1; }
    }
    return at;
  });
  const order = sectors.map((_, i) => i).sort((a, b) => middle[a]! - middle[b]! || a - b);
  const upTo = [0];
  for (const b of border) upTo.push(upTo[upTo.length - 1]! + b.length);
  const total = upTo[m]!;
  const cut = (least: number, most: number): string[][] | null => {
    // For the first armies of the order on the first k states: the ground kept, the unevenness, and where the last begins.
    let row: ({ kept: number; uneven: number } | undefined)[] = [{ kept: 0, uneven: 0 }];
    const begins: number[][] = [];
    for (const i of order) {
      const keeps = [0];
      for (const b of border) keeps.push(keeps[keeps.length - 1]! + (claims[i]!.has(b.state) ? b.length : 0));
      const next: typeof row = [], begin: number[] = [];
      for (let k = 1; k <= m; k++) for (let j = 0; j < k; j++) {
        const before = row[j], length = upTo[k]! - upTo[j]!;
        if (!before || (n > 1 && total > 2 * n && (length * n * MILLI < total * least || length * n * MILLI > total * most))) continue;
        const kept = before.kept + keeps[k]! - keeps[j]!, uneven = before.uneven + Math.abs(length * n - total), known = next[k];
        if (known && (known.kept > kept || (known.kept === kept && known.uneven <= uneven))) continue;
        next[k] = { kept, uneven };
        begin[k] = j;
      }
      row = next;
      begins.push(begin);
    }
    if (!row[m]) return null;
    const out: string[][] = sectors.map(() => []);
    for (let a = n - 1, k = m; a >= 0; a--) {
      const j = begins[a]![k]!;
      out[order[a]!] = border.slice(j, k).map((b) => b.state);
      k = j;
    }
    return out;
  };
  // Mended well inside the limits when it can be, so that the next province won does not call for it again.
  return cut(Math.floor((leastMilli + MILLI) / 2), Math.floor((mostMilli + MILLI) / 2)) ?? cut(leastMilli, mostMilli);
}

/**
 * The stretches of more armies than the border has states: each stands on one state, and some states have
 * several armies, the more the longer their part of the border. An army keeps the state it has; one moves
 * only where a state would stand empty, or where two more stand than the state's fair part, and then the army
 * nearest to where it is needed goes. (Before, such a border was cut afresh every day: in June 1941 Germany's
 * eight armies on five states of the Soviet border changed places daily, and that was over four-fifths of all its jumps.)
 */
export function shareSectors(border: readonly { state: string; length: number }[], sectors: readonly (readonly string[])[], places: readonly number[], ids: readonly string[]): string[][] {
  const m = border.length;
  // Each state's fair part of the armies: one, and the rest one at a time where the most border is left to each.
  const fair = border.map(() => 1);
  for (let left = sectors.length - m; left > 0; left--) {
    let at = 0;
    for (let k = 1; k < m; k++) if (border[k]!.length * fair[at]! > border[at]!.length * fair[k]!) at = k;
    fair[at]!++;
  }
  // Where each army is: the longest state of its stretch still on the border, else where it stands.
  const on = sectors.map((s, i) => {
    let at = -1;
    for (let k = 0; k < m; k++) if (s.includes(border[k]!.state) && (at < 0 || border[k]!.length > border[at]!.length)) at = k;
    return at >= 0 ? at : Math.max(0, Math.min(m - 1, places[i]!));
  });
  const count = border.map((_, k) => on.filter((x) => x === k).length);
  for (let moves = 0; moves < sectors.length * 2; moves++) {
    // Where an army is missed most, and which of the armies on too full a state is nearest to it.
    let to = 0;
    for (let k = 1; k < m; k++) if (count[k]! - fair[k]! < count[to]! - fair[to]!) to = k;
    const full = Math.max(...count.map((c, k) => c - fair[k]!));
    if (count[to]! > 0 && full < 2) break;
    let from = -1;
    for (let i = 0; i < on.length; i++) {
      if (count[on[i]!]! - fair[on[i]!]! < (count[to] === 0 ? 1 : 2)) continue;
      const by = from < 0 ? -1 : Math.abs(on[i]! - to) - Math.abs(on[from]! - to);
      if (by < 0 || (by === 0 && ids[i]! < ids[from]!)) from = i;
    }
    if (from < 0) break;
    count[on[from]!]!--;
    on[from] = to;
    count[to]!++;
  }
  return on.map((k) => [border[k]!.state]);
}

/**
 * Formations change army rather than place: those of a theatre's armies are dealt out again, each army
 * keeping its number, to the armies whose stretch of the border they stand on or nearest to. Done only
 * for formations that save a walk of `EXCHANGE_KM` or more between them. Fast formations stay with the
 * army they were gathered in. (Before, an army given another stretch marched its 24 divisions there,
 * past the 24 that were marching the other way.)
 */
function exchangeFormations(state: GameState, land: LandData, country: CountryId, armies: readonly ArmyState[], sectors: ReadonlyMap<string, readonly string[]>, moved: ReadonlySet<UnitId>): Command[] {
  const list = armies.filter((a) => (sectors.get(a.id)?.length ?? 0) > 0);
  if (list.length < 2) return [];
  const known = new Map<string, number>();
  /** How far a state is from an army's stretch: 0 on it. */
  const away = (at: string, army: ArmyState) => {
    const key = `${at}>${army.id}`;
    let km = known.get(key);
    if (km === undefined) {
      km = Number.MAX_SAFE_INTEGER;
      for (const id of sectors.get(army.id)!) km = Math.min(km, id === at ? 0 : Math.max(1, kmBetween(land, at, id) ?? Number.MAX_SAFE_INTEGER));
      known.set(key, km);
    }
    return km;
  };
  const from = new Map<UnitId, ArmyState>();
  const room = new Map<string, number>();
  let anyAway = false;
  for (const a of list) for (const u of a.units) {
    if (!state.units[u] || moved.has(u) || isFast(state, land, u)) continue;
    from.set(u, a);
    room.set(a.id, (room.get(a.id) ?? 0) + 1);
    anyAway ||= away(land.state[state.units[u]!.province]!, a) >= EXCHANGE_KM;
  }
  if (!anyAway) return [];
  const pairs: { u: UnitId; to: ArmyState; km: number; stays: boolean }[] = [];
  for (const [u, a] of from) for (const to of list) if ((room.get(to.id) ?? 0) > 0) pairs.push({ u, to, km: away(land.state[state.units[u]!.province]!, to), stays: to === a });
  pairs.sort((x, y) => x.km - y.km || (x.stays === y.stays ? 0 : x.stays ? -1 : 1) || (x.to.id < y.to.id ? -1 : x.to.id > y.to.id ? 1 : x.u < y.u ? -1 : 1));
  const dealt = new Map<UnitId, ArmyState>();
  for (const { u, to } of pairs) {
    if (dealt.has(u) || room.get(to.id)! <= 0) continue;
    dealt.set(u, to);
    room.set(to.id, room.get(to.id)! - 1);
  }
  const joining = new Map<string, UnitId[]>(), leaving: UnitId[] = [];
  let saved = 0;
  for (const [u, to] of dealt) {
    const a = from.get(u)!;
    if (a === to) continue;
    const at = land.state[state.units[u]!.province]!;
    saved += away(at, a) - away(at, to);
    leaving.push(u);
    const joins = joining.get(to.id);
    if (joins) joins.push(u);
    else joining.set(to.id, [u]);
  }
  if (saved < EXCHANGE_KM) return [];
  // Out of their old armies first, so that no army is ever over its size.
  return [{ type: 'army.release', country, units: leaving.sort() }, ...[...joining.keys()].sort().map((army): Command => ({ type: 'army.assign', country, army, units: joining.get(army)!.sort() }))];
}

/**
 * The computer's use of armies and Operations, once a day while its country is at war.
 * - Formations outside an army join one: existing armies are topped up, then new ones are raised,
 *   grouped west to east so each army stands together.
 * - Enemies whose ground touches each other make one theatre. Each army is given a front in a
 *   theatre and keeps it. Every theatre gets one army while armies last; the rest go to the
 *   weakest theatre (the main effort). Along one border each army takes its own sector.
 * - Each front gets an offensive arrow at the enemy's capital, or failing that its most industrial
 *   state; armies with armour or motorised formations drive as a spearhead.
 * - An army attacks once its planning is well built and it at least matches the enemy facing it,
 *   and halts to rest when its formations are worn out.
 */
export function planOperations(state: GameState, land: LandData, country: CountryId, given?: AiRound, strategy?: Strategy, areas?: readonly TheatreArea[], campaigns?: CampaignBook): Command[] {
  const ops = land.rules.operations;
  if (!ops) return [];
  const round = roundFor(state, land, given);
  const enemySet = enemiesOf(round, country);
  const enemies = [...enemySet].filter((e) => state.countries[e]).sort();
  const today = Math.floor(state.hour / HOURS_PER_DAY);
  if (enemies.length === 0 && !(campaigns?.list ?? []).some((c) => buildingUpOn(c, today))) return [];
  // Wars to come: a country it holds a war goal on, or is justifying one against, while it is at
  // war elsewhere. Its border is a theatre too, where armies gather before the war (they attack
  // only once it begins), so the offensive starts from the border and not weeks of marching away.
  const own = state.politics[country];
  const coming = new Set<CountryId>([...(own?.warGoals ?? []).map((g) => g.target), ...(own?.justifying ?? []).map((j) => j.target)].filter((c) => state.countries[c] && !enemySet.has(c) && c !== country));
  // A campaign plan whose build-up has begun makes its enemies' border a war to come as well:
  // German armies stood on the Soviet border from the spring of 1941, before any war goal.
  const buildingUp = new Set<CountryId>();
  for (const c of campaigns?.list ?? []) {
    if (!buildingUpOn(c, today)) continue;
    for (const e of c.enemies) if (state.countries[e] && !enemySet.has(e) && e !== country) { coming.add(e); buildingUp.add(e); }
  }
  const commands: Command[] = [];
  // An army preparing a sea landing (planInvasionOrders) has its orders until it is ashore.
  const armies = idsWhere(state.armies, (a) => a.owner === country && !a.invasion).map((id) => state.armies[id]!);
  const inArmy = ownArmyOf(state, country);
  const lonOf = (province: ProvinceId) => land.stateLon[land.stateIndex[land.state[province]!]!] ?? 0;
  const guards = new Set(portGuards(state, land, country, inArmy, round).values());
  const style = steeredOffensive(strategy);
  // Armies of a handy size, so that formations can be shared between theatres finely enough:
  // one too big gives back its last formations to form a new army (while there is room for one).
  const size = Math.max(1, Math.min(ops.maxUnitsPerArmy, style.armyUnits));
  if (armies.length < ops.maxArmiesPerCountry) {
    for (const army of armies) if (army.units.length > size) commands.push({ type: 'army.release', country, units: army.units.slice(size) });
  }
  const loose = ownUnits(state, round, country).filter((u) => !inArmy.has(u.id) && !guards.has(u.id) && !onRearDuty(state, land, u, round));
  // Formations outside an army join one: fast ones the armies of the main effort first (once it
  // is known), then the rest west to east; whatever is left forms new armies.
  // Formations an army may hold below the usual size (an expeditionary army, set once its theatre is known).
  const limit = new Map<string, number>();
  const assignLoose = (first: readonly ArmyState[]) => {
    if (loose.length === 0) return;
    loose.sort((a, b) => lonOf(a.province) - lonOf(b.province) || (a.id < b.id ? -1 : 1));
    const added = new Map<string, UnitId[]>();
    const roomOf = (army: ArmyState) => (limit.get(army.id) ?? size) - army.units.length - (added.get(army.id)?.length ?? 0);
    const left: UnitState[] = [];
    for (const u of loose) {
      const home = isFast(state, land, u.id) ? first.find((a) => roomOf(a) > 0) : undefined;
      if (home) added.set(home.id, [...(added.get(home.id) ?? []), u.id]);
      else left.push(u);
    }
    // Each joins the nearest army with room. (Before, they filled the armies in the order these were
    // raised, wherever they stood: in June 1941 infantry released on the Soviet border went to the
    // armies in France, and divisions in France to the armies on the Soviet border, day after day.)
    const pairs: { d: number; army: ArmyState; u: UnitState }[] = [];
    const spots = new Map<string, string>();
    for (const army of armies) { const at = midState(state, land, army); if (at !== '') spots.set(army.id, at); }
    const known = new Map<string, number>();
    for (const u of left) for (const army of armies) {
      if (roomOf(army) <= 0) continue;
      const here = land.state[u.province]!, there = spots.get(army.id) ?? here, key = `${here}>${there}`;
      let d = known.get(key);
      if (d === undefined) known.set(key, (d = kmSquaredBetween(land, here, there) ?? Number.MAX_SAFE_INTEGER));
      pairs.push({ d, army, u });
    }
    pairs.sort((a, b) => a.d - b.d || (a.army.id < b.army.id ? -1 : a.army.id > b.army.id ? 1 : a.u.id < b.u.id ? -1 : 1));
    const placedNow = new Set<UnitId>();
    // While the country may raise another army, one gathers from those too far from any with room.
    const far = armies.length < ops.maxArmiesPerCountry && left.length >= LOOSE_ARMY_LEAST ? LOOSE_NEAR_KM * LOOSE_NEAR_KM : Number.MAX_SAFE_INTEGER;
    for (const { d, army, u } of pairs) {
      if (d > far) break;
      if (placedNow.has(u.id) || roomOf(army) <= 0) continue;
      placedNow.add(u.id);
      added.set(army.id, [...(added.get(army.id) ?? []), u.id]);
    }
    const apart = left.filter((u) => !placedNow.has(u.id));
    left.length = 0;
    left.push(...apart);
    let at = 0;
    if (left.length < LOOSE_ARMY_LEAST) for (const { army, u } of pairs) {
      if (placedNow.has(u.id) || roomOf(army) <= 0) continue;
      placedNow.add(u.id);
      added.set(army.id, [...(added.get(army.id) ?? []), u.id]);
      left.splice(left.indexOf(u), 1);
    }
    for (const army of armies) {
      const units = added.get(army.id);
      if (units) commands.push({ type: 'army.assign', country, army: army.id, units });
    }
    for (let n = armies.length; at < left.length && n < ops.maxArmiesPerCountry; n++) {
      const units = left.slice(at, at + size).map((u) => u.id);
      at += units.length;
      commands.push({ type: 'army.create', country, units });
    }
  };
  if (armies.length === 0) { assignLoose([]); return commands; }
  const held = round.held;
  const contacts: Contact[] = [];
  // A raid behind the lines (a few enemy formations landed or broken through) is for the rear
  // guard, not a theatre of its own: otherwise a small landing pulls a whole army off its front.
  const raided = rearThreats(state, land, country, round).raided;
  for (const p of round.provincesOf.get(country) ?? []) {
    for (const n of land.neighbours[p]!) if ((enemySet.has(held[n]!) || coming.has(held[n]!)) && !raided.has(n)) contacts.push({ own: p, foe: n, enemy: held[n]! });
  }
  // An enemy it cannot face from home ground is fought beside an ally that can (the British in France),
  // A great power with rivals in its strategy file goes only against those: Germany sends no army to Japan's war in China.
  // A country without (a dominion) follows its allies anywhere.
  const rivals = strategy?.attitudes ?? {};
  const picky = Object.keys(rivals).length > 0;
  contacts.push(...alliedContacts(state, land, held, country, contacts).filter((c) => !picky || (rivals[c.enemy] ?? 0) < 0));
  // A campaign plan may send armies forward onto an ally's ground once the enemy has attacked that
  // ally (`forward` in data/ai/campaigns.json): France's Dyle plan of 1940 put its best armies
  // and the British in Belgium. Its border with the enemy is then part of ours to share out.
  const ahead = forwardContacts(state, land, country, campaigns?.list ?? [], enemySet, round, contacts);
  if (ahead.length > 0) contacts.push(...ahead);
  if (contacts.length === 0) { assignLoose([]); return commands; }
  // The border with each enemy: our states along it, west to east (or north to south when it runs that way).
  const byEnemy = new Map<CountryId, Contact[]>();
  for (const c of contacts) {
    const list = byEnemy.get(c.enemy);
    if (list) list.push(c);
    else byEnemy.set(c.enemy, [c]);
  }
  const fronts = [...byEnemy.keys()].sort((a, b) => byEnemy.get(b)!.length - byEnemy.get(a)!.length || (a < b ? -1 : 1));
  // Theatres: enemies whose ground touches each other are faced together (France, Belgium and
  // the Netherlands are one western theatre for Germany; Poland is another).
  const theatreOf = new Map<CountryId, CountryId>(fronts.map((e) => [e, e]));
  const root = (e: CountryId): CountryId => { let r = e; while (theatreOf.get(r) !== r) r = theatreOf.get(r)!; return r; };
  if (fronts.length > 1) {
    // (Joining always keeps the lower ID as the root, so the order the provinces are visited in does not matter.)
    for (const h of fronts) for (const p of round.provincesOf.get(h) ?? []) {
      for (const n of land.neighbours[p]!) {
        const other = held[n]!;
        if (other === h || !theatreOf.has(other) || coming.has(h) !== coming.has(other)) continue;
        const a = root(h), b = root(other);
        if (a !== b) theatreOf.set(a < b ? b : a, a < b ? a : b);
      }
    }
  }
  // Enemies that touch the same state of ours are one theatre too.
  const firstAt = new Map<string, CountryId>();
  for (const c of contacts) {
    const own = `${coming.has(c.enemy) ? '+' : ''}${land.state[c.own]!}`, seen = firstAt.get(own);
    if (seen === undefined) { firstAt.set(own, c.enemy); continue; }
    const a = root(seen), b = root(c.enemy);
    if (a !== b) theatreOf.set(a < b ? b : a, a < b ? a : b);
  }
  interface Theatre { id: string; enemies: CountryId[]; contacts: Contact[]; strength: number; armies: ArmyState[]; share: number; coming: boolean }
  // With theatres drawn in the data (data/ai/theatres.json), the enemies grouped above split
  // further where their border with us runs through more than one area: the Soviet border becomes
  // the eastern front's north, centre and south. A border within one area stays one theatre,
  // named after its enemy as before (France in 1940 is one theatre either way).
  const areaOfState = areas && areas.length > 0 ? areaIndex(land, areas) : undefined;
  const grouped = new Map<string, Contact[]>();
  for (const e of fronts) {
    const id = root(e);
    const g = grouped.get(id);
    if (g) g.push(...byEnemy.get(e)!);
    else grouped.set(id, [...byEnemy.get(e)!]);
  }
  if (areaOfState) {
    for (const [id, cs] of [...grouped]) {
      // Only areas holding at least a quarter of this border count: a few French formations
      // standing on German ground in 1939 are not a theatre of their own.
      const count = new Map<string, number>();
      for (const c of cs) { const a = areaOfState.get(land.state[c.foe]!) ?? ''; count.set(a, (count.get(a) ?? 0) + 1); }
      const major = [...count.keys()].filter((a) => a !== '' && count.get(a)! * 4 >= cs.length).sort((a, b) => count.get(b)! - count.get(a)! || (a < b ? -1 : 1));
      if (major.length < 2) continue;
      const areaOf = (c: Contact) => { const a = areaOfState.get(land.state[c.foe]!) ?? ''; return major.includes(a) ? a : major[0]!; };
      grouped.delete(id);
      for (const c of cs) {
        const sub = `${id}@${areaOf(c)}`;
        const g = grouped.get(sub);
        if (g) g.push(c);
        else grouped.set(sub, [c]);
      }
    }
  }
  // Fighting power (src/sim/power.ts), not head counts: the enemy formations in and near each
  // theatre, measured against this country's own.
  const power = (id: UnitId) => powerOf(state, land, round, id);
  const ownUnitsHere = round.unitsOf.get(country) ?? [];
  let ownStrength = 0;
  for (const id of ownUnitsHere) ownStrength += power(id);
  // Power of an average formation of ours: what the enemy's power comes to in our formations.
  const perFormation = Math.max(1, Math.floor(ownStrength / Math.max(1, ownUnitsHere.length)));
  const formationsFor = (enemyPower: number, milli: number) => Math.ceil((enemyPower * milli) / (MILLI * perFormation));
  const facingPower = (enemies: ReadonlySet<CountryId>, cs: readonly Contact[]) => {
    let ring = [...new Set(cs.map((c) => c.foe))].sort((a, b) => a - b);
    const seen = new Set<ProvinceId>(ring);
    let n = 0;
    for (let depth = 0; depth <= HOLD_DEPTH && ring.length > 0; depth++) {
      const next: ProvinceId[] = [];
      for (const p of ring) {
        for (const id of round.unitsAt.get(p) ?? []) if (enemies.has(state.units[id]?.owner ?? '')) n += power(id);
        for (const q of land.neighbours[p]!) if (!seen.has(q) && enemies.has(held[q]!)) { seen.add(q); next.push(q); }
      }
      ring = next;
    }
    return n;
  };
  // A theatre is one stretch of border: the enemies grouped above split where their stretches of
  // our border do not join (France in the west and Poland in the east are two theatres, even when
  // a few British formations standing between them make their ground touch). Contacts join when
  // our provinces, or theirs, are the same or neighbours.
  const theatres = new Map<string, Theatre>();
  const named = new Map<string, number>();
  for (const [group, cs] of grouped) {
    const parent = cs.map((_, i) => i);
    const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!; return i; };
    const join = (i: number, j: number) => { const a = find(i), b = find(j); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
    const at = new Map<ProvinceId, number>();
    cs.forEach((c, i) => {
      for (const p of [c.own, c.foe]) { const k = at.get(p); if (k === undefined) at.set(p, i); else join(i, k); }
    });
    cs.forEach((c, i) => {
      for (const p of [c.own, c.foe]) for (const n of land.neighbours[p]!) { const k = at.get(n); if (k !== undefined) join(i, k); }
    });
    const parts = new Map<number, Contact[]>();
    cs.forEach((c, i) => { const r = find(i); const list = parts.get(r); if (list) list.push(c); else parts.set(r, [c]); });
    const pieces = [...parts.values()].map((list) => ({ list, first: Math.min(...list.map((c) => c.own)) })).sort((a, b) => a.first - b.first);
    pieces.forEach((piece) => {
      const count = new Map<CountryId, number>();
      for (const c of piece.list) count.set(c.enemy, (count.get(c.enemy) ?? 0) + 1);
      // Enemies with the longest border in this stretch first (the arrow points at the first).
      const enemies = [...count.keys()].sort((x, y) => count.get(y)! - count.get(x)! || (x < y ? -1 : 1));
      // A stretch goes by the enemy that stands there, not by the first of a group of allies: once
      // the wars of 1941 joined up, the front against the Red Army was called "FRA#6", and the
      // Luftwaffe flew to France because the main effort carried that name.
      const area = group.split('@')[1];
      const name = area === undefined ? enemies[0]! : `${enemies[0]!}@${area}`;
      const nth = named.get(name) ?? 0;
      named.set(name, nth + 1);
      const id = nth === 0 ? name : `${name}#${nth}`;
      const strength = facingPower(new Set(enemies), piece.list);
      theatres.set(id, { id, enemies, contacts: piece.list, strength, armies: [], share: 0, coming: enemies.every((e) => coming.has(e)) });
    });
  }
  const list = [...theatres.values()].sort((a, b) => b.contacts.length - a.contacts.length || (a.id < b.id ? -1 : 1));
  // Armies per theatre: one each while armies last, longest border first. Then every theatre but
  // the main effort gets enough to hold (its `holdMilli` share of the enemy strength there), and
  // the main effort gets the rest. The main effort is the weakest enemy worth the name (at least a
  // tenth of this country's own strength): beat one enemy at a time and hold the others. Ties go to
  // the enemy fought longest, then to the longest border.
  let spare = armies.length;
  const since = state.diplomacy?.warSince ?? {};
  const began = (t: Theatre) => Math.min(...t.enemies.map((e) => since[e < country ? `${e}|${country}` : `${country}|${e}`] ?? 0));
  // A theatre its formations cannot walk to (a beachhead across the sea) is never the main effort
  // while one they can walk to is left: walking from the capital over ground it holds.
  const walk = new Set<ProvinceId>();
  const start = state.countries[country]?.capital ?? 0;
  if (start !== 0 && held[start] === country) {
    const queue = [start];
    walk.add(start);
    for (let i = 0; i < queue.length; i++) for (const n of land.neighbours[queue[i]!]!) if (!walk.has(n) && held[n] === country) { walk.add(n); queue.push(n); }
  }
  // A theatre its armies cannot walk to, with no enemy power there, gets no army: twelve German
  // formations stood all winter of 1939 facing a British corner that held nobody.
  const reachable = (t: Theatre) => walk.size === 0 || t.contacts.some((c) => walk.has(c.own));
  // A beachhead: ground across the sea where a landing force's worth of our formations stands, facing
  // an enemy the strategy does not hold us back from. A coast is picked because nobody guards it, so
  // the enemy's strength there says nothing yet: measured by that alone, the army that landed in
  // France in June 1944 was sent to Hong Kong the same day.
  const ashore = new Map<Theatre, number>();
  for (const t of list) {
    if (t.coming || reachable(t) || !t.enemies.some((e) => !heldBack(state, strategy, e))) continue;
    // All the ground behind it counts, not only the states at the line: as the front ran out over
    // northern France it thinned to a few formations a state, and the army was called off to Japan.
    const ground = new Set(t.contacts.filter((c) => held[c.own] === country && state.states[land.state[c.own]!]?.owner !== country).map((c) => c.own));
    for (const p of ground) for (const q of land.neighbours[p]!) if (held[q] === country) ground.add(q);
    let n = 0;
    for (const id of ownUnitsHere) if (ground.has(state.units[id]!.province)) n++;
    if (n >= (land.rules.landings?.ai?.force?.minUnits ?? Number.MAX_SAFE_INTEGER)) ashore.set(t, n);
  }
  for (const t of list) if (spare > 0 && !t.coming && (reachable(t) || t.strength > 0 || ashore.has(t))) { t.share = 1; spare--; }
  // Worth the name: at least a tenth of this country's strength stands near the border there (a
  // handful of colonial troops holding a corner, or a beachhead, is not a main effort).
  const near = (t: Theatre) => {
    const enemies = new Set(t.enemies);
    const seen = new Set<ProvinceId>();
    let sum = 0;
    for (const c of t.contacts) for (const p of [c.foe, ...land.neighbours[c.foe]!]) {
      if (seen.has(p)) continue;
      seen.add(p);
      for (const id of round.unitsAt.get(p) ?? []) if (enemies.has(state.units[id]?.owner ?? '')) sum += power(id);
    }
    return sum;
  };
  const campaignList = campaigns?.list ?? [];
  // A theatre belongs to the first campaign against one of its enemies, when it is fought from our
  // own ground or that of an ally the campaign moves up into: Britain met beyond Italy's Libya is no
  // part of the campaign in the west, and took two of Germany's armies there in the summer of 1940.
  const ranks = new Map<Theatre, number>();
  const rankOf = (t: Theatre) => {
    let r = ranks.get(t);
    if (r !== undefined) return r;
    r = -1;
    for (let i = 0; i < campaignList.length && r < 0; i++) {
      const c = campaignList[i]!;
      // An enemy's colonies and subjects are part of the campaign against it (Malaya and Hong Kong in Britain's war with Japan), and our own subjects' ground counts as ours.
      const top = (x: CountryId) => state.countries[x]?.overlord || x;
      if (!t.enemies.some((e) => c.enemies.includes(e) || c.enemies.includes(top(e)))) continue;
      if (t.contacts.some((k) => top(held[k.own]!) === country || (c.forward ?? []).includes(held[k.own]!))) r = i;
    }
    ranks.set(t, r);
    return r;
  };
  // A campaign whose build-up has begun leads once its war is on (Barbarossa before what is left
  // of the west); the others go in the order of the list.
  const leads = (i: number) => buildingUpOn(campaignList[i]!, today);
  const order = (t: Theatre) => {
    const i = rankOf(t);
    return i < 0 ? campaignList.length + 1 : leads(i) && !t.coming ? -1 : i;
  };
  // A border where a campaign is building up is measured against the enemy's whole army, not the
  // few formations it keeps near the border in peacetime (the Red Army stood back from it in 1941).
  const building = (t: Theatre) => t.coming && rankOf(t) >= 0 && t.enemies.some((e) => buildingUp.has(e));
  for (const t of list) {
    if (!building(t)) continue;
    let whole = 0;
    for (const e of t.enemies) for (const id of round.unitsOf.get(e) ?? []) whole += power(id);
    t.strength = Math.max(t.strength, whole);
  }
  // A war to come is the main effort only when no enemy already at war is worth one: until then
  // its border gets enough to hold, and the armies of the main effort fight on where they are.
  const worthyOf = (ts: Theatre[]) => {
    const walkable = ts.filter((t) => t.contacts.some((c) => walk.has(c.own)));
    // With no front at home, a beachhead of one of its campaigns is worth it too: the rest of the army follows it ashore.
    return (walkable.length > 0 ? walkable : ts).filter((t) => (t.strength * 10 >= ownStrength && (building(t) || near(t) * 10 >= ownStrength)) || (walkable.length === 0 && ashore.has(t) && rankOf(t) >= 0));
  };
  const now = list.filter((t) => !t.coming);
  const current = worthyOf(now);
  // A great war being prepared outranks what is left of the last one: in the spring of 1941 a British
  // beachhead kept Germany's main effort while the Red Army, seven times as strong, stood in Poland.
  const lead = campaigns?.leadMilli;
  const prepared = lead === undefined ? [] : worthyOf(list.filter(building)).filter((t) => current.every((c) => c.strength * MILLI < t.strength * lead));
  const worthy = prepared.length > 0 ? prepared : current.length > 0 ? current : worthyOf(list.filter((t) => t.coming));
  // Enemies its strategy names as foes (a negative attitude) come first: Germany takes Poland,
  // then France, before it turns on Romania for keeping a promise to Poland.
  const foe = (t: Theatre) => t.enemies.some((e) => (strategy?.attitudes?.[e] ?? 0) < 0);
  // A campaign plan comes before all that (Historical play): the theatre of the first campaign in
  // the country's list that is worth fighting is the main effort, whatever is weakest today.
  const planned = worthy.filter((t) => rankOf(t) >= 0);
  const first = planned.length > 0 ? Math.min(...planned.map(order)) : -1;
  const chosen = planned.length > 0 ? planned.filter((t) => order(t) === first) : worthy.some(foe) ? worthy.filter(foe) : worthy;
  let main = chosen.length > 0 ? chosen[0]! : list[0]!;
  for (const t of chosen) if (t.strength < main.strength || (t.strength === main.strength && began(t) < began(main))) main = t;
  if (chosen.length === 0) for (const t of list) if (t.strength > main.strength) main = t;
  // The main effort stays where the plan put it while that theatre is still worth fighting in and
  // no named foe has come up beside one that is not: a plan is changed for a reason, not because
  // the numbers moved a little (the chosen theatre is kept in the plan, `StrategicPlan.main`).
  const stored = state.strategy?.[country]?.main;
  let mainWhy = '';
  // A theatre that splits into stretches (`FRA#0`, `FRA#1`) or joins again is the same theatre:
  // the stretch with the longest border is the one kept.
  const base = (id: string) => id.split('#')[0]!;
  const sameAs = (id: string) => list.filter((t) => t.id === id).concat(list.filter((t) => t.id !== id && base(t.id) === base(id)))[0];
  if (stored && stored !== main.id) {
    const was = sameAs(stored);
    if (was && !was.coming && worthy.includes(was) && (foe(was) || !foe(main)) && order(was) <= order(main)) { main = was; mainWhy = 'kept: the plan stays'; }
  }
  // The other stretches of the same front in the same campaign are part of the main effort: they
  // share its armies out, and none of them only holds.
  if (campaigns?.wholeFront && !main.coming && rankOf(main) >= 0) {
    const group = (t: Theatre) => base(t.id).split('@')[0]!;
    const parts = list.filter((t) => t !== main && !t.coming && group(t) === group(main) && rankOf(t) === rankOf(main) && reachable(t));
    for (const t of parts) {
      main.contacts.push(...t.contacts);
      for (const e of t.enemies) if (!main.enemies.includes(e)) main.enemies.push(e);
      main.share += t.share;
      list.splice(list.indexOf(t), 1);
    }
    if (parts.length > 0) main.strength = facingPower(new Set(main.enemies), main.contacts);
  }
  if (main.id !== stored) {
    commands.push({ type: 'ai.main', country, theatre: main.id });
    if (noting() && (!stored || base(stored) !== base(main.id))) {
      const was = stored ? sameAs(stored) : undefined;
      const reason = !stored ? 'first plan' : !was ? `${stored} is no longer a theatre` : was.coming ? `${stored} was a war to come` : !worthy.includes(was) ? `${stored} is no longer worth a main effort` : order(main) < order(was) ? `campaign ${campaignList[rankOf(main)]?.id ?? ""} comes first` : `${main.id} is a named foe`;
      note(state.hour, country, '', 'plan.change', { from: stored || 'none', to: main.id, why: reason });
    }
  }
  // What a theatre that only holds must stand against: the enemy's power within a few provinces of
  // the border there (worked out with the theatre), not every formation its enemies have around the
  // world (France's colonial troops and Britain's at home do not attack the Rhine).
  const facingStrength = (t: Theatre) => t.strength;
  // A war to come with a campaign building up gets armies to gather on its border (at least the
  // campaign's `buildUpMilli` share of the enemy's power there) even while the main effort is elsewhere.
  const gathering = (t: Theatre) => t !== main && building(t);
  for (const t of list) {
    if (t === main || (t.coming && !gathering(t))) continue;
    const hold = Math.ceil(formationsFor(facingStrength(t), t.coming ? campaigns!.buildUpMilli : style.holdMilli) / size);
    while (spare > 0 && t.share < hold) { t.share++; spare--; }
  }
  main.share += spare;
  spare = 0;
  // An expeditionary force (`expeditionMilli` of a campaign): a theatre fought only from allies'
  // ground gets no more of the country's formations than that share, and the armies beyond it stay
  // at home. Britain sent 13 of its divisions to France in 1940, not most of its army.
  const ownCount = round.unitsOf.get(country)?.length ?? 0;
  const expedition = (t: Theatre) => {
    const r = rankOf(t);
    const milli = r >= 0 ? campaignList[r]!.expeditionMilli : undefined;
    // Only the country's own soil lifts the cap: one province taken from the enemy abroad used to
    // count as home ground, and Britain then sent its whole army after the first small success.
    if (milli === undefined || t.contacts.some((c) => held[c.own] === country && state.states[land.state[c.own]!]?.owner === country)) return -1;
    return Math.ceil((ownCount * milli) / MILLI);
  };
  const capped = new Map<Theatre, number>();
  for (const t of list) {
    const cap = expedition(t);
    if (cap < 0) continue;
    capped.set(t, cap);
    t.share = Math.min(t.share, Math.ceil(cap / size));
  }
  if (noting()) {
    const worthySet = new Set(worthy), chosenSet = new Set(chosen);
    const listed = list.map((t) => {
      const tags = [`power ${t.strength} (ours ${ownStrength}), ${near(t)} at the border`, `${t.share} armies`];
      if (t.coming) tags.push(gathering(t) ? 'war to come, gathering' : 'war to come');
      if (rankOf(t) >= 0) tags.push(`campaign ${campaignList[rankOf(t)]!.id}`);
      if (!walk.size || !t.contacts.some((c) => walk.has(c.own))) tags.push('not reachable on foot');
      else if (!worthySet.has(t)) tags.push('too small to be worth it');
      else if (!chosenSet.has(t)) tags.push('not a named foe');
      return `${[...t.enemies].sort().join('+')} (${tags.join(', ')})`;
    });
    const why = mainWhy || (chosen.length > 0 ? (planned.length > 0 ? `campaign ${campaignList[rankOf(main)]?.id ?? ''}` : worthy.some(foe) ? 'weakest named foe worth fighting' : 'weakest enemy worth fighting') : 'no enemy worth fighting: the strongest');
    note(state.hour, country, '', 'plan.theatres', { list: listed.join('; '), main: [...main.enemies].sort().join('+'), why });
  }
  // A war to come that is not the main effort gets no armies (they are needed where the fighting is),
  // unless a campaign is building up there.
  for (let i = list.length - 1; i >= 0; i--) if (list[i]!.coming && list[i] !== main && !gathering(list[i]!)) list.splice(i, 1);
  const centre = (army: ArmyState) => {
    let sum = 0;
    for (const u of army.units) sum += lonOf(state.units[u]!.province);
    return army.units.length > 0 ? Math.floor(sum / army.units.length) : 0;
  };
  const borderLon = (t: Theatre) => {
    let sum = 0;
    for (const c of t.contacts) sum += lonOf(c.own);
    return Math.floor(sum / t.contacts.length);
  };
  // An army keeps the theatre it already faces, so its plan is not thrown away every time the
  // numbers shift. Armies with no front go to the theatre furthest below its share, nearest
  // army first. A theatre that is owed an army and has none takes one from a theatre that has
  // more than its share.
  const free: ArmyState[] = [];
  for (const army of armies) {
    let mine: Theatre | undefined;
    if (army.plan === 'front') {
      // The stretch of border its sector lies on (one with its enemy, when it faces one by name).
      const sector = new Set(army.sector);
      const fits = (t: Theatre) => army.enemy === '' || t.enemies.includes(army.enemy);
      const overlaps = (t: Theatre) => t.contacts.some((c) => sector.has(land.state[c.own]!) || sector.has(land.state[c.foe]!));
      if (army.sector.length > 0) mine = list.find((t) => fits(t) && overlaps(t));
      // One without a sector of its own (just ashore) takes the stretch its formations stand on.
      if (!mine && army.enemy !== '' && ashore.size > 0) {
        const standing = new Set(army.units.map((u) => land.state[state.units[u]!.province]!));
        mine = [...ashore.keys()].find((t) => fits(t) && t.contacts.some((c) => standing.has(land.state[c.own]!)));
      }
      if (!mine && army.enemy !== '') mine = list.find(fits);
    }
    if (mine) mine.armies.push(army);
    else free.push(army);
  }
  for (const t of list) {
    if (t.share === 0 || t.armies.length > 0 || free.length > 0) continue;
    const donor = list.find((d) => d.armies.length > d.share && d.armies.length > 1);
    if (!donor) continue;
    const at = borderLon(t);
    donor.armies.sort((a, b) => Math.abs(centre(a) - at) - Math.abs(centre(b) - at) || (a.id < b.id ? -1 : 1));
    free.push(donor.armies.shift()!);
  }
  // Armies an expeditionary theatre has beyond its share come home (they keep no front).
  const home: ArmyState[] = [];
  for (const [t] of capped) {
    if (t.armies.length <= t.share) continue;
    t.armies.sort((a, b) => b.units.length - a.units.length || (a.id < b.id ? -1 : 1));
    home.push(...t.armies.splice(t.share));
  }
  while (free.length > 0) {
    const open = list.filter((t) => !capped.has(t) || t.armies.length < t.share);
    if (open.length === 0) break;
    let pick = open[0]!;
    for (const t of open) if (t.share - t.armies.length > pick.share - pick.armies.length) pick = t;
    const at = borderLon(pick);
    free.sort((a, b) => Math.abs(centre(a) - at) - Math.abs(centre(b) - at) || (a.id < b.id ? -1 : 1));
    pick.armies.push(free.shift()!);
  }
  for (const army of [...home, ...free]) if (army.plan !== 'none') commands.push({ type: 'army.clearPlan', country, army: army.id });
  // The expeditionary armies hold no more formations than the share: the first is filled first,
  // and formations beyond it leave a few a day.
  for (const [t, cap] of capped) {
    let left = cap;
    for (const army of t.armies) {
      const most = Math.min(size, left);
      limit.set(army.id, most);
      left -= most;
      if (army.units.length > most) commands.push({ type: 'army.release', country, units: army.units.slice(Math.max(most, army.units.length - FAST_SWAPS_A_DAY)) });
    }
  }
  // A small front does not tie down a full army while the main effort is short: four corners held
  // by a few British and Yugoslav formations had 96 German ones facing them in June 1941.
  const keep = campaigns?.holdKeepMilli;
  if (keep !== undefined && style.mainWantMilli && main.armies.length > 0 && main.armies.reduce((n, a) => n + a.units.length, 0) < formationsFor(main.strength, style.mainWantMilli)) {
    for (const t of list) {
      if (t === main || t.coming || capped.has(t) || t.armies.length === 0) continue;
      const each = Math.max(HOLDING_ARMY_LEAST, Math.ceil(formationsFor(facingStrength(t), Math.floor((style.holdMilli * keep) / MILLI)) / t.armies.length));
      if (each >= size) continue;
      for (const army of t.armies) {
        limit.set(army.id, each);
        const over = army.units.slice(each).filter((u) => !isFast(state, land, u)).slice(0, MAIN_MOVES_A_DAY);
        if (over.length > 0) commands.push({ type: 'army.release', country, units: over });
      }
    }
  }
  // Thin armies of the main effort join up, one a day: an army of six judges every attack hopeless
  // where one of twenty-four would go. Its formations go to the others the next day.
  if (keep !== undefined && main.armies.length > 1) {
    const thin = [...main.armies].filter((a) => a.pincer === undefined).sort((a, b) => a.units.length - b.units.length || (a.id < b.id ? 1 : -1))[0]!;
    const room = main.armies.reduce((n, a) => (a === thin ? n : n + Math.max(0, size - a.units.length)), 0);
    if (thin && thin.units.length < size && room >= thin.units.length) {
      commands.push({ type: 'army.disband', country, army: thin.id });
      main.armies.splice(main.armies.indexOf(thin), 1);
      armies.splice(armies.indexOf(thin), 1);
    }
  }
  // Objectives of the campaigns: the armies of a campaign, north to south, share out its axes in
  // the same order (army group North, Centre, South), and each aims at the first objective of its
  // axis that an enemy of the campaign still holds and that is not waited on after a failed attack.
  const objectiveOf = new Map<string, { province: ProvinceId; campaign: string }>();
  const mainThrust = new Set<string>();
  campaignList.forEach((c, ci) => {
    const axes = c.axes ?? [];
    if (axes.length === 0) return;
    // Ground of an enemy of the campaign that is at war with us (or whose border it is building up on):
    // Brussels is no objective while Belgium is neutral.
    const theirs = new Set(c.enemies.filter((e) => enemySet.has(e) || buildingUp.has(e)));
    const group = list.filter((t) => rankOf(t) === ci).flatMap((t) => t.armies);
    if (group.length === 0) return;
    const latOf = (army: ArmyState) => {
      let sum = 0;
      for (const u of army.units) sum += land.stateLat[land.stateIndex[land.state[state.units[u]!.province]!]!] ?? 0;
      return army.units.length > 0 ? Math.floor(sum / army.units.length) : 0;
    };
    group.sort((a, b) => latOf(b) - latOf(a) || (a.id < b.id ? -1 : 1));
    const resolve = (goal: string) => {
      const capitalOf = goal === 'capital' ? c.enemies[0]! : goal.startsWith('capital:') ? goal.slice(8) : '';
      const capital = capitalOf !== '' ? state.countries[capitalOf]?.capital ?? 0 : 0;
      return { capital, id: capitalOf !== '' ? (capital > 0 ? land.state[capital] ?? '' : '') : goal };
    };
    const next = (axis: readonly string[]): ProvinceId => {
      for (const goal of axis) {
        const { capital, id } = resolve(goal);
        if (id === '' || coolingDown(state, country, id)) continue;
        if (capital > 0 && theirs.has(held[capital]!)) return capital;
        const p = land.provincesOfState[id]?.find((q) => theirs.has(held[q]!));
        if (p !== undefined) return p;
      }
      return 0;
    };
    const goals = axes.map(next);
    // An army keeps the axis it is already on while that axis has an objective left: a new target
    // throws away the plan it has built. The others take the axis with fewest armies, the one
    // nearest their place north to south on ties.
    const count = axes.map(() => 0);
    const axisOf = new Map<string, number>();
    for (const army of group) {
      const at = army.target > 0 ? land.state[army.target] ?? '' : '';
      // The axis whose objective today is where it aims, else the first that leads there later
      // (two axes may end at the same capital).
      let k = at === '' ? -1 : goals.findIndex((g) => g > 0 && land.state[g] === at);
      if (k < 0 && at !== '') k = axes.findIndex((axis, j) => goals[j]! > 0 && axis.some((goal) => resolve(goal).id === at));
      if (k >= 0) { axisOf.set(army.id, k); count[k]!++; }
    }
    group.forEach((army, i) => {
      if (axisOf.has(army.id)) return;
      const spot = Math.min(axes.length - 1, Math.floor(((2 * i + 1) * axes.length) / (2 * group.length)));
      let best = -1;
      for (let j = 0; j < axes.length; j++) {
        if (goals[j]! === 0) continue;
        if (best < 0 || count[j]! < count[best]! || (count[j] === count[best] && Math.abs(j - spot) < Math.abs(best - spot))) best = j;
      }
      if (best >= 0) { axisOf.set(army.id, best); count[best]!++; }
    });
    for (const army of group) {
      const k = axisOf.get(army.id);
      if (k !== undefined) objectiveOf.set(army.id, { province: goals[k]!, campaign: c.id });
      if (k !== undefined && k === c.main) mainThrust.add(army.id);
    }
  });
  // Armour gathers in one army of the main effort (the one with most of it already), so that a
  // spearhead has enough fast formations to break through (habit `armourSpearhead`).
  const gather = strategy?.habits?.armourSpearhead === true && main.armies.length > 1;
  const fastIn = (a: ArmyState) => a.units.filter((u) => isFast(state, land, u));
  // A campaign plan names the axis of its main thrust (`main` in data/ai/campaigns.json): the army
  // on it is the spearhead, as Army Group A was in 1940, whatever armour it has today.
  const thrust = gather ? main.armies.find((a) => mainThrust.has(a.id)) : undefined;
  const spear = thrust ?? (gather ? [...main.armies].sort((a, b) => fastIn(b).length - fastIn(a).length || (a.id < b.id ? -1 : 1))[0] : undefined);
  assignLoose(spear ? [spear, ...main.armies.filter((a) => a !== spear)] : list.length > 1 ? main.armies : []);
  if (spear) {
    let room = size - spear.units.length;
    const slow = spear.units.filter((u) => !isFast(state, land, u));
    for (const a of main.armies) {
      if (a === spear) continue;
      const fast = fastIn(a).slice(0, FAST_GATHER_A_DAY);
      const n = Math.min(fast.length, room + slow.length);
      if (n === 0) continue;
      const swap = Math.max(0, n - room);
      room = Math.max(0, room - n + swap);
      commands.push({ type: 'army.release', country, units: fast.slice(0, n) });
      if (swap > 0) commands.push({ type: 'army.release', country, units: slow.splice(-swap, swap) });
    }
  }
  // Armour goes to the main effort. An army that only holds gives its fast formations back,
  // and an army of the main effort gives back as many infantry to make room for them; next day
  // the loose formations join armies again, the fast ones those of the main effort first.
  if (list.length > 1 && main.armies.length > 0) {
    let room = 0;
    for (const a of main.armies) room += Math.max(0, size - a.units.length);
    const slow = main.armies.flatMap((a) => a.units.filter((u) => !isFast(state, land, u)).map((u) => ({ army: a, u })));
    for (const t of list) {
      if (t === main) continue;
      for (const army of t.armies) {
        const fast = army.units.filter((u) => isFast(state, land, u)).slice(0, FAST_SWAPS_A_DAY);
        if (fast.length === 0) continue;
        const swap: { army: ArmyState; u: UnitId }[] = [];
        while (swap.length + room < fast.length && slow.length > 0) swap.push(slow.pop()!);
        const n = Math.min(fast.length, room + swap.length);
        if (n === 0) continue;
        room = Math.max(0, room - n + swap.length);
        commands.push({ type: 'army.release', country, units: fast.slice(0, n) });
        if (swap.length > 0) commands.push({ type: 'army.release', country, units: swap.map((s) => s.u) });
      }
    }
  }
  // The main effort short of formations takes them from theatres that only hold, beyond what
  // they need to hold (HoI4's fronts ask for a least, a wanted and a most; this is the wanted).
  if (list.length > 1 && main.armies.length > 0 && style.mainWantMilli) {
    const units = (t: Theatre) => t.armies.reduce((n, a) => n + a.units.length, 0);
    let wanted = Math.min(MAIN_MOVES_A_DAY, formationsFor(main.strength, style.mainWantMilli) - units(main));
    const moved = new Set(commands.flatMap((c) => (c.type === 'army.release' ? c.units : [])));
    // Formations the loose pass already sent to an army this round take up room there too.
    const pending = new Map<string, number>();
    for (const c of commands) if (c.type === 'army.assign') pending.set(c.army, (pending.get(c.army) ?? 0) + c.units.length);
    const room = new Map(main.armies.map((a) => [a.id, size - a.units.length - (pending.get(a.id) ?? 0)]));
    const sent = new Map<string, UnitId[]>();
    for (const t of list) {
      if (t === main || wanted <= 0) continue;
      let spare = units(t) - formationsFor(facingStrength(t), style.holdMilli);
      for (const army of [...t.armies].sort((a, b) => b.units.length - a.units.length || (a.id < b.id ? -1 : 1))) {
        for (const u of army.units) {
          if (spare <= 0 || wanted <= 0) break;
          if (moved.has(u) || isFast(state, land, u)) continue;
          const to = (spear && room.get(spear.id)! > 0 ? spear : undefined) ?? main.armies.find((a) => room.get(a.id)! > 0);
          if (!to) { wanted = 0; break; }
          room.set(to.id, room.get(to.id)! - 1);
          sent.set(to.id, [...(sent.get(to.id) ?? []), u]);
          moved.add(u);
          spare--;
          wanted--;
        }
      }
    }
    for (const a of main.armies) {
      const give = sent.get(a.id);
      if (give) commands.push({ type: 'army.assign', country, army: a.id, units: give });
    }
  }
  for (const t of list) {
    let mine = t.armies.sort((a, b) => centre(a) - centre(b) || (a.id < b.id ? -1 : 1));
    if (mine.length === 0) continue;
    // One enemy is faced by name; several are faced together, as every enemy along the theatre's
    // states. Whom the armies face changes as little as it can, since a new enemy starts their plan
    // afresh: armies facing every enemy go on doing so when one is left, and armies facing one by
    // name keep it while it holds two-thirds of this stretch of border (a few formations of a friend
    // of theirs coming and going change nothing). A war to come is faced by name: there is no war
    // yet to face "every enemy" in.
    const count = (e: CountryId) => t.contacts.reduce((n, c) => n + (c.enemy === e ? 1 : 0), 0);
    const faced = mine.find((a) => a.plan === 'front')?.enemy;
    const enemy = t.coming ? t.enemies[0]!
      : t.enemies.length === 1 ? (faced === '' ? '' : t.enemies[0]!)
      : faced !== undefined && faced !== '' && t.enemies.includes(faced) && count(faced) * 3 >= t.contacts.length * 2 ? faced : '';
    const everyone = mine;
    // Pairs of armies sent out to close a ring have their own fronts and orders; the rest share the border.
    if (style.pincers && t === main && !t.coming && mine.length > 1 && !(postureOf(state, country) === 'defend' && rankOf(main) < 0)
      && !shortOfMen(state, country, strategy) && !t.enemies.some((e) => heldBack(state, strategy, e))) {
      const most = (rankOf(main) >= 0 ? campaignList[rankOf(main)]!.pincers : undefined) ?? style.pincers.most;
      const out = planPincers(state, land, country, mine, t.enemies, enemy, held, { ...style.pincers, most }, commands);
      for (const a of mine) if (out.has(a.id)) planFallback(land, a, t.contacts, held, commands);
      mine = mine.filter((a) => !out.has(a.id));
      if (mine.length === 0) continue;
    }
    const border = alongBorder(land, t.contacts);
    const states = border.map((b) => b.state);
    // Armies that already share this border keep their stretches, which follow the line as it moves.
    // Without that (an army with no stretch yet, or one left with hardly any) it is shared out afresh, in the
    // order the armies stand along it, or in the order of the objectives a campaign gives them.
    const had = mine.map((a) => (a.plan === 'front' ? a.sector : []));
    const placed = had.every((x) => x.length > 0);
    // An army or two new to the border are let in between the others, who keep what they can; mostly new ones share it out.
    const known = 2 * had.filter((x) => x.length > 0).length > had.length;
    // (Before, the armies stood in the order they happened to be in: an army sent at Kyiv was given
    // Estonia's border, one sent at Leningrad Galicia's.)
    const byAxis = campaigns?.axisSectors === true && mine.length > 1 && mine.some((a) => objectiveOf.has(a.id));
    const placeOf = (a: ArmyState) => {
      const goal = byAxis ? objectiveOf.get(a.id)?.province : undefined;
      return goal !== undefined ? placeNear(land, border, land.state[goal]!) : standingPlace(state, land, border, a);
    };
    // More armies than states of border: some states have several, and nobody is left without one.
    const crowd = mine.length > border.length && border.length > 0;
    const whole = crowd ? shareSectors(border, had, mine.map(placeOf), mine.map((a) => a.id)) : placed ? keepSectors(border, had, SECTOR_LEAST_MILLI, SECTOR_MOST_MILLI) : null;
    const kept = whole ?? (known ? mendSectors(border, had, mine.map(placeOf), SECTOR_LEAST_MILLI, SECTOR_MOST_MILLI) : null);
    if (!kept) {
      const at = new Map(mine.map((a) => [a.id, placeOf(a)] as const));
      mine.sort((a, b) => at.get(a.id)! - at.get(b.id)! || (a.id < b.id ? -1 : 1));
    }
    const drawn = kept ?? cutBorder(border, mine.length);
    // The main effort: the army with the most fast formations takes the sector where the enemy's
    // line is weakest (its thinnest held province, weighed by forts and ground), changing places
    // with the army whose sector that was. Without this the armour went wherever its army stood on
    // the map: in 1940 the German armour faced the Maginot Line, never the Ardennes.
    // Chosen when the theatre's sectors are drawn afresh (a new front or a new enemy); after that the
    // army keeps the stretch it already holds most of, so the armies do not change places back and
    // forth as the enemy shifts formations along the line.
    const slot = mine.map((_, i) => i);
    if (!kept && t === main && !byAxis && mine.length > 1 && ops.spearheadHopFormations !== undefined) {
      const fastCount = mine.map((a) => a.units.filter((u) => isFast(state, land, u)).length);
      let punch = 0;
      for (let i = 1; i < mine.length; i++) if (fastCount[i]! > fastCount[punch]!) punch = i;
      if (fastCount[punch]! >= SPEARHEAD_FAST) {
        const foes = new Set(t.enemies);
        const fort = land.rules.combat.fortDefencePerLevelMilli ?? 0;
        const held = new Map<ProvinceId, number>();
        const heldAt = (p: ProvinceId) => {
          let n = held.get(p);
          if (n !== undefined) return n;
          const region = state.states[land.state[p] ?? ''];
          const ground = land.terrainRules.terrain[land.terrain[p]!]?.defenceMilli ?? 0;
          n = 0;
          for (const id of round.unitsAt.get(p) ?? []) {
            const u = state.units[id];
            if (u && foes.has(u.owner)) n += Math.floor((u.strengthMilli * Math.max(0, MILLI + ground + (region?.owner === u.owner ? (region.forts ?? 0) * fort : 0))) / MILLI);
          }
          held.set(p, n);
          return n;
        };
        const weakest = (i: number) => {
          const part = new Set(drawn[i]!);
          let low = Number.MAX_SAFE_INTEGER;
          for (const c of t.contacts) if (part.has(land.state[c.own]!) && foes.has(c.enemy)) low = Math.min(low, heldAt(c.foe));
          return low;
        };
        const army = mine[punch]!;
        const fresh = army.plan !== 'front' || army.enemy !== enemy || army.sector.length === 0;
        // Once it has a stretch it stays near it: the armies do not change places as the enemy shifts formations along the line.
        let best = punch;
        if (fresh) for (let i = 0; i < mine.length; i++) if (weakest(i) < weakest(best)) best = i;
        slot[punch] = best;
        slot[best] = punch;
      }
    }
    const sectors = new Map<string, readonly string[]>();
    mine.forEach((army, i) => {
      // One army takes the whole border; several split it into sectors of roughly equal length.
      // "The whole border" (no sector) only for the one army that faces this enemy at all: where the border
      // is in several stretches, an army alone on its own takes that one. (Before, it took every stretch,
      // and as an army with no sector was never given another, armies that had once been alone, or had
      // watched the border in peacetime, each faced the whole front for the rest of the war: all eight
      // Soviet armies of June 1941. Their main efforts jumped from end to end of it, 24 formations after each.)
      const alone = mine.length === 1 && enemy !== '' && !armies.some((a) => a !== army && a.plan === 'front' && a.enemy === enemy) && !list.some((o) => o !== t && o.enemies.includes(enemy));
      let sector = alone ? [] : drawn[slot[i]!]!;
      // Across the sea (a beachhead, an ally's front) a border too short for a sector each is shared:
      // an army left without one would wait at home for the whole war, as the American armies did
      // in every game before this (82 to 100% of their formation-weeks far from any enemy).
      if (sector.length === 0 && mine.length > 1 && !reachable(t)) sector = states;
      sector = sector.slice(0, ops.maxSectorStates);
      if ((mine.length > 1 || enemy === '') && sector.length === 0) return;
      sectors.set(army.id, sector);
      // Redrawn only when its stretch of the border has changed. States it holds that the enemy no
      // longer touches do no harm: they drop out with the next change.
      const had = new Set(army.sector), touching = new Set(states);
      const lacks = sector.filter((id) => !had.has(id));
      const stale = army.sector.length === 0 ? sector.length > 0 : sector.length > 0 && (lacks.length > 0 || army.sector.some((id) => touching.has(id) && !sector.includes(id)));
      if (army.plan !== 'front' || army.enemy !== enemy || (enemy === '' && army.sector.length === 0)) {
        commands.push({ type: 'army.front', country, army: army.id, enemy, sector });
        if (noting()) note(state.hour, country, army.id, 'army.redraw', { why: army.plan !== 'front' ? 'it had no front' : army.enemy !== enemy ? `its enemy changed from ${army.enemy || 'all'} to ${enemy || 'all'}` : 'it had no sector', sector: sector.join(' ') });
        return;
      }
      if (stale) {
        commands.push({ type: 'army.front', country, army: army.id, enemy, sector });
        if (noting()) note(state.hour, country, army.id, 'army.redraw', { why: army.sector.length === 0 ? 'it faced the whole border' : !kept ? 'the border was shared out afresh' : !whole ? 'the stretches were mended' : lacks.length > 0 ? `it lacked ${lacks.join(' ')}` : 'a neighbour took over part of it', sector: sector.join(' ') });
      }
      // A theatre that is not the main effort holds, unless its armies outnumber the enemy there.
      // Power against power: the theatre's armies against the enemy's power near the border there.
      // With campaign plans, a theatre of another campaign (or none) needs twice the enemy's power
      // before it attacks: France holds the Alps while Germany is its war.
      let ours = 0;
      if (t !== main) for (const a of mine) for (const u of a.units) ours += power(u);
      const bar = campaignList.length > 0 && order(t) !== order(main) ? 2 : 1;
      // Defence plans: a country on the defensive (posture 'defend': outnumbered within reach, or
      // short of men) holds its main effort too, unless a campaign plan leads it there, and its
      // armies attack only to take back their own ground from a worn enemy (see planOffensive).
      const defending = postureOf(state, country) === 'defend' && (t !== main || rankOf(main) < 0);
      const holding = defending || (t !== main && ours < facingStrength(t) * bar);
      if (noting()) note(state.hour, country, army.id, 'army.theatre', { theatre: [...t.enemies].sort().join('+'), role: (t === main ? ' (main effort)' : '') + (holding ? (defending ? ' (holds: on the defensive)' : ' (holds)') : t === main ? '' : ' (may attack)') + (t.coming ? ', war to come' : ''), units: army.units.length, sector: sector.join(' ') });
      planOffensive(state, land, army, enemy !== '' ? [enemy, ...t.enemies.filter((e) => e !== enemy)] : t.enemies, round, commands, strategy, holding, t.coming, objectiveOf.get(army.id));
      planFallback(land, army, t.contacts, round.held, commands);
    });
    if (everyone.length > 1) {
      const moved = new Set<UnitId>();
      for (const c of commands) if (c.type === 'army.release' || c.type === 'army.assign') for (const u of c.units) moved.add(u);
      // A pair closing a ring takes over the formations standing at its shoulders too.
      for (const a of everyone) if (!mine.includes(a)) sectors.set(a.id, a.sector);
      for (const c of commands) if (c.type === 'army.front' && everyone.some((a) => a.id === c.army) && !mine.some((a) => a.id === c.army)) sectors.set(c.army, c.sector);
      commands.push(...exchangeFormations(state, land, country, everyone, sectors, moved));
    }
  }
  return commands;
}

/**
 * The neighbours a country at peace keeps an eye on: those holding a war goal on it or justifying
 * one, else the rivals its strategy file names.
 */
function borderThreats(state: GameState, land: LandData, country: CountryId, round: AiRound, strategy?: Strategy): { threats: CountryId[]; goal: (id: CountryId) => boolean; rivalMilli: number } {
  const habits = strategy?.habits;
  const held = round.held;
  const touching = new Set<CountryId>();
  for (const p of round.provincesOf.get(country) ?? []) for (const n of land.neighbours[p]!) if (held[n] !== country && held[n] !== '') touching.add(held[n]!);
  const goal = (id: CountryId) => {
    const p = state.politics[id];
    return !!(p?.warGoals.some((g) => g.target === country) || p?.justifying.some((j) => j.target === country));
  };
  const rivalMilli = habits?.rivalWatchMilli ?? 0;
  const rival = (id: CountryId) => rivalMilli > 0 && !friendsOf(state, country).has(id) && (strategy?.attitudes?.[id] ?? 0) <= (habits?.rivalWatchAttitude ?? -50);
  // A neighbour holding a war goal on it is the danger of the day: rivals are watched only while there is none
  // (Poland faced the Soviet border with both its armies when Germany, justifying a war on it, attacked).
  const pressing = [...touching].filter(goal);
  const threats = pressing.length > 0 ? pressing : [...touching].filter(rival);
  return { threats, goal, rivalMilli };
}

/** Whether a country has an army with a front against someone it is not at war with (`planHomecoming` looks closer). */
export function frontsLeftOver(state: GameState, country: CountryId, fighting: boolean): boolean {
  for (const id in state.armies) {
    const a = state.armies[id]!;
    if (a.owner === country && a.plan === 'front' && (a.enemy === '' ? !fighting : !atWar(state, country, a.enemy))) return true;
  }
  return false;
}

/**
 * After a war the computer's armies come home. An army whose front faces a country it is no longer
 * at war with, that it does not watch and is not about to fight, gives that front up: one army a day.
 * While the country is at war elsewhere the army is free for the next theatre and stands where it is;
 * at peace its formations ride home and spread over the country's own states, each to where the ground
 * has most to spare to feed it. (Before, nobody planned for a country once its war was over: a winner's
 * armies stood in the beaten country, facing it, for the rest of the game.)
 */
export function planHomecoming(state: GameState, land: LandData, country: CountryId, given?: AiRound, strategy?: Strategy, campaigns?: readonly Campaign[]): Command[] {
  if (!land.rules.operations || !strategy?.habits?.homecoming) return [];
  const round = roundFor(state, land, given);
  const peace = enemiesOf(round, country).size === 0;
  const today = Math.floor(state.hour / HOURS_PER_DAY);
  if (campaigns?.some((c) => buildingUpOn(c, today))) return [];
  const own = state.politics[country];
  const facing = new Set<CountryId>([...(own?.warGoals ?? []).map((g) => g.target), ...(own?.justifying ?? []).map((j) => j.target), ...borderThreats(state, land, country, round, strategy).threats]);
  const army = idsWhere(state.armies, (a) => a.owner === country && !a.invasion && a.plan === 'front' && (a.enemy === '' ? peace : !atWar(state, country, a.enemy) && !facing.has(a.enemy))).map((id) => state.armies[id]!)[0];
  if (!army) return [];
  const commands: Command[] = [{ type: 'army.clearPlan', country, army: army.id }];
  if (noting()) note(state.hour, country, army.id, 'army.home', { enemy: army.enemy === '' ? 'everyone' : army.enemy, how: peace ? 'it goes home' : 'it is free for another front' });
  if (!peace) return commands;
  const homes = land.stateIds.filter((id) => state.states[id]?.core === country && state.states[id]!.owner === country);
  const standing = new Map<string, number>();
  for (const id of round.unitsOf.get(country) ?? []) {
    const u = state.units[id]!, at = land.state[u.path[u.path.length - 1] ?? u.province]!;
    standing.set(at, (standing.get(at) ?? 0) + 1);
  }
  const room = new Map(homes.map((id) => [id, Math.max(1, supplyCapacityMilli(state, land, country, id))]));
  for (const unit of army.units.map((id) => state.units[id]).filter((u): u is UnitState => u !== undefined).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (unit.volunteerOf || homes.includes(land.state[unit.province]!) || state.landings?.some((l) => l.unit === unit.id)) continue;
    // Where one formation more leaves the ground most to spare.
    let best = '', bestLoad = Number.MAX_SAFE_INTEGER;
    for (const id of homes) {
      const load = Math.floor((((standing.get(id) ?? 0) + 1) * MILLI * MILLI) / room.get(id)!);
      if (load < bestLoad) { best = id; bestLoad = load; }
    }
    const to = land.provincesOfState[best]?.find((p) => round.held[p] === country);
    if (to === undefined) continue;
    const path = findPath(state, land, country, unit.formation, unit.province, to, 'friendly');
    // No way home over its own side's ground (an army across the sea): it stays.
    if (!path || path.length === 0 || path.length > land.rules.maxPathLength) continue;
    standing.set(best, (standing.get(best) ?? 0) + 1);
    commands.push({ type: 'unit.move', country, unit: unit.id, path, ...(railStepsOf(state, land, country, path, round.held) > 0 ? { rail: true } : {}) });
  }
  return commands;
}

/**
 * The computer's border watch, once a week for a country at peace: against a neighbour that holds
 * a war goal on it or is justifying one, it puts armies on that border (a front facing the
 * neighbour, with no offensive), enough to stand against `borderWatchMilli` of the neighbour's
 * formations. Port guards and the capital's guard stay where they are. When war comes, the
 * armies are already in place and the wartime planner takes them over.
 */
export function planBorderWatchOrders(state: GameState, land: LandData, country: CountryId, given?: AiRound, strategy?: Strategy, campaigns?: readonly Campaign[]): Command[] {
  const habits = strategy?.habits;
  const ops = land.rules.operations;
  if (!habits || !ops || habits.borderWatchMilli <= 0) return [];
  const round = roundFor(state, land, given);
  if (enemiesOf(round, country).size > 0) return [];
  // A campaign building up owns the armies (planArmyOrders gathers them on that border).
  const today = Math.floor(state.hour / HOURS_PER_DAY);
  if (campaigns?.some((c) => buildingUpOn(c, today))) return [];
  const { threats, goal, rivalMilli } = borderThreats(state, land, country, round, strategy);
  if (threats.length === 0) return [];
  // The most numerous threat first.
  const strength = (id: CountryId) => round.unitsOf.get(id)?.length ?? 0;
  threats.sort((a, b) => strength(b) - strength(a) || (a < b ? -1 : 1));
  const size = Math.max(1, Math.min(ops.maxUnitsPerArmy, offensiveOf(strategy).armyUnits));
  const armies = idsWhere(state.armies, (a) => a.owner === country).map((id) => state.armies[id]!);
  const commands: Command[] = [];
  const want = new Map(threats.map((t) => [t, Math.ceil((strength(t) * (goal(t) ? habits.borderWatchMilli : rivalMilli)) / MILLI)]));
  const facing = new Map<CountryId, ArmyState[]>(threats.map((t) => [t, []]));
  const free: ArmyState[] = [];
  for (const army of armies) {
    const list = army.plan === 'front' ? facing.get(army.enemy) : undefined;
    if (list) list.push(army);
    else free.push(army);
  }
  // Armies facing nobody who threatens it turn to face a threat still short of men.
  for (const t of threats) {
    let have = facing.get(t)!.reduce((n, a) => n + a.units.length, 0);
    while (have < want.get(t)! && free.length > 0) {
      const army = free.shift()!;
      commands.push({ type: 'army.front', country, army: army.id, enemy: t, sector: [] });
      facing.get(t)!.push(army);
      have += army.units.length;
    }
  }
  // Formations outside any army join those armies, then form new ones (their front comes next week).
  const inArmy = ownArmyOf(state, country);
  const guards = new Set(portGuards(state, land, country, inArmy, round).values());
  const landing = new Set((state.landings ?? []).map((l) => l.unit));
  const loose = ownUnits(state, round, country).filter((u) => !inArmy.has(u.id) && !guards.has(u.id) && !landing.has(u.id) && u.path.length === 0);
  let at = 0, count = armies.length;
  for (const t of threats) {
    let have = facing.get(t)!.reduce((n, a) => n + a.units.length, 0);
    for (const army of facing.get(t)!) {
      const room = Math.min(size - army.units.length, want.get(t)! - have);
      if (room <= 0 || at >= loose.length) continue;
      const units = loose.slice(at, at + room).map((u) => u.id);
      at += units.length;
      have += units.length;
      commands.push({ type: 'army.assign', country, army: army.id, units });
    }
    for (; have < want.get(t)! && at < loose.length && count < ops.maxArmiesPerCountry; count++) {
      const units = loose.slice(at, at + Math.min(size, want.get(t)! - have)).map((u) => u.id);
      at += units.length;
      have += units.length;
      commands.push({ type: 'army.create', country, units });
    }
  }
  return commands;
}

/**
 * Where the ground of an ally named in a campaign's `forward` list touches an enemy of that campaign
 * that has attacked the ally, and this country may march there: places its armies stand beside the
 * ally. Contacts already in `have` are left out.
 */
function forwardContacts(state: GameState, land: LandData, country: CountryId, campaigns: readonly Campaign[], enemies: ReadonlySet<CountryId>, round: AiRound, have: readonly Contact[]): Contact[] {
  const out: Contact[] = [];
  if (!campaigns.some((c) => (c.forward?.length ?? 0) > 0)) return out;
  const held = round.held;
  const friends = friendsOf(state, country);
  const seen = new Set(have.map((c) => `${c.own}>${c.foe}`));
  for (const c of campaigns) {
    for (const ally of c.forward ?? []) {
      if (!friends.has(ally) || ally === country) continue;
      const foes = new Set(c.enemies.filter((e) => enemies.has(e) && atWar(state, ally, e)));
      if (foes.size === 0) continue;
      for (const p of round.provincesOf.get(ally) ?? []) for (const n of land.neighbours[p]!) {
        if (!foes.has(held[n]!) || seen.has(`${p}>${n}`)) continue;
        seen.add(`${p}>${n}`);
        out.push({ own: p, foe: n, enemy: held[n]! });
      }
    }
  }
  return out;
}

/** Armour and motorised formations: the ones that break through and drive deep. */
/** Fast formations an army needs to drive a spearhead rather than press on a broad front. */
const SPEARHEAD_FAST = 3;

function isFast(state: GameState, land: LandData, id: UnitId): boolean {
  const unit = state.units[id];
  const type = unit ? formationRule(state, land, unit.formation)?.unitType : undefined;
  return type === 'armour' || type === 'motorised';
}

/**
 * A fallback line one province behind the army's part of the front, where its worn formations
 * rest and come back from (HoI4's armies are given one as a matter of course). It is drawn again
 * only once the front has moved on from most of it.
 */
function planFallback(land: LandData, army: ArmyState, contacts: readonly Contact[], held: CountryId[], commands: Command[]): void {
  const ops = land.rules.operations!;
  if (!ops.fallback) return;
  const sector = army.sector.length > 0 ? new Set(army.sector) : null;
  const front = new Set<ProvinceId>();
  for (const c of contacts) if (!sector || sector.has(land.state[c.own]!)) front.add(c.own);
  if (front.size === 0) return;
  const line = new Set<ProvinceId>();
  for (const p of front) {
    for (const n of land.neighbours[p]!) {
      if (front.has(n) || held[n] !== army.owner) continue;
      // Behind the front: no enemy (or anyone else's) ground next to it.
      if (land.neighbours[n]!.some((m) => held[m] !== army.owner)) continue;
      line.add(n);
    }
  }
  const wanted = [...line].sort((a, b) => a - b).slice(0, ops.maxLineProvinces);
  if (wanted.length === 0) return;
  const now = army.fallback ?? [];
  const keep = new Set(wanted);
  if (now.length > 0 && now.filter((p) => keep.has(p)).length * 2 >= now.length) return;
  commands.push({ type: 'army.fallback', country: army.owner, army: army.id, provinces: wanted });
}

/** Whether none of the country's other armies on a front stands nearer to a province (ties to the lowest ID). */
function nearestArmy(state: GameState, land: LandData, army: ArmyState, province: ProvinceId): boolean {
  const i = land.stateIndex[land.state[province]!]!;
  const far = (a: ArmyState) => {
    let lon = 0, lat = 0;
    for (const id of a.units) { const j = land.stateIndex[land.state[state.units[id]!.province]!]!; lon += land.stateLon[j] ?? 0; lat += land.stateLat[j] ?? 0; }
    const dx = Math.trunc(lon / a.units.length) - (land.stateLon[i] ?? 0), dy = Math.trunc(lat / a.units.length) - (land.stateLat[i] ?? 0);
    return dx * dx + dy * dy;
  };
  const mine = far(army);
  for (const id in state.armies) {
    const a = state.armies[id]!;
    if (a.owner !== army.owner || a.id === army.id || a.units.length === 0 || a.plan !== 'front') continue;
    const d = far(a);
    if (d < mine || (d === mine && a.id < army.id)) return false;
  }
  return true;
}

/**
 * The province of the army's own country's states that one of `foes` landed on (held, and cut off by land from any ground
 * that is not the army's country's), nearest the army's formations (0 when none): the computer clears a landing on its
 * coast before it strikes on into the enemy's ground.
 */
function ownGroundLost(state: GameState, land: LandData, army: ArmyState, foes: ReadonlySet<CountryId>, held: readonly CountryId[], waiting: (p: ProvinceId) => boolean): ProvinceId {
  if (army.units.length === 0) return 0;
  const at = (p: ProvinceId) => land.stateIndex[land.state[p]!]!;
  let lon = 0, lat = 0;
  for (const id of army.units) { const i = at(state.units[id]!.province); lon += land.stateLon[i] ?? 0; lat += land.stateLat[i] ?? 0; }
  lon = Math.floor(lon / army.units.length);
  lat = Math.floor(lat / army.units.length);
  // Only ground cut off from the enemy's side by land (a landing): ground taken over the border goes back as the front moves on.
  const ours = (q: ProvinceId) => state.states[land.state[q] ?? '']?.owner === army.owner;
  const landed = new Map<ProvinceId, boolean>();
  const cutOff = (start: ProvinceId) => {
    const known = landed.get(start);
    if (known !== undefined) return known;
    const patch = [start], seen = new Set([start]);
    let alone = true;
    for (let i = 0; i < patch.length && alone; i++) {
      for (const n of land.neighbours[patch[i]!]!) {
        if (seen.has(n)) continue;
        if (!ours(n)) { if (foes.has(held[n]!) || held[n] !== army.owner) { alone = false; break; } continue; }
        if (!foes.has(held[n]!)) continue;
        seen.add(n);
        patch.push(n);
      }
    }
    for (const q of seen) landed.set(q, alone);
    return alone;
  };
  let best = 0, bestKm = Number.MAX_SAFE_INTEGER;
  for (const p in state.control) {
    const province = Number(p);
    if (!foes.has(held[province]!) || !ours(province) || waiting(province) || !cutOff(province)) continue;
    const i = at(province), dx = (land.stateLon[i] ?? 0) - lon, dy = (land.stateLat[i] ?? 0) - lat;
    const far = dx * dx + dy * dy;
    if (far < bestKm || (far === bestKm && province < best)) { best = province; bestKm = far; }
  }
  return best;
}

/**
 * A counter-attack's target: the army's own country's province, held by one of `foes`, next to one
 * of its formations, when the enemy formations next to the army are worn below `counterWornMilli`
 * of their organisation on average. 0 when there is none (or counter-attacks are off).
 */
function counterTarget(state: GameState, land: LandData, army: ArmyState, foes: ReadonlySet<CountryId>, round: AiRound, habits?: Habits): number {
  const held = round.held;
  const worn = habits?.counterWornMilli ?? 0;
  if (worn <= 0) return 0;
  let target = 0, organisation = 0, count = 0;
  const seen = new Set<ProvinceId>();
  for (const id of army.units) for (const p of land.neighbours[state.units[id]!.province]!) {
    if (seen.has(p) || !foes.has(held[p] ?? '')) continue;
    seen.add(p);
    for (const id of round.unitsAt.get(p) ?? []) {
      const u = state.units[id];
      if (u && foes.has(u.owner)) { organisation += u.organisationMilli; count++; }
    }
    if (state.states[land.state[p] ?? '']?.owner === army.owner && (target === 0 || p < target)) target = p;
  }
  return target > 0 && count > 0 && organisation <= worn * count ? target : 0;
}

/** Average organisation, in thousandths, an army needs to go straight on to its next target (`momentumDays`). */
const ROLLING_ORGANISATION = 400;
/** Provinces deep into enemy ground, beyond the border, whose formations a holding theatre counts against it. */
const HOLD_DEPTH = 4;

function planOffensive(state: GameState, land: LandData, army: ArmyState, enemies: readonly CountryId[], round: AiRound, commands: Command[], strategy?: Strategy, holding = false, notYet = false, objective?: { province: ProvinceId; campaign: string }): void {
  const held = round.held;
  const ops = land.rules.operations!;
  const country = army.owner;
  // The arrow points at the enemy with the longest border here; odds count every enemy of the theatre.
  const enemy = enemies[0]!;
  // Behind history's schedule against this enemy, the army is bolder (src/sim/anchors.ts).
  const style = steeredOffensive(strategy, enemy);
  const foes = new Set(enemies);
  const waiting = (p: ProvinceId) => coolingDown(state, country, land.state[p] ?? '');
  // Its own ground that this theatre's enemies landed on is taken back first, nearest the army first: without this, Germany's
  // armies aimed at Paris while British and Indian formations landed in Lower Saxony and Mecklenburg stayed for years.
  const cutOff = ownGroundLost(state, land, army, foes, held, waiting);
  const homeLost = cutOff > 0 && style.clearNearest && !nearestArmy(state, land, army, cutOff) ? 0 : cutOff;
  const ownTarget = army.target > 0 && state.states[land.state[army.target] ?? '']?.owner === country;
  // The campaign's objective for this army (Historical play), once its own ground is clear.
  const goal = objective && homeLost === 0 && held[objective.province] !== country && !waiting(objective.province) ? objective.province : 0;
  // Its own ground that an enemy holds, aimed at by a counter-attack, stays the target until taken back.
  const retaking = ownTarget && foes.has(held[army.target] ?? '');
  // Still in its stride: it took its last target in the last few days, and it is not spent.
  let rested = 0;
  for (const id of army.units) rested += state.units[id]!.organisationMilli;
  const rolling = style.momentumDays !== undefined && army.tookHour !== undefined && state.hour - army.tookHour <= style.momentumDays * HOURS_PER_DAY && rested >= ROLLING_ORGANISATION * army.units.length;
  const offGoal = goal > 0 && army.target !== goal && land.state[army.target] !== land.state[goal] && !retaking;
  if (army.target === 0 || held[army.target] === country || (!army.executing && waiting(army.target)) || (homeLost > 0 && !ownTarget) || offGoal) {
    // The capital, unless an attack on it broke down lately; else the enemy's most industrial state it still holds that is not waited on.
    let target = homeLost > 0 ? homeLost : goal > 0 ? goal : state.countries[enemy]?.capital ?? 0;
    if (homeLost === 0 && goal === 0 && (target === 0 || held[target] !== enemy || waiting(target))) {
      target = 0;
      let best = -1;
      for (const id of sortedIds(state.states)) {
        const region = state.states[id]!;
        if (coolingDown(state, country, id)) continue;
        const first = land.provincesOfState[id]?.find((p) => held[p] === enemy);
        if (first === undefined) continue;
        const industry = region.workshops + region.arsenals;
        if (industry > best) { best = industry; target = first; }
      }
    }
    if (noting()) {
      const capital = state.countries[enemy]?.capital ?? 0;
      if (target === 0) note(state.hour, country, army.id, 'off.noTarget', { enemy });
      else note(state.hour, country, army.id, 'off.target', { target, why: target === homeLost ? `own ground held by ${held[target]}` : target === goal ? `objective of campaign ${objective!.campaign}` : target === capital ? `capital of ${enemy}` : `most industrial state of ${enemy} left` });
    }
    if (target === 0 || target === army.target) return;
    const fast = army.units.filter((u) => isFast(state, land, u)).length;
    commands.push({ type: 'army.arrow', country, army: army.id, target, style: fast >= SPEARHEAD_FAST ? 'spearhead' : 'broad' });
    if (!army.executing && rolling && !notYet && !holding && !shortOfMen(state, country, strategy) && !enemies.some((e) => heldBack(state, strategy, e))) {
      commands.push({ type: 'army.execute', country, army: army.id, on: true });
      if (noting()) note(state.hour, country, army.id, 'off.rolling', { target });
    }
    return;
  }
  // An army that has gathered its armour since its arrow was drawn attacks as a spearhead: all of it at one point.
  if (strategy?.habits?.armourSpearhead === true && army.style !== 'spearhead' && army.units.filter((u) => isFast(state, land, u)).length >= SPEARHEAD_FAST) {
    commands.push({ type: 'army.arrow', country, army: army.id, target: army.target, style: 'spearhead' });
  }
  // A war to come: the army stands on the border and builds its plan until the war begins.
  if (notYet) {
    if (army.executing) commands.push({ type: 'army.execute', country, army: army.id, on: false });
    if (noting()) note(state.hour, country, army.id, 'off.wait.war', { enemy });
    return;
  }
  let organisation = 0;
  for (const u of army.units) organisation += state.units[u]!.organisationMilli;
  organisation = army.units.length > 0 ? Math.floor(organisation / army.units.length) : 0;
  const short = shortOfMen(state, country, strategy);
  // History's waiting years (holdUntil in the strategy file): no offensive into the enemy's ground yet, only to take back its own.
  let doctrine = false;
  if (!holding && !(army.target > 0 && state.states[land.state[army.target] ?? '']?.owner === country) && enemies.some((e) => heldBack(state, strategy, e))) {
    holding = doctrine = true;
    if (noting()) note(state.hour, country, army.id, 'off.hold.doctrine', { enemy });
  }
  // For the diary: the pool and the least it wants before attacking.
  const men = () => {
    const own = state.countries[country]!;
    return { manpower: own.manpower, needed: Math.floor((own.recruitable * (strategy ? offensiveOf(strategy).minManpowerMilli : 0)) / MILLI) };
  };
  const facingHere = () => {
    let n = 0;
    const seen = new Set<ProvinceId>();
    for (const id of army.units) for (const p of land.neighbours[state.units[id]!.province]!) {
      if (seen.has(p)) continue;
      seen.add(p);
      for (const u of round.unitsAt.get(p) ?? []) if (foes.has(state.units[u]?.owner ?? '')) n++;
    }
    return n;
  };
  if (army.executing) {
    // Worn out: halt, rest and plan again, and leave that target alone for a while.
    if (organisation < 300) {
      commands.push({ type: 'army.execute', country, army: army.id, on: false });
      if (land.state[army.target]) commands.push({ type: 'ai.cooldown', country, target: land.state[army.target]!, days: style.cooldownDays });
      if (noting()) note(state.hour, country, army.id, 'off.halt.worn', { orgMilli: organisation, state: land.state[army.target] ?? '', days: style.cooldownDays });
    } else if (short || (holding && !retaking)) {
      commands.push({ type: 'army.execute', country, army: army.id, on: false });
      if (noting()) note(state.hour, country, army.id, short ? 'off.halt.short' : 'off.halt.holding', short ? men() : {});
    } else if (noting()) note(state.hour, country, army.id, 'off.running', { orgMilli: organisation, target: army.target });
    return;
  }
  // A front that only holds is careful: its formations go in only at good odds.
  const stance = (aggression: Aggression) => { if (army.aggression !== aggression) commands.push({ type: 'army.aggression', country, army: army.id, aggression }); };
  // Counter-attack (defence plans): a holding army takes back its own ground next to it once the
  // enemy facing it is worn out, as the Red Army struck back in the winters of 1941 and 1942.
  const counter = holding && !doctrine && !short && organisation >= 700 ? counterTarget(state, land, army, foes, round, strategy?.habits) : 0;
  if (counter > 0 && army.target !== counter && !retaking) {
    commands.push({ type: 'army.arrow', country, army: army.id, target: counter, style: 'broad' });
    if (noting()) note(state.hour, country, army.id, 'off.counter', { target: counter });
    return;
  }
  const countering = counter > 0 || (holding && retaking && counterTarget(state, land, army, foes, round, strategy?.habits) > 0);
  if (short || (holding && !countering)) stance('careful');
  // Too few men left to replace losses, or a front that only holds: hold the line.
  if (short || (holding && !countering) || organisation < 700) {
    if (noting()) {
      if (short) note(state.hour, country, army.id, 'off.hold.short', men());
      else if (holding && !doctrine) note(state.hour, country, army.id, 'off.hold.holding', { own: army.units.length, facing: facingHere() });
      else note(state.hour, country, army.id, 'off.hold.org', { orgMilli: organisation });
    }
    return;
  }
  // Wait for the plan to be built far enough (two-thirds by default), unless the odds are so
  // good that waiting only gives the enemy time (a rush, checked below).
  const planned = army.planningMilli * MILLI >= planningMaxMilli(ops, army) * style.planningMilli;
  // Then go if this army brings enough strength against what faces it, on the ground it would
  // fight over (terrain, general, plan and experience count, as the battle would count them).
  const armies = ownArmyOf(state, country);
  const near = new Set<ProvinceId>();
  for (const id of army.units) for (const n of land.neighbours[state.units[id]!.province]!) near.add(n);
  let attack = 0, defence = 0;
  const facing = new Map<ProvinceId, ProvinceId>();
  for (const p of [...near].sort((a, b) => a - b)) {
    const there: UnitState[] = [];
    for (const id of round.unitsAt.get(p) ?? []) {
      const u = state.units[id];
      if (u && foes.has(u.owner)) there.push(u);
    }
    if (there.length > 0) defence += estimatePower(state, land, there, p, false, armies);
    if (foes.has(held[p]!)) for (const n of land.neighbours[p]!) if (!facing.has(n)) facing.set(n, p);
  }
  for (const id of army.units) {
    const u = state.units[id]!;
    const into = facing.get(u.province);
    if (into !== undefined) attack += estimatePower(state, land, [u], into, true, armies);
  }
  if (attack === 0) {
    if (noting()) note(state.hour, country, army.id, 'off.wait.contact', { target: army.target });
    return;
  }
  // The one point where it stands best.
  if (style.pointOdds && defence > 0) {
    let bestAttack = 0, bestDefence = 0;
    // Only where its orders would let it attack: no farther from the target than its own ground.
    const hops = targetHopsOf(land, army.target, ops.targetSearchDepth);
    const far = (p: ProvinceId) => hops[p]! < 0 ? Number.MAX_SAFE_INTEGER : hops[p]!;
    for (const p of [...near].sort((a, b) => a - b)) {
      if (!foes.has(held[p]!)) continue;
      const there = (round.unitsAt.get(p) ?? []).map((id) => state.units[id]!).filter((u) => u && foes.has(u.owner));
      if (there.length === 0) continue;
      const coming = army.units.map((id) => state.units[id]!).filter((u) => land.neighbours[p]!.includes(u.province) && far(p) <= far(u.province));
      if (coming.length === 0) continue;
      const a = estimatePower(state, land, coming, p, true, armies, new Set(coming.map((u) => u.province)).size);
      const d = Math.max(1, estimatePower(state, land, there, p, false, armies));
      if (bestDefence === 0 || a * bestDefence > bestAttack * d) { bestAttack = a; bestDefence = d; }
    }
    if (bestDefence > 0) { attack = bestAttack; defence = bestDefence; }
  }
  // The Timeline layer's last resort counts in the army's own reckoning of its strength.
  const support = campaignAttack(state, country, foes);
  if (support > 0) attack = Math.trunc((attack * (MILLI + support)) / MILLI);
  let odds = countering ? Math.floor((style.oddsMilli * (strategy?.habits?.counterOddsMilli ?? MILLI)) / MILLI) : style.oddsMilli;
  if (land.air && round.wings) {
    // Our share of the sky over the target's state, against everyone we fight.
    const sky = airSupport(land.air, round.wings.get(land.state[army.target] ?? ''), [country], [...foes], state).shareMilli;
    if (sky < style.skyMilli) odds = style.oddsUnderEnemySkyMilli;
  }
  // Luck: each army's sense of good enough odds wanders a little from month to month, so a close
  // call goes one way in one game and the other way in the next.
  const luck = strategy?.habits?.luckMilli ?? 0;
  if (luck > 0) odds = Math.floor((odds * (MILLI - luck + aiLuck(state, country, `odds:${army.id}`, 2 * luck + 1))) / MILLI);
  // Balanced or rush, as the odds stand: an army that far outmatches what faces it goes without
  // waiting for its plan. (Being more careful when outnumbered overall was tried and dropped:
  // the posture counts formations worldwide, so Japan, facing China's many formations, stopped
  // taking Beijing.)
  const rushOdds = strategy?.habits?.rushOddsMilli ?? 0;
  // A counter-attack goes at once: the chance passes as the enemy rests.
  const rush = countering || rolling || (rushOdds > 0 && attack * MILLI * MILLI >= defence * odds * rushOdds);
  // An attacking army is balanced: its formations go in where they match what faces them. (Bold,
  // going in everywhere whatever the odds, was tried for armies far stronger than their enemy and
  // dropped: they bled on forts and rivers, Japan's army wasted away in China and Helsinki fell.)
  stance('balanced');
  const good = attack * MILLI >= defence * odds;
  if ((planned || rush) && good) commands.push({ type: 'army.execute', country, army: army.id, on: true });
  if (noting()) {
    const figures = { attack, defence, oddsMilli: odds, target: army.target };
    if ((planned || rush) && good) note(state.hour, country, army.id, 'off.go', { ...figures, rush: rush && !planned ? ' (rush)' : '' });
    else if (!good) note(state.hour, country, army.id, 'off.wait.odds', figures);
    else note(state.hour, country, army.id, 'off.wait.plan', { ...figures, planMilli: army.planningMilli, needMilli: Math.floor((planningMaxMilli(ops, army) * style.planningMilli) / MILLI) });
  }
}

/**
 * The computer's high command, weekly in wartime: it makes the general of its largest army a
 * field marshal, then spends command power on an all-out attack for an army whose offensive runs.
 */
export function planCommandOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  const cmd = land.rules.operations?.command;
  const have = state.countries[country]?.commandMilli ?? 0;
  if (!cmd || have < Math.min(cmd.promoteCostMilli, ...Object.values(cmd.orders).map((o) => o.costMilli))) return [];
  const mine = idsWhere(state.armies, (a) => a.owner === country && a.units.length > 0).map((id) => state.armies[id]!);
  if (mine.length === 0) return [];
  if (have >= cmd.promoteCostMilli) {
    const plain = mine.filter((a) => !a.general.fieldMarshal).sort((a, b) => b.units.length - a.units.length || (a.id < b.id ? -1 : 1))[0];
    if (plain && !mine.some((a) => a.general.fieldMarshal)) return [{ type: 'army.promote', country, army: plain.id }];
  }
  const order = Object.keys(cmd.orders).sort().find((id) => (cmd.orders[id]!.attackMilli ?? 0) > 0);
  if (!order || have < cmd.orders[order]!.costMilli) return [];
  const attacking = mine.filter((a) => a.executing && !a.order).sort((a, b) => b.units.length - a.units.length || (a.id < b.id ? -1 : 1))[0];
  return attacking ? [{ type: 'army.order', country, army: attacking.id, order }] : [];
}

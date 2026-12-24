import { foesOf, inAnyWar } from './warlist';
import { tally } from './ledger';
import { note, noting } from './diary';
import { randomInt } from './rng';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { warSupportEffect, type PoliticsRules } from './politics';
import type { IntelRules } from './intel';
import { airLifts, airSupport, wingsByTarget, type AirRules, type AirSupport, type WingState } from './air';
import { carrierAirMilli, seaWeatherMilli, weathered, type FleetState, type NavyRules } from './navy';
import { admiralBonus, mineRaidMilli, type AdmiralRecord } from './missions';
import { techBonus, withBonus } from './research';
import type { PeaceRules } from './peace';
import { modifierOf } from './agenda';
import { campaignAttack } from './strategy';
import { armyBonusMilli, armyOfUnits, experienceBonusMilli, generalLearns, generalLearnsLogistics, logisticsCuts, type ArmyState, type FoughtKind, type Commander, type OperationRules } from './operations';
import { weatherAt, type RiverSize, type TerrainRules, type UnitType, type Weather } from './terrain';
import { dateFromHour } from './calendar';
import type { ProvinceId, Terrain, WorldMap } from './world';
import type { EventsData } from './events';
import type { LandingRules } from './landings';
import type { WartimeRules } from './wartime';
import { gainExperience, type ExperiencePoolRules } from './experience';
import { deriveFormation, formationRule, type Composition, type DesignRules, type FormationEffect, type ManpowerRules, type PartRule, type TrainingRules } from './formations';

export type FormationId = string;
export type UnitId = string;

/** The numbers of a Formation design, worked out from its battalions (see formations.ts). */
export interface FormationRule {
  /** Which row of the terrain rules applies to it. */
  unitType: UnitType;
  /** Kilometres a day on plains with no river in the way. */
  speedKmPerDay: number;
  /** Men at full strength. */
  men: number;
  /** Strength when attacking and when defending. The attack is soft attack: fire against men. */
  attack: number;
  /** Hard attack: fire against armour. Against an armoured enemy a formation keeps only the share of its strength its hard attack can bring (see `hardAttackMilli`). Absent = 0. */
  hardAttack?: number;
  defence: number;
  /** How much of the front it takes up. */
  width: number;
  /** Equipment it holds at full strength. Lost strength is rebuilt from the country's stockpile of these. */
  equipment: Record<string, number>;
  /** Oil it burns a day on the march or in battle, in tonnes. Without fuel it fights at `supply.outOfFuelMilli`. */
  fuelDailyTonnes?: number;
  /** How much of it is armoured, in thousandths (tanks high, infantry none). Armour shrugs off fire the enemy cannot pierce. */
  hardnessMilli?: number;
  /** How well it can knock out armour, in thousandths (anti-tank guns and tanks high). */
  piercingMilli?: number;
  /** Average organisation of its parts. Higher loses organisation more slowly in battle. */
  organisation: number;
  /** Supply it uses, in thousandths of a standard division. */
  supplyMilli: number;
  /** Days a new one spends in training. */
  trainingDays: number;
  /** What its support companies do beyond their numbers, in thousandths (see `FormationEffect` in formations.ts). */
  effects?: Partial<Record<FormationEffect, number>>;
  /** How well it keeps an attack going under fire: the sum of its parts' breakthrough. Absent = 0. */
  breakthrough?: number;
  /** Share of its equipment that keeps working, in thousandths. Absent = the rules' reference (combat.reliability). */
  reliabilityMilli?: number;
}

export interface ConvoyRules {
  /** Thousandths of a convoy sunk each day by one enemy submarine, or one other warship, in a zone of the route. */
  raidPerSubmarineMilli: number;
  /** At most this share of the convoys sailing a route is sunk in one zone in a day, in thousandths. */
  maxDailyShareMilli?: number;
  raidPerShipMilli: number;
  /** Raiding cancelled by each of the route owner's own screens in the zone. */
  escortPerScreenMilli: number;
}

export interface SupplyRules {
  /** Formations a state feeds with no infrastructure at all. */
  baseCapacity: number;
  capacityPerInfrastructure: number;
  /** Formations more a state feeds for a country that holds a commercial port in it. Absent: none. */
  portCapacity?: number;
  /**
   * Formations fight on what they were fed at midnight, carried with them for the day. Absent or false: a
   * battle works out the supply of every country in it afresh each hour.
   */
  carriedDaily?: boolean;
  /** Share of capacity available in a state owned by someone else. */
  foreignGroundMilli: number;
  /**
   * Friends share a state's roads: the formations of allies and subjects in one state draw on one
   * capacity (the largest any of them has there), each line getting its share by need. Absent: each
   * country has the state's whole capacity to itself, so three allies in one state fed three armies.
   */
  sharedByFriends?: boolean;
  /** Below this, formations waste away and get no reinforcements. */
  lowSupplyMilli: number;
  attritionDailyMilli: number;
  /** Short supply never wears a formation down below this strength: the core that is left lives off the country. Absent: down to nothing. */
  attritionFloorMilli?: number;
  /**
   * A small pocket starves: formations encircled on a stretch of at most `maxProvinces` provinces and
   * fed under `lowSupplyMilli` lose `strengthDailyMilli` a day, below the attrition floor, and surrender
   * under `surrenderBelowMilli`. Absent: pockets only waste down to the floor.
   */
  pocket?: { maxProvinces: number; strengthDailyMilli: number; surrenderBelowMilli: number; friends?: boolean };
  /** A formation with no supply at all attacks at this share of its strength. */
  minCombatMilli: number;
  /** ...and defends at this share: men dug in with what they carry hold better than they attack. Absent: minCombatMilli. */
  minDefenceMilli?: number;
  /** Share of capacity that reaches a state with no link to the capital. */
  cutOffMilli: number;
  /** Share that gets ashore where the far end of a sea link has no port. */
  noPortMilli: number;
  /** Convoys a sea link ties up for each formation it feeds, plus more for each 1,000 km of route. */
  convoysPerFormation: number;
  convoysPer1000Km: number;
  /** Winter and mud: strength a formation loses a day standing in snow, and a vehicle formation in mud, at war, in thousandths; cut by kind of formation. Absent: weather wears no one down. */
  weatherAttrition?: { snowDailyMilli: number; mudVehicleDailyMilli: number; unitTypeCutMilli: Record<string, number> };
  /** Strength a fully supplied formation can rebuild in a day. */
  reinforceDailyMilli: number;
  /** Share of strength formations that burn fuel keep when their country's oil is gone, in thousandths. */
  outOfFuelMilli?: number;
  /** Oil an air wing on a mission burns a day, in tonnes. Air support halves without it. */
  wingFuelDailyTonnes?: number;
}

export interface CombatRules {
  /** Battle experience: gained by a formation each hour it fights, and the attack and defence it adds when full, in thousandths. */
  experience?: { gainHourlyMilli: number; maxBonusMilli: number };
  /** Organisation both sides lose each hour at equal strength, in thousandths. */
  baseOrgLossMilli: number;
  maxOrgLossMilli: number;
  /**
   * How a side's loss grows with the other side's power over its own. Absent: in proportion, so
   * the two sides' losses differ by the square of the ratio and the stronger side nearly always
   * wins. 'root': with the square root of the ratio, so the losses differ by the ratio itself: a
   * weaker attacker still wears the defender down, and fresh waves can break a line in time.
   */
  lossCurve?: 'root';
  /** Each hour a side's loss in a battle moves by up to this share either way, by the seeded dice. */
  luckMilli?: number;
  /**
   * The fortunes of battle: when a battle begins and every `hours` after, each side draws a
   * fortune between -milli and +milli that holds until the next draw. A side in fortune loses
   * that much less organisation. Unlike the hourly luck it does not average out within a day,
   * so a close battle can go either way while a lopsided one cannot.
   */
  fortune?: { hours: number; milli: number };
  /**
   * A beaten formation chased down: a defender that breaks again within `hours` of falling back,
   * before it could rally, is routed and surrenders like one cut off. Absent = it always falls back.
   */
  rout?: { hours: number };
  /**
   * A position gives way as a whole: once `brokenShareMilli` of the formations that held a province
   * have broken in the battle for it, the rest fall back too, whatever organisation they have left
   * (kept in `GameState.strain` while the battle lasts). Absent: each formation holds until it breaks
   * itself, so the deepest stack must be ground down to its last formation.
   */
  collapse?: { brokenShareMilli: number };
  /**
   * Attackers press forward while they fight: each hour of a battle they gain this share of an hour's
   * march towards the province they attack, stopping one hour short of entering it while any enemy
   * formation stands there. When the defenders break, the attackers are in at once and can catch them
   * before they rally. Absent = the march begins only once the province is empty.
   */
  advanceInBattleMilli?: number;
  /**
   * Formations that fought on a battle's front last hour keep their place until they break, as
   * in a real line: the reserve steps in only where a formation gives way. Without it the front is
   * picked afresh each hour by strength, so worn formations slip into the reserve, rest there in a
   * day and come back, and a deep stack of defenders can never be broken.
   */
  holdFront?: boolean;
  /**
   * A beaten formation that falls back loses men and kit on the way: `lossMilli` of its strength,
   * or `caughtLossMilli` when at least `fastShareMinMilli` of the attackers engaged move at
   * `fastKmPerDay` or more and run it down. One left below `surrenderBelowMilli` of its strength
   * gives up instead. The attackers take the usual share of what it leaves behind. Absent =
   * falling back costs nothing.
   * `depth`: how many provinces a broken formation may fall back over its side's ground (absent: 2).
   * With 1 it goes to the next province or nowhere, and a province the enemy is marching into is no
   * way out: a formation with every way out held or being entered is destroyed.
   */
  retreat?: { lossMilli: number; caughtLossMilli: number; fastKmPerDay: number; fastShareMinMilli: number; surrenderBelowMilli: number; depth?: number };
  /** Strength lost for each point of organisation lost, in thousandths. */
  strengthLossShareMilli: number;
  /** Organisation regained each day out of battle. */
  orgRecoveryDailyMilli: number;
  /** Terrain and rivers never cut a formation's strength below this share. */
  minModifierMilli: number;
  /**
   * Armour: a side's losses are cut by its hardness times the share of it the enemy cannot pierce,
   * times this, in thousandths. Fully armoured against an enemy with no anti-tank, losses fall by this share.
   */
  armourCutMilli?: number;
  /** Defence added per fort level for the state owner's formations defending there, in thousandths. */
  fortDefencePerLevelMilli?: number;
  /** Equipment capture: the share of the equipment a side loses in battle that the leading country of the other side takes, in thousandths. Absent: none. */
  capture?: { shareMilli: number };
  /** Air support for the owner's enemies cut per anti-aircraft level over the state, in thousandths. */
  antiAirPerLevelMilli?: number;
  /** Digging in: a formation that stands still defends better, `dailyMilli` more each day up to `maxMilli`, and starts again when it moves. */
  digIn?: { dailyMilli: number; maxMilli: number };
  /** Stacking: each formation of a side in the province beyond `freeFormations` cuts the strength of all that side's formations there by `perFormationMilli`, up to `maxMilli`. */
  stacking?: { freeFormations: number; perFormationMilli: number; maxMilli: number };
  /** Flanking: the attackers' combat width grows by `perProvinceMilli` of the ground's width for each province they attack from beyond the first, up to `maxExtraProvinces`. */
  flanking?: { perProvinceMilli: number; maxExtraProvinces: number };
  /** A side holding less than this share of the air attack over a battle fights weaker, by up to `lowAirPowerLossMilli` at none. In thousandths. */
  lowAirShareBelowMilli?: number;
  lowAirPowerLossMilli?: number;
  /** The most that ground, forts, Conditions, the general and the plan together add to a formation's attack or defence, in thousandths. Absent: no cap. */
  maxBonusMilli?: number;
  /** Breakthrough: a side's breakthrough per width of front above `referencePerWidthMilli` cuts the organisation it loses attacking, `perPointMilli` per thousandth, up to `maxCutMilli`. Absent: none. */
  breakthrough?: { referencePerWidthMilli: number; perPointMilli: number; maxCutMilli: number };
  /** Night, from `startHour` to `endHour` local time: attackers fight `attackMilli` weaker and air support changes by `airMilli`. Absent: no night. */
  night?: { startHour: number; endHour: number; attackMilli: number; airMilli: number };
  /** Warships offshore fire on a coastal battle: points per ship by class (others: `otherPerAttackMilli` of their attack; classes in `none` give nothing), each cutting the enemy's strength by `perPointMilli`, up to `maxMilli`. Absent: none. */
  shoreBombardment?: { byClass: Record<string, number>; otherPerAttackMilli: number; none: string[]; perPointMilli: number; maxMilli: number };
  /** Reliability below `referenceMilli` makes attrition worse by `attritionScaleMilli` per thousandth, and vehicles break down on the march at war, `breakdownPerMilli` of their unreliability a day. Absent: equipment never fails. */
  reliability?: { referenceMilli: number; attritionScaleMilli: number; breakdownPerMilli: number };
}

/** A formation's reliability, in thousandths. */
export function reliabilityOf(combat: CombatRules, rule: FormationRule | undefined): number {
  return rule?.reliabilityMilli ?? combat.reliability?.referenceMilli ?? MILLI;
}

/** What reliability does to attrition, in thousandths (MILLI = no change, more when unreliable). */
export function unreliableScaleMilli(combat: CombatRules, rule: FormationRule | undefined): number {
  const r = combat.reliability;
  if (!r) return MILLI;
  return Math.max(0, MILLI + Math.floor(((r.referenceMilli - reliabilityOf(combat, rule)) * r.attritionScaleMilli) / MILLI));
}

/** The local hour, 0 to 23, at a state's centre: an hour for every 15 degrees east of Greenwich. */
export function localHour(state: GameState, land: LandData, stateId: string): number {
  const index = land.stateIndex[stateId];
  const lon = index === undefined ? 0 : land.stateLon[index]!;
  const offset = Math.floor((lon + 750) / 1500);
  return (((state.hour + offset) % 24) + 24) % 24;
}

/** Whether it is night at a province now (combat.night). */
export function isNight(state: GameState, land: LandData, province: ProvinceId): boolean {
  const night = land.rules.combat.night;
  if (!night) return false;
  const h = localHour(state, land, land.state[province] ?? '');
  return night.startHour > night.endHour ? h >= night.startHour || h < night.endHour : h >= night.startHour && h < night.endHour;
}

/**
 * A formation's combined multiplier from ground, rivers, forts, Conditions, the general, the plan
 * and experience, in thousandths, held to the cap (`combat.maxBonusMilli`). Every bonus to attack or
 * defence a formation carries into battle goes through here, so new ones are capped too.
 * Returns the multiplier and how much the cap took off.
 */
export function cappedBonusMilli(combat: CombatRules, multiplierMilli: number): { milli: number; cutMilli: number } {
  const most = combat.maxBonusMilli === undefined ? multiplierMilli : MILLI + combat.maxBonusMilli;
  return multiplierMilli > most ? { milli: most, cutMilli: multiplierMilli - most } : { milli: multiplierMilli, cutMilli: 0 };
}

/** Strategic redeployment: formations ride the train across their own country. */
export interface RedeployRules {
  /** Kilometres a day by train, whatever the ground or the weather: the fastest it goes. */
  kmPerDay: number;
  /** When set, the train goes this many km a day for each level of infrastructure of the state it
   * runs into, up to kmPerDay; a state with none has no railway to ride. */
  kmPerInfrastructure?: number;
  /** A march the armies' plans send by train only when it is at least this many provinces long. */
  minSteps: number;
  /** A planned march begun on foot (the enemy stood near its first steps) takes the train from the first
   * province where one runs. Absent or false = what sets out on foot walks the whole way. */
  boardOnTheWay?: boolean;
}

/** Whether a formation of `owner` may ride the train on ground held by `holder`: its own, or an ally's or subject's it may march through (HoI4 lets strategic redeployment run on allied ground). */
export const railGround = (state: GameState, owner: CountryId, holder: CountryId | undefined) => holder !== undefined && (holder === owner || state.diplomacy?.access?.[`${owner}>${holder}`] === 1);

/** Whether ground held by `holder` is on a formation of `owner`'s side: its own, or an ally's or subject's it may march through and is not at war with. */
export const friendlyGround = (state: GameState, owner: CountryId, holder: CountryId | undefined) => railGround(state, owner, holder) && (holder === owner || !atWar(state, owner, holder!));

/** Every country on `country`'s side whose ground its formations may use, itself included. */
export function friendsOf(state: GameState, country: CountryId): Set<CountryId> {
  const out = new Set<CountryId>([country]);
  const access = state.diplomacy?.access;
  if (!access) return out;
  const prefix = `${country}>`;
  for (const key in access) if (key.startsWith(prefix)) { const host = key.slice(prefix.length); if (state.countries[host] && !atWar(state, country, host)) out.add(host); }
  return out;
}

/** `friendsOf` for many countries from one pass over the access list: the same sets, each worked out when first asked for. */
export function friendsFinder(state: GameState): (country: CountryId) => Set<CountryId> {
  let hosts: Map<CountryId, CountryId[]> | undefined;
  const sides = new Map<CountryId, Set<CountryId>>();
  return (country) => {
    let out = sides.get(country);
    if (out) return out;
    if (!hosts) {
      hosts = new Map();
      for (const key in state.diplomacy?.access ?? {}) {
        const at = key.indexOf('>'), guest = key.slice(0, at), list = hosts.get(guest);
        if (list) list.push(key.slice(at + 1));
        else hosts.set(guest, [key.slice(at + 1)]);
      }
    }
    sides.set(country, (out = new Set([country])));
    for (const host of hosts.get(country) ?? []) if (state.countries[host] && !atWar(state, country, host)) out.add(host);
    return out;
  };
}

/** How fast the train runs into province `p` (km a day; 0: no railway there). */
export function railKmPerDay(state: GameState, land: LandData, rail: RedeployRules, p: ProvinceId): number {
  if (rail.kmPerInfrastructure === undefined) return rail.kmPerDay;
  const region = state.states[land.state[p] ?? ''];
  return Math.min(rail.kmPerDay, rail.kmPerInfrastructure * (region?.infrastructure ?? 0));
}

/**
 * How many of the first steps of a path a formation may take by train: steps into provinces its
 * country or an ally holds (`railGround`), with railways, and with no enemy formation in them or next door (the train stops short of the
 * fighting; the rest is walked). `standing` is every formation by province, when the caller has it.
 */
export function railStepsOf(state: GameState, land: LandData, owner: CountryId, path: readonly ProvinceId[], held?: readonly CountryId[], standing?: ReadonlyMap<ProvinceId, readonly UnitState[]>): number {
  const rail = land.rules.redeploy;
  if (!rail || path.length === 0) return 0;
  const holder = (p: ProvinceId) => (held ? held[p] : controllerOf(state, land, p));
  const at = standing ?? unitsByProvince(state);
  const enemyAt = (p: ProvinceId) => at.get(p)?.some((u) => u.owner !== owner && atWar(state, owner, u.owner)) ?? false;
  let n = 0;
  for (const p of path) {
    if (!railGround(state, owner, holder(p)) || railKmPerDay(state, land, rail, p) <= 0 || enemyAt(p) || land.neighbours[p]!.some(enemyAt)) break;
    n++;
  }
  return n;
}

/** Balance numbers for armies, loaded from data/rules/land.json. */
export interface LandRules {
  maxUnitsPerCountry: number;
  /** Longest march, in provinces, one order may hold. Keeps saved games bounded. */
  maxPathLength: number;
  /** Moving by train over its own ground, away from the enemy. Absent = no trains. */
  redeploy?: RedeployRules;
  /** The standard designs' numbers. Not in land.json: worked out by `buildLandData` from `standardFormations`. */
  formations: Record<FormationId, FormationRule>;
  battalions: Record<string, PartRule>;
  support: Record<string, PartRule>;
  /** Which part's terrain row a design takes: the first in this list that any of its parts has. */
  unitTypePriority: string[];
  /** Designs every country can use from the start. Their IDs are those of the 1936 armies. */
  standardFormations: Record<FormationId, Composition>;
  designs: DesignRules;
  training: TrainingRules;
  manpower: ManpowerRules;
  combat: CombatRules;
  supply: SupplyRules;
  convoys: ConvoyRules;
  /** Armies and Operations. Without them there are no battle plans. */
  operations?: OperationRules;
  /** Volunteers and governments in exile (wartime.ts). Without it there are none. */
  wartime?: WartimeRules;
  /** Landings from the sea and by parachute. Without them there are none. */
  landings?: LandingRules;
  /** Army, navy and air experience (experience.ts). Without it there is none and designs are free. */
  experiencePools?: ExperiencePoolRules;
}

/** One formation on the map. */
export interface UnitState {
  id: UnitId;
  owner: CountryId;
  formation: FormationId;
  province: ProvinceId;
  /** Share of its full strength in men and equipment, in thousandths. */
  strengthMilli: number;
  /** Readiness to fight, in thousandths. At zero the formation breaks. */
  organisationMilli: number;
  /** The last hour it fought, or -1. Organisation only returns after a day of quiet. */
  lastCombatHour: number;
  /** The share of its supply it was fed at the last midnight, in thousandths, when that was not all of it (supply.carriedDaily). */
  fedMilli?: number;
  /** Provinces still to march through, nearest first. Empty when standing still. */
  path: ProvinceId[];
  /** Thousandths of an hour already marched towards the next province. */
  progressMilli: number;
  /** Battle experience, 0 to 1000: gained in combat, thinned out by replacements. Absent = none. */
  experienceMilli?: number;
  /** Defence gained by standing still, in thousandths (see `combat.digIn`). Gone when the formation moves. Absent = none. */
  dugInMilli?: number;
  /** The hour it last broke in battle and fell back (see `combat.rout`). Absent = never. */
  brokenHour?: number;
  /** The first steps of its path, this many, go by train (`redeploy`). Absent = all on foot. */
  railSteps?: number;
  /** Its march was ordered by its army's plan, not by hand: the plan may send it elsewhere. */
  planned?: true;
  /** The country that sent this formation to fight for its owner. It goes home when the owner's wars end. */
  volunteerOf?: CountryId;
  /** With `volunteerOf`: lent by an ally at war as an expeditionary force (src/sim/relations.ts), not a volunteer. */
  expedition?: true;
  /** The fallen country whose soldiers these are, fighting on under their host. They go home when it is freed. */
  exileOf?: CountryId;
}

/**
 * Everything about the ground that armies need, prepared once from the map.
 * It never changes during a game, so it is not part of GameState.
 * Lists are indexed by province ID; position 0 is unused.
 */
export interface LandData {
  rules: LandRules;
  terrainRules: TerrainRules;
  terrain: Terrain[];
  state: string[];
  neighbours: ProvinceId[][];
  km: number[][];
  /** For each neighbour: 0 no river, 1 river, 2 great river. */
  river: number[][];
  provincesOfState: Record<string, ProvinceId[]>;
  /** For each province: the sea zone it looks out on, or 0. */
  seaOf: number[];
  /** Sea zones each state's coast touches, in order. States with no coast are left out. */
  stateSeas: Record<string, number[]>;
  /** States by number, for quick searches: the number of each state ID, and the states each one touches. */
  stateIndex: Record<string, number>;
  stateIds: string[];
  stateNeighbours: number[][];
  /** For each sea zone (by ID; entry 0 is unused): the zones it touches and the kilometres to each. */
  seaNeighbours: number[][];
  seaKm: number[][];
  /** For each sea zone (by ID): its latitude in hundredths of a degree, for sea weather (navy.ts). */
  seaLat: number[];
  /** For each sea zone (by ID): the states whose coast touches it, in order (radar, src/sim/missions.ts). */
  seaStates: string[][];
  /** Navy rules. Without them fleets cannot sail. */
  navy?: NavyRules;
  /** The middle of each state, by state number, in hundredths of a degree. */
  stateLon: number[];
  stateLat: number[];
  /** Air rules. Without them nothing flies. */
  air?: AirRules;
  /** Intelligence rules. Without them no one spies. */
  intel?: IntelRules;
  /** Rules for surrender, peace and occupation. Without them wars never end on their own. */
  peace?: PeaceRules;
  /** Generals on record for each country, for its armies in turn. */
  commanders?: Record<CountryId, Commander[]>;
  /** Admirals on record by country, in the order their navies give them fleets (data/history/admirals_1936.csv). */
  admirals?: Record<CountryId, AdmiralRecord[]>;
  /** Historical events and decisions (data/rules/events.json). Without them none fire. */
  events?: EventsData;
  /** Politics rules, so events can call allies to arms. Without them event wars call nobody. */
  politicsRules?: PoliticsRules;
}

/** Optional rule books for the systems added after the land war. Any left out are switched off. */
export interface ExtraRules {
  intel?: IntelRules;
  peace?: PeaceRules;
}

export function buildLandData(world: WorldMap, rules: LandRules, terrainRules: TerrainRules, navy?: NavyRules, air?: AirRules, extra: ExtraRules = {}): LandData {
  const formations: Record<FormationId, FormationRule> = {};
  for (const id of Object.keys(rules.standardFormations ?? {}).sort()) formations[id] = deriveFormation(rules, rules.standardFormations[id]!);
  rules = { ...rules, formations };
  const land: LandData = { rules, terrainRules, terrain: ['plains'], state: [''], neighbours: [[]], km: [[]], river: [[]], provincesOfState: {}, stateIndex: {}, stateIds: [], stateNeighbours: [], seaOf: [0], stateSeas: {}, seaNeighbours: [[]], seaKm: [[]], seaLat: [0], seaStates: [[]], navy, stateLon: [], stateLat: [], air, ...extra };
  for (const sea of world.seas ?? []) {
    land.seaNeighbours[sea.id] = sea.neighbours;
    land.seaKm[sea.id] = sea.km;
    land.seaLat[sea.id] = sea.lat ?? 0;
    land.seaStates[sea.id] = [];
  }
  for (const s of world.states) land.provincesOfState[s.id] = [...s.provinces].sort((a, b) => a - b);
  for (const p of world.provinces) {
    land.terrain[p.id] = p.terrain;
    land.state[p.id] = p.state;
    land.neighbours[p.id] = p.neighbours;
    land.km[p.id] = p.km;
    land.seaOf[p.id] = p.sea ?? 0;
    if (p.sea && p.sea > 0) {
      const seas = (land.stateSeas[p.state] ??= []);
      if (!seas.includes(p.sea)) { seas.push(p.sea); seas.sort((a, b) => a - b); }
    }
    land.river[p.id] = p.neighbours.map((n) => p.rivers.find(([other]) => other === n)?.[1] ?? 0);
  }
  land.stateIds = Object.keys(land.provincesOfState).sort();
  for (const id of land.stateIds) for (const sea of land.stateSeas[id] ?? []) (land.seaStates[sea] ??= []).push(id);
  land.stateIds.forEach((id, i) => { land.stateIndex[id] = i; });
  land.stateNeighbours = land.stateIds.map(() => []);
  land.stateLon = land.stateIds.map(() => 0);
  land.stateLat = land.stateIds.map(() => 0);
  for (const s of world.states) {
    land.stateLon[land.stateIndex[s.id]!] = s.lon ?? 0;
    land.stateLat[land.stateIndex[s.id]!] = s.lat ?? 0;
  }
  for (const p of world.provinces) {
    const a = land.stateIndex[p.state]!;
    for (const n of p.neighbours) {
      const b = land.stateIndex[land.state[n]!]!;
      if (a !== b && !land.stateNeighbours[a]!.includes(b)) land.stateNeighbours[a]!.push(b);
    }
  }
  for (const list of land.stateNeighbours) list.sort((x, y) => x - y);
  return land;
}

/** The causes behind the time one step of a march takes. Shown to the player. */
export interface StepCost {
  km: number;
  /** Hours on plains with no river, in thousandths. */
  baseHoursMilli: number;
  terrain: Terrain;
  terrainCostMilli: number;
  river: RiverSize | null;
  riverCostMilli: number;
  /** The time the step really takes, in thousandths of an hour. */
  hoursMilli: number;
}

/**
 * How long a formation takes to march from a province into a neighbouring one, or null if they do not touch.
 * `formation` is a design's numbers (`formationRule`), or the ID of a standard design.
 */
export function stepCost(land: LandData, formation: FormationId | FormationRule | undefined, from: ProvinceId, to: ProvinceId): StepCost | null {
  const rule = typeof formation === 'string' ? land.rules.formations[formation] : formation;
  const index = land.neighbours[from]?.indexOf(to) ?? -1;
  if (!rule || index < 0) return null;
  const km = land.km[from]![index]!;
  const terrain = land.terrain[to]!;
  const own = land.terrainRules.unitTypes[rule.unitType];
  // Nothing moves faster than twice normal speed, whatever bonuses stack up.
  const terrainCostMilli = Math.max(500, land.terrainRules.terrain[terrain].movementCostMilli + (own?.[terrain]?.movementCostMilli ?? 0));
  const riverLevel = land.river[from]![index]!;
  const river: RiverSize | null = riverLevel === 2 ? 'greatRiver' : riverLevel === 1 ? 'river' : null;
  const riverCostMilli = river ? Math.max(MILLI, land.terrainRules.rivers[river].movementCostMilli + (own?.[river]?.movementCostMilli ?? 0)) : MILLI;
  const baseHoursMilli = Math.floor((km * 24 * MILLI) / rule.speedKmPerDay);
  const hoursMilli = Math.max(MILLI, Math.floor((Math.floor((baseHoursMilli * terrainCostMilli) / MILLI) * riverCostMilli) / MILLI));
  return { km, baseHoursMilli, terrain, terrainCostMilli, river, riverCostMilli, hoursMilli };
}

/** The key under which a war between two countries is kept: the two IDs in order. */
export const warKey = (a: CountryId, b: CountryId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * The war list as a set, kept beside the state and rebuilt whenever the list is replaced
 * (`syncWars` always makes a new one) or grows. With every colony in its ruler's wars a world
 * war has several hundred pairs, and `atWar` is asked for every province a march looks at.
 */
const warSets = new WeakMap<readonly string[], { size: number; set: Set<string> }>();
function warSet(state: GameState): Set<string> {
  const list = state.wars;
  let hit = warSets.get(list);
  if (!hit || hit.size !== list.length) {
    hit = { size: list.length, set: new Set(list) };
    warSets.set(list, hit);
  }
  return hit.set;
}

export function atWar(state: GameState, a: CountryId, b: CountryId): boolean {
  return a !== b && warSet(state).has(warKey(a, b));
}

/** Who holds a province right now: an occupier if there is one, otherwise the owner of its state. */
export function controllerOf(state: GameState, land: LandData, province: ProvinceId): CountryId | undefined {
  return state.control[province] ?? state.states[land.state[province] ?? '']?.owner;
}

/** Whether a country's formations may march into a province: its own ground, or ground held by a country it is at war with. */
export function canEnter(state: GameState, land: LandData, country: CountryId, province: ProvinceId): boolean {
  const holder = controllerOf(state, land, province);
  return holder !== undefined && (holder === country || atWar(state, country, holder) || state.diplomacy?.access?.[`${country}>${holder}`] === 1);
}

const canEnterGround = (state: GameState, land: LandData, country: CountryId, province: ProvinceId) => canEnter(state, land, country, province);

/**
 * The quickest march from one province to another, as the list of provinces to pass
 * through (ending at the destination), or null when there is no way. With `ownGroundOnly`
 * it keeps to ground the country holds, as formations moving along their own line do; with
 * 'friendly' to ground on its side (`friendlyGround`), as an army on an ally's front does. Equal routes are
 * settled by province ID, so every machine picks the same one.
 */
export function findPath(state: GameState, land: LandData, country: CountryId, formation: FormationId, from: ProvinceId, to: ProvinceId, ownGroundOnly: boolean | 'friendly' = false): ProvinceId[] | null {
  const rule = formationRule(state, land, formation);
  if (from === to) return [];
  const canEnter = ownGroundOnly === 'friendly' ? (_s: GameState, _l: LandData, c: CountryId, p: ProvinceId) => friendlyGround(state, c, controllerOf(state, land, p))
    : ownGroundOnly ? (_s: GameState, _l: LandData, c: CountryId, p: ProvinceId) => controllerOf(state, land, p) === c : canEnterGround;
  if (!land.neighbours[from] || !land.neighbours[to] || !canEnter(state, land, country, to)) return null;
  const size = land.neighbours.length;
  const best = new Array<number>(size).fill(-1);
  const previous = new Array<number>(size).fill(0);
  const done = new Array<boolean>(size).fill(false);
  // A small binary heap of [cost, province], lowest cost first, then lowest ID.
  const heap: [number, number][] = [[0, from]];
  const less = (a: [number, number], b: [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const push = (item: [number, number]) => {
    let i = heap.push(item) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!less(heap[i]!, heap[parent]!)) break;
      [heap[i], heap[parent]] = [heap[parent]!, heap[i]!];
      i = parent;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l]!, heap[m]!)) m = l;
        if (r < heap.length && less(heap[r]!, heap[m]!)) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m]!, heap[i]!];
        i = m;
      }
    }
    return top;
  };
  best[from] = 0;
  while (heap.length > 0) {
    const [cost, at] = pop();
    if (done[at]) continue;
    done[at] = true;
    if (at === to) break;
    for (const next of land.neighbours[at]!) {
      if (done[next] || !canEnter(state, land, country, next)) continue;
      const step = stepCost(land, rule, at, next);
      if (!step) continue;
      const total = cost + step.hoursMilli;
      if (best[next] === -1 || total < best[next]! || (total === best[next] && at < previous[next]!)) {
        best[next] = total;
        previous[next] = at;
        push([total, next]);
      }
    }
  }
  if (!done[to]) return null;
  const path: ProvinceId[] = [];
  for (let at = to; at !== from; at = previous[at]!) path.push(at);
  path.reverse();
  return path.length <= land.rules.maxPathLength ? path : null;
}

/** Hours left until a marching formation arrives. Zero when it is standing still. Each step ends on a whole hour. */
export function hoursToArrive(land: LandData, unit: UnitState, state?: GameState): number {
  const rule = state ? formationRule(state, land, unit.formation) : land.rules.formations[unit.formation];
  let hours = -Math.floor(unit.progressMilli / MILLI);
  let at = unit.province;
  const weather = state ? land.terrainRules.weather : undefined;
  const month = weather && state ? dateFromHour(state.hour).month : 1;
  // The first `railSteps` steps go by train, at the speed of each province's railways.
  const rail = state && (unit.railSteps ?? 0) > 0 ? land.rules.redeploy : undefined;
  let steps = 0;
  for (const next of unit.path) {
    const step = stepCost(land, rule, at, next);
    const railKm = rail && steps++ < unit.railSteps! ? railKmPerDay(state!, land, rail, next) : 0;
    if (railKm > 0) { hours += Math.ceil(Math.max(MILLI, Math.floor(((step?.km ?? 0) * 24 * MILLI) / railKm)) / MILLI); at = next; continue; }
    let cost = step?.hoursMilli ?? 0;
    // With today's weather on the way; a long march may meet another season.
    const ahead = weather && state ? weatherOf(state, land, next, month) : 'clear';
    if (ahead !== 'clear') cost = Math.floor((cost * (MILLI + weather!.effects[ahead].movementCostMilli)) / MILLI);
    hours += Math.ceil(cost / MILLI);
    at = next;
  }
  return unit.path.length === 0 ? 0 : Math.max(1, hours);
}

/** Adds a formation to the game and returns it. IDs count upwards and are never reused. */
export function addUnit(state: GameState, owner: CountryId, formation: FormationId, province: ProvinceId): UnitState {
  state.nextUnitId += 1;
  const id = `U${String(state.nextUnitId).padStart(7, '0')}`;
  const unit: UnitState = { id, owner, formation, province, strengthMilli: MILLI, organisationMilli: MILLI, lastCombatHour: -1, path: [], progressMilli: 0 };
  state.units[id] = unit;
  tally('formations.raised', owner, 1);
  return unit;
}

/** Puts a formation on, or takes it off, the list of formations on the march. The list stays in ID order. */
export function setMarching(state: GameState, id: UnitId, marching: boolean): void {
  const list = state.marching;
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]! < id) lo = mid + 1;
    else hi = mid;
  }
  const present = list[lo] === id;
  if (marching && !present) list.splice(lo, 0, id);
  else if (!marching && present) list.splice(lo, 1);
  // Off the march: off the train too.
  if (!marching && state.units[id]?.railSteps !== undefined) delete state.units[id]!.railSteps;
}

/** How well one country's formations in one state are fed, with the causes. */
export interface SupplyLine {
  state: string;
  country: CountryId;
  infrastructure: number;
  /** True when the state belongs to another country. */
  foreign: boolean;
  /** Formations the state can feed for this country, in thousandths. */
  capacityMilli: number;
  /** What its formations there need, in thousandths. Rough ground raises it. */
  demandMilli: number;
  formations: number;
  /** Share of need that is met, in thousandths, at most 1000. */
  supplyMilli: number;
  /** How the state is joined to the capital: overland, by sea, or not at all. */
  link: 'land' | 'sea' | 'none';
  /** Share of capacity the link lets through, in thousandths. */
  linkMilli: number;
  /** For a sea link: the sea zones from the home port to the far end, the ports at each end (0 for a beach), and the convoys it ties up. */
  route: number[];
  homePort: ProvinceId;
  farPort: ProvinceId;
  convoys: number;
  /** True for formations encircled inside their state: no way back to the capital through ground their country holds. */
  pocket?: boolean;
  /** For a pocket: how many provinces the encircled stretch of ground has. */
  pocketProvinces?: number;
  /** True for formations cut off by the enemy on a stretch of coast with no port: fed over the beach at the no-port rate. */
  beachhead?: boolean;
  /** Supply flown in by transport aircraft, in thousandths of a standard formation's need: added to what the link carries. Absent: none. */
  airMilli?: number;
}

export const supplyKey = (country: CountryId, stateId: string) => `${country}|${stateId}`;

/** A formation's need: its design's supply use (1 for a standard division), more where the ground lets less supply through. */
export function supplyDemandMilli(land: LandData, unit: UnitState, state?: GameState): number {
  const flow = land.terrainRules.terrain[land.terrain[unit.province]!]?.supplyMilli ?? MILLI;
  const use = (state ? formationRule(state, land, unit.formation) : land.rules.formations[unit.formation])?.supplyMilli ?? MILLI;
  return Math.floor((use * MILLI) / Math.max(1, flow));
}

/** What a commercial port adds to a state's capacity for the country that holds the port: ships unload straight onto the quays. */
export function supplyPortCapacity(state: GameState, land: LandData, country: CountryId, stateId: string, portsOf?: ReadonlyMap<string, ProvinceId[]>): number {
  const extra = land.rules.supply.portCapacity ?? 0;
  if (extra <= 0) return 0;
  for (const p of portsOf ? portsOf.get(stateId) ?? [] : state.ports) if (land.state[p] === stateId && controllerOf(state, land, p) === country) return extra;
  return 0;
}

/** The ports in each state, in province order: `state.ports` grouped once for a whole supply table. */
function portsByState(state: GameState, land: LandData): Map<string, ProvinceId[]> {
  const out = new Map<string, ProvinceId[]>();
  for (const p of state.ports) {
    const id = land.state[p];
    if (id === undefined) continue;
    const list = out.get(id);
    if (list) list.push(p);
    else out.set(id, [p]);
  }
  return out;
}

/** How many formations a state can feed for one country, in thousandths. Less on foreign ground. */
export function supplyCapacityMilli(state: GameState, land: LandData, country: CountryId, stateId: string, portsOf?: ReadonlyMap<string, ProvinceId[]>): number {
  const rules = land.rules.supply;
  const region = state.states[stateId];
  // Bombed roads and railways carry less: half the state's bomb damage (src/sim/air.ts).
  const roads = Math.floor(((region?.infrastructure ?? 0) * rules.capacityPerInfrastructure * (MILLI - Math.floor((region?.bombedMilli ?? 0) / 2))) / MILLI);
  const full = withBonus((rules.baseCapacity + roads + supplyPortCapacity(state, land, country, stateId, portsOf)) * MILLI, techBonus(state, country, 'supply.capacity'));
  return region?.owner === country ? full : Math.floor((full * rules.foreignGroundMilli) / MILLI);
}

/**
 * States a country can move supplies through: those it owns, and those where it holds ground or has formations.
 * An owned state the enemy has overrun completely is shut, so armies on the far side of it are cut off (a pocket).
 */
function openStates(state: GameState, land: LandData, country: CountryId, lines: SupplyLine[], index?: SupplyIndex): Uint8Array {
  const open = new Uint8Array(land.stateIds.length);
  const at = index ?? supplyIndex(state, land);
  for (const i of at.ownedStates.get(country) ?? []) open[i] = 1;
  // An owned state whose provinces are all held by someone else is shut.
  const lost = at.lostProvinces.get(country);
  if (lost) for (const [i, n] of lost) if (n >= (land.provincesOfState[land.stateIds[i]!]?.length ?? 0)) open[i] = 0;
  for (const i of at.heldStates.get(country) ?? []) open[i] = 1;
  for (const line of lines) open[land.stateIndex[line.state]!] = 1;
  // Allies' and subjects' ground carries supplies too, as long as they hold it.
  for (const friend of at.friends(country)) {
    if (friend === country) continue;
    const gone = at.lostProvinces.get(friend);
    for (const i of at.ownedStates.get(friend) ?? []) if (!gone || (gone.get(i) ?? 0) < (land.provincesOfState[land.stateIds[i]!]?.length ?? 0)) open[i] = 1;
  }
  return open;
}

/**
 * Facts about who owns and holds what, worked out once for a whole supply table rather than once
 * per country: the states each country owns, the states where it holds a province it does not own,
 * how many provinces of each of its states others hold, and every formation in ID order.
 */
interface SupplyIndex {
  ownedStates: Map<CountryId, number[]>;
  heldStates: Map<CountryId, number[]>;
  lostProvinces: Map<CountryId, Map<number, number>>;
  /** Who holds each province, by province number ('' for none), as `controllerOf` gives it. */
  held: CountryId[];
  /** One country's formations in ID order, worked out when first wanted. */
  unitIdsOf(country: CountryId): readonly string[];
  /** For each province, a number shared by every province joined to it through ground of the same holder: the stretches of ground each country holds. */
  stretches(): Int32Array;
  /** The ports one country holds, in province order. */
  portsHeldBy(country: CountryId): readonly ProvinceId[];
  /** `sideGround` by side: allies share the same ground, so it is worked out once. */
  sideCache: Map<string, Uint8Array>;
  /** `friendsOf`, worked out once per country. */
  friends(country: CountryId): Set<CountryId>;
}

function supplyIndex(state: GameState, land: LandData, idsOf?: ReadonlyMap<CountryId, string[]>): SupplyIndex {
  const ownedStates = new Map<CountryId, number[]>();
  land.stateIds.forEach((id, i) => {
    const owner = state.states[id]?.owner;
    if (owner === undefined) return;
    const list = ownedStates.get(owner);
    if (list) list.push(i);
    else ownedStates.set(owner, [i]);
  });
  const heldStates = new Map<CountryId, number[]>();
  const lostProvinces = new Map<CountryId, Map<number, number>>();
  for (const key in state.control) {
    const p = Number(key);
    const holder = state.control[p]!;
    const i = land.stateIndex[land.state[p]!]!;
    const list = heldStates.get(holder);
    if (list) list.push(i);
    else heldStates.set(holder, [i]);
    const owner = state.states[land.stateIds[i]!]?.owner;
    if (owner === undefined || owner === holder) continue;
    let lost = lostProvinces.get(owner);
    if (!lost) lostProvinces.set(owner, (lost = new Map()));
    lost.set(i, (lost.get(i) ?? 0) + 1);
  }
  let byOwner: Map<CountryId, string[]> | undefined;
  let comp: Int32Array | undefined;
  const held = holdersOf(state, land);
  const unitIdsOf = (country: CountryId): readonly string[] => {
    if (idsOf) return idsOf.get(country) ?? [];
    if (!byOwner) {
      byOwner = new Map();
      for (const id of sortedIds(state.units)) {
        const owner = state.units[id]!.owner;
        const list = byOwner.get(owner);
        if (list) list.push(id);
        else byOwner.set(owner, [id]);
      }
    }
    return byOwner.get(country) ?? [];
  };
  const stretches = (): Int32Array => (comp ??= stretchesOf(land, held));
  let ports: Map<CountryId, ProvinceId[]> | undefined;
  const portsHeldBy = (country: CountryId): readonly ProvinceId[] => {
    if (!ports) {
      ports = new Map();
      for (const p of state.ports) {
        const who = held[p] ?? '';
        const list = ports.get(who);
        if (list) list.push(p);
        else ports.set(who, [p]);
      }
    }
    return ports.get(country) ?? [];
  };
  const friends = friendsFinder(state);
  return { ownedStates, heldStates, lostProvinces, held, unitIdsOf, stretches, portsHeldBy, sideCache: new Map(), friends };
}

/** Each province's state as a number into a list of the map's state IDs: fixed facts about the map, kept per map. */
const provinceStates = new WeakMap<LandData, { ids: string[]; of: Int32Array }>();

function provinceStatesOf(land: LandData): { ids: string[]; of: Int32Array } {
  let found = provinceStates.get(land);
  if (!found || found.of.length !== land.neighbours.length) {
    const ids: string[] = [], at = new Map<string, number>();
    const of = new Int32Array(land.neighbours.length);
    for (let p = 0; p < land.neighbours.length; p++) {
      const id = land.state[p] ?? '';
      let i = at.get(id);
      if (i === undefined) { i = ids.length; ids.push(id); at.set(id, i); }
      of[p] = i;
    }
    provinceStates.set(land, (found = { ids, of }));
  }
  return found;
}

/**
 * Who holds each province, by province number: an occupier if there is one, otherwise the owner of
 * its state; '' for none (and for province 0). The same as `controllerOf` for every province, worked
 * out with one look-up per state rather than two per province.
 */
export function holdersOf(state: GameState, land: LandData): CountryId[] {
  const { ids, of } = provinceStatesOf(land);
  const owners = ids.map((id) => state.states[id]?.owner ?? '');
  const n = land.neighbours.length;
  const out = new Array<CountryId>(n);
  out[0] = '';
  for (let p = 1; p < n; p++) out[p] = owners[of[p]!]!;
  for (const key in state.control) {
    const p = Number(key);
    if (p >= 1 && p < n) out[p] = state.control[p]!;
  }
  return out;
}

/**
 * The last answer of `stretchesOf` for each map, with the holders it was worked out from. A memo,
 * not game state: it is only used when every province has the same holder as before, so the answer
 * is the one the search would give again, on every machine.
 */
const stretchMemo = new WeakMap<LandData, { held: CountryId[]; comp: Int32Array }>();

/**
 * For each province, a number shared by every province joined to it through ground of the same
 * holder. Ground changes hands a few times a day at most, so the last answer is usually still good.
 * Callers must not change the array.
 */
function stretchesOf(land: LandData, held: readonly CountryId[]): Int32Array {
  const last = stretchMemo.get(land);
  if (last && last.held.length === held.length) {
    let same = true;
    for (let p = 0; p < held.length; p++) if (last.held[p] !== held[p]) { same = false; break; }
    if (same) return last.comp;
  }
  const n = land.neighbours.length;
  const comp = new Int32Array(n);
  let next = 0;
  const queue: ProvinceId[] = [];
  for (let p = 1; p < n; p++) {
    if (comp[p] !== 0) continue;
    const id = ++next, who = held[p]!;
    comp[p] = id;
    queue.push(p);
    while (queue.length > 0) {
      const at = queue.pop()!;
      for (const q of land.neighbours[at]!) if (comp[q] === 0 && q !== 0 && held[q] === who) { comp[q] = id; queue.push(q); }
    }
  }
  stretchMemo.set(land, { held: [...held], comp });
  return comp;
}

/** Marks with `mark` every open state that can be reached overland from `from`. */
function spread(land: LandData, open: Uint8Array, seen: Uint8Array, from: number, mark: number): void {
  if (!open[from] || seen[from]) return;
  seen[from] = mark;
  const queue = [from];
  while (queue.length > 0) {
    const at = queue.pop()!;
    for (const n of land.stateNeighbours[at]!) {
      if (open[n] && !seen[n]) { seen[n] = mark; queue.push(n); }
    }
  }
}

/** Distances in kilometres from one sea zone to every other, and the zone before each on the way. -1 where there is no way. */
const seaCache = new WeakMap<LandData, Map<number, { dist: number[]; prev: number[] }>>();

/**
 * Sea distances depend on the map alone, which never changes, so each answer is kept: a cache of
 * fixed facts about the map, not game state, and the same on every machine. Callers must not change it.
 */
export function seaDistances(land: LandData, from: number): { dist: number[]; prev: number[] } {
  let cache = seaCache.get(land);
  if (!cache) seaCache.set(land, (cache = new Map()));
  let found = cache.get(from);
  if (!found) cache.set(from, (found = seaDistancesFrom(land, from)));
  return found;
}

function seaDistancesFrom(land: LandData, from: number): { dist: number[]; prev: number[] } {
  const count = land.seaNeighbours.length;
  const dist = new Array<number>(count).fill(-1), prev = new Array<number>(count).fill(0), done = new Array<boolean>(count).fill(false);
  if (from > 0 && from < count) dist[from] = 0;
  for (;;) {
    let at = 0;
    for (let i = 1; i < count; i++) if (!done[i] && dist[i]! >= 0 && (at === 0 || dist[i]! < dist[at]!)) at = i;
    if (at === 0) break;
    done[at] = true;
    const next = land.seaNeighbours[at]!;
    for (let k = 0; k < next.length; k++) {
      const n = next[k]!, d = dist[at]! + land.seaKm[at]![k]!;
      if (dist[n]! < 0 || d < dist[n]!) { dist[n] = d; prev[n] = at; }
    }
  }
  return { dist, prev };
}

/**
 * Works out how each of one country's supply lines is joined to its capital.
 * Overland through open states is free. Otherwise by sea: from the port (or failing that
 * the beach) of the cut-off ground to the nearest port by sea on the capital's side,
 * tying up convoys. If the country has too few convoys, every sea link gets the same share.
 */
function linkToCapital(state: GameState, land: LandData, country: CountryId, lines: SupplyLine[], index?: SupplyIndex): void {
  const rules = land.rules.supply;
  const capital = state.countries[country]?.capital ?? 0;
  // A country with no capital on record, or whose capital is lost, is not held to this rule yet.
  if (capital === 0 || controllerOf(state, land, capital) !== country) return;
  const open = openStates(state, land, country, lines, index);
  const seen = new Uint8Array(open.length);
  spread(land, open, seen, land.stateIndex[land.state[capital]!]!, 1);
  let cut: SupplyLine[] | undefined;
  for (const line of lines) if (seen[land.stateIndex[line.state]!] !== 1) (cut ??= []).push(line);
  if (!cut) return;
  // Ports the country holds, by which side of the water they are on. Without navy rules there is no sea to cross.
  const ports = land.navy ? state.ports.filter((p) => land.seaOf[p]! > 0 && controllerOf(state, land, p) === country) : [];
  const home = ports.filter((p) => seen[land.stateIndex[land.state[p]!]!] === 1);
  // Supplies may come ashore in an ally's port on the far side.
  const friends = index?.friends(country) ?? friendsOf(state, country);
  const landing = friends.size > 1 && land.navy ? state.ports.filter((p) => land.seaOf[p]! > 0 && friends.has(controllerOf(state, land, p) ?? '')) : ports;
  let needed = 0;
  let mark = 1;
  for (const line of cut) {
    const at = land.stateIndex[line.state]!;
    line.link = 'none';
    line.linkMilli = rules.cutOffMilli;
    if (home.length === 0) continue;
    if (!seen[at]) spread(land, open, seen, at, ++mark);
    const side = seen[at]!;
    // The far end: a port on this ground, else the first stretch of open coast the country holds there.
    let far = landing.find((p) => seen[land.stateIndex[land.state[p]!]!] === side) ?? 0, beach = 0;
    if (far === 0) {
      for (const p of land.provincesOfState[line.state]!) if (land.seaOf[p]! > 0 && controllerOf(state, land, p) === country) { beach = p; break; }
      if (beach === 0) continue;
    }
    const { dist, prev } = seaDistances(land, land.seaOf[far || beach]!);
    let best = 0;
    for (const p of home) {
      const d = dist[land.seaOf[p]!]!;
      if (d >= 0 && (best === 0 || d < dist[land.seaOf[best]!]!)) best = p;
    }
    if (best === 0) continue;
    const km = dist[land.seaOf[best]!]!;
    line.route = [];
    for (let z = land.seaOf[best]!; z !== 0; z = prev[z]!) line.route.push(z);
    line.link = 'sea';
    line.homePort = best;
    line.farPort = far;
    line.linkMilli = far ? MILLI : rules.noPortMilli;
    line.convoys = Math.ceil((line.demandMilli * (rules.convoysPerFormation * 1000 + rules.convoysPer1000Km * km)) / (MILLI * 1000));
    needed += line.convoys;
  }
  const owned = state.countries[country]!.convoys;
  if (needed > owned) {
    for (const line of cut) if (line.link === 'sea') line.linkMilli = Math.floor((line.linkMilli * owned) / needed);
  }
}

/** Supply everywhere there are formations, worked out fresh from where they stand. */
export function supplyTable(state: GameState, land: LandData, only?: ReadonlySet<CountryId>): Map<string, SupplyLine> {
  const table = new Map<string, SupplyLine>();
  const byCountry = new Map<CountryId, SupplyLine[]>();
  // A general with a head for logistics feeds his army on less.
  const cuts = logisticsCuts(state, land.rules.operations);
  let portsOf: Map<string, ProvinceId[]> | undefined;
  // Lines by country and state, so finding a formation's line needs no key built.
  const linesOf = new Map<CountryId, Map<string, SupplyLine>>();
  // Each country's formations, in ID order, for finding pockets.
  const idsOf = new Map<CountryId, string[]>();
  for (const id in state.units) {
    const unit = state.units[id]!;
    // Each country's supply is worked out apart from the others', so a caller may ask for a few only.
    if (only && !only.has(unit.owner)) continue;
    const ids = idsOf.get(unit.owner);
    if (ids) ids.push(id);
    else idsOf.set(unit.owner, [id]);
    const stateId = land.state[unit.province]!;
    let mine = linesOf.get(unit.owner);
    if (!mine) linesOf.set(unit.owner, (mine = new Map()));
    let line = mine.get(stateId);
    if (!line) {
      const key = supplyKey(unit.owner, stateId);
      const region = state.states[stateId];
      line = { state: stateId, country: unit.owner, infrastructure: region?.infrastructure ?? 0, foreign: region?.owner !== unit.owner, capacityMilli: supplyCapacityMilli(state, land, unit.owner, stateId, (portsOf ??= portsByState(state, land))), demandMilli: 0, formations: 0, supplyMilli: MILLI, link: 'land', linkMilli: MILLI, route: [], homePort: 0, farPort: 0, convoys: 0 };
      table.set(key, line);
      mine.set(stateId, line);
      const list = byCountry.get(unit.owner);
      if (list) list.push(line);
      else byCountry.set(unit.owner, [line]);
    }
    const need = supplyDemandMilli(land, unit, state), cut = cuts.get(id) ?? 0;
    line.demandMilli += cut > 0 ? Math.floor((need * (MILLI - Math.min(cut, 900))) / MILLI) : need;
    line.formations += 1;
  }
  for (const ids of idsOf.values()) {
    for (let i = 1; i < ids.length; i++) if (ids[i - 1]! > ids[i]!) { ids.sort(); break; }
  }
  const index = byCountry.size > 0 ? supplyIndex(state, land, idsOf) : undefined;
  for (const [country, lines] of byCountry) {
    lines.sort((a, b) => (a.state < b.state ? -1 : 1));
    linkToCapital(state, land, country, lines, index);
  }
  for (const [country, lines] of byCountry) if (state.wars.length > 0) findPockets(state, land, country, lines, table, index!);
  if (land.rules.supply.sharedByFriends && table.size > 0) shareStateCapacity(state, land, table, only, index?.friends);
  if (table.size > 0) applyAirLift(state, land, table);
  for (const line of table.values()) {
    const reaches = Math.floor((line.capacityMilli * line.linkMilli) / MILLI) + (line.airMilli ?? 0);
    line.supplyMilli = line.demandMilli <= reaches ? MILLI : Math.floor((reaches * MILLI) / line.demandMilli);
  }
  return table;
}

/**
 * Friends' formations in one state share its roads (`supply.sharedByFriends`): each friendly group
 * in a state draws on the largest capacity any of its lines has there, split by need. Lines in
 * pockets keep their own. With `only`, the need of countries left out is counted from their
 * formations directly.
 */
function shareStateCapacity(state: GameState, land: LandData, table: Map<string, SupplyLine>, only?: ReadonlySet<CountryId>, sides?: (country: CountryId) => Set<CountryId>): void {
  const byState = new Map<string, SupplyLine[]>();
  for (const key of [...table.keys()].sort()) {
    const line = table.get(key)!;
    if (key.includes('|#')) continue;
    const list = byState.get(line.state);
    if (list) list.push(line);
    else byState.set(line.state, [line]);
  }
  // Need of countries the table left out, by state and country.
  let outside: Map<string, Map<CountryId, number>> | undefined;
  if (only) {
    outside = new Map();
    // Sums only, so the order does not matter.
    for (const id in state.units) {
      const u = state.units[id]!;
      if (only.has(u.owner)) continue;
      const st = land.state[u.province]!;
      if (!byState.has(st)) continue;
      let m = outside.get(st);
      if (!m) outside.set(st, (m = new Map()));
      m.set(u.owner, (m.get(u.owner) ?? 0) + supplyDemandMilli(land, u, state));
    }
  }
  const friendCache = new Map<CountryId, Set<CountryId>>();
  const friends = sides ?? ((c: CountryId) => friendCache.get(c) ?? friendCache.set(c, friendsOf(state, c)).get(c)!);
  for (const [st, lines] of byState) {
    const others = outside?.get(st);
    if (lines.length < 2 && !others) continue;
    const share = lines.map((line) => {
      // On one side: one may march on the other's ground (either way) and they are not at war.
      const side = (c: CountryId) => c === line.country || ((friends(line.country).has(c) || friends(c).has(line.country)) && !atWar(state, line.country, c));
      let cap = line.capacityMilli, need = 0;
      for (const other of lines) if (side(other.country)) { need += other.demandMilli; if (other.capacityMilli > cap) cap = other.capacityMilli; }
      if (others) for (const [c, n] of others) if (side(c)) { need += n; cap = Math.max(cap, supplyCapacityMilli(state, land, c, st)); }
      return need > cap && need > 0 ? Math.floor((cap * line.demandMilli) / need) : line.capacityMilli;
    });
    lines.forEach((line, i) => { line.capacityMilli = Math.min(line.capacityMilli, share[i]!); });
  }
}

/**
 * Transport aircraft on an air supply mission add to the supply of their own country's formations in
 * the state. The lift goes first to the formations that are worst off, those in pockets and on beaches
 * (in key order), then to the rest of the state, and never more than their unmet need.
 */
function applyAirLift(state: GameState, land: LandData, table: Map<string, SupplyLine>): void {
  const lifts = airLifts(state, land.air);
  if (lifts.size === 0) return;
  for (const lift of lifts.values()) {
    let pool = lift.milli;
    const keys = [...table.keys()].filter((k) => table.get(k)!.country === lift.country && table.get(k)!.state === lift.state).sort();
    // The state's own line is `country|state`; the cut-off ones start `country|#`, so they sort first.
    for (const key of keys) {
      if (pool <= 0) break;
      const line = table.get(key)!;
      const need = line.demandMilli - Math.floor((line.capacityMilli * line.linkMilli) / MILLI);
      const give = Math.min(pool, Math.max(0, need));
      if (give > 0) { line.airMilli = give; pool -= give; }
    }
  }
}

/** The key for formations trapped in a pocket: kept apart from the rest of their state. */
export const pocketKey = (country: CountryId, province: ProvinceId) => `${country}|#${province}`;

/**
 * The ground of a country's side (its own and its friends') joined overland to a capital of the
 * side, or to a port of the side while the country has convoys: 1 for each such province.
 * With `portsCount` false, only the way to a capital counts.
 */
export function sideGround(state: GameState, land: LandData, country: CountryId, held: readonly (CountryId | undefined)[], portsCount = true, cache?: Map<string, Uint8Array>, side: ReadonlySet<CountryId> = friendsOf(state, country)): Uint8Array {
  const bySea = portsCount && !!land.navy && (state.countries[country]?.convoys ?? 0) > 0;
  const key = cache ? `${[...side].sort().join(',')}|${bySea ? 1 : 0}` : '';
  const known = cache?.get(key);
  if (known) return known;
  const out = new Uint8Array(land.neighbours.length);
  const queue: ProvinceId[] = [];
  const start = (p: ProvinceId) => { if (p > 0 && out[p] === 0 && side.has(held[p] ?? '')) { out[p] = 1; queue.push(p); } };
  for (const c of side) { const capital = state.countries[c]?.capital ?? 0; if (held[capital] === c) start(capital); }
  if (bySea) for (const p of state.ports) start(p);
  for (let i = 0; i < queue.length; i++) for (const n of land.neighbours[queue[i]!]!) start(n);
  cache?.set(key, out);
  return out;
}

/**
 * Encirclement, province by province. For a country at war, supplies spread from its capital
 * (and from any port it holds, if it has convoys) through the provinces it holds. Formations
 * standing in a province they cannot reach are in a pocket: they get the cut-off share only,
 * whatever their state's link. Their need is taken off their state's line and kept under
 * `pocketKey`, so the rest of the state is fed as before.
 */
function findPockets(state: GameState, land: LandData, country: CountryId, lines: SupplyLine[], table: Map<string, SupplyLine>, index: SupplyIndex): void {
  const held = index.held;
  if (!inAnyWar(state, country)) return;
  const capital = state.countries[country]?.capital ?? 0;
  if (capital === 0 || held[capital] !== country) return;
  // Ground joined to the capital through provinces the country holds: whole stretches of its
  // ground (worked out once for every country), those holding the capital or a way in by sea.
  const comp = index.stretches();
  const joined = new Set<number>([comp[capital]!]);
  if ((state.countries[country]?.convoys ?? 0) > 0 && land.navy) {
    for (const p of index.portsHeldBy(country)) joined.add(comp[p]!);
    // Where supplies are landed over the beach, every stretch of coast the country holds in that state is a way in.
    for (const line of lines) {
      if (line.link !== 'sea' || line.farPort !== 0) continue;
      for (const p of land.provincesOfState[line.state] ?? []) if (land.seaOf[p]! > 0 && held[p] === country) joined.add(comp[p]!);
    }
  }
  const isJoined = (p: ProvinceId) => held[p] === country && joined.has(comp[p]!);
  const linked = new Set(lines.filter((l) => l.link !== 'none').map((l) => l.state));
  // With `pocket.friends`, a friend's ground feeds a formation only if it is itself joined to a
  // capital or a port of the side: the French and British cut off in Belgium were in a pocket too.
  const checkFriends = !!land.rules.supply.pocket?.friends;
  let fed: Uint8Array | undefined;
  const fedByFriends = (p: ProvinceId) => !checkFriends || (fed ??= sideGround(state, land, country, held, true, index.sideCache, index.friends(country)))[p] === 1;
  // A pocket needs an enemy: ground cut off from the capital by water alone (an island of the
  // country's own with no port, say) is fed by small craft like the rest of its state.
  // 2 = this stretch of ground touches nothing an enemy holds, 3 = it does, 4 = it does but has a coast to land supplies on.
  const bySea = (state.countries[country]?.convoys ?? 0) > 0 && !!land.navy;
  // Stretches cut off from the capital, marked as they are found.
  const marks = new Map<ProvinceId, number>();
  const sizes = new Map<ProvinceId, number>();
  const cutOff = (from: ProvinceId): number => {
    const known = marks.get(from);
    if (known !== undefined) return known;
    const patch: ProvinceId[] = [from];
    marks.set(from, 2);
    let touched = false, coast = false, friend = false;
    for (let i = 0; i < patch.length; i++) {
      if (land.seaOf[patch[i]!]! > 0) coast = true;
      for (const n of land.neighbours[patch[i]!]!) {
        const holder = held[n]!;
        if (holder === country) { if (!marks.has(n) && !joined.has(comp[n]!)) { marks.set(n, 2); patch.push(n); } }
        else if (holder !== undefined && holder !== '' && atWar(state, country, holder)) touched = true;
        else if (friendlyGround(state, country, holder) && fedByFriends(n)) friend = true;
      }
    }
    // Ground that touches a friend's (an ally's or a subject's it may march through) is fed over
    // it, as formations standing on a friend's ground are: Japan's in north China, through Manchukuo.
    const mark = !touched || friend ? 2 : coast && bySea ? 4 : 3;
    if (mark !== 2) for (const p of patch) { marks.set(p, mark); sizes.set(p, patch.length); }
    return mark;
  };
  for (const id of index.unitIdsOf(country)) {
    const unit = state.units[id]!;
    // On an ally's ground a formation is fed through the ally's states (openStates), never pocketed alone.
    if (unit.owner !== country || isJoined(unit.province) || !linked.has(land.state[unit.province]!) || (held[unit.province] !== country && friendlyGround(state, country, held[unit.province]) && fedByFriends(unit.province))) continue;
    const mark = cutOff(unit.province);
    if (mark === 2) continue;
    const stateId = land.state[unit.province]!;
    const home = table.get(supplyKey(country, stateId))!;
    const need = supplyDemandMilli(land, unit);
    home.demandMilli -= need;
    home.formations -= 1;
    const key = pocketKey(country, unit.province);
    const pocket = table.get(key);
    if (pocket) { pocket.demandMilli += need; pocket.formations += 1; continue; }
    if (mark === 4) table.set(key, { ...home, route: [], homePort: 0, farPort: 0, convoys: 0, demandMilli: need, formations: 1, link: 'sea', linkMilli: land.rules.supply.noPortMilli, beachhead: true });
    else table.set(key, { ...home, route: [], homePort: 0, farPort: 0, convoys: 0, demandMilli: need, formations: 1, link: 'none', linkMilli: land.rules.supply.cutOffMilli, pocket: true, pocketProvinces: sizes.get(unit.province) ?? 1 });
  }
}

/**
 * A day of raiding on the convoy routes. In each sea zone of a route, enemy ships at sea
 * sink convoys, less what the route owner's own screens there fend off. Sinkings build up
 * in thousandths until a whole convoy is lost.
 */
export function dailyConvoys(state: GameState, land: LandData, table: Map<string, SupplyLine>): RaidTable | undefined {
  const navy = land.navy;
  if (!navy || state.wars.length === 0) return undefined;
  let raid: RaidTable | undefined;
  for (const key of [...table.keys()].sort()) {
    const line = table.get(key)!;
    if (line.link !== 'sea' || line.convoys === 0) continue;
    raid ??= raidTable(state, land);
    sinkConvoys(state, line.country, routeLossMilli(state, raid, line.country, line.route, line.convoys, land.rules.convoys.maxDailyShareMilli));
  }
  return raid;
}

/**
 * Raiding strength (`r|country|zone`) and escort (`e|country|zone`) at sea today, in thousandths
 * of a convoy, and what the raiders have already sunk of one country's convoys in a zone today
 * (`u|country|zone`): raiders sink only so much in a day however many routes cross their zone.
 */
export type RaidTable = Map<string, number>;

/** Raiding strength and escort by country and sea zone, counted once for the day from the fleets at sea. */
export function raidTable(state: GameState, land: LandData): RaidTable {
  const raid: RaidTable = new Map();
  const navy = land.navy;
  if (!navy) return raid;
  for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    if (fleet.sea === 0) continue;
    let subs = 0, others = 0, screens = 0;
    for (const kind in fleet.ships) {
      const role = navy.classes[kind]?.role;
      if (role === 'submarine') subs += fleet.ships[kind]!;
      else others += fleet.ships[kind]!;
      if (role === 'screen') screens += fleet.ships[kind]!;
    }
    const r = `r|${fleet.owner}|${fleet.sea}`, e = `e|${fleet.owner}|${fleet.sea}`;
    // Raiding and escort missions do more of their work; the admiral adds his part.
    const m = navy.missions;
    const raidMission = m && fleet.mission === 'raid' ? m.raidMilli : MILLI, escortMission = m && fleet.mission === 'escort' ? m.escortMilli : MILLI;
    let raiding = withBonus(subs * land.rules.convoys.raidPerSubmarineMilli + others * land.rules.convoys.raidPerShipMilli, techBonus(state, fleet.owner, 'navy.raid') + admiralBonus(navy, fleet, 'raid'));
    raiding = Math.floor((raiding * raidMission) / MILLI);
    // Raiders find little in heavy seas; convoys and their escorts ride it out alike.
    if (navy.weather) raiding = weathered(raiding, seaWeatherMilli(state, land, fleet.sea, 'raidMilli'));
    raid.set(r, (raid.get(r) ?? 0) + raiding);
    const escort = withBonus(screens * land.rules.convoys.escortPerScreenMilli, techBonus(state, fleet.owner, 'navy.escort') + admiralBonus(navy, fleet, 'escort'));
    raid.set(e, (raid.get(e) ?? 0) + Math.floor((escort * escortMission) / MILLI));
  }
  // Mines sink convoys on routes through the zones they lie in, as raiders do.
  for (const key of Object.keys(state.mines).sort()) {
    const bar = key.indexOf('|');
    const sea = Number(key.slice(0, bar)), country = key.slice(bar + 1);
    const add = mineRaidMilli(navy, state, sea, country);
    if (add > 0) raid.set(`r|${country}|${sea}`, (raid.get(`r|${country}|${sea}`) ?? 0) + add);
  }
  return raid;
}

/** What the enemies of a country sink in each zone, added up once for a day's table and the wars of the day. */
interface Attacks { wars: readonly string[]; count: number; raiders: { country: CountryId; zone: number; sunk: number }[]; by: Map<CountryId, Map<number, number>> }
const attackCache = new WeakMap<RaidTable, Attacks>();
function attacksOn(state: GameState, raid: RaidTable, owner: CountryId): ReadonlyMap<number, number> {
  let cache = attackCache.get(raid);
  if (!cache || cache.wars !== state.wars || cache.count !== state.wars.length) {
    // The table's raiders ('r|country|zone'), which nothing changes once it is made (`raidTable`).
    const raiders: Attacks['raiders'] = [];
    for (const [key, sunk] of raid) {
      if (key.charCodeAt(0) !== 114) continue;
      const [, country, zone] = key.split('|') as [string, string, string];
      raiders.push({ country, zone: Number(zone), sunk });
    }
    attackCache.set(raid, (cache = { wars: state.wars, count: state.wars.length, raiders, by: new Map() }));
  }
  let sum = cache.by.get(owner);
  if (!sum) {
    cache.by.set(owner, (sum = new Map()));
    const enemies = foesOf(state, owner);
    if (enemies.size > 0) for (const r of cache.raiders) if (enemies.has(r.country)) sum.set(r.zone, (sum.get(r.zone) ?? 0) + r.sunk);
  }
  return sum;
}

/**
 * Thousandths of a convoy one country loses in a day on a sea route: in each zone, what its
 * enemies' ships there sink less what its own screens there fend off and less what they have
 * already sunk of its convoys there today, and never more than `maxShareMilli` of the convoys
 * sailing the route in one zone. Never more than the convoys sailing it. Records what
 * it sinks in the table, so call it once per route and day.
 */
export function routeLossMilli(state: GameState, raid: RaidTable, owner: CountryId, route: ReadonlyArray<number>, convoys: number, maxShareMilli = MILLI): number {
  const attacks = attacksOn(state, raid, owner);
  let loss = 0;
  const cap = convoys * MILLI;
  for (const zone of route) {
    if (loss >= cap) break;
    const attack = attacks.get(zone) ?? 0;
    if (attack === 0) continue;
    // The day's raiding in a zone is shared by every route of this country through it.
    const used = `u|${owner}|${zone}`;
    const take = Math.min(cap - loss, convoys * maxShareMilli, Math.max(0, attack - (raid.get(`e|${owner}|${zone}`) ?? 0) - (raid.get(used) ?? 0)));
    if (take <= 0) continue;
    raid.set(used, (raid.get(used) ?? 0) + take);
    loss += take;
  }
  return loss;
}

/** Losses build up in thousandths until a whole convoy goes down. */
export function sinkConvoys(state: GameState, country: CountryId, lossMilli: number): void {
  const owner = state.countries[country];
  if (!owner || lossMilli <= 0) return;
  owner.convoyLossMilli += lossMilli;
  while (owner.convoyLossMilli >= MILLI && owner.convoys > 0) {
    owner.convoyLossMilli -= MILLI;
    owner.convoys -= 1;
    owner.convoysSunk += 1;
    tally('convoys.sunk', country, 1);
  }
  if (owner.convoys === 0) owner.convoyLossMilli = 0;
}

export function supplyOf(table: Map<string, SupplyLine>, land: LandData, unit: UnitState): number {
  return supplyLineOf(table, land, unit)?.supplyMilli ?? MILLI;
}

/** The supply line feeding one formation: its pocket if it is encircled, otherwise its state's. */
export function supplyLineOf(table: Map<string, SupplyLine>, land: LandData, unit: UnitState): SupplyLine | undefined {
  return table.get(pocketKey(unit.owner, unit.province)) ?? table.get(supplyKey(unit.owner, land.state[unit.province]!));
}

/** How hard a formation fights for its supply: full when fed, down to the minimum with nothing. */
export function supplyCombatMilli(land: LandData, supplyMilli: number, defending = false): number {
  const min = defending ? (land.rules.supply.minDefenceMilli ?? land.rules.supply.minCombatMilli) : land.rules.supply.minCombatMilli;
  return min + Math.floor(((MILLI - min) * supplyMilli) / MILLI);
}

/** One side of a battle, with the causes of its strength. */
export interface BattleSide {
  /** Formations fighting this hour, strongest first. */
  engaged: UnitId[];
  /** Formations waiting because the front is full. */
  reserve: UnitId[];
  /** Total strength after terrain, rivers, supply and air support. */
  power: number;
  /** Air support: what it adds to strength in thousandths, the support points flown, and this side's share of the sky. */
  air: AirSupport;
  /** Added to strength because this side reads the enemy's codes, in thousandths. */
  intelMilli: number;
  /** Organisation each engaged formation loses this hour, in thousandths. */
  orgLossMilli: number;
  /** This side's fortune in this battle for now, in thousandths: above 0 it loses that much less organisation, below 0 that much more. */
  fortuneMilli: number;
  /** Average hardness and piercing of the engaged formations, and how much the armour cut this side's losses, in thousandths. */
  hardnessMilli: number;
  piercingMilli: number;
  armourMilli: number;
  /** How much the state's anti-aircraft guns cut this side's air support, in thousandths. */
  antiAirMilli: number;
  /** This side's own anti-aircraft companies, averaged over its engaged formations: they cut the enemy's air support and soften being outflown, in thousandths. */
  fieldAntiAirMilli: number;
  /** How much this side's strength is cut because the enemy holds the sky over the battle, in thousandths. */
  lowAirMilli: number;
  /** This side's breakthrough per width of front, and how much it cut the organisation the side loses attacking, in thousandths. */
  breakthroughPerWidthMilli: number;
  breakthroughMilli: number;
  /** How much enemy warships offshore cut this side's strength, in thousandths, and the bombardment points this side's own ships bring. */
  shoreMilli: number;
  shorePoints: number;
  /** How much the dark cut this side's air support, in thousandths (zero or less). */
  nightAirMilli: number;
  /** One line per engaged formation: its base strength and what the ground did to it. */
  lines: { unit: UnitId; base: number; terrainMilli: number; riverMilli: number; conditionMilli: number; fortMilli: number; digMilli: number; nightMilli: number; seaMilli: number; stackMilli: number; supplyMilli: number; planMilli: number; capMilli: number; hardMilli: number; power: number }[];
}

/** A battle for one province, worked out fresh each hour from where formations stand and where they are heading. */
export interface Battle {
  province: ProvinceId;
  terrain: Terrain;
  width: number;
  /** The attackers' width: the ground's, plus the flanking bonus when they come from more than one province. */
  attackWidth: number;
  /** Provinces the attackers beyond the first come from, counted for the flanking bonus. */
  flankProvinces: number;
  /** Whether it is night at the battle. */
  night: boolean;
  attackers: BattleSide;
  defenders: BattleSide;
}

/** Formations standing in each province that holds any. Built only when a war is on. */
function unitsByProvince(state: GameState, only?: ReadonlySet<ProvinceId>): Map<ProvinceId, UnitState[]> {
  const map = new Map<ProvinceId, UnitState[]>();
  // Formations are usually kept in ID order already; if not, go through them sorted.
  let last = '';
  for (const id in state.units) {
    if (id < last) return unitsByProvinceSorted(state, only);
    last = id;
    const unit = state.units[id]!;
    if (only && !only.has(unit.province)) continue;
    const list = map.get(unit.province);
    if (list) list.push(unit);
    else map.set(unit.province, [unit]);
  }
  return map;
}

function unitsByProvinceSorted(state: GameState, only?: ReadonlySet<ProvinceId>): Map<ProvinceId, UnitState[]> {
  const map = new Map<ProvinceId, UnitState[]>();
  for (const id of sortedIds(state.units)) {
    const unit = state.units[id]!;
    if (only && !only.has(unit.province)) continue;
    const list = map.get(unit.province);
    if (list) list.push(unit);
    else map.set(unit.province, [unit]);
  }
  return map;
}

/**
 * Formations by province in the places marching formations step into next, handed on from the
 * hour's battles to its marching so it is built once. Kept up to date as formations fall back.
 */
export interface StandingKeep { standing?: Map<ProvinceId, UnitState[]> }

/** The provinces marching formations step into next: the only places their way can be barred this hour. */
function nextSteps(state: GameState): Set<ProvinceId> {
  const out = new Set<ProvinceId>();
  for (const id of state.marching) {
    const next = state.units[id]?.path[0];
    if (next !== undefined) out.add(next);
  }
  return out;
}

/** What the ground and the formation's own state do to its strength, before supply and the plan. */
interface GroundStrength { base: number; terrainMilli: number; riverMilli: number; conditionMilli: number; fortMilli?: number; digMilli?: number; nightMilli?: number; seaMilli?: number }

/** The cut to every formation of a side that has more than the free number of formations in one province, as thousandths (zero or less). */
export function stackingMilli(combat: CombatRules, formations: number): number {
  const rule = combat.stacking;
  if (!rule) return 0;
  const cut = Math.min(rule.maxMilli, Math.max(0, formations - rule.freeFormations) * rule.perFormationMilli);
  return cut > 0 ? -cut : 0;
}

function fillSide(state: GameState, land: LandData, supply: Map<string, SupplyLine> | undefined, units: UnitState[], width: number, strengthOf: (u: UnitState) => GroundStrength, planOf: (u: UnitState) => number, dry?: (u: UnitState) => boolean, defending = false): BattleSide {
  const side: BattleSide = { engaged: [], reserve: [], power: 0, air: { milli: 0, points: 0, shareMilli: MILLI }, intelMilli: 0, orgLossMilli: 0, fortuneMilli: 0, hardnessMilli: 0, piercingMilli: 0, armourMilli: 0, antiAirMilli: 0, fieldAntiAirMilli: 0, lowAirMilli: 0, breakthroughPerWidthMilli: 0, breakthroughMilli: 0, shoreMilli: 0, shorePoints: 0, nightAirMilli: 0, lines: [] };
  const stackMilli = stackingMilli(land.rules.combat, units.length);
  let hard = 0, pierce = 0, guns = 0, breakthrough = 0;
  let used = 0;
  // Each formation's strength is worked out first: the strongest take the front, and when the front is full the rest wait in reserve and step in, strongest first, as the front's formations break.
  const rated = units.map((unit) => {
    const ground = strengthOf(unit);
    const { base, terrainMilli, riverMilli, conditionMilli, fortMilli = 0, digMilli = 0, nightMilli = 0, seaMilli = 0 } = ground;
    const modifier = Math.max(land.rules.combat.minModifierMilli, MILLI + terrainMilli + riverMilli + conditionMilli + fortMilli + digMilli + nightMilli + seaMilli + stackMilli);
    const supplyMilli = supply ? supplyOf(supply, land, unit) : unit.fedMilli ?? MILLI;
    let fed = Math.floor((Math.floor((base * unit.strengthMilli) / MILLI) * supplyCombatMilli(land, supplyMilli, defending)) / MILLI);
    // Tanks and lorries with no fuel left fight at a fraction of their strength.
    if (dry?.(unit)) fed = Math.floor((fed * (land.rules.supply.outOfFuelMilli ?? MILLI)) / MILLI);
    // The general and the plan come on top of the ground.
    const planMilli = planOf(unit);
    const combined = cappedBonusMilli(land.rules.combat, Math.floor((modifier * (MILLI + planMilli)) / MILLI));
    const power = Math.max(1, Math.floor((fed * combined.milli) / MILLI));
    return { unit, base, terrainMilli, riverMilli, conditionMilli, fortMilli, digMilli, nightMilli, seaMilli, supplyMilli, planMilli, capMilli: combined.cutMilli, power };
  });
  // Those already on the front last hour stay first (holdFront), then the strongest.
  const holding = (u: UnitState) => (land.rules.combat.holdFront && u.lastCombatHour >= state.hour - 1 ? 0 : 1);
  rated.sort((a, b) => holding(a.unit) - holding(b.unit) || b.power - a.power || (a.unit.id < b.unit.id ? -1 : 1));
  for (const r of rated) {
    const unit = r.unit;
    const rule = formationRule(state, land, unit.formation);
    const w = rule?.width ?? 0;
    // The first formation always fits, however narrow the ground.
    if (unit.organisationMilli <= 0 || (side.engaged.length > 0 && used + w > width)) { side.reserve.push(unit.id); continue; }
    used += w;
    hard += rule?.hardnessMilli ?? 0;
    breakthrough += rule?.breakthrough ?? 0;
    guns += rule?.effects?.antiAir ?? 0;
    // Anti-tank research sharpens the formation's piercing.
    pierce += withBonus(rule?.piercingMilli ?? 0, techBonus(state, unit.owner, 'land.piercing'));
    side.engaged.push(unit.id);
    side.lines.push({ unit: unit.id, base: r.base, terrainMilli: r.terrainMilli, riverMilli: r.riverMilli, conditionMilli: r.conditionMilli, fortMilli: r.fortMilli, digMilli: r.digMilli, nightMilli: r.nightMilli, seaMilli: r.seaMilli, stackMilli, supplyMilli: r.supplyMilli, planMilli: r.planMilli, capMilli: r.capMilli, hardMilli: 0, power: r.power });
    side.power += r.power;
  }
  if (side.engaged.length > 0) {
    side.hardnessMilli = Math.floor(hard / side.engaged.length);
    side.piercingMilli = Math.floor(pierce / side.engaged.length);
    side.fieldAntiAirMilli = Math.min(MILLI, Math.floor(guns / side.engaged.length));
    side.breakthroughPerWidthMilli = Math.floor((breakthrough * MILLI) / Math.max(1, used));
  }
  return side;
}

/**
 * Soft and hard attack: the share of its strength, in thousandths, a formation keeps against a
 * side of the given hardness. Against men (hardness 0) all of it; against armour only what its
 * hard attack can bring, (1 - h) + h x hardAttack / attack, never more than all of it.
 */
export function hardAttackMilli(rule: FormationRule | undefined, enemyHardnessMilli: number): number {
  if (!rule || enemyHardnessMilli <= 0 || rule.attack <= 0) return MILLI;
  const h = Math.min(MILLI, enemyHardnessMilli);
  return Math.max(0, Math.min(MILLI, MILLI - h + Math.floor((h * (rule.hardAttack ?? 0)) / rule.attack)));
}

/** Weighs each engaged formation of a side against the other side's armour, and totals the side again. */
function fireAgainstArmour(state: GameState, land: LandData, side: BattleSide, enemyHardnessMilli: number): void {
  if (enemyHardnessMilli <= 0 || side.lines.length === 0) return;
  side.power = 0;
  for (const line of side.lines) {
    const keep = hardAttackMilli(formationRule(state, land, state.units[line.unit]!.formation), enemyHardnessMilli);
    line.hardMilli = keep - MILLI;
    line.power = Math.max(1, Math.floor((line.power * keep) / MILLI));
    side.power += line.power;
  }
}

/** Carrier air groups at sea by sea zone and country, in thousandths of a full one. Built once for a round of battles. */
function carriersBySea(state: GameState, navy: NavyRules): Map<number, Record<CountryId, number>> {
  const map = new Map<number, Record<CountryId, number>>();
  for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    const n = carrierAirMilli(navy, fleet);
    if (fleet.sea === 0 || n <= 0) continue;
    let zone = map.get(fleet.sea);
    if (!zone) map.set(fleet.sea, (zone = {}));
    zone[fleet.owner] = (zone[fleet.owner] ?? 0) + n;
  }
  return map;
}

/** Fleets at sea, by sea zone, in fleet ID order. Built once for a round of battles. */
function fleetsBySea(state: GameState): Map<number, FleetState[]> {
  const map = new Map<number, FleetState[]>();
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.sea === 0) continue;
    const list = map.get(fleet.sea);
    if (list) list.push(fleet);
    else map.set(fleet.sea, [fleet]);
  }
  return map;
}

/** Every battle being fought this hour, in province order. */
export function currentBattles(state: GameState, land: LandData, keep?: StandingKeep): Battle[] {
  const storming = (state.landings ?? []).filter((l) => l.storm !== undefined);
  if (state.wars.length === 0 || (state.marching.length === 0 && storming.length === 0)) return [];
  let standing: Map<ProvinceId, UnitState[]> | undefined;
  const attacks = new Map<ProvinceId, UnitState[]>();
  for (const id of state.marching) {
    const unit = state.units[id];
    const next = unit?.path[0];
    if (!unit || next === undefined || unit.organisationMilli <= 0) continue;
    const holder = controllerOf(state, land, next);
    if (holder === undefined || !stepCost(land, formationRule(state, land, unit.formation), unit.province, next)) continue;
    if (!standing) {
      standing = unitsByProvince(state, new Set([...nextSteps(state), ...storming.map((l) => l.target)]));
      if (keep) keep.standing = standing;
    }
    if (!standing.get(next)?.some((d) => atWar(state, unit.owner, d.owner))) continue;
    const list = attacks.get(next);
    if (list) list.push(unit);
    else attacks.set(next, [unit]);
  }
  // Formations storming a beach attack it from their boats.
  const atSea = new Set<UnitId>();
  for (const l of storming) {
    const unit = state.units[l.unit];
    if (!unit || unit.organisationMilli <= 0) continue;
    if (!standing) {
      standing = unitsByProvince(state, new Set([...nextSteps(state), ...storming.map((l) => l.target)]));
      if (keep) keep.standing = standing;
    }
    if (!standing.get(l.target)?.some((d) => atWar(state, unit.owner, d.owner))) continue;
    atSea.add(unit.id);
    const list = attacks.get(l.target);
    if (list) list.push(unit);
    else attacks.set(l.target, [unit]);
  }
  const battles: Battle[] = [];
  if (attacks.size === 0) return battles;
  // Supply for the countries in battle this hour only: the rest of the world's is not needed here.
  const inBattle = new Set<CountryId>();
  for (const [province, attackers] of attacks) {
    for (const u of attackers) inBattle.add(u.owner);
    for (const u of standing!.get(province)!) inBattle.add(u.owner);
  }
  const fight = battleground(state, land, land.rules.supply?.carriedDaily ? undefined : supplyTable(state, land, inBattle));
  for (const province of [...attacks.keys()].sort((a, b) => a - b)) {
    const attackers = attacks.get(province)!;
    const battle = fight(province, attackers, standing!.get(province)!.filter((d) => attackers.some((a) => atWar(state, a.owner, d.owner))), atSea);
    if (battle) battles.push(battle);
  }
  return battles;
}

/**
 * Works out battles one at a time from who attacks and who defends: the hour's real ones, and those
 * a commander only thinks about (`forecastOdds`). What several battles share (planes overhead, fleets,
 * armies) is built once. With `planning`, the dark and the battle's fortunes, which pass, are left out.
 */
function battleground(state: GameState, land: LandData, supply: Map<string, SupplyLine> | undefined, planning = false): (province: ProvinceId, attackers: UnitState[], defenders: UnitState[], atSea?: ReadonlySet<UnitId>) => Battle | undefined {
  const combat = land.rules.combat;
  const dry = (u: UnitState) => (formationRule(state, land, u.formation)?.fuelDailyTonnes ?? 0) > 0 && (state.countries[u.owner]?.resourceStock.oil ?? 0) <= 0;
  let flying: Map<string, WingState[]> | undefined;
  let carriersAt: Map<number, Record<CountryId, number>> | undefined;
  let fleetsAt: Map<number, FleetState[]> | undefined;
  const ops = land.rules.operations;
  const seasons = land.terrainRules.weather;
  let monthNow: number | undefined;
  let armies: Map<UnitId, ArmyState> | undefined;
  const planOf = (attacking: boolean, terrain: Terrain) => (u: UnitState) => {
    const veteran = experienceBonusMilli(combat, u);
    if (!ops) return veteran;
    armies ??= armyOfUnits(state);
    const army = armies.get(u.id);
    // A general's traits for a kind of ground or of formation count only there.
    return armyBonusMilli(ops, army, attacking, army?.general.traits ? { terrain, unitType: formationRule(state, land, u.formation)?.unitType ?? '' } : undefined) + veteran;
  };
  return (province, attackers, defenders, atSea) => {
    const terrain = land.terrain[province]!;
    const ground = land.terrainRules.terrain[terrain];
    const width = ground.combatWidth;
    // Attackers closing in from several provinces spread along a wider front: the flanking bonus.
    const flank = combat.flanking;
    const flankProvinces = flank ? Math.min(flank.maxExtraProvinces, new Set(attackers.map((a) => (atSea?.has(a.id) ? 0 : a.province))).size - 1) : 0;
    const attackWidth = flank ? width + Math.floor((width * flank.perProvinceMilli * flankProvinces) / MILLI) : width;
    const own = (u: UnitState) => land.terrainRules.unitTypes[formationRule(state, land, u.formation)?.unitType ?? ''];
    // Mud and snow weaken the attack.
    const sky = seasons ? weatherOf(state, land, province, (monthNow ??= dateFromHour(state.hour).month)) : 'clear';
    const weatherAttack = sky === 'clear' ? 0 : seasons!.effects[sky].attackMilli;
    // Attacking in the dark is slower and air support thins out; night-fighting research takes the edge off.
    const dark = !planning && isNight(state, land, province);
    const nightAttack = (u: UnitState) => (dark ? Math.floor((combat.night!.attackMilli * (MILLI - Math.min(MILLI, techBonus(state, u.owner, 'land.night')))) / MILLI) : 0);
    const researched = (u: UnitState, value: 'attack' | 'defence') => {
      const rule = formationRule(state, land, u.formation);
      return withBonus(rule?.[value] ?? 0, techBonus(state, u.owner, `land.${rule?.unitType ?? ''}.${value}`) + techBonus(state, u.owner, `land.all.${value}`));
    };
    // Wading ashore under fire, the worse against coastal forts; marines are trained for it.
    const assault = land.rules.landings?.assault;
    const fromTheSea = (u: UnitState) => (assault ? (formationRule(state, land, u.formation)?.unitType === 'marine' ? assault.marineAttackMilli : assault.attackMilli) + (state.states[land.state[province]!]?.coastalForts ?? 0) * assault.perFortMilli : 0);
    const foeOwners = new Set(defenders.map((u) => u.owner));
    const attack = fillSide(state, land, supply, attackers, attackWidth, (u) => {
      const sea = atSea?.has(u.id) ?? false;
      const level = sea ? 0 : land.river[u.province]![land.neighbours[u.province]!.indexOf(province)]!;
      const river: RiverSize | null = level === 2 ? 'greatRiver' : level === 1 ? 'river' : null;
      return {
        base: researched(u, 'attack'),
        terrainMilli: ground.attackMilli + (own(u)?.[terrain]?.attackMilli ?? 0) + weatherAttack,
        riverMilli: river ? Math.min(0, land.terrainRules.rivers[river].attackMilli + (own(u)?.[river]?.attackMilli ?? 0)) : 0,
        conditionMilli: modifierOf(state, u.owner, 'attackMilli') + campaignAttack(state, u.owner, foeOwners),
        nightMilli: nightAttack(u),
        seaMilli: sea ? fromTheSea(u) : 0,
      };
    }, planOf(true, terrain), dry);
    const region = state.states[land.state[province]!];
    const defence = fillSide(state, land, supply, defenders, width, (u) => ({
      base: researched(u, 'defence'),
      terrainMilli: ground.defenceMilli + (own(u)?.[terrain]?.defenceMilli ?? 0),
      riverMilli: 0,
      conditionMilli: modifierOf(state, u.owner, 'defenceMilli'),
      // Forts serve the state's owner only.
      fortMilli: region?.owner === u.owner ? (region.forts ?? 0) * (combat.fortDefencePerLevelMilli ?? 0) : 0,
      // A formation that has stood still has dug in.
      digMilli: u.dugInMilli ?? 0,
    }), planOf(false, terrain), dry, true);
    if (attack.engaged.length === 0) return undefined;
    // Soft and hard attack: each side's fire is weighed against how armoured the other is.
    const attackHard = attack.hardnessMilli, defenceHard = defence.hardnessMilli;
    fireAgainstArmour(state, land, attack, defenceHard);
    fireAgainstArmour(state, land, defence, attackHard);
    if (land.air && (Object.keys(state.wings).length > 0 || land.navy?.carrierAir)) {
      flying ??= wingsByTarget(state);
      const overhead = flying.get(land.state[province]!);
      const coast = land.navy?.carrierAir ? land.stateSeas[land.state[province]!] : undefined;
      if (coast) carriersAt ??= carriersBySea(state, land.navy!);
      const decks = (who: string[]) => {
        let n = 0;
        if (coast && carriersAt) for (const sea of coast) for (const o of who) n += carriersAt.get(sea)?.[o] ?? 0;
        return n;
      };
      const owners = (side: BattleSide) => [...new Set(side.engaged.map((id) => state.units[id]!.owner))].sort();
      const a = owners(attack), d = owners(defence);
      const aDecks = decks(a), dDecks = decks(d);
      if (overhead || aDecks > 0 || dDecks > 0) {
        const per = land.navy?.carrierAir ?? { supportPoints: 0, airAttack: 0 };
        const from = (mine: number, theirs: number) => (mine + theirs > 0 ? { points: Math.floor((mine * per.supportPoints) / MILLI), airAttack: Math.floor((mine * per.airAttack) / MILLI), enemyAirAttack: Math.floor((theirs * per.airAttack) / MILLI) } : undefined);
        attack.air = airSupport(land.air, overhead, a, d, state, from(aDecks, dDecks));
        defence.air = airSupport(land.air, overhead, d, a, state, from(dDecks, aDecks));
        // Fewer sorties fly in the dark.
        if (dark && combat.night!.airMilli !== 0) for (const side of [attack, defence]) {
          side.nightAirMilli = combat.night!.airMilli;
          side.air.milli = Math.max(0, Math.floor((side.air.milli * (MILLI + combat.night!.airMilli)) / MILLI));
        }
        // Aircraft with no fuel fly half as much.
        for (const [side, owners] of [[attack, a], [defence, d]] as const) {
          if ((land.rules.supply.wingFuelDailyTonnes ?? 0) > 0 && owners.every((o) => (state.countries[o]?.resourceStock.oil ?? 0) <= 0)) side.air.milli = Math.floor(side.air.milli / 2);
        }
        // The owner's anti-aircraft guns cut the support its enemies get over the state.
        const guns = Math.min(MILLI, (region?.antiAir ?? 0) * (combat.antiAirPerLevelMilli ?? 0));
        for (const [side, owners] of [[attack, a], [defence, d]] as const) {
          if (guns === 0 || !region || owners.includes(region.owner) || !owners.some((o) => atWar(state, o, region.owner))) continue;
          side.antiAirMilli = guns;
          side.air.milli = Math.floor((side.air.milli * (MILLI - guns)) / MILLI);
        }
        // Each side's own anti-aircraft companies cut what the other side's aircraft add.
        for (const [side, foe] of [[attack, defence], [defence, attack]] as const) {
          if (foe.fieldAntiAirMilli > 0 && side.air.milli > 0) side.air.milli = Math.floor((side.air.milli * (MILLI - foe.fieldAntiAirMilli)) / MILLI);
        }
        attack.power = Math.floor((attack.power * (MILLI + attack.air.milli)) / MILLI);
        defence.power = Math.floor((defence.power * (MILLI + defence.air.milli)) / MILLI);
        // A side with hardly any of the sky is bombed and strafed as it fights.
        const low = combat.lowAirShareBelowMilli ?? 0, most = combat.lowAirPowerLossMilli ?? 0;
        if (low > 0 && most > 0) for (const side of [attack, defence]) {
          if (side.air.shareMilli >= low) continue;
          side.lowAirMilli = Math.floor((Math.floor((most * (low - side.air.shareMilli)) / low) * (MILLI - side.fieldAntiAirMilli)) / MILLI);
          side.power = Math.floor((side.power * (MILLI - side.lowAirMilli)) / MILLI);
        }
      }
    }
    // Warships offshore fire for their side when it holds the sea there.
    const shore = combat.shoreBombardment, sea = land.seaOf[province] ?? 0;
    if (shore && sea > 0 && land.navy) {
      fleetsAt ??= fleetsBySea(state);
      const here = fleetsAt.get(sea);
      if (here) {
        const owners = (side: BattleSide) => new Set(side.engaged.map((id) => state.units[id]!.owner));
        const a = owners(attack), d = owners(defence);
        const ships = (who: Set<CountryId>) => {
          let power = 0, points = 0;
          for (const fleet of here) {
            if (!who.has(fleet.owner)) continue;
            for (const kind of Object.keys(fleet.ships).sort()) {
              const n = fleet.ships[kind]!, cls = land.navy!.classes[kind];
              power += n * (cls?.attack ?? 0);
              if (shore.none.includes(kind)) continue;
              points += n * (shore.byClass[kind] ?? Math.floor(((cls?.attack ?? 0) * shore.otherPerAttackMilli) / MILLI));
            }
          }
          return { power, points };
        };
        const ta = ships(a), td = ships(d);
        for (const [mine, theirs, side, foe] of [[ta, td, attack, defence], [td, ta, defence, attack]] as const) {
          if (mine.points <= 0 || mine.power < theirs.power) continue;
          side.shorePoints = mine.points;
          foe.shoreMilli = Math.min(shore.maxMilli, mine.points * shore.perPointMilli);
          foe.power = Math.floor((foe.power * (MILLI - foe.shoreMilli)) / MILLI);
        }
      }
    }
    // Armour the other side cannot pierce cuts this side's losses.
    const armour = (mine: BattleSide, theirs: BattleSide) => Math.floor((Math.floor((mine.hardnessMilli * Math.max(0, MILLI - theirs.piercingMilli)) / MILLI) * (combat.armourCutMilli ?? 0)) / MILLI);
    attack.armourMilli = armour(attack, defence);
    defence.armourMilli = armour(defence, attack);
    const ratioLoss = (theirs: number, mine: number) => combat.lossCurve === 'root'
      ? Math.floor((combat.baseOrgLossMilli * isqrt(Math.floor((theirs * MILLI * MILLI) / Math.max(1, mine)))) / MILLI)
      : Math.floor((combat.baseOrgLossMilli * theirs) / Math.max(1, mine));
    const loss = (theirs: number, mine: number, cut: number) => Math.min(combat.maxOrgLossMilli, Math.max(1, Math.floor((ratioLoss(theirs, mine) * (MILLI - cut)) / MILLI)));
    if (land.intel && land.intel.codesBrokenCombatMilli > 0) {
      const owners = (side: BattleSide) => [...new Set(side.engaged.map((id) => state.units[id]!.owner))].sort();
      const a = owners(attack), d = owners(defence);
      // A side reads the enemy's codes when any of its countries reads any of theirs.
      const reads = (mine: string[], theirs: string[]) => mine.some((m) => theirs.some((t) => (state.countries[m]?.codesBroken[t] ?? 0) > 0));
      if (reads(a, d)) attack.intelMilli = land.intel.codesBrokenCombatMilli;
      if (reads(d, a)) defence.intelMilli = land.intel.codesBrokenCombatMilli;
      attack.power = Math.floor((attack.power * (MILLI + attack.intelMilli)) / MILLI);
      defence.power = Math.floor((defence.power * (MILLI + defence.intelMilli)) / MILLI);
    }
    // Defenders with no organisation left cannot hold: they are swept aside this hour.
    defence.orgLossMilli = defence.engaged.length === 0 ? 0 : loss(attack.power, defence.power, defence.armourMilli);
    attack.orgLossMilli = defence.engaged.length === 0 ? 0 : loss(defence.power, attack.power, attack.armourMilli);
    // Tanks keep an attack going where infantry would stall: breakthrough cuts the attackers' loss.
    const bt = combat.breakthrough;
    if (bt && attack.orgLossMilli > 0) {
      attack.breakthroughMilli = Math.min(bt.maxCutMilli, Math.max(0, Math.floor(((attack.breakthroughPerWidthMilli - bt.referencePerWidthMilli) * bt.perPointMilli) / MILLI)));
      if (attack.breakthroughMilli > 0) attack.orgLossMilli = Math.max(1, Math.floor((attack.orgLossMilli * (MILLI - attack.breakthroughMilli)) / MILLI));
    }
    // The fortunes this battle drew earlier still hold (hourlyCombat draws them).
    const fortune = state.fortunes?.[province];
    if (!planning && fortune && fortune[0] > state.hour) setFortune(attack, defence, fortune[1], fortune[2]);
    return { province, terrain, width, attackWidth, flankProvinces, night: dark, attackers: attack, defenders: defence };
  };
}

/** What a side can take: the organisation of all its formations, front and reserve, against what its front loses in an hour. */
function hoursToStand(state: GameState, land: LandData, side: BattleSide, shareMilli = MILLI): number {
  let pool = 0, loss = 0;
  for (const id of side.engaged) { const u = state.units[id]!; pool += u.organisationMilli; loss += orgLossFor(state, land, u, side.orgLossMilli); }
  for (const id of side.reserve) pool += state.units[id]!.organisationMilli;
  // A position that gives way as a whole stands only until that share of it has broken.
  if (side.engaged.length + side.reserve.length > 1) pool = Math.floor((pool * shareMilli) / MILLI);
  return Math.floor((pool * MILLI) / Math.max(1, loss));
}

/**
 * The staff's study of an attack before it is ordered: the battle worked out by the very rules it
 * would be fought by (research, supply, planes overhead, armour, forts, dug-in defenders), and how
 * long the attackers could keep it up against how long the defenders could stand it. In thousandths:
 * 1000 = both would break at the same hour, 2000 = the defenders break in half the time.
 */
export function battleForecaster(state: GameState, land: LandData, countries: ReadonlySet<CountryId>): (province: ProvinceId, attackers: UnitState[], defenders: UnitState[], fromSea?: boolean) => number {
  const fight = battleground(state, land, land.rules.supply?.carriedDaily ? undefined : supplyTable(state, land, countries), true);
  return (province, attackers, defenders, fromSea = false) => {
    const battle = fight(province, attackers, defenders, fromSea ? new Set(attackers.map((u) => u.id)) : undefined);
    if (!battle) return 0;
    if (battle.defenders.engaged.length === 0) return MILLI * MILLI;
    // On a beach those waiting offshore come in one by one after the first wave breaks: they do not
    // count. Nor is a beach given up early: its defenders are all in the fight and break together.
    const assault = fromSea ? { ...battle.attackers, reserve: [] } : battle.attackers;
    return Math.min(MILLI * MILLI, Math.floor((hoursToStand(state, land, assault) * MILLI) / Math.max(1, hoursToStand(state, land, battle.defenders, fromSea ? MILLI : land.rules.combat.collapse?.brokenShareMilli))));
  };
}

/** Writes both sides' fortunes into a battle and moves their losses by them. */
function setFortune(attack: BattleSide, defence: BattleSide, attackMilli: number, defenceMilli: number): void {
  for (const [side, milli] of [[attack, attackMilli], [defence, defenceMilli]] as const) {
    side.fortuneMilli = milli;
    if (side.orgLossMilli > 0) side.orgLossMilli = Math.max(1, Math.floor((side.orgLossMilli * (MILLI - milli)) / MILLI));
  }
}

/** Men lost with `strengthMilli` of a formation (killed, wounded or taken): they no longer serve, nor come forward again. */
export function fall(state: GameState, land: LandData, unit: UnitState, strengthMilli: number): void {
  if (strengthMilli <= 0) return;
  const men = Math.floor(((formationRule(state, land, unit.formation)?.men ?? 0) * strengthMilli) / MILLI);
  const country = state.countries[unit.owner];
  if (men > 0 && country) country.fallen = (country.fallen ?? 0) + men;
}

/** Takes a formation off the map, out of the marching list and out of its army. */
export function removeUnit(state: GameState, id: UnitId): void {
  setMarching(state, id, false);
  // A lost formation leaves its army too.
  for (const a in state.armies) {
    const army = state.armies[a]!;
    if (army.units.includes(id)) army.units = army.units.filter((u) => u !== id);
  }
  if (state.units[id]) tally('formations.lost', state.units[id]!.owner, 1);
  delete state.units[id];
}

/** Organisation a formation loses from a side's loss this hour: less for a design with high organisation, more for a low one. */
export function orgLossFor(state: GameState, land: LandData, unit: UnitState, orgLossMilli: number): number {
  const organisation = formationRule(state, land, unit.formation)?.organisation ?? 0;
  if (organisation <= 0) return orgLossMilli;
  return Math.max(1, Math.floor((orgLossMilli * land.rules.designs.referenceOrganisation) / organisation));
}

/** Takes organisation and some strength off a formation. */
function hit(state: GameState, land: LandData, unit: UnitState, sideLossMilli: number): number {
  const orgLossMilli = orgLossFor(state, land, unit, sideLossMilli);
  unit.organisationMilli = Math.max(0, unit.organisationMilli - orgLossMilli);
  const strengthBefore = unit.strengthMilli;
  // Strength goes with organisation: the side that is losing the battle bleeds faster. The share
  // is usually under a thousandth an hour, so the odd part is paid out evenly over the hours
  // (so many thousandths in every thousand hours) rather than rounded away.
  // A field hospital saves some of the men (and their kit) who would have been lost.
  const saved = Math.min(900, formationRule(state, land, unit.formation)?.effects?.casualtyCut ?? 0);
  const owed = Math.floor((orgLossMilli * land.rules.combat.strengthLossShareMilli * (MILLI - saved)) / MILLI), odd = owed % MILLI;
  const strengthLoss = Math.floor(owed / MILLI) + Math.floor(((state.hour + 1) * odd) / MILLI) - Math.floor((state.hour * odd) / MILLI);
  unit.strengthMilli = Math.max(1, unit.strengthMilli - strengthLoss);
  fall(state, land, unit, strengthBefore - unit.strengthMilli);
  tally('battle.strength', unit.owner, strengthBefore - unit.strengthMilli);
  tally('battle.hours', unit.owner, 1);
  unit.lastCombatHour = state.hour;
  const experience = land.rules.combat.experience;
  if (experience) unit.experienceMilli = Math.min(MILLI, (unit.experienceMilli ?? 0) + experience.gainHourlyMilli);
  // Each hour of battle adds to the country's army experience.
  const pools = land.rules.experiencePools;
  if (pools) gainExperience(state, pools, unit.owner, 'army', pools.perFormationHourMilli);
  return strengthBefore - unit.strengthMilli;
}

/** The share of a beaten enemy's lost equipment a side takes: the rule's share plus its maintenance companies, averaged over its engaged formations. In thousandths. */
function captureShareMilli(state: GameState, land: LandData, side: BattleSide): number {
  const base = land.rules.combat.capture?.shareMilli ?? 0;
  if (base <= 0 || side.engaged.length === 0) return 0;
  let extra = 0;
  // (A formation that was disbanded or lost during the battle may still be listed as engaged.)
  let present = 0;
  for (const id of side.engaged) {
    const unit = state.units[id];
    if (!unit) continue;
    present++;
    extra += formationRule(state, land, unit.formation)?.effects?.capture ?? 0;
  }
  return Math.min(MILLI, base + (present > 0 ? Math.floor(extra / present) : 0));
}

/** Equipment taken, in thousandths of an item, by country and kind; paid out whole by `payCaptures`. */
type Captures = Record<CountryId, Record<string, number>>;

/** Adds what a formation losing `lostMilli` of its strength leaves to a capturer. */
function noteCapture(state: GameState, land: LandData, into: Captures, capturer: CountryId | undefined, unit: UnitState, lostMilli: number, shareMilli: number): void {
  if (!capturer || lostMilli <= 0 || shareMilli <= 0) return;
  const rule = formationRule(state, land, unit.formation);
  if (!rule) return;
  const mine = (into[capturer] ??= {});
  for (const kind of Object.keys(rule.equipment).sort()) {
    const n = Math.floor((rule.equipment[kind]! * lostMilli * shareMilli) / MILLI);
    if (n > 0) mine[kind] = (mine[kind] ?? 0) + n;
  }
}

/** Puts captured equipment in the capturers' stores. A part of an item is paid out evenly over the hours, like strength loss. */
function payCaptures(state: GameState, into: Captures): void {
  for (const country of Object.keys(into).sort()) {
    const own = state.countries[country];
    if (!own) continue;
    for (const kind of Object.keys(into[country]!).sort()) {
      const milli = into[country]![kind]!, odd = milli % MILLI;
      const n = Math.floor(milli / MILLI) + Math.floor(((state.hour + 1) * odd) / MILLI) - Math.floor((state.hour * odd) / MILLI);
      if (n <= 0) continue;
      own.stockpile[kind] = (own.stockpile[kind] ?? 0) + n;
      tally(`captured.${kind}`, country, n);
    }
  }
}

/** One hour of fighting. Losses are worked out for every battle first and then applied, so the order of battles never matters. */
export function hourlyCombat(state: GameState, land: LandData, keep?: StandingKeep): void {
  const battles = currentBattles(state, land, keep);
  if (battles.length === 0) {
    if (state.fortunes) delete state.fortunes;
    if (state.strain) delete state.strain;
    return;
  }
  // The fortunes of war: each side's loss in each battle moves by up to luckMilli either way this hour.
  // Rolled here, never in currentBattles, which the interface also calls.
  const luck = land.rules.combat.luckMilli ?? 0;
  const roll = (lossMilli: number) => (luck > 0 ? Math.max(1, Math.floor((lossMilli * (MILLI - luck + randomInt(state, 2 * luck + 1))) / MILLI)) : lossMilli);
  // The fortunes of battle: drawn when a battle begins and again every so many hours, kept in the
  // state until then, and forgotten when the battle is over.
  const fortune = land.rules.combat.fortune;
  if (fortune && fortune.milli > 0) {
    const kept: Record<number, [number, number, number]> = {};
    for (const battle of battles) {
      let drawn = state.fortunes?.[battle.province];
      if (!drawn || drawn[0] <= state.hour) {
        drawn = [state.hour + fortune.hours, randomInt(state, 2 * fortune.milli + 1) - fortune.milli, randomInt(state, 2 * fortune.milli + 1) - fortune.milli];
        setFortune(battle.attackers, battle.defenders, drawn[1], drawn[2]);
      }
      kept[battle.province] = drawn;
    }
    state.fortunes = kept;
  } else if (state.fortunes) delete state.fortunes;
  // Formations broken so far in each battle for a province, forgotten with the battle.
  const collapse = land.rules.combat.collapse;
  const strain: Record<ProvinceId, number> = {};
  const captures: Captures = {};
  const leader = (side: BattleSide) => (side.engaged.length > 0 ? state.units[side.engaged[0]!]?.owner : undefined);
  for (const battle of battles) {
    const attackLoss = roll(battle.attackers.orgLossMilli), defenceLoss = roll(battle.defenders.orgLossMilli);
    // Equipment the beaten lose can be taken by the side they fight.
    const toDefenders = captureShareMilli(state, land, battle.defenders), toAttackers = captureShareMilli(state, land, battle.attackers);
    for (const id of battle.attackers.engaged) {
      const unit = state.units[id]!;
      noteCapture(state, land, captures, leader(battle.defenders), unit, hit(state, land, unit, attackLoss), toDefenders);
    }
    for (const id of battle.defenders.engaged) {
      const unit = state.units[id]!;
      noteCapture(state, land, captures, leader(battle.attackers), unit, hit(state, land, unit, defenceLoss), toAttackers);
    }
  }
  payCaptures(state, captures);
  // Generals learn from the hour's fighting.
  const ops = land.rules.operations;
  if (ops && (ops.skillHours || ops.traits) && Object.keys(state.armies).length > 0) {
    const armies = armyOfUnits(state);
    const fought = new Map<ArmyState, { hours: [number, number]; kinds: Map<string, FoughtKind> }>();
    const count = (id: UnitId, side: 0 | 1, terrain: Terrain) => {
      const army = armies.get(id);
      if (!army) return;
      let seen = fought.get(army);
      if (!seen) fought.set(army, (seen = { hours: [0, 0], kinds: new Map() }));
      seen.hours[side]++;
      const unitType = formationRule(state, land, state.units[id]!.formation)?.unitType ?? '';
      let kind = seen.kinds.get(`${terrain}|${unitType}`);
      if (!kind) seen.kinds.set(`${terrain}|${unitType}`, (kind = { terrain, unitType, attacking: 0, defending: 0 }));
      if (side === 0) kind.attacking++;
      else kind.defending++;
    };
    for (const battle of battles) {
      for (const id of battle.attackers.engaged) count(id, 0, battle.terrain);
      for (const id of battle.defenders.engaged) count(id, 1, battle.terrain);
    }
    for (const [army, seen] of fought) generalLearns(ops, army.general, seen.hours[0], seen.hours[1], [...seen.kinds.values()]);
  }
  // Provinces fought over this hour: a broken formation that fell back into one of them would only
  // break again there and be sent back, round and round, never surrendering and never giving way.
  const contested = new Set<ProvinceId>(battles.map((b) => b.province));
  let entering: ReadonlyMap<ProvinceId, readonly CountryId[]> | undefined;
  for (const battle of battles) {
    // Broken attackers halt where they stand.
    for (const id of battle.attackers.engaged) {
      const unit = state.units[id];
      if (unit && unit.organisationMilli <= 0) {
        unit.path = [];
        unit.progressMilli = 0;
        setMarching(state, id, false);
      }
    }
    // Broken defenders fall back to the nearest ground their side holds, or surrender if there is none.
    const retreat = land.rules.combat.retreat;
    let retreatLossMilli = 0;
    if (retreat) {
      let fast = 0, all = 0;
      for (const a of battle.attackers.engaged) {
        const u = state.units[a];
        if (!u) continue;
        all++;
        if ((formationRule(state, land, u.formation)?.speedKmPerDay ?? 0) >= retreat.fastKmPerDay) fast++;
      }
      retreatLossMilli = all > 0 && fast * MILLI >= retreat.fastShareMinMilli * all ? retreat.caughtLossMilli : retreat.lossMilli;
    }
    let givesWay = false;
    if (collapse) {
      let broken = state.strain?.[battle.province] ?? 0, holding = 0;
      for (const id of [...battle.defenders.engaged, ...battle.defenders.reserve]) {
        const unit = state.units[id];
        if (!unit || unit.province !== battle.province) continue;
        if (unit.organisationMilli > 0) holding++;
        else broken++;
      }
      givesWay = broken > 0 && holding > 0 && broken * MILLI >= collapse.brokenShareMilli * (broken + holding);
      if (broken > 0 && holding > 0 && !givesWay) strain[battle.province] = broken;
    }
    for (const id of [...battle.defenders.engaged, ...battle.defenders.reserve]) {
      const unit = state.units[id];
      if (!unit || (unit.organisationMilli > 0 && !givesWay) || unit.province !== battle.province) continue;
      // One that still has its order falls back in order: only the broken are run down.
      const inOrder = unit.organisationMilli > 0;
      const rout = land.rules.combat.rout;
      const routed = !!rout && !inOrder && unit.brokenHour !== undefined && state.hour - unit.brokenHour <= rout.hours;
      let refuge = routed ? 0 : refugeFor(state, land, unit.owner, battle, contested, retreat?.depth, (entering ??= retreat?.depth ? marchedInto(state) : NOBODY));
      let overrun = false;
      if (refuge !== 0 && retreat && retreatLossMilli > 0) {
        // Falling back under fire costs men and kit; the attackers pick up their share of it.
        const lost = Math.min(unit.strengthMilli - 1, Math.floor((unit.strengthMilli * (inOrder ? Math.min(retreat.lossMilli, retreatLossMilli) : retreatLossMilli)) / MILLI));
        if (lost > 0) {
          const dropped: Captures = {};
          noteCapture(state, land, dropped, leader(battle.attackers), unit, lost, captureShareMilli(state, land, battle.attackers));
          for (const c in dropped) for (const kind in dropped[c]) dropped[c]![kind] = Math.floor(dropped[c]![kind]! / MILLI) * MILLI;
          payCaptures(state, dropped);
          unit.strengthMilli -= lost;
          fall(state, land, unit, lost);
          tally('battle.retreatLoss', unit.owner, lost);
        }
        if (unit.strengthMilli < retreat.surrenderBelowMilli) { refuge = 0; overrun = true; }
      }
      if (noting()) note(state.hour, unit.owner, unit.id, routed ? 'battle.routed' : overrun ? 'battle.overrun' : refuge === 0 ? 'battle.cutOff' : 'battle.fellBack', { province: battle.province, to: refuge });
      if (refuge === 0) {
        // A formation that surrenders leaves its equipment behind.
        const left: Captures = {};
        noteCapture(state, land, left, leader(battle.attackers), unit, unit.strengthMilli, captureShareMilli(state, land, battle.attackers));
        for (const c in left) for (const kind in left[c]) left[c]![kind] = Math.floor(left[c]![kind]! / MILLI) * MILLI;
        payCaptures(state, left);
        fall(state, land, unit, unit.strengthMilli);
        removeUnit(state, id);
      } else {
        const standing = keep?.standing;
        if (standing) {
          const here = standing.get(refuge);
          if (here) here.push(unit);
          else standing.set(refuge, [unit]);
        }
        unit.province = refuge;
        if (land.rules.combat.rout && !inOrder) unit.brokenHour = state.hour;
        delete unit.dugInMilli;
        unit.path = [];
        unit.progressMilli = 0;
        setMarching(state, id, false);
      }
    }
  }
  if (Object.keys(strain).length > 0) state.strain = strain;
  else if (state.strain) delete state.strain;
}

/** How far, in provinces over its own side's ground, a broken formation may fall back, unless `combat.retreat.depth` says otherwise. */
const REFUGE_DEPTH = 2;

const NOBODY: ReadonlyMap<ProvinceId, readonly CountryId[]> = new Map();

/** Who is marching into each province this hour (only membership is read, so the order does not matter). */
function marchedInto(state: GameState): Map<ProvinceId, CountryId[]> {
  const out = new Map<ProvinceId, CountryId[]>();
  for (const id of state.marching) {
    const u = state.units[id];
    const next = u?.path[0];
    if (!u || next === undefined) continue;
    const list = out.get(next);
    if (!list) out.set(next, [u.owner]);
    else if (!list.includes(u.owner)) list.push(u.owner);
  }
  return out;
}

/**
 * Where a broken defender falls back to: the nearest province its side (itself and friends whose
 * ground it may enter) holds that is not being
 * fought over this hour, reached over its side's ground (the lowest ID among the nearest), or 0
 * when there is none within `reach` provinces and it must surrender.
 */
function refugeFor(state: GameState, land: LandData, owner: CountryId, battle: Battle, contested: ReadonlySet<ProvinceId>, reach = REFUGE_DEPTH, entering = NOBODY): ProvinceId {
  // A formation fighting on a friend's ground (Britain's in France) falls back over it as over its own.
  const side = friendsOf(state, owner);
  const from = new Set<ProvinceId>();
  for (const a of battle.attackers.engaged) { const u = state.units[a]; if (u) from.add(u.province); }
  let ring = [battle.province];
  const seen = new Set<ProvinceId>(ring);
  for (let depth = 0; depth < reach && ring.length > 0; depth++) {
    const next: ProvinceId[] = [];
    let best = 0;
    for (const p of ring) for (const n of land.neighbours[p]!) {
      if (seen.has(n)) continue;
      seen.add(n);
      if (from.has(n) || !side.has(controllerOf(state, land, n) ?? '')) continue;
      next.push(n);
      if (!contested.has(n) && (best === 0 || n < best) && !entering.get(n)?.some((c) => atWar(state, owner, c))) best = n;
    }
    if (best !== 0) return best;
    ring = next;
  }
  return 0;
}

/**
 * A formation takes hold of the province it has just entered. The state stays its owner's
 * however much of it is held: only a peace hands land over (see peace.ts). Ground won back for
 * an ally that is still fighting the enemy who held it goes back to that ally, as an army
 * freeing a friend's province hands it over rather than ruling it.
 */
export function takeControl(state: GameState, land: LandData, unit: UnitState): void {
  const province = unit.province;
  const holder = controllerOf(state, land, province);
  if (holder === undefined || holder === unit.owner || !atWar(state, unit.owner, holder)) return;
  const stateId = land.state[province]!;
  const region = state.states[stateId]!;
  const freed = region.owner !== unit.owner && atWar(state, region.owner, holder) && !atWar(state, region.owner, unit.owner);
  if (region.owner === unit.owner || freed) delete state.control[province];
  else state.control[province] = unit.owner;
  tally('provinces.taken', unit.owner, 1);
}

/**
 * A province fell to an enemy: formations their army's plan was marching to it or through it, over
 * what was their own side's ground, halt where they stand, and the army decides again. Going on
 * would be an attack nobody weighed. Attacks on ground the enemy held already, and marches ordered
 * by hand, go on.
 */
function haltAtLost(state: GameState, province: ProvinceId, before: CountryId, taker: CountryId): void {
  for (const id of [...state.marching]) {
    const unit = state.units[id];
    if (!unit?.planned || !unit.path.includes(province)) continue;
    if (!atWar(state, unit.owner, taker) || atWar(state, unit.owner, before)) continue;
    unit.path = [];
    unit.progressMilli = 0;
    delete unit.planned;
    delete unit.railSteps;
    setMarching(state, id, false);
  }
}

/** Every country that is at war with anyone. */
function countriesAtWar(state: GameState): Set<CountryId> {
  const out = new Set<CountryId>();
  for (const key of state.wars) for (const c of key.split('|')) out.add(c);
  return out;
}

/**
 * The daily round for armies: supply, rest and reinforcement.
 * - Out of battle for a day, a formation gets organisation back, in proportion to its supply.
 * - Badly supplied formations waste away.
 * - Fed and rested formations rebuild lost strength from their country's equipment stockpile.
 */
export function dailyArmies(state: GameState, land: LandData): void {
  dailyArmiesWith(state, land, supplyTable(state, land));
}

/** The same, with the day's supply table already worked out. */
export function dailyArmiesWith(state: GameState, land: LandData, table: Map<string, SupplyLine>): void {
  const combat = land.rules.combat, rules = land.rules.supply;
  let rebuilding: UnitId[] | undefined, fighting: Set<CountryId> | undefined, month: number | undefined;
  const moraleRecovery = new Map<CountryId, number>();
  let starved: UnitId[] | undefined;
  for (const id in state.units) {
    const unit = state.units[id]!;
    const line = supplyLineOf(table, land, unit);
    const supply = line?.supplyMilli ?? MILLI;
    if (rules.carriedDaily && supply < MILLI) unit.fedMilli = supply;
    else if (unit.fedMilli !== undefined) delete unit.fedMilli;
    const rested = unit.lastCombatHour <= state.hour - 24;
    // A formation that stands still digs in; one on the march starts again.
    const dig = combat.digIn;
    // Signals companies dig in and recover faster; maintenance companies keep more of a formation going when supply runs short.
    const companies = formationRule(state, land, unit.formation)?.effects;
    if (dig) {
      if (unit.path.length > 0) delete unit.dugInMilli;
      else if ((unit.dugInMilli ?? 0) < dig.maxMilli) unit.dugInMilli = Math.min(dig.maxMilli, (unit.dugInMilli ?? 0) + withBonus(dig.dailyMilli, companies?.digIn ?? 0));
    }
    if (rested && unit.organisationMilli < MILLI) {
      // War support: a people that wants the war gets its formations back on their feet sooner.
      let morale = moraleRecovery.get(unit.owner);
      if (morale === undefined) moraleRecovery.set(unit.owner, (morale = warSupportEffect(state, land.politicsRules, unit.owner, 'orgRecoveryMilli')));
      const recovery = withBonus(combat.orgRecoveryDailyMilli, techBonus(state, unit.owner, 'land.orgRecovery') + (companies?.orgRecovery ?? 0) + morale);
      unit.organisationMilli = Math.min(MILLI, unit.organisationMilli + Math.floor((recovery * supply) / MILLI));
    }
    // Short supply wastes a formation away, but only in a country at war: at peace an army
    // crowded onto one border waits in its camps and is fed, however slowly.
    const rule = formationRule(state, land, unit.formation);
    const floor = Math.max(Math.min(unit.strengthMilli, rules.attritionFloorMilli ?? 1), 1);
    // Unreliable equipment makes every kind of attrition worse.
    const worn = (milli: number) => Math.floor((withBonus(milli, -Math.min(900, companies?.attritionCut ?? 0)) * unreliableScaleMilli(combat, rule)) / MILLI);
    const atWarNow = (fighting ??= countriesAtWar(state)).has(unit.owner);
    let wasted = false;
    if (supply < rules.lowSupplyMilli && atWarNow) {
      const fed = unit.strengthMilli;
      unit.strengthMilli = Math.max(floor, unit.strengthMilli - worn(rules.attritionDailyMilli));
      fall(state, land, unit, fed - unit.strengthMilli);
      wasted = true;
      // A small pocket with nothing coming in starves, floor or not, and gives up in the end.
      const pocket = rules.pocket;
      if (pocket && line?.pocket && (line.pocketProvinces ?? 1) <= pocket.maxProvinces) {
        const lost = Math.min(unit.strengthMilli, pocket.strengthDailyMilli);
        unit.strengthMilli -= lost;
        fall(state, land, unit, lost);
        tally('pocket.starved', unit.owner, lost);
        if (unit.strengthMilli < pocket.surrenderBelowMilli) (starved ??= []).push(id);
      }
    }
    if (atWarNow) {
      // Winter and mud wear down formations campaigning on foreign ground, far from barracks and depots:
      // the cold most, and vehicles bog down in mud.
      const wa = rules.weatherAttrition;
      const abroad = state.states[land.state[unit.province] ?? '']?.owner !== unit.owner;
      const sky = wa && abroad && land.terrainRules.weather ? weatherOf(state, land, unit.province, (month ??= dateFromHour(state.hour).month)) : 'clear';
      let lost = 0;
      if (sky === 'snow') lost = withBonus(wa!.snowDailyMilli, -Math.min(MILLI, techBonus(state, unit.owner, 'land.winter') + (wa!.unitTypeCutMilli[rule?.unitType ?? ''] ?? 0)));
      else if (sky === 'mud' && (rule?.fuelDailyTonnes ?? 0) > 0) lost = wa!.mudVehicleDailyMilli;
      // Vehicles break down on the march.
      const rel = combat.reliability;
      if (rel && unit.path.length > 0 && (rule?.fuelDailyTonnes ?? 0) > 0) lost += Math.floor((Math.max(0, MILLI - reliabilityOf(combat, rule)) * rel.breakdownPerMilli) / MILLI);
      if (lost > 0) {
        const before = unit.strengthMilli;
        unit.strengthMilli = Math.max(floor, unit.strengthMilli - worn(lost));
        fall(state, land, unit, before - unit.strengthMilli);
        if (before > unit.strengthMilli) tally('attrition.weather', unit.owner, before - unit.strengthMilli);
      }
    }
    if (!wasted && rested && unit.strengthMilli < MILLI) (rebuilding ??= []).push(id);
  }
  for (const id of starved ?? []) {
    const unit = state.units[id]!;
    if (noting()) note(state.hour, unit.owner, id, 'pocket.surrendered', { province: unit.province });
    tally('pocket.surrendered', unit.owner, 1);
    fall(state, land, unit, unit.strengthMilli);
    removeUnit(state, id);
  }
  // Generals learn logistics from the days their formations go short.
  if (land.rules.operations?.logisticsDays) {
    for (const id of sortedIds(state.armies)) {
      const army = state.armies[id]!;
      let short = 0;
      for (const u of army.units) {
        const unit = state.units[u];
        if (unit && supplyOf(table, land, unit) < MILLI) short++;
      }
      generalLearnsLogistics(army.general, short, land.rules.operations);
    }
  }
  if (!rebuilding) return;
  // In ID order, so that when the stockpile runs short every machine gives it to the same formations.
  // For the diary: what held each country's rebuilding back today, formations by cause.
  const held = noting() ? new Map<CountryId, Map<string, number>>() : undefined;
  const blame = (country: CountryId, cause: string) => {
    let m = held!.get(country);
    if (!m) held!.set(country, (m = new Map()));
    m.set(cause, (m.get(cause) ?? 0) + 1);
  };
  // A day's refill is small (2% of a formation), so a division's 24 guns come to half a gun a day:
  // rounded up formation by formation, guns and support equipment were drawn two to four times
  // faster than rifles, and ran out first everywhere. What each country draws today is added up in
  // thousandths of an item, by kind, and whole items leave the store as the sum passes each one.
  const drawn = new Map<string, number>();
  const spare = (owner: CountryId, kind: string) => { const d = drawn.get(`${owner}|${kind}`) ?? 0; return Math.ceil(d / MILLI) * MILLI - d; };
  const draw = (owner: CountryId, kind: string, milli: number) => {
    const key = `${owner}|${kind}`, before = drawn.get(key) ?? 0;
    drawn.set(key, before + milli);
    return Math.ceil((before + milli) / MILLI) - Math.ceil(before / MILLI);
  };
  for (const id of rebuilding.sort()) {
    const unit = state.units[id]!;
    const country = state.countries[unit.owner];
    const stock = country?.stockpile;
    const rule = formationRule(state, land, unit.formation);
    const needs = rule?.equipment;
    if (!country || !stock || !needs) continue;
    const reinforce = withBonus(rules.reinforceDailyMilli, techBonus(state, unit.owner, 'land.reinforce'));
    let gain = Math.min(MILLI - unit.strengthMilli, Math.floor((reinforce * supplyOf(table, land, unit)) / MILLI));
    const full = held ? Math.min(MILLI - unit.strengthMilli, reinforce) : 0;
    let cause = held && gain < full ? 'supply' : '';
    // Men come from the manpower pool, like equipment from the stockpile.
    if (rule.men > 0) {
      const men = Math.floor((country.manpower * MILLI) / rule.men);
      if (held && men < gain) cause = 'men';
      gain = Math.min(gain, men);
    }
    // Cut the day's rebuilding back to what the scarcest kind of equipment allows (with what is
    // left of an item already taken from store today).
    for (const kind of Object.keys(needs).sort()) {
      const perPoint = needs[kind]!;
      if (perPoint > 0) {
        const can = Math.floor(((stock[kind] ?? 0) * MILLI + spare(unit.owner, kind)) / perPoint);
        if (held && can < gain) cause = kind;
        gain = Math.min(gain, can);
      }
    }
    if (held && cause !== '' && gain * 2 < full) blame(unit.owner, cause);
    if (gain <= 0) continue;
    for (const kind of Object.keys(needs).sort()) {
      const used = draw(unit.owner, kind, needs[kind]! * gain);
      stock[kind] = Math.max(0, (stock[kind] ?? 0) - used);
      tally(`replaced.${kind}`, unit.owner, used);
    }
    country.manpower = Math.max(0, country.manpower - Math.ceil((rule.men * gain) / MILLI));
    tally('replaced.men', unit.owner, Math.ceil((rule.men * gain) / MILLI));
    // Replacements are green: they thin out the formation's experience.
    if (unit.experienceMilli) unit.experienceMilli = Math.floor((unit.experienceMilli * unit.strengthMilli) / (unit.strengthMilli + gain));
    unit.strengthMilli += gain;
  }
  if (held) for (const [country, causes] of [...held].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    let units = 0;
    const parts: string[] = [];
    for (const [cause, n] of [...causes].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) { units += n; parts.push(`${cause} ${n}`); }
    note(state.hour, country, '', 'refill.limit', { units, byKind: parts.join(', ') });
  }
}

/** The weather over a province now: it follows from the date and how far north or south the province's state lies. */
export function weatherOf(state: GameState, land: LandData, province: ProvinceId, month = dateFromHour(state.hour).month): Weather {
  const rules = land.terrainRules.weather;
  if (!rules) return 'clear';
  const index = land.stateIndex[land.state[province] ?? ''];
  return index === undefined ? 'clear' : weatherAt(rules, land.stateLat[index]!, month);
}

/** One hour of marching for every formation that has orders. Run after the hour's fighting. */
export function hourlyMovement(state: GameState, land: LandData, keep?: StandingKeep): void {
  if (state.marching.length === 0) return;
  let arrived: UnitId[] | undefined;
  // The hour's battles may have found who stands where already (formations that left or fell since are checked below).
  let standing: Map<ProvinceId, UnitState[]> | undefined = keep?.standing;
  // Every formation by province at the start of the hour, for marches that may board a train on the way.
  let everyone: Map<ProvinceId, UnitState[]> | undefined;
  // Every formation by province as it is now, kept up to date from when a drive first asks what stands ahead.
  let now: Map<ProvinceId, UnitState[]> | undefined;
  const boarding = land.rules.redeploy?.boardOnTheWay ? land.rules.redeploy : undefined;
  const weather = land.terrainRules.weather;
  let month: number | undefined;
  for (const id of [...state.marching]) {
    const unit = state.units[id];
    const next = unit?.path[0];
    if (!unit || next === undefined) { (arrived ??= []).push(id); continue; }
    // By train while the way ahead is still its own ground away from the enemy; else on foot from here.
    let rail = (unit.railSteps ?? 0) > 0 ? land.rules.redeploy : undefined;
    const railKm = rail && railGround(state, unit.owner, controllerOf(state, land, next)) ? railKmPerDay(state, land, rail, next) : 0;
    if (rail && railKm <= 0) { rail = undefined; delete unit.railSteps; }
    const step = stepCost(land, formationRule(state, land, unit.formation), unit.province, next);
    // The way ahead was lost, for example when peace was made: halt where it stands.
    if (!step || !canEnter(state, land, unit.owner, next)) {
      unit.path = [];
      unit.progressMilli = 0;
      delete unit.railSteps;
      (arrived ??= []).push(id);
      continue;
    }
    // Enemy formations in the way must be beaten before anyone marches in.
    if (state.wars.length > 0) {
      standing ??= unitsByProvince(state, nextSteps(state));
      if (standing.get(next)?.some((d) => state.units[d.id] && d.province === next && atWar(state, unit.owner, d.owner))) {
        const press = land.rules.combat.advanceInBattleMilli;
        if (press && !unit.railSteps) unit.progressMilli = Math.min(step.hoursMilli - MILLI, unit.progressMilli + press);
        continue;
      }
    }
    // Mud and snow on the ground ahead slow the march (not the train).
    const ahead = weather && !rail ? weatherOf(state, land, next, (month ??= dateFromHour(state.hour).month)) : 'clear';
    unit.progressMilli += ahead === 'clear' ? MILLI : Math.floor((MILLI * MILLI) / (MILLI + weather!.effects[ahead].movementCostMilli));
    // By train: the distance at the train's speed, whatever the ground.
    const hoursMilli = rail ? Math.max(MILLI, Math.floor((step.km * 24 * MILLI) / railKm)) : step.hoursMilli;
    if (unit.progressMilli >= hoursMilli) {
      // Kept up to date as formations move, rather than built again after every arrival.
      if (standing) {
        const left = standing.get(unit.province);
        if (left) { const i = left.indexOf(unit); if (i >= 0) left.splice(i, 1); }
        const here = standing.get(next);
        if (here) here.push(unit);
        else standing.set(next, [unit]);
      }
      if (now) {
        const here = now.get(next);
        if (here) here.push(unit);
        else now.set(next, [unit]);
      }
      unit.province = next;
      delete unit.dugInMilli;
      unit.path.shift();
      unit.progressMilli = 0;
      if (unit.path.length === 0) delete unit.planned;
      if (unit.railSteps !== undefined && (unit.railSteps <= 1 || unit.path.length === 0)) delete unit.railSteps;
      else if (unit.railSteps !== undefined) unit.railSteps--;
      else if (boarding && unit.planned && unit.path.length >= boarding.minSteps) {
        const rail = railStepsOf(state, land, unit.owner, unit.path, undefined, (everyone ??= unitsByProvince(state)));
        if (rail >= boarding.minSteps) unit.railSteps = rail;
      }
      if (state.wars.length > 0) {
        const before = controllerOf(state, land, next);
        takeControl(state, land, unit);
        if (land.rules.operations?.haltAtLost && before !== undefined && controllerOf(state, land, next) !== before) haltAtLost(state, next, before, unit.owner);
      }
      // A drive (operations.exploit) goes on through empty ground and over beaten enemies, and halts before fresh ones.
      const drive = land.rules.operations?.exploit;
      if (drive && unit.planned && unit.path.length > 0 && state.wars.length > 0) {
        const goal = unit.path[0]!;
        let fresh = false;
        for (const d of (now ??= unitsByProvince(state)).get(goal) ?? []) {
          if (state.units[d.id] && d.province === goal && d.organisationMilli >= drive.beatenOrganisationMilli && atWar(state, unit.owner, d.owner)) { fresh = true; break; }
        }
        if (fresh) { unit.path = []; delete unit.planned; }
      }
      if (unit.path.length === 0) (arrived ??= []).push(id);
    }
  }
  if (arrived) for (const id of arrived) setMarching(state, id, false);
}

/** How many formations a country has. */
export function unitCount(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id in state.units) if (state.units[id]!.owner === country) n++;
  return n;
}

/** The whole-number square root (rounded down), for rules that need one without floating point. */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let x = Math.floor(n / 2) + 1, y = Math.floor((x + Math.floor(n / x)) / 2);
  while (y < x) { x = y; y = Math.floor((x + Math.floor(n / x)) / 2); }
  return x;
}

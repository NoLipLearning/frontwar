import { tally } from './ledger';
import type { LandData } from './land';
import { MILLI, enemyHeld, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { techBonus, withBonus } from './research';
import { randomInt } from './rng';
import { carrierAirMilli, damageFleet, fleetAntiAir, fleetSize, seaWeatherMilli, weathered, type FleetId } from './navy';

export type WingId = string;
export type PlaneId = string;
export type Mission = 'rest' | 'superiority' | 'support' | 'bombing' | 'interception' | 'portStrike' | 'navalStrike' | 'airSupply';

/** Missions that attack something on the ground or at sea, and so meet interceptors and anti-air. */
export const isRaid = (mission: Mission) => mission === 'bombing' || mission === 'portStrike' || mission === 'navalStrike';

export interface PlaneRule {
  /** Strength against other aircraft, per plane. */
  airAttack: number;
  /** Help given to the army below, per plane. */
  support: number;
  /** How far from its home state a wing can fly a mission, in kilometres. */
  rangeKm: number;
  /** Damage done to industry on a bombing mission, per plane. Absent means none. */
  bombing?: number;
  /** Strike points against ships on a port or naval strike, per plane. Absent means none. */
  naval?: number;
  /** Supply carried to the country's own formations in the target state on an air supply mission, per plane, in thousandths of a standard formation's need. Absent means none. */
  airLiftMilli?: number;
  /** Missions this type can fly, besides resting. */
  missions: Mission[];
}

export interface AirRules {
  maxWingsPerCountry: number;
  /** Aircraft in a full wing. */
  wingSize: number;
  planesPerAirfieldLevel: number;
  maxAirfieldLevel: number;
  /** Part of its full size a wing gets back each day from stockpiled aircraft, in thousandths. */
  reinforceDailyMilli: number;
  planes: Record<PlaneId, PlaneRule>;
  /** Days a newly formed wing takes to deploy before it can fly a mission. Absent: it is ready at once. */
  deployDays?: number;
  /** Rebasing a wing to another airfield: it can fly no mission until it has landed. Absent: it moves at once. */
  rebase?: {
    /** Hours of turnaround (servicing, ground crews, packing) however short the flight. */
    baseHours: number;
    /** Kilometres a wing ferries in a day (24 hours); the flight adds distance * 24 / kmPerDay hours. */
    kmPerDay: number;
  };
  combat: {
    planesLostPer1000Attack: number;
    /** Anti-air against wings over a land battle: chances in 10,000 a day, per level of guns, that each aircraft is shot down. When set it replaces antiAirPlanesPerLevel. */
    antiAirLossPer10000?: number;
    /** The most a side loses in one day of an air battle, in thousandths of its aircraft there (at least 1). Absent: no ceiling. */
    maxDailyLossMilli?: number;
    /** Accidents: each aircraft out on a mission is lost on a given day with this chance, in ten-thousandths. Absent: none. */
    accidentsPer10000?: number;
    /** Men a country loses for every aircraft it loses, from its manpower: the pilot and crew. Absent: none. */
    manpowerPerPlaneLost?: number;
    /** Aircraft a state's anti-air shoots down each day for each level, from every enemy wing flying over it in support of land battles or for air superiority. Absent: none. */
    antiAirPlanesPerLevel?: number;
    /** Air attack each level of radar adds to the state owner's aircraft over the state, in thousandths. */
    radarAttackPerLevelMilli?: number;
    supportMilliPer1000Points: number;
    maxSupportMilli: number;
  };
  /**
   * Raids (bombing, port and naval strikes) against the defence. Interceptors are fighters that
   * fly only against raids, and hit raiders harder; anti-air guns in a state shoot raiders down and
   * spoil the bombing. Without this block interception and anti-air do nothing to raids.
   */
  raids?: {
    /** Extra air attack interceptors have against raiders, in thousandths. */
    interceptAttackMilli: number;
    /** Extra air attack interceptors have against raiders for each level of radar in the state they defend (it gives them warning), in thousandths. Absent: none. */
    radarInterceptPerLevelMilli?: number;
    /** Raiding aircraft each level of a state's anti-air shoots down a day, per raiding wing. */
    antiAirPlanesPerLevel: number;
    /** Chances in 10,000 a day, per level of guns, that each raiding aircraft is shot down. When set it replaces antiAirPlanesPerLevel. */
    antiAirLossPer10000?: number;
    /** Bomb damage each level of anti-air spoils, in thousandths, up to maxAntiAirCutMilli. */
    antiAirCutPerLevelMilli: number;
    maxAntiAirCutMilli: number;
  };
  /** Bombing of industry. Without this block bombing missions do nothing. */
  bombing?: {
    /** Damage a day for every 1,000 bombing points that get through, in thousandths of the state's industry. */
    damageMilliPer1000Points: number;
    /** The most of a state's industry bombing can put out of work, in thousandths. */
    maxDamageMilli: number;
    /** Damage repaired each day, in thousandths. */
    repairDailyMilli: number;
  };
  /** Wing experience and aces. Without this block wings never gain either. */
  experience?: ExperienceRules;
  /** Guided missiles: fired from a country's own ground at enemy industry in range. Needs the `bombing` block too. */
  missiles?: {
    /** The equipment a launch uses up. */
    equipment: string;
    rangeKm: number;
    /** Damage each missile does to the target state's industry, in thousandths. Nothing stops a missile in flight. */
    damageMilliPerMissile: number;
    /** The most missiles in one launch. */
    maxSalvo: number;
  };
  /** The atomic bomb: who can carry it and what it does. Without this block there are no atomic strikes. */
  atomic?: AtomicRules;
}

export interface ExperienceLevel {
  /** Experience at which a wing reaches this level, in thousandths. */
  fromMilli: number;
  /** Added to the wing's air attack and ground support, in thousandths. */
  bonusMilli: number;
}

export interface ExperienceRules {
  /** Experience a wing gains each day it flies a mission while its country is at war, in thousandths. */
  gainPerDayMilli: number;
  /** The most experience a wing can have, in thousandths. */
  maxMilli: number;
  /** Levels from green upwards, by `fromMilli` ascending; the first starts at 0. */
  levels: ExperienceLevel[];
  /** Part of the experience that new aircrews take away when replacements arrive, in thousandths: the wing's experience falls by this share of the replacements' share of the wing. */
  replacementCostMilli: number;
  /** Aces: pilots who stand out in air battles. */
  aces: {
    /** Chance in 10,000 a day that a wing which fought an air battle produces an ace. */
    chancePer10000: number;
    /** Added to the wing's air attack for each ace, in thousandths. */
    attackMilli: number;
    maxPerWing: number;
    maxPerCountry: number;
    /** An ace is at risk while his wing is below this share of its full strength, in thousandths. */
    atRiskBelowMilli: number;
    /** Chance in 1,000 a day, for each ace of a wing below that mark, that he is lost. */
    lossPer1000: number;
  };
}

export interface AtomicRules {
  /** The equipment used up by each strike. */
  equipment: string;
  /** Aircraft types that can carry it. */
  carriers: PlaneId[];
  /** Aircraft a wing needs fit to fly before it can make a strike. */
  minPlanes: number;
  /** The highest chance, in thousandths, that enemy aircraft over the target stop the strike. */
  maxInterceptMilli: number;
  /** Part of the carrying wing's aircraft lost when the strike is stopped, in thousandths. */
  interceptLossMilli: number;
  /** Part of the target state's Workshops, Arsenals and aircraft based there destroyed, in thousandths. */
  destroyMilli: number;
  /** Levels of infrastructure and airfield lost. */
  infrastructureLost: number;
  airfieldLost: number;
  /** Strength lost by every formation in the state, in thousandths. Their organisation is lost entirely. */
  strengthLossMilli: number;
  /** Part of the people of the target state killed, in thousandths. Absent = none. */
  populationLostMilli?: number;
  /** Strikes kept on record, newest last. */
  maxRecord: number;
}

/** One atomic strike on record. */
export interface AtomicStrikeRecord {
  hour: number;
  country: CountryId;
  /** The country whose state was the target. */
  victim: CountryId;
  state: StateId;
  /** False when enemy aircraft stopped it. */
  hit: boolean;
}

/** An air wing: aircraft of one type flying from one airfield. */
export interface WingState {
  id: WingId;
  owner: CountryId;
  type: PlaneId;
  /** Aircraft fit to fly. */
  planes: number;
  /** Aircraft when at full strength. */
  size: number;
  /** The state whose airfield it flies from. */
  base: StateId;
  mission: Mission;
  /** The state it flies over, or '' when resting. */
  target: StateId;
  /** The hour a newly formed wing finishes deploying; until then it can only rest. Absent once it has. */
  readyHour?: number;
  /** True while `readyHour` is a ferry flight to a new base (command wing.rebase) and not deployment. Cleared with `readyHour`. */
  ferrying?: boolean;
  /** Experience from flying missions at war, in thousandths. Absent: none. */
  experienceMilli?: number;
  /** Aces in the wing, each adding to its air attack. Absent: none. */
  aces?: number;
}

export interface StartingWing {
  owner: CountryId;
  type: PlaneId;
  planes: number;
  base: StateId;
}

export const wingId = (n: number): WingId => `W${String(n).padStart(6, '0')}`;

export function newWing(id: WingId, owner: CountryId, type: PlaneId, planes: number, base: StateId): WingState {
  return { id, owner, type, planes, size: planes, base, mission: 'rest', target: '' };
}

/** Cosine of each whole degree of latitude from 0 to 90, in thousandths. A table, so no machine's maths library is involved. */
const COS_MILLI = [
  1000, 1000, 999, 999, 998, 996, 995, 993, 990, 988, 985, 982, 978, 974, 970, 966, 961, 956, 951, 946, 940, 934, 927, 921, 914, 906, 899, 891, 883, 875,
  866, 857, 848, 839, 829, 819, 809, 799, 788, 777, 766, 755, 743, 731, 719, 707, 695, 682, 669, 656, 643, 629, 616, 602, 588, 574, 559, 545, 530, 515,
  500, 485, 469, 454, 438, 423, 407, 391, 375, 358, 342, 326, 309, 292, 276, 259, 242, 225, 208, 191, 174, 156, 139, 122, 105, 87, 70, 52, 35, 17, 0,
];
/** Kilometres in a hundredth of a degree of latitude, in thousandths. */
const KM_MILLI_PER_CENTIDEGREE = 1112;

/** Squared distance in km between two states' centres, or undefined when either is unknown. Whole numbers only: the east-west gap is shortened by the cosine of the latitude halfway between. */
export function kmSquaredBetween(land: LandData, a: StateId, b: StateId): number | undefined {
  const i = land.stateIndex[a], j = land.stateIndex[b];
  if (i === undefined || j === undefined) return undefined;
  if (i === j) return 0;
  const latA = land.stateLat[i]!, latB = land.stateLat[j]!;
  const north = Math.floor((Math.abs(latA - latB) * KM_MILLI_PER_CENTIDEGREE) / MILLI);
  let gap = Math.abs(land.stateLon[i]! - land.stateLon[j]!);
  if (gap > 18000) gap = 36000 - gap;
  const mid = Math.min(90, Math.floor(Math.abs(latA + latB) / 200));
  const east = Math.floor((Math.floor((gap * KM_MILLI_PER_CENTIDEGREE) / MILLI) * COS_MILLI[mid]!) / MILLI);
  return north * north + east * east;
}

/** Whether two states lie within `km` of each other, centre to centre (squares are compared). */
export function withinKm(land: LandData, a: StateId, b: StateId, km: number): boolean {
  const sq = kmSquaredBetween(land, a, b);
  return sq !== undefined && sq <= km * km;
}

/** Whole kilometres between two states' centres (rounded down), or 0 when either is unknown. Integer square root, no maths library. */
export function kmBetween(land: LandData, a: StateId, b: StateId): number {
  const sq = kmSquaredBetween(land, a, b);
  if (!sq) return 0;
  let x = sq, y = Math.floor((x + 1) / 2);
  while (y < x) { x = y; y = Math.floor((x + Math.floor(sq / x)) / 2); }
  return x;
}

/** Hours a wing takes to ferry from one base to another: a fixed turnaround plus the flight. 0 when the rules have no `rebase` block. */
export function rebaseHours(land: LandData, rules: AirRules, from: StateId, to: StateId): number {
  const r = rules.rebase;
  if (!r) return 0;
  return r.baseHours + Math.ceil((kmBetween(land, from, to) * 24) / r.kmPerDay);
}

/** Whole days until a wing finishes deploying, or 0 when it is ready. */
export function deployDaysLeft(state: GameState, wing: WingState): number {
  return wing.readyHour === undefined || wing.readyHour <= state.hour ? 0 : Math.ceil((wing.readyHour - state.hour) / 24);
}

export function wingCount(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id of Object.keys(state.wings)) if (state.wings[id]!.owner === country) n++;
  return n;
}

/** What a wing's experience and aces add, with the level it has reached (0 is green). Nothing without the experience rules. */
export interface WingSkill {
  level: number;
  /** Added to air attack: the level's bonus and the aces', in thousandths. */
  attackMilli: number;
  /** Added to ground support: the level's bonus, in thousandths. */
  supportMilli: number;
  levelMilli: number;
  acesMilli: number;
}

export function wingSkill(rules: AirRules, wing: WingState): WingSkill {
  const xp = rules.experience;
  if (!xp) return { level: 0, attackMilli: 0, supportMilli: 0, levelMilli: 0, acesMilli: 0 };
  const have = wing.experienceMilli ?? 0;
  let level = 0;
  for (let i = 0; i < xp.levels.length; i++) if (have >= xp.levels[i]!.fromMilli) level = i;
  const levelMilli = xp.levels[level]?.bonusMilli ?? 0;
  const acesMilli = (wing.aces ?? 0) * xp.aces.attackMilli;
  return { level, attackMilli: levelMilli + acesMilli, supportMilli: levelMilli, levelMilli, acesMilli };
}

/** Aces a country's wings have in all. */
export function acesOf(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id of Object.keys(state.wings)) if (state.wings[id]!.owner === country) n += state.wings[id]!.aces ?? 0;
  return n;
}

/** Aircraft a country has in its wings, by type. */
export function planeTotals(state: GameState, country: CountryId): Record<PlaneId, number> {
  const totals: Record<PlaneId, number> = {};
  for (const id of sortedIds(state.wings)) {
    const wing = state.wings[id]!;
    if (wing.owner === country) totals[wing.type] = (totals[wing.type] ?? 0) + wing.planes;
  }
  return totals;
}

/** Aircraft an airfield has room for. */
export function airfieldCapacity(state: GameState, rules: AirRules, stateId: StateId): number {
  return (state.airfields[stateId] ?? 0) * rules.planesPerAirfieldLevel;
}

/** Full-strength aircraft of every wing based in a state. */
export function airfieldLoad(state: GameState, stateId: StateId): number {
  let n = 0;
  for (const id of Object.keys(state.wings)) if (state.wings[id]!.base === stateId) n += state.wings[id]!.size;
  return n;
}

/** What is in the air over one state for one group of countries. */
export interface AirPresence {
  planes: number;
  airAttack: number;
  support: number;
}

/** Wings flying a mission, listed by the state they fly over. Built once for a round of battles. */
export function wingsByTarget(state: GameState): Map<StateId, WingState[]> {
  const map = new Map<StateId, WingState[]>();
  for (const id of sortedIds(state.wings)) {
    const wing = state.wings[id]!;
    if (wing.mission === 'rest' || wing.planes <= 0) continue;
    const list = map.get(wing.target);
    if (list) list.push(wing);
    else map.set(wing.target, [wing]);
  }
  return map;
}

/** Extra air attack, in thousandths, that radar in a state gives the interceptors defending it against raids. */
export function radarInterceptMilli(state: GameState, rules: AirRules, target: StateId): number {
  return (state.states[target]?.radar ?? 0) * (rules.raids?.radarInterceptPerLevelMilli ?? 0);
}

/** Aircraft, air attack and support points of some countries' wings. With `state`, research bonuses count. */
export function presence(rules: AirRules, wings: ReadonlyArray<WingState>, owners: ReadonlyArray<CountryId>, state?: GameState, raid = false, target?: StateId): AirPresence {
  const total: AirPresence = { planes: 0, airAttack: 0, support: 0 };
  // Radar in the state being defended gives its interceptors warning of a raid.
  const radarMilli = raid && state && target !== undefined ? radarInterceptMilli(state, rules, target) : 0;
  for (const wing of wings) {
    if (!owners.includes(wing.owner)) continue;
    // Interceptors rise only against raids; over a land battle they are not in the sky.
    if (wing.mission === 'interception' && !raid) continue;
    const rule = rules.planes[wing.type];
    if (!rule) continue;
    total.planes += wing.planes;
    const bonus = (value: 'airAttack' | 'support') => (state ? techBonus(state, wing.owner, `air.${wing.type}.${value}`) + techBonus(state, wing.owner, `air.all.${value}`) : 0);
    const skill = wingSkill(rules, wing);
    const attack = withBonus(Math.floor((wing.planes * rule.airAttack * (MILLI + skill.attackMilli)) / MILLI), bonus('airAttack'));
    total.airAttack += wing.mission === 'interception' ? Math.floor((attack * (MILLI + (rules.raids?.interceptAttackMilli ?? 0) + radarMilli)) / MILLI) : attack;
    if (wing.mission === 'support') total.support += withBonus(Math.floor((wing.planes * rule.support * (MILLI + skill.supportMilli)) / MILLI), bonus('support'));
  }
  return total;
}

/** Supply flown in today to one country's formations in one state, with its causes. */
export interface AirLift {
  state: StateId;
  country: CountryId;
  /** Transport aircraft on the mission. */
  planes: number;
  /** What they carry, in thousandths of a standard formation's need, before the enemy's fighters are counted. */
  pointsMilli: number;
  /** The share of the sky over the state held by the country's side, in thousandths. */
  shareMilli: number;
  /** What gets through: pointsMilli cut by the enemy's share of the sky. */
  milli: number;
}

/**
 * Air supply being flown today, by `country|state`. Each transport wing on an air supply mission
 * carries `airLiftMilli` per plane; the enemy's air attack over the state cuts it down in proportion
 * to its share of the sky (the country's own fighters over the state count against it).
 */
export function airLifts(state: GameState, rules: AirRules | undefined): Map<string, AirLift> {
  const out = new Map<string, AirLift>();
  if (!rules) return out;
  let flying = false;
  for (const id in state.wings) if (state.wings[id]!.mission === 'airSupply') { flying = true; break; }
  if (!flying) return out;
  const byTarget = wingsByTarget(state);
  for (const target of [...byTarget.keys()].sort()) {
    const wings = byTarget.get(target)!;
    for (const country of [...new Set(wings.filter((w) => w.mission === 'airSupply').map((w) => w.owner))].sort()) {
      let planes = 0, pointsMilli = 0;
      for (const w of wings) {
        const lift = rules.planes[w.type]?.airLiftMilli ?? 0;
        if (w.owner !== country || w.mission !== 'airSupply' || lift <= 0) continue;
        planes += w.planes;
        pointsMilli += withBonus(w.planes * lift, techBonus(state, country, `air.${w.type}.airLift`) + techBonus(state, country, 'air.all.airLift'));
      }
      if (pointsMilli <= 0) continue;
      const enemies = [...new Set(wings.map((w) => w.owner))].filter((o) => atWarWith(state, country, o));
      const theirs = presence(rules, wings, enemies, state).airAttack;
      const mine = presence(rules, wings, [country], state).airAttack;
      const shareMilli = theirs === 0 ? MILLI : Math.floor((mine * MILLI) / (mine + theirs));
      out.set(`${country}|${target}`, { state: target, country, planes, pointsMilli, shareMilli, milli: Math.floor((pointsMilli * shareMilli) / MILLI) });
    }
  }
  return out;
}

/** The causes of the air support one side gets in a land battle. */
export interface AirSupport {
  /** Added to the side's strength, in thousandths. */
  milli: number;
  /** Support points flown, before the enemy's fighters are counted. */
  points: number;
  /** The share of the sky this side holds, in thousandths. */
  shareMilli: number;
}

/**
 * Air support for one side of a land battle in a state.
 * Support points raise strength; enemy air attack over the same state cuts that down in proportion.
 */
export function airSupport(rules: AirRules, wings: ReadonlyArray<WingState> | undefined, side: ReadonlyArray<CountryId>, enemy: ReadonlyArray<CountryId>, state?: GameState, carriers?: { points: number; airAttack: number; enemyAirAttack: number }): AirSupport {
  if (!wings && !carriers) return { milli: 0, points: 0, shareMilli: MILLI };
  const mine = presence(rules, wings ?? [], side, state);
  const theirs = presence(rules, wings ?? [], enemy, state);
  if (carriers) {
    // Aircraft from carriers lying off the coast fly as wings over the state would.
    mine.support += carriers.points;
    mine.airAttack += carriers.airAttack;
    theirs.airAttack += carriers.enemyAirAttack;
  }
  const shareMilli = theirs.airAttack === 0 ? MILLI : Math.floor((mine.airAttack * MILLI) / (mine.airAttack + theirs.airAttack));
  const raw = Math.floor((mine.support * rules.combat.supportMilliPer1000Points) / 1000);
  const milli = Math.min(rules.combat.maxSupportMilli, Math.floor((raw * shareMilli) / MILLI));
  return { milli, points: mine.support, shareMilli };
}

/** An air battle over one state, worked out fresh from the missions being flown. */
export interface AirBattle {
  state: StateId;
  /** Raiders are over the state, so interceptors fight too. */
  raid?: boolean;
  sides: { country: CountryId; planes: number; airAttack: number; losses: number }[];
}

function atWarWith(state: GameState, a: CountryId, b: CountryId): boolean {
  return state.wars.includes(a < b ? `${a}|${b}` : `${b}|${a}`);
}

/**
 * Planes one side loses in a day's air battle, from the two sides' aircraft and air attack alone: a
 * pure function, so a test bench can sweep it without a game.
 */
export function airBattleLosses(rules: AirRules, mine: { planes: number; airAttack: number }, theirs: { planes: number; airAttack: number }): number {
  if (theirs.airAttack === 0) return 0;
  // Only so many aircraft meet the enemy in a day: a side never loses more than a share of what it has up.
  const ceiling = rules.combat.maxDailyLossMilli ? Math.ceil((mine.planes * rules.combat.maxDailyLossMilli) / MILLI) : mine.planes;
  return Math.min(mine.planes, Math.max(1, Math.min(ceiling, Math.floor((theirs.airAttack * rules.combat.planesLostPer1000Attack) / 1000))));
}

/** Every air battle being fought today, in state order. */
export function currentAirBattles(state: GameState, rules: AirRules): AirBattle[] {
  const battles: AirBattle[] = [];
  if (state.wars.length === 0) return battles;
  const byTarget = wingsByTarget(state);
  for (const target of [...byTarget.keys()].sort()) {
    const all = byTarget.get(target)!;
    const raid = all.some((w) => isRaid(w.mission) && all.some((o) => o.mission === 'interception' && atWarWith(state, o.owner, w.owner)));
    // Without raiders, interceptors stay on the ground.
    const wings = raid ? all : all.filter((w) => w.mission !== 'interception');
    const owners = [...new Set(wings.map((w) => w.owner))].sort();
    if (owners.length < 2) continue;
    const sides: AirBattle['sides'] = [];
    for (const country of owners) {
      const enemies = owners.filter((o) => atWarWith(state, country, o));
      if (enemies.length === 0) continue;
      const mine = presence(rules, wings, [country], state, raid, target);
      const theirs = presence(rules, wings, enemies, state, raid, target);
      // Radar: the state's owner sees the raid coming, and its aircraft hit harder over it.
      const owner = state.states[target]?.owner ?? '';
      const radar = (state.states[target]?.radar ?? 0) * (rules.combat.radarAttackPerLevelMilli ?? 0);
      if (radar > 0 && enemies.includes(owner)) theirs.airAttack += Math.floor((presence(rules, wings, [owner], state, raid).airAttack * radar) / MILLI);
      const losses = airBattleLosses(rules, mine, theirs);
      sides.push({ country, planes: mine.planes, airAttack: mine.airAttack, losses });
    }
    if (sides.some((s) => s.losses > 0)) battles.push(raid ? { state: target, raid, sides } : { state: target, sides });
  }
  return battles;
}

/** What a day's bombing of one state comes to, with its causes. */
export interface BombingRaid {
  state: StateId;
  /** Bombing points flown by countries at war with whoever uses the state's industry. */
  points: number;
  /** The share of the sky the bombers' side holds, in thousandths. */
  shareMilli: number;
  /** Bomb damage the state's anti-air spoils, in thousandths. */
  antiAirCutMilli: number;
  /** Damage added today, in thousandths of the state's industry, before the cap. */
  damageMilli: number;
}

/** Every bombing raid on industry being flown today, in state order. */
export function currentBombing(state: GameState, rules: AirRules, byTarget: Map<StateId, WingState[]> = wingsByTarget(state)): BombingRaid[] {
  const raids: BombingRaid[] = [];
  if (!rules.bombing || state.wars.length === 0) return raids;
  for (const target of [...byTarget.keys()].sort()) {
    const wings = byTarget.get(target)!;
    const region = state.states[target];
    if (!region || !wings.some((w) => w.mission === 'bombing')) continue;
    const user = state.occupation[target]?.occupier ?? region.owner;
    const raiders = [...new Set(wings.filter((w) => w.mission === 'bombing' && atWarWith(state, w.owner, user)).map((w) => w.owner))].sort();
    if (raiders.length === 0) continue;
    let points = 0;
    for (const wing of wings) if (wing.mission === 'bombing' && raiders.includes(wing.owner)) points += wing.planes * (rules.planes[wing.type]?.bombing ?? 0);
    if (points === 0) continue;
    const friends = [...new Set(wings.map((w) => w.owner))].filter((o) => raiders.includes(o) || atWarWith(state, o, user));
    const defenders = [...new Set(wings.map((w) => w.owner))].filter((o) => !friends.includes(o) && raiders.some((r) => atWarWith(state, o, r)));
    // Escorts fly with the bombers; interceptors and other fighters over the state defend it.
    const mine = presence(rules, wings, friends, state, true, target).airAttack;
    const theirs = presence(rules, wings, defenders, state, true, target).airAttack;
    const shareMilli = theirs === 0 ? MILLI : Math.floor((mine * MILLI) / (mine + theirs));
    const antiAirCutMilli = rules.raids ? Math.min(rules.raids.maxAntiAirCutMilli, (region.antiAir ?? 0) * rules.raids.antiAirCutPerLevelMilli) : 0;
    const through = Math.floor((Math.floor((points * shareMilli) / MILLI) * (MILLI - antiAirCutMilli)) / MILLI);
    const damageMilli = Math.floor((through * rules.bombing.damageMilliPer1000Points) / 1000);
    raids.push({ state: target, points, shareMilli, antiAirCutMilli, damageMilli });
  }
  return raids;
}

/** A port or naval strike being flown today, with its causes. */
export interface ShipStrike {
  state: StateId;
  kind: 'portStrike' | 'navalStrike';
  country: CountryId;
  /** Strike points flown. */
  points: number;
  /** The strikers' share of the sky over the target, counting enemy carrier fighters, in thousandths. */
  shareMilli: number;
  /** Anti-air of the ships struck, and of the state's guns in port. */
  antiAir: number;
  /** Part of the strike the anti-air spoils, in thousandths. */
  spoilMilli: number;
  /** Damage dealt to the ships today. */
  hits: number;
  /** The fleets in reach, in ID order. */
  fleets: FleetId[];
}

/**
 * Every port and naval strike being flown today, by target state and then by country. A port strike
 * hits enemy fleets lying at a naval base in the state; a naval strike hits enemy fleets at sea in
 * the waters off its coast.
 */
export function currentStrikes(state: GameState, land: LandData, byTarget: Map<StateId, WingState[]> = wingsByTarget(state)): ShipStrike[] {
  const rules = land.air, navy = land.navy, strike = navy?.airStrike;
  const out: ShipStrike[] = [];
  if (!rules || !navy || !strike || state.wars.length === 0) return out;
  let fleets: string[] | undefined;
  for (const target of [...byTarget.keys()].sort()) {
    const wings = byTarget.get(target)!;
    for (const kind of ['portStrike', 'navalStrike'] as const) {
      const strikers = [...new Set(wings.filter((w) => w.mission === kind).map((w) => w.owner))].sort();
      if (strikers.length === 0) continue;
      const seas = kind === 'navalStrike' ? land.stateSeas[target] ?? [] : [];
      for (const country of strikers) {
        fleets ??= sortedIds(state.fleets);
        const hit = fleets.filter((id) => {
          const f = state.fleets[id];
          if (!f || !atWarWith(state, country, f.owner) || fleetSize(f) === 0) return false;
          return kind === 'portStrike' ? f.sea === 0 && land.state[f.base] === target : f.sea !== 0 && seas.includes(f.sea);
        });
        if (hit.length === 0) continue;
        let points = 0;
        for (const w of wings) if (w.owner === country && w.mission === kind) points += withBonus(w.planes * (rules.planes[w.type]?.naval ?? 0), techBonus(state, country, 'air.all.naval') + techBonus(state, country, `air.${w.type}.naval`));
        if (points <= 0) continue;
        const victims = [...new Set(hit.map((id) => state.fleets[id]!.owner))];
        const flying = [...new Set(wings.map((w) => w.owner))];
        const friends = flying.filter((o) => o === country || (!victims.includes(o) && victims.some((v) => atWarWith(state, o, v))));
        const foes = flying.filter((o) => victims.includes(o) || (!friends.includes(o) && atWarWith(state, o, country)));
        const mine = presence(rules, wings, friends, state, true, target).airAttack;
        let theirs = presence(rules, wings, foes, state, true, target).airAttack;
        let antiAir = 0;
        for (const id of hit) {
          const f = state.fleets[id]!;
          antiAir += fleetAntiAir(navy, f);
          // Carrier fighters of a fleet at sea fly over their own ships.
          if (f.sea !== 0 && navy.carrierAir) theirs += Math.floor((carrierAirMilli(navy, f) * navy.carrierAir.airAttack) / MILLI);
        }
        const region = state.states[target];
        if (kind === 'portStrike' && region && victims.includes(state.occupation[target]?.occupier ?? region.owner)) antiAir += (region.antiAir ?? 0) * strike.antiAirPerStateLevel;
        // A naval base has guns, nets and smoke of its own: each level of the bases the struck fleets lie at counts as anti-air.
        if (kind === 'portStrike' && strike.antiAirPerBaseLevel) {
          for (const base of [...new Set(hit.map((id) => state.fleets[id]!.base))]) antiAir += (state.navalBases[base] ?? 0) * strike.antiAirPerBaseLevel;
        }
        const shareMilli = theirs === 0 ? MILLI : Math.floor((mine * MILLI) / (mine + theirs));
        const spoilMilli = Math.min(strike.maxSpoilMilli, antiAir * strike.spoilPerAntiAirMilli);
        let hits = Math.floor((Math.floor((points * shareMilli) / MILLI) * strike.hitMilli) / MILLI);
        hits = Math.floor((hits * (MILLI - spoilMilli)) / MILLI);
        if (kind === 'portStrike') hits = Math.floor((hits * strike.inPortMilli) / MILLI);
        // Out at sea the weather over the struck ships counts: little flies in a gale.
        else if (navy.weather) hits = weathered(hits, seaWeatherMilli(state, land, state.fleets[hit[0]!]!.sea, 'airMilli'));
        out.push({ state: target, kind, country, points, shareMilli, antiAir, spoilMilli, hits, fleets: hit });
      }
    }
  }
  return out;
}

/** A day of strikes on ships: damage lands on the fleets in ID order, and the ships' guns shoot strikers down. */
function dailyStrikes(state: GameState, land: LandData, byTarget: Map<StateId, WingState[]>): void {
  const navy = land.navy, strike = navy?.airStrike;
  if (!navy || !strike) return;
  for (const s of currentStrikes(state, land, byTarget)) {
    let hits = s.hits;
    for (const id of s.fleets) {
      const fleet = state.fleets[id];
      if (!fleet || hits <= 0) continue;
      hits = damageFleet(navy, fleet, hits, s.kind === 'portStrike' ? strike.inPortTargetOrder : navy.battle.targetOrder, s.kind === 'portStrike' ? 'port' : 'air');
      if (fleetSize(fleet) === 0) delete state.fleets[id];
    }
    let lost = Math.floor((s.antiAir * strike.planesLostPer1000AntiAir) / 1000);
    for (const wing of byTarget.get(s.state)!) {
      if (lost <= 0) break;
      if (wing.owner !== s.country || wing.mission !== s.kind) continue;
      const down = Math.min(wing.planes, lost);
      wing.planes -= down;
      lost -= down;
      tally('planes.lost', wing.owner, down);
    }
  }
}

/**
 * Aircraft of one wing that a state's guns bring down in a day: with `per10000` each aircraft runs
 * that many chances in 10,000 per level of guns (the odd part settled by the dice), otherwise a
 * flat `flat` aircraft per level.
 */
function gunLosses(state: GameState, wing: WingState, level: number, per10000: number | undefined, flat: number): number {
  if (per10000 === undefined) return level * flat;
  const odds = wing.planes * level * per10000;
  return Math.floor(odds / 10000) + (randomInt(state, 10000) < odds % 10000 ? 1 : 0);
}

/** The nearest airfield a country still holds, by state ID order, or '' when it has none. */
function fallbackBase(state: GameState, country: CountryId): StateId {
  for (const id of sortedIds(state.airfields)) if (state.states[id]?.owner === country && !enemyHeld(state, id)) return id;
  return '';
}

/**
 * Anti-air guns shoot at the wings of countries at war with whoever holds the state, when those wings
 * fly over it in support of the ground war or for air superiority: each level of anti-air downs
 * `antiAirPlanesPerLevel` aircraft a day from every such wing. Raids on industry are not touched here.
 */
function dailyAntiAir(state: GameState, rules: AirRules, byTarget: Map<StateId, WingState[]>, lose: (wing: WingState, n: number) => number): void {
  const per = rules.combat.antiAirPlanesPerLevel ?? 0, odds = rules.combat.antiAirLossPer10000;
  if (per <= 0 && !odds) return;
  for (const target of [...byTarget.keys()].sort()) {
    const region = state.states[target];
    const level = region?.antiAir ?? 0;
    if (!region || level <= 0) continue;
    const holder = state.occupation[target]?.occupier ?? region.owner;
    for (const wing of byTarget.get(target)!) {
      if ((wing.mission === 'superiority' || wing.mission === 'support' || wing.mission === 'airSupply') && wing.planes > 0 && atWarWith(state, holder, wing.owner)) lose(wing, gunLosses(state, wing, level, odds, per));
    }
  }
}

/**
 * The daily round in the air.
 * - Wings whose airfield has fallen fly to another of their country's fields, or are lost with none left.
 * - Wings of countries at war over the same state fight, and each side's losses are spread over its wings by size.
 * - Wings below full strength take replacement aircraft from their country's stockpile.
 */
export function dailyAir(state: GameState, land: LandData): Set<WingId> {
  const rules = land.air;
  if (!rules) return new Set();
  const ids = sortedIds(state.wings);
  if (ids.length === 0) return new Set();
  for (const id of ids) {
    const wing = state.wings[id]!;
    if (state.states[wing.base]?.owner === wing.owner && !enemyHeld(state, wing.base)) continue;
    const refuge = fallbackBase(state, wing.owner);
    if (refuge === '') { delete state.wings[id]; continue; }
    wing.base = refuge;
    wing.mission = 'rest';
    wing.target = '';
  }
  for (const id of ids) {
    const wing = state.wings[id];
    if (wing?.readyHour !== undefined && wing.readyHour <= state.hour) { delete wing.readyHour; delete wing.ferrying; }
  }
  const byTarget = state.wars.length === 0 ? undefined : wingsByTarget(state);
  const lost: Record<CountryId, number> = {};
  const lose = (wing: WingState, n: number) => {
    n = Math.min(wing.planes, n);
    wing.planes -= n;
    lost[wing.owner] = (lost[wing.owner] ?? 0) + n;
    tally('planes.lost', wing.owner, n);
    return n;
  };
  const fought = new Set<WingId>();
  for (const battle of currentAirBattles(state, rules)) {
    const wings = byTarget!.get(battle.state)!;
    for (const side of battle.sides) {
      for (const w of wings) if (w.owner === side.country && (battle.raid || w.mission !== 'interception') && w.planes > 0) fought.add(w.id);
      if (side.losses === 0) continue;
      const mine = wings.filter((w) => w.owner === side.country && (battle.raid || w.mission !== 'interception'));
      let left = side.losses;
      for (const wing of mine) {
        left -= lose(wing, Math.floor((side.losses * wing.planes) / side.planes));
      }
      // What rounding left over falls on the wings in ID order.
      for (const wing of mine) {
        if (left <= 0) break;
        left -= lose(wing, left);
      }
    }
  }
  if (byTarget) dailyAntiAir(state, rules, byTarget, lose);
  if (rules.bombing) {
    // Yesterday's damage is partly repaired, then today's raids land.
    for (const id in state.states) {
      const region = state.states[id]!;
      if (!region.bombedMilli) continue;
      region.bombedMilli -= rules.bombing.repairDailyMilli;
      if (region.bombedMilli <= 0) delete region.bombedMilli;
    }
    if (byTarget) for (const raid of currentBombing(state, rules, byTarget)) {
      const region = state.states[raid.state]!;
      if (raid.damageMilli > 0) region.bombedMilli = Math.min(rules.bombing.maxDamageMilli, (region.bombedMilli ?? 0) + raid.damageMilli);
    }
  }
  if (byTarget) {
    // Port and naval strikes on enemy ships.
    dailyStrikes(state, land, byTarget);
  }
  // After the strikes, anti-air guns also fire at every raider over a state (bombing, port and naval strikes).
  if (byTarget && rules.raids && (rules.raids.antiAirPlanesPerLevel > 0 || rules.raids.antiAirLossPer10000)) {
    for (const target of [...byTarget.keys()].sort()) {
      const region = state.states[target];
      const level = region?.antiAir ?? 0;
      if (!region || level <= 0) continue;
      const holder = state.occupation[target]?.occupier ?? region.owner;
      for (const wing of byTarget.get(target)!) {
        if (!isRaid(wing.mission) || !atWarWith(state, wing.owner, holder)) continue;
        lose(wing, gunLosses(state, wing, level, rules.raids.antiAirLossPer10000, rules.raids.antiAirPlanesPerLevel));
      }
    }
  }
  // Accidents: engine failures, bad landings and weather take a few aircraft out on missions, at war or not.
  const accidents = rules.combat.accidentsPer10000 ?? 0;
  if (accidents > 0) for (const id of ids) {
    const wing = state.wings[id];
    if (!wing || wing.mission === 'rest' || wing.planes <= 0) continue;
    const odds = wing.planes * accidents;
    const n = Math.floor(odds / 10000) + (randomInt(state, 10000) < odds % 10000 ? 1 : 0);
    if (n > 0) lose(wing, n);
  }
  // Every aircraft lost is a crew lost too.
  const crew = rules.combat.manpowerPerPlaneLost ?? 0;
  if (crew > 0) for (const id of Object.keys(lost).sort()) {
    const country = state.countries[id];
    if (country) country.manpower = Math.max(0, country.manpower - lost[id]! * crew);
  }
  if (rules.experience) dailyExperience(state, rules, ids, fought);
  for (const id of ids) {
    const wing = state.wings[id];
    if (!wing || wing.planes >= wing.size) continue;
    const stock = state.countries[wing.owner]?.stockpile;
    const have = stock?.[wing.type] ?? 0;
    if (!stock || have <= 0) continue;
    const add = Math.min(have, wing.size - wing.planes, Math.max(1, Math.floor((wing.size * rules.reinforceDailyMilli) / MILLI)));
    // New aircrews are green: the wing's experience falls by a share of the replacements' share of the wing.
    if (rules.experience && wing.experienceMilli) {
      const cut = Math.floor((Math.floor((wing.experienceMilli * add) / (wing.planes + add)) * rules.experience.replacementCostMilli) / MILLI);
      wing.experienceMilli = Math.max(0, wing.experienceMilli - Math.max(cut, 0));
      if (wing.experienceMilli === 0) delete wing.experienceMilli;
    }
    wing.planes += add;
    stock[wing.type] = have - add;
  }
  return fought;
}

/**
 * The day's experience and aces, in wing ID order.
 * - A wing flying a mission while its country is at war gains `gainPerDayMilli`, up to `maxMilli`.
 * - A wing that fought an air battle today may produce an ace (dice from the simulation's generator), up to the per-wing and per-country caps.
 * - Each ace of a wing below `atRiskBelowMilli` of its strength may be lost.
 */
function dailyExperience(state: GameState, rules: AirRules, ids: WingId[], fought: ReadonlySet<WingId>): void {
  const xp = rules.experience!;
  const warring = new Set<CountryId>();
  for (const war of state.wars) for (const c of war.split('|')) warring.add(c);
  const aces: Record<CountryId, number> = {};
  for (const id of ids) {
    const wing = state.wings[id];
    if (wing?.aces) aces[wing.owner] = (aces[wing.owner] ?? 0) + wing.aces;
  }
  for (const id of ids) {
    const wing = state.wings[id];
    if (!wing || wing.planes <= 0) continue;
    if (wing.mission !== 'rest' && warring.has(wing.owner)) wing.experienceMilli = Math.min(xp.maxMilli, (wing.experienceMilli ?? 0) + xp.gainPerDayMilli);
    const have = wing.aces ?? 0;
    if (have > 0 && wing.planes * MILLI < wing.size * xp.aces.atRiskBelowMilli) {
      let kept = have;
      for (let i = 0; i < have; i++) if (randomInt(state, 1000) < xp.aces.lossPer1000) kept--;
      if (kept < have) {
        aces[wing.owner] = (aces[wing.owner] ?? 0) - (have - kept);
        if (kept > 0) wing.aces = kept;
        else delete wing.aces;
      }
    }
    if (fought.has(id) && (wing.aces ?? 0) < xp.aces.maxPerWing && (aces[wing.owner] ?? 0) < xp.aces.maxPerCountry && randomInt(state, 10000) < xp.aces.chancePer10000) {
      wing.aces = (wing.aces ?? 0) + 1;
      aces[wing.owner] = (aces[wing.owner] ?? 0) + 1;
    }
  }
}

/** The first state of its own, in ID order, from which a country's missiles reach a target. '' when none does. */
export function missileSite(state: GameState, land: LandData, country: CountryId, target: StateId): StateId {
  const range = land.air?.missiles?.rangeKm ?? 0;
  for (const id of land.stateIds) {
    if (state.states[id]?.owner === country && !enemyHeld(state, id) && withinKm(land, id, target, range)) return id;
  }
  return '';
}

/** Why a country cannot fire missiles at a state now, or '' when it can. */
export function checkMissileLaunch(state: GameState, land: LandData, country: CountryId, target: StateId, count: number): string {
  const rules = land.air?.missiles;
  if (!rules || !land.air?.bombing) return 'There are no guided missiles in this game';
  const region = state.states[target];
  if (!region) return 'No such state';
  if (!Number.isInteger(count) || count <= 0 || count > rules.maxSalvo) return `A launch is 1 to ${rules.maxSalvo} missiles`;
  if ((state.countries[country]?.stockpile[rules.equipment] ?? 0) < count) return 'Not enough missiles in store';
  if (!atWarWith(state, country, state.occupation[target]?.occupier ?? region.owner)) return 'That state does not work for a country you are at war with';
  if (missileSite(state, land, country, target) === '') return 'No ground of your own is within range';
  return '';
}

/** Fires missiles from store at a state's industry. The caller has checked it with `checkMissileLaunch`. */
export function launchMissiles(state: GameState, land: LandData, country: CountryId, target: StateId, count: number): void {
  const rules = land.air!.missiles!;
  const stock = state.countries[country]!.stockpile;
  stock[rules.equipment] = (stock[rules.equipment] ?? 0) - count;
  const region = state.states[target]!;
  region.bombedMilli = Math.min(land.air!.bombing!.maxDamageMilli, (region.bombedMilli ?? 0) + count * rules.damageMilliPerMissile);
}

/** Why a wing cannot make an atomic strike on a state now, or '' when it can. */
export function checkAtomicStrike(state: GameState, land: LandData, country: CountryId, wingId: WingId, target: StateId): string {
  const atomic = land.air?.atomic;
  if (!atomic) return 'There are no atomic weapons in this game';
  const wing = state.wings[wingId];
  if (!wing || wing.owner !== country) return 'No such air wing';
  if (!atomic.carriers.includes(wing.type)) return 'This kind of aircraft cannot carry an atomic bomb';
  if (deployDaysLeft(state, wing) > 0) return 'The wing is still deploying';
  if (wing.planes < atomic.minPlanes) return `The wing needs at least ${atomic.minPlanes} aircraft fit to fly`;
  const victim = state.states[target]?.owner;
  if (!victim || land.stateIndex[target] === undefined) return 'No such state';
  if (victim === country || !atWarWith(state, country, victim)) return 'Only a state of a country you are at war with can be struck';
  if (!withinKm(land, wing.base, target, land.air!.planes[wing.type]?.rangeKm ?? 0)) return 'That is out of range of the wing\'s airfield';
  if ((state.countries[country]?.stockpile[atomic.equipment] ?? 0) < 1) return 'There is no atomic bomb in store';
  return '';
}

/**
 * The chance, in thousandths, that the enemy stops a strike: the enemy's share of the air attack
 * over the target against the carrying wing's own, up to the rules' limit.
 */
export function atomicInterceptMilli(state: GameState, land: LandData, country: CountryId, wing: WingState, target: StateId): number {
  const rules = land.air!;
  const atomic = rules.atomic!;
  const over = wingsByTarget(state).get(target) ?? [];
  const enemies = [...new Set(over.map((w) => w.owner))].filter((o) => atWarWith(state, country, o)).sort();
  const theirs = presence(rules, over, enemies, state).airAttack;
  if (theirs === 0) return 0;
  const mine = presence(rules, [wing], [country], state).airAttack;
  return Math.min(atomic.maxInterceptMilli, Math.floor((theirs * MILLI) / (theirs + mine)));
}

/**
 * Drops one atomic bomb. Check it first with `checkAtomicStrike`.
 * The bomb is used up either way. If enemy aircraft over the target stop it, the wing loses aircraft.
 * Otherwise the state loses part of its Workshops, Arsenals and aircraft, levels of infrastructure and airfield,
 * and every formation there loses strength and all its organisation.
 */
export function atomicStrike(state: GameState, land: LandData, country: CountryId, wingId: WingId, target: StateId): boolean {
  const atomic = land.air!.atomic!;
  const wing = state.wings[wingId]!;
  const stock = state.countries[country]!.stockpile;
  stock[atomic.equipment] = (stock[atomic.equipment] ?? 0) - 1;
  const region = state.states[target]!;
  const victim = region.owner;
  const chance = atomicInterceptMilli(state, land, country, wing, target);
  const hit = chance === 0 || randomInt(state, MILLI) >= chance;
  const cut = (n: number) => n - Math.floor((n * (MILLI - atomic.destroyMilli)) / MILLI);
  if (!hit) {
    wing.planes -= Math.min(wing.planes, Math.max(1, Math.floor((wing.planes * atomic.interceptLossMilli) / MILLI)));
  } else {
    region.workshops -= cut(region.workshops);
    region.arsenals -= cut(region.arsenals);
    region.infrastructure = Math.max(0, region.infrastructure - atomic.infrastructureLost);
    region.population -= Math.floor((region.population * (atomic.populationLostMilli ?? 0)) / MILLI);
    if (state.airfields[target] !== undefined) state.airfields[target] = Math.max(0, state.airfields[target]! - atomic.airfieldLost);
    for (const id of sortedIds(state.wings)) {
      const based = state.wings[id]!;
      if (based.base === target) based.planes -= cut(based.planes);
    }
    for (const id of sortedIds(state.units)) {
      const unit = state.units[id]!;
      if (land.state[unit.province] !== target) continue;
      unit.strengthMilli = Math.floor((unit.strengthMilli * (MILLI - atomic.strengthLossMilli)) / MILLI);
      unit.organisationMilli = 0;
    }
  }
  state.atomicStrikes.push({ hour: state.hour, country, victim, state: target, hit });
  if (state.atomicStrikes.length > atomic.maxRecord) state.atomicStrikes.splice(0, state.atomicStrikes.length - atomic.maxRecord);
  return hit;
}

/** Why a country cannot form a new wing of this type at this state's airfield, or '' when it can. */
export function checkWingForm(state: GameState, land: LandData, country: CountryId, plane: PlaneId, base: StateId): string {
  const rules = land.air;
  if (!rules) return 'The map is not loaded';
  if (!rules.planes[plane]) return 'No such kind of aircraft';
  if (state.airfields[base] === undefined || state.states[base]?.owner !== country || state.occupation[base]) return 'Your country holds no airfield there';
  if (wingCount(state, country) >= rules.maxWingsPerCountry) return 'Too many air wings';
  if ((state.countries[country]?.stockpile[plane] ?? 0) < rules.wingSize) return `A new wing takes ${rules.wingSize} aircraft from store`;
  if (airfieldLoad(state, base) + rules.wingSize > airfieldCapacity(state, rules, base)) return 'That airfield is full';
  return '';
}

/** Forms a new wing from aircraft in store. Check it first with `checkWingForm`. The wing rests while it deploys. */
export function formWing(state: GameState, land: LandData, country: CountryId, plane: PlaneId, base: StateId): WingId {
  const rules = land.air!;
  const stock = state.countries[country]!.stockpile;
  stock[plane] = (stock[plane] ?? 0) - rules.wingSize;
  state.nextWingId += 1;
  const id = wingId(state.nextWingId);
  const wing = newWing(id, country, plane, rules.wingSize, base);
  if ((rules.deployDays ?? 0) > 0) wing.readyHour = state.hour + rules.deployDays! * 24;
  state.wings[id] = wing;
  return id;
}

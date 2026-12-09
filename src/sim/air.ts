import type { LandData } from './land';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { techBonus, withBonus } from './research';

export type WingId = string;
export type PlaneId = string;
export type Mission = 'rest' | 'superiority' | 'support';

export interface PlaneRule {
  /** Strength against other aircraft, per plane. */
  airAttack: number;
  /** Help given to the army below, per plane. */
  support: number;
  /** How far from its home state a wing can fly a mission, in kilometres. */
  rangeKm: number;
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
  combat: {
    planesLostPer1000Attack: number;
    supportMilliPer1000Points: number;
    maxSupportMilli: number;
  };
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

/**
 * Whether two states lie within `km` of each other, centre to centre. Whole numbers only:
 * the east-west gap is shortened by the cosine of the latitude halfway between, and squares are compared.
 */
export function withinKm(land: LandData, a: StateId, b: StateId, km: number): boolean {
  const i = land.stateIndex[a], j = land.stateIndex[b];
  if (i === undefined || j === undefined) return false;
  if (i === j) return true;
  const latA = land.stateLat[i]!, latB = land.stateLat[j]!;
  const north = Math.floor((Math.abs(latA - latB) * KM_MILLI_PER_CENTIDEGREE) / MILLI);
  let gap = Math.abs(land.stateLon[i]! - land.stateLon[j]!);
  if (gap > 18000) gap = 36000 - gap;
  const mid = Math.min(90, Math.floor(Math.abs(latA + latB) / 200));
  const east = Math.floor((Math.floor((gap * KM_MILLI_PER_CENTIDEGREE) / MILLI) * COS_MILLI[mid]!) / MILLI);
  return north * north + east * east <= km * km;
}

export function wingCount(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id of Object.keys(state.wings)) if (state.wings[id]!.owner === country) n++;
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

/** Aircraft, air attack and support points of some countries' wings. With `state`, research bonuses count. */
export function presence(rules: AirRules, wings: ReadonlyArray<WingState>, owners: ReadonlyArray<CountryId>, state?: GameState): AirPresence {
  const total: AirPresence = { planes: 0, airAttack: 0, support: 0 };
  for (const wing of wings) {
    if (!owners.includes(wing.owner)) continue;
    const rule = rules.planes[wing.type];
    if (!rule) continue;
    total.planes += wing.planes;
    const bonus = (value: 'airAttack' | 'support') => (state ? techBonus(state, wing.owner, `air.${wing.type}.${value}`) + techBonus(state, wing.owner, `air.all.${value}`) : 0);
    total.airAttack += withBonus(wing.planes * rule.airAttack, bonus('airAttack'));
    if (wing.mission === 'support') total.support += withBonus(wing.planes * rule.support, bonus('support'));
  }
  return total;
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
export function airSupport(rules: AirRules, wings: ReadonlyArray<WingState> | undefined, side: ReadonlyArray<CountryId>, enemy: ReadonlyArray<CountryId>, state?: GameState): AirSupport {
  if (!wings) return { milli: 0, points: 0, shareMilli: MILLI };
  const mine = presence(rules, wings, side, state);
  const theirs = presence(rules, wings, enemy, state);
  const shareMilli = theirs.airAttack === 0 ? MILLI : Math.floor((mine.airAttack * MILLI) / (mine.airAttack + theirs.airAttack));
  const raw = Math.floor((mine.support * rules.combat.supportMilliPer1000Points) / 1000);
  const milli = Math.min(rules.combat.maxSupportMilli, Math.floor((raw * shareMilli) / MILLI));
  return { milli, points: mine.support, shareMilli };
}

/** An air battle over one state, worked out fresh from the missions being flown. */
export interface AirBattle {
  state: StateId;
  sides: { country: CountryId; planes: number; airAttack: number; losses: number }[];
}

function atWarWith(state: GameState, a: CountryId, b: CountryId): boolean {
  return state.wars.includes(a < b ? `${a}|${b}` : `${b}|${a}`);
}

/** Every air battle being fought today, in state order. */
export function currentAirBattles(state: GameState, rules: AirRules): AirBattle[] {
  const battles: AirBattle[] = [];
  if (state.wars.length === 0) return battles;
  const byTarget = wingsByTarget(state);
  for (const target of [...byTarget.keys()].sort()) {
    const wings = byTarget.get(target)!;
    const owners = [...new Set(wings.map((w) => w.owner))].sort();
    if (owners.length < 2) continue;
    const sides: AirBattle['sides'] = [];
    for (const country of owners) {
      const enemies = owners.filter((o) => atWarWith(state, country, o));
      if (enemies.length === 0) continue;
      const mine = presence(rules, wings, [country], state);
      const theirs = presence(rules, wings, enemies, state);
      const losses = theirs.airAttack === 0 ? 0 : Math.min(mine.planes, Math.max(1, Math.floor((theirs.airAttack * rules.combat.planesLostPer1000Attack) / 1000)));
      sides.push({ country, planes: mine.planes, airAttack: mine.airAttack, losses });
    }
    if (sides.some((s) => s.losses > 0)) battles.push({ state: target, sides });
  }
  return battles;
}

/** The nearest airfield a country still holds, by state ID order, or '' when it has none. */
function fallbackBase(state: GameState, country: CountryId): StateId {
  for (const id of sortedIds(state.airfields)) if (state.states[id]?.owner === country) return id;
  return '';
}

/**
 * The daily round in the air.
 * - Wings whose airfield has fallen fly to another of their country's fields, or are lost with none left.
 * - Wings of countries at war over the same state fight, and each side's losses are spread over its wings by size.
 * - Wings below full strength take replacement aircraft from their country's stockpile.
 */
export function dailyAir(state: GameState, land: LandData): void {
  const rules = land.air;
  if (!rules) return;
  const ids = sortedIds(state.wings);
  if (ids.length === 0) return;
  for (const id of ids) {
    const wing = state.wings[id]!;
    if (state.states[wing.base]?.owner === wing.owner) continue;
    const refuge = fallbackBase(state, wing.owner);
    if (refuge === '') { delete state.wings[id]; continue; }
    wing.base = refuge;
    wing.mission = 'rest';
    wing.target = '';
  }
  const byTarget = state.wars.length === 0 ? undefined : wingsByTarget(state);
  for (const battle of currentAirBattles(state, rules)) {
    const wings = byTarget!.get(battle.state)!;
    for (const side of battle.sides) {
      if (side.losses === 0) continue;
      const mine = wings.filter((w) => w.owner === side.country);
      let left = side.losses;
      for (const wing of mine) {
        const share = Math.min(wing.planes, Math.floor((side.losses * wing.planes) / side.planes));
        wing.planes -= share;
        left -= share;
      }
      // What rounding left over falls on the wings in ID order.
      for (const wing of mine) {
        if (left <= 0) break;
        const more = Math.min(wing.planes, left);
        wing.planes -= more;
        left -= more;
      }
    }
  }
  for (const id of ids) {
    const wing = state.wings[id];
    if (!wing || wing.planes >= wing.size) continue;
    const stock = state.countries[wing.owner]?.stockpile;
    const have = stock?.[wing.type] ?? 0;
    if (!stock || have <= 0) continue;
    const add = Math.min(have, wing.size - wing.planes, Math.max(1, Math.floor((wing.size * rules.reinforceDailyMilli) / MILLI)));
    wing.planes += add;
    stock[wing.type] = have - add;
  }
}

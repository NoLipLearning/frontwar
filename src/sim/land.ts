import { MILLI, type CountryId, type GameState } from './state';
import type { RiverSize, TerrainRules, UnitType } from './terrain';
import type { ProvinceId, Terrain, WorldMap } from './world';

export type FormationId = string;
export type UnitId = string;

/** A kind of division. Fixed for now; the Formation designer comes later. */
export interface FormationRule {
  /** Which row of the terrain rules applies to it. */
  unitType: UnitType;
  /** Kilometres a day on plains with no river in the way. */
  speedKmPerDay: number;
  /** Men at full strength. */
  men: number;
}

/** Balance numbers for armies, loaded from data/rules/land.json. */
export interface LandRules {
  maxUnitsPerCountry: number;
  /** Longest march, in provinces, one order may hold. Keeps saved games bounded. */
  maxPathLength: number;
  formations: Record<FormationId, FormationRule>;
}

/** One formation on the map. */
export interface UnitState {
  id: UnitId;
  owner: CountryId;
  formation: FormationId;
  province: ProvinceId;
  /** Share of its full strength in men and equipment, in thousandths. */
  strengthMilli: number;
  /** Provinces still to march through, nearest first. Empty when standing still. */
  path: ProvinceId[];
  /** Thousandths of an hour already marched towards the next province. */
  progressMilli: number;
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
}

export function buildLandData(world: WorldMap, rules: LandRules, terrainRules: TerrainRules): LandData {
  const land: LandData = { rules, terrainRules, terrain: ['plains'], state: [''], neighbours: [[]], km: [[]], river: [[]] };
  for (const p of world.provinces) {
    land.terrain[p.id] = p.terrain;
    land.state[p.id] = p.state;
    land.neighbours[p.id] = p.neighbours;
    land.km[p.id] = p.km;
    land.river[p.id] = p.neighbours.map((n) => p.rivers.find(([other]) => other === n)?.[1] ?? 0);
  }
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

/** How long a formation takes to march from a province into a neighbouring one, or null if they do not touch. */
export function stepCost(land: LandData, formation: FormationId, from: ProvinceId, to: ProvinceId): StepCost | null {
  const rule = land.rules.formations[formation];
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

/** Whether a country's formations may stand in a province. For now: only on its own soil. War and access come with combat. */
export function canEnter(state: GameState, land: LandData, country: CountryId, province: ProvinceId): boolean {
  const region = state.states[land.state[province] ?? ''];
  return region !== undefined && region.owner === country;
}

/**
 * The quickest march from one province to another, as the list of provinces to pass
 * through (ending at the destination), or null when there is no way. Equal routes are
 * settled by province ID, so every machine picks the same one.
 */
export function findPath(state: GameState, land: LandData, country: CountryId, formation: FormationId, from: ProvinceId, to: ProvinceId): ProvinceId[] | null {
  if (from === to) return [];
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
      const step = stepCost(land, formation, at, next);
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
export function hoursToArrive(land: LandData, unit: UnitState): number {
  let hours = -Math.floor(unit.progressMilli / MILLI);
  let at = unit.province;
  for (const next of unit.path) {
    hours += Math.ceil((stepCost(land, unit.formation, at, next)?.hoursMilli ?? 0) / MILLI);
    at = next;
  }
  return unit.path.length === 0 ? 0 : Math.max(1, hours);
}

/** Adds a formation to the game and returns it. IDs count upwards and are never reused. */
export function addUnit(state: GameState, owner: CountryId, formation: FormationId, province: ProvinceId): UnitState {
  state.nextUnitId += 1;
  const id = `U${String(state.nextUnitId).padStart(7, '0')}`;
  const unit: UnitState = { id, owner, formation, province, strengthMilli: MILLI, path: [], progressMilli: 0 };
  state.units[id] = unit;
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
}

/** One hour of marching for every formation that has orders. */
export function hourlyMovement(state: GameState, land: LandData): void {
  if (state.marching.length === 0) return;
  let arrived: UnitId[] | undefined;
  for (const id of state.marching) {
    const unit = state.units[id];
    const next = unit?.path[0];
    if (!unit || next === undefined) { (arrived ??= []).push(id); continue; }
    const step = stepCost(land, unit.formation, unit.province, next);
    // The way ahead was lost, for example to another country: halt where it stands.
    if (!step || !canEnter(state, land, unit.owner, next)) {
      unit.path = [];
      unit.progressMilli = 0;
      (arrived ??= []).push(id);
      continue;
    }
    unit.progressMilli += MILLI;
    if (unit.progressMilli >= step.hoursMilli) {
      unit.province = next;
      unit.path.shift();
      unit.progressMilli = 0;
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

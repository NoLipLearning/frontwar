import { MILLI, type CountryId, type GameState } from './state';
import type { NavyRules } from './navy';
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
  /** Strength when attacking and when defending. */
  attack: number;
  defence: number;
  /** How much of the front it takes up. */
  width: number;
  /** Equipment it holds at full strength. Lost strength is rebuilt from the country's stockpile of these. */
  equipment: Record<string, number>;
}

export interface SupplyRules {
  /** Formations a state feeds with no infrastructure at all. */
  baseCapacity: number;
  capacityPerInfrastructure: number;
  /** Share of capacity available in a state owned by someone else. */
  foreignGroundMilli: number;
  /** Below this, formations waste away and get no reinforcements. */
  lowSupplyMilli: number;
  attritionDailyMilli: number;
  /** A formation with no supply at all fights at this share of its strength. */
  minCombatMilli: number;
  /** Strength a fully supplied formation can rebuild in a day. */
  reinforceDailyMilli: number;
}

export interface CombatRules {
  /** Organisation both sides lose each hour at equal strength, in thousandths. */
  baseOrgLossMilli: number;
  maxOrgLossMilli: number;
  /** Strength lost for each point of organisation lost, in thousandths. */
  strengthLossShareMilli: number;
  /** Organisation regained each day out of battle. */
  orgRecoveryDailyMilli: number;
  /** Terrain and rivers never cut a formation's strength below this share. */
  minModifierMilli: number;
}

/** Balance numbers for armies, loaded from data/rules/land.json. */
export interface LandRules {
  maxUnitsPerCountry: number;
  /** Longest march, in provinces, one order may hold. Keeps saved games bounded. */
  maxPathLength: number;
  formations: Record<FormationId, FormationRule>;
  combat: CombatRules;
  supply: SupplyRules;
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
  provincesOfState: Record<string, ProvinceId[]>;
  /** For each province: the sea zone it looks out on, or 0. */
  seaOf: number[];
  /** For each sea zone (by ID; entry 0 is unused): the zones it touches and the kilometres to each. */
  seaNeighbours: number[][];
  seaKm: number[][];
  /** Navy rules. Without them fleets cannot sail. */
  navy?: NavyRules;
}

export function buildLandData(world: WorldMap, rules: LandRules, terrainRules: TerrainRules, navy?: NavyRules): LandData {
  const land: LandData = { rules, terrainRules, terrain: ['plains'], state: [''], neighbours: [[]], km: [[]], river: [[]], provincesOfState: {}, seaOf: [0], seaNeighbours: [[]], seaKm: [[]], navy };
  for (const sea of world.seas ?? []) {
    land.seaNeighbours[sea.id] = sea.neighbours;
    land.seaKm[sea.id] = sea.km;
  }
  for (const s of world.states) land.provincesOfState[s.id] = [...s.provinces].sort((a, b) => a - b);
  for (const p of world.provinces) {
    land.terrain[p.id] = p.terrain;
    land.state[p.id] = p.state;
    land.neighbours[p.id] = p.neighbours;
    land.km[p.id] = p.km;
    land.seaOf[p.id] = p.sea ?? 0;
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

/** The key under which a war between two countries is kept: the two IDs in order. */
export const warKey = (a: CountryId, b: CountryId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function atWar(state: GameState, a: CountryId, b: CountryId): boolean {
  return a !== b && state.wars.includes(warKey(a, b));
}

/** Who holds a province right now: an occupier if there is one, otherwise the owner of its state. */
export function controllerOf(state: GameState, land: LandData, province: ProvinceId): CountryId | undefined {
  return state.control[province] ?? state.states[land.state[province] ?? '']?.owner;
}

/** Whether a country's formations may march into a province: its own ground, or ground held by a country it is at war with. */
export function canEnter(state: GameState, land: LandData, country: CountryId, province: ProvinceId): boolean {
  const holder = controllerOf(state, land, province);
  return holder !== undefined && (holder === country || atWar(state, country, holder));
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
  const unit: UnitState = { id, owner, formation, province, strengthMilli: MILLI, organisationMilli: MILLI, lastCombatHour: -1, path: [], progressMilli: 0 };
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
}

export const supplyKey = (country: CountryId, stateId: string) => `${country}|${stateId}`;

/** A formation's need: 1, or more where the ground lets less supply through. */
export function supplyDemandMilli(land: LandData, unit: UnitState): number {
  const flow = land.terrainRules.terrain[land.terrain[unit.province]!]?.supplyMilli ?? MILLI;
  return Math.floor((MILLI * MILLI) / Math.max(1, flow));
}

/** How many formations a state can feed for one country, in thousandths. Less on foreign ground. */
export function supplyCapacityMilli(state: GameState, land: LandData, country: CountryId, stateId: string): number {
  const rules = land.rules.supply;
  const region = state.states[stateId];
  const full = (rules.baseCapacity + (region?.infrastructure ?? 0) * rules.capacityPerInfrastructure) * MILLI;
  return region?.owner === country ? full : Math.floor((full * rules.foreignGroundMilli) / MILLI);
}

/** Supply everywhere there are formations, worked out fresh from where they stand. */
export function supplyTable(state: GameState, land: LandData): Map<string, SupplyLine> {
  const table = new Map<string, SupplyLine>();
  for (const id in state.units) {
    const unit = state.units[id]!;
    const stateId = land.state[unit.province]!;
    const key = supplyKey(unit.owner, stateId);
    let line = table.get(key);
    if (!line) {
      const region = state.states[stateId];
      line = { state: stateId, country: unit.owner, infrastructure: region?.infrastructure ?? 0, foreign: region?.owner !== unit.owner, capacityMilli: supplyCapacityMilli(state, land, unit.owner, stateId), demandMilli: 0, formations: 0, supplyMilli: MILLI };
      table.set(key, line);
    }
    line.demandMilli += supplyDemandMilli(land, unit);
    line.formations += 1;
  }
  for (const line of table.values()) {
    line.supplyMilli = line.demandMilli <= line.capacityMilli ? MILLI : Math.floor((line.capacityMilli * MILLI) / line.demandMilli);
  }
  return table;
}

export function supplyOf(table: Map<string, SupplyLine>, land: LandData, unit: UnitState): number {
  return table.get(supplyKey(unit.owner, land.state[unit.province]!))?.supplyMilli ?? MILLI;
}

/** How hard a formation fights for its supply: full when fed, down to the minimum with nothing. */
export function supplyCombatMilli(land: LandData, supplyMilli: number): number {
  const min = land.rules.supply.minCombatMilli;
  return min + Math.floor(((MILLI - min) * supplyMilli) / MILLI);
}

/** One side of a battle, with the causes of its strength. */
export interface BattleSide {
  /** Formations fighting this hour, in ID order. */
  engaged: UnitId[];
  /** Formations waiting because the front is full. */
  reserve: UnitId[];
  /** Total strength after terrain and rivers. */
  power: number;
  /** Organisation each engaged formation loses this hour, in thousandths. */
  orgLossMilli: number;
  /** One line per engaged formation: its base strength and what the ground did to it. */
  lines: { unit: UnitId; base: number; terrainMilli: number; riverMilli: number; supplyMilli: number; power: number }[];
}

/** A battle for one province, worked out fresh each hour from where formations stand and where they are heading. */
export interface Battle {
  province: ProvinceId;
  terrain: Terrain;
  width: number;
  attackers: BattleSide;
  defenders: BattleSide;
}

/** Formations standing in each province that holds any. Built only when a war is on. */
function unitsByProvince(state: GameState): Map<ProvinceId, UnitState[]> {
  const map = new Map<ProvinceId, UnitState[]>();
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id]!;
    const list = map.get(unit.province);
    if (list) list.push(unit);
    else map.set(unit.province, [unit]);
  }
  return map;
}

function fillSide(land: LandData, supply: Map<string, SupplyLine>, units: UnitState[], width: number, strengthOf: (u: UnitState) => { base: number; terrainMilli: number; riverMilli: number }): BattleSide {
  const side: BattleSide = { engaged: [], reserve: [], power: 0, orgLossMilli: 0, lines: [] };
  let used = 0;
  for (const unit of units) {
    const w = land.rules.formations[unit.formation]?.width ?? 0;
    // The first formation always fits, however narrow the ground.
    if (unit.organisationMilli <= 0 || (side.engaged.length > 0 && used + w > width)) { side.reserve.push(unit.id); continue; }
    used += w;
    const { base, terrainMilli, riverMilli } = strengthOf(unit);
    const modifier = Math.max(land.rules.combat.minModifierMilli, MILLI + terrainMilli + riverMilli);
    const supplyMilli = supplyOf(supply, land, unit);
    const fed = Math.floor((Math.floor((base * unit.strengthMilli) / MILLI) * supplyCombatMilli(land, supplyMilli)) / MILLI);
    const power = Math.max(1, Math.floor((fed * modifier) / MILLI));
    side.engaged.push(unit.id);
    side.lines.push({ unit: unit.id, base, terrainMilli, riverMilli, supplyMilli, power });
    side.power += power;
  }
  return side;
}

/** Every battle being fought this hour, in province order. */
export function currentBattles(state: GameState, land: LandData): Battle[] {
  if (state.wars.length === 0 || state.marching.length === 0) return [];
  let standing: Map<ProvinceId, UnitState[]> | undefined;
  const attacks = new Map<ProvinceId, UnitState[]>();
  for (const id of state.marching) {
    const unit = state.units[id];
    const next = unit?.path[0];
    if (!unit || next === undefined || unit.organisationMilli <= 0) continue;
    const holder = controllerOf(state, land, next);
    if (holder === undefined || !stepCost(land, unit.formation, unit.province, next)) continue;
    standing ??= unitsByProvince(state);
    if (!standing.get(next)?.some((d) => atWar(state, unit.owner, d.owner))) continue;
    const list = attacks.get(next);
    if (list) list.push(unit);
    else attacks.set(next, [unit]);
  }
  const battles: Battle[] = [];
  if (attacks.size === 0) return battles;
  const supply = supplyTable(state, land);
  const combat = land.rules.combat;
  for (const province of [...attacks.keys()].sort((a, b) => a - b)) {
    const attackers = attacks.get(province)!;
    const defenders = standing!.get(province)!.filter((d) => attackers.some((a) => atWar(state, a.owner, d.owner)));
    const terrain = land.terrain[province]!;
    const ground = land.terrainRules.terrain[terrain];
    const width = ground.combatWidth;
    const own = (u: UnitState) => land.terrainRules.unitTypes[land.rules.formations[u.formation]?.unitType ?? ''];
    const attack = fillSide(land, supply, attackers, width, (u) => {
      const level = land.river[u.province]![land.neighbours[u.province]!.indexOf(province)]!;
      const river: RiverSize | null = level === 2 ? 'greatRiver' : level === 1 ? 'river' : null;
      return {
        base: land.rules.formations[u.formation]?.attack ?? 0,
        terrainMilli: ground.attackMilli + (own(u)?.[terrain]?.attackMilli ?? 0),
        riverMilli: river ? Math.min(0, land.terrainRules.rivers[river].attackMilli + (own(u)?.[river]?.attackMilli ?? 0)) : 0,
      };
    });
    const defence = fillSide(land, supply, defenders, width, (u) => ({
      base: land.rules.formations[u.formation]?.defence ?? 0,
      terrainMilli: ground.defenceMilli + (own(u)?.[terrain]?.defenceMilli ?? 0),
      riverMilli: 0,
    }));
    if (attack.engaged.length === 0) continue;
    const loss = (theirs: number, mine: number) => Math.min(combat.maxOrgLossMilli, Math.max(1, Math.floor((combat.baseOrgLossMilli * theirs) / Math.max(1, mine))));
    // Defenders with no organisation left cannot hold: they are swept aside this hour.
    defence.orgLossMilli = defence.engaged.length === 0 ? 0 : loss(attack.power, defence.power);
    attack.orgLossMilli = defence.engaged.length === 0 ? 0 : loss(defence.power, attack.power);
    battles.push({ province, terrain, width, attackers: attack, defenders: defence });
  }
  return battles;
}

function removeUnit(state: GameState, id: UnitId): void {
  setMarching(state, id, false);
  delete state.units[id];
}

/** Takes organisation and some strength off a formation. */
function hit(state: GameState, land: LandData, unit: UnitState, orgLossMilli: number): void {
  unit.organisationMilli = Math.max(0, unit.organisationMilli - orgLossMilli);
  // At least a thousandth an hour: nobody fights for free.
  unit.strengthMilli = Math.max(1, unit.strengthMilli - Math.max(1, Math.floor((orgLossMilli * land.rules.combat.strengthLossShareMilli) / MILLI)));
  unit.lastCombatHour = state.hour;
}

/** One hour of fighting. Losses are worked out for every battle first and then applied, so the order of battles never matters. */
export function hourlyCombat(state: GameState, land: LandData): void {
  const battles = currentBattles(state, land);
  if (battles.length === 0) return;
  for (const battle of battles) {
    for (const id of battle.attackers.engaged) hit(state, land, state.units[id]!, battle.attackers.orgLossMilli);
    for (const id of battle.defenders.engaged) hit(state, land, state.units[id]!, battle.defenders.orgLossMilli);
  }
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
    for (const id of [...battle.defenders.engaged, ...battle.defenders.reserve]) {
      const unit = state.units[id];
      if (!unit || unit.organisationMilli > 0 || unit.province !== battle.province) continue;
      let refuge = 0;
      for (const next of land.neighbours[battle.province]!) {
        if (controllerOf(state, land, next) !== unit.owner) continue;
        if (battle.attackers.engaged.some((a) => state.units[a]?.province === next)) continue;
        if (refuge === 0 || next < refuge) refuge = next;
      }
      if (refuge === 0) removeUnit(state, id);
      else {
        unit.province = refuge;
        unit.path = [];
        unit.progressMilli = 0;
        setMarching(state, id, false);
      }
    }
  }
}

/** A formation takes hold of the province it has just entered, and of the whole state once every province of it is taken. */
function takeControl(state: GameState, land: LandData, unit: UnitState): void {
  const province = unit.province;
  const holder = controllerOf(state, land, province);
  if (holder === undefined || holder === unit.owner || !atWar(state, unit.owner, holder)) return;
  const stateId = land.state[province]!;
  const region = state.states[stateId]!;
  if (region.owner === unit.owner) delete state.control[province];
  else state.control[province] = unit.owner;
  const provinces = land.provincesOfState[stateId] ?? [];
  if (region.owner !== unit.owner && provinces.every((p) => state.control[p] === unit.owner)) {
    region.owner = unit.owner;
    for (const p of provinces) delete state.control[p];
  }
}

/**
 * The daily round for armies: supply, rest and reinforcement.
 * - Out of battle for a day, a formation gets organisation back, in proportion to its supply.
 * - Badly supplied formations waste away.
 * - Fed and rested formations rebuild lost strength from their country's equipment stockpile.
 */
export function dailyArmies(state: GameState, land: LandData): void {
  const combat = land.rules.combat, rules = land.rules.supply;
  const table = supplyTable(state, land);
  let rebuilding: UnitId[] | undefined;
  for (const id in state.units) {
    const unit = state.units[id]!;
    const supply = supplyOf(table, land, unit);
    const rested = unit.lastCombatHour <= state.hour - 24;
    if (rested && unit.organisationMilli < MILLI) {
      unit.organisationMilli = Math.min(MILLI, unit.organisationMilli + Math.floor((combat.orgRecoveryDailyMilli * supply) / MILLI));
    }
    if (supply < rules.lowSupplyMilli) unit.strengthMilli = Math.max(1, unit.strengthMilli - rules.attritionDailyMilli);
    else if (rested && unit.strengthMilli < MILLI) (rebuilding ??= []).push(id);
  }
  if (!rebuilding) return;
  // In ID order, so that when the stockpile runs short every machine gives it to the same formations.
  for (const id of rebuilding.sort()) {
    const unit = state.units[id]!;
    const stock = state.countries[unit.owner]?.stockpile;
    const needs = land.rules.formations[unit.formation]?.equipment;
    if (!stock || !needs) continue;
    let gain = Math.min(MILLI - unit.strengthMilli, Math.floor((rules.reinforceDailyMilli * supplyOf(table, land, unit)) / MILLI));
    // Cut the day's rebuilding back to what the scarcest kind of equipment allows.
    for (const kind of Object.keys(needs).sort()) {
      const perPoint = needs[kind]!;
      if (perPoint > 0) gain = Math.min(gain, Math.floor(((stock[kind] ?? 0) * MILLI) / perPoint));
    }
    if (gain <= 0) continue;
    for (const kind of Object.keys(needs).sort()) {
      const used = Math.ceil((needs[kind]! * gain) / MILLI);
      stock[kind] = Math.max(0, (stock[kind] ?? 0) - used);
    }
    unit.strengthMilli += gain;
  }
}

/** One hour of marching for every formation that has orders. Run after the hour's fighting. */
export function hourlyMovement(state: GameState, land: LandData): void {
  if (state.marching.length === 0) return;
  let arrived: UnitId[] | undefined;
  let standing: Map<ProvinceId, UnitState[]> | undefined;
  for (const id of [...state.marching]) {
    const unit = state.units[id];
    const next = unit?.path[0];
    if (!unit || next === undefined) { (arrived ??= []).push(id); continue; }
    const step = stepCost(land, unit.formation, unit.province, next);
    // The way ahead was lost, for example when peace was made: halt where it stands.
    if (!step || !canEnter(state, land, unit.owner, next)) {
      unit.path = [];
      unit.progressMilli = 0;
      (arrived ??= []).push(id);
      continue;
    }
    // Enemy formations in the way must be beaten before anyone marches in.
    if (state.wars.length > 0) {
      standing ??= unitsByProvince(state);
      if (standing.get(next)?.some((d) => state.units[d.id] && d.province === next && atWar(state, unit.owner, d.owner))) continue;
    }
    unit.progressMilli += MILLI;
    if (unit.progressMilli >= step.hoursMilli) {
      unit.province = next;
      unit.path.shift();
      unit.progressMilli = 0;
      if (state.wars.length > 0) { takeControl(state, land, unit); standing = undefined; }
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

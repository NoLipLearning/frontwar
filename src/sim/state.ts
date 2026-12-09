/**
 * The whole game lives in one serialisable object (architecture rule 2).
 * Only plain data here: no classes, functions, Maps, Sets or Dates.
 * All quantities are whole numbers (rule 6). Fractions are stored in thousandths.
 */

import type { ConstructionProject, EquipmentId, ProductionLine, ResourceId } from './economy';
import type { EventsState } from './events';
import type { TradeDeal } from './trade';
import type { Landing } from './landings';
import type { FormationId, UnitId, UnitState } from './land';
import { fleetId, newFleet, type FleetId, type FleetState, type StartingFleet } from './navy';
import { newWing, wingId, type StartingWing, type WingId, type WingState } from './air';
import type { ProvinceId } from './world';
import type { ArmyId, ArmyState } from './operations';

export const STATE_VERSION = 11;

/** Fixed-point scale: 1000 means 1.000 */
export const MILLI = 1000;

export type CountryId = string;
export type StateId = string;

export interface CountryState {
  id: CountryId;
  name: string;
  /** Mandate (political currency), in thousandths. */
  mandateMilli: number;
  /** Building sites, worked on in this order. Capped by the economy rules. */
  construction: ConstructionProject[];
  /** Production lines. Capped by the economy rules. */
  production: ProductionLine[];
  /** Finished equipment in store, by kind. */
  stockpile: Record<EquipmentId, number>;
  /** Raw materials in store, in tonnes. */
  resourceStock: Record<ResourceId, number>;
  /** Merchant convoys free for trade and for supplying armies overseas. */
  convoys: number;
  /** Raw materials bought from other countries, paid for in Workshops. Absent when none. */
  trades?: TradeDeal[];
  /** Ships ordered from the country's shipyards, front first. Absent when none. */
  shipQueue?: { kind: string; progressMilli: number }[];
  /** Arsenal output while raw materials run short, in thousandths. Absent means full output. */
  industryMilli?: number;
  /** Convoys lost to raiders so far, and the part of the next one already lost, in thousandths. */
  convoysSunk: number;
  convoyLossMilli: number;
  /** Province of the capital, or 0 when none is on record. Supply flows from here. */
  capital: ProvinceId;
  /** Armies raised so far; numbers the next one. */
  armiesRaised: number;
}

/** A state on the map: who holds it and what has been built there. */
export interface RegionState {
  id: StateId;
  owner: CountryId;
  workshops: number;
  arsenals: number;
  /** Roads and railways, level 0 to 5. */
  infrastructure: number;
  /** How many Workshops and Arsenals together the state has room for. */
  slots: number;
  /** Fortifications, level 0 to 5. Absent means none. They strengthen the owner's formations defending in the state. */
  forts?: number;
  /** Shipyards: they build warships and convoys. Absent means none. */
  shipyards?: number;
  /** Anti-aircraft guns, level 0 to 5. Absent means none. They cut the air support the owner's enemies get over the state. */
  antiAir?: number;
  /** Raw materials the state yields, in thousand tonnes a year. */
  resources: Record<ResourceId, number>;
}

export interface GameState {
  /** Save format version. Bumped whenever the shape of this object changes. */
  version: number;
  /** Hours since 00:00 on 1 January 1936. There is no upper limit. */
  hour: number;
  /** State of the simulation's own random generator. */
  rngState: number;
  /** Countries keyed by ID. Always iterate in sorted ID order (rule 7). */
  countries: Record<CountryId, CountryState>;
  /** States of the map keyed by ID. */
  states: Record<StateId, RegionState>;
  /** Formations on the map keyed by ID. Capped per country by the land rules. */
  units: Record<UnitId, UnitState>;
  /** The number given to the last formation created. IDs are never reused. */
  nextUnitId: number;
  /** IDs of formations with marching orders, in ID order, so idle armies cost nothing each hour. */
  marching: UnitId[];
  /** Wars, each as the two country IDs in order joined by a bar, kept sorted. */
  wars: string[];
  /** Provinces held by someone other than the owner of their state. At most one entry per province. */
  control: Record<number, CountryId>;
  /** Fleets keyed by ID. Capped per country by the navy rules. */
  fleets: Record<FleetId, FleetState>;
  /** The number given to the last fleet created. IDs are never reused. */
  nextFleetId: number;
  /** Naval bases: province to level. A base belongs to whoever holds its province. */
  navalBases: Record<number, number>;
  /** Provinces with a port, naval or commercial, in number order. Supplies cross the sea between ports. */
  ports: ProvinceId[];
  /** Airfields: state to level. An airfield belongs to whoever owns the state. */
  airfields: Record<StateId, number>;
  /** Air wings keyed by ID. Capped per country by the air rules. */
  wings: Record<WingId, WingState>;
  /** The number given to the last wing created. IDs are never reused. */
  nextWingId: number;
  /** Armies keyed by ID. Capped per country by the operation rules. */
  armies: Record<ArmyId, ArmyState>;
  /** The number given to the last army created. IDs are never reused. */
  nextArmyId: number;
  /** Events waiting for an answer and answered, and decisions taken. Absent until the first event fires. */
  events?: EventsState;
  /** Landings being prepared, in the order they were ordered. Absent when none. */
  landings?: Landing[];
}

export interface NewGameOptions {
  seed: number;
  countries: ReadonlyArray<{ id: CountryId; name: string; convoys?: number; capital?: ProvinceId; resourceStock?: Record<ResourceId, number>; stockpile?: Record<EquipmentId, number> }>;
  /** Commercial ports. Naval bases count as ports too. */
  ports?: ReadonlyArray<{ province: ProvinceId }>;
  states?: ReadonlyArray<Omit<RegionState, 'arsenals' | 'resources'> & { arsenals?: number; resources?: Record<ResourceId, number> }>;
  units?: ReadonlyArray<{ owner: CountryId; formation: FormationId; province: ProvinceId }>;
  navalBases?: ReadonlyArray<{ province: ProvinceId; level: number }>;
  fleets?: ReadonlyArray<StartingFleet>;
  airfields?: ReadonlyArray<{ state: StateId; level: number }>;
  wings?: ReadonlyArray<StartingWing>;
}

export function createInitialState(options: NewGameOptions): GameState {
  const countries: Record<CountryId, CountryState> = {};
  for (const c of options.countries) {
    countries[c.id] = { id: c.id, name: c.name, mandateMilli: 0, construction: [], production: [], stockpile: { ...(c.stockpile ?? {}) }, resourceStock: { ...(c.resourceStock ?? {}) }, convoys: c.convoys ?? 0, convoysSunk: 0, convoyLossMilli: 0, capital: c.capital ?? 0, armiesRaised: 0 };
  }
  const states: Record<StateId, RegionState> = {};
  for (const s of options.states ?? []) {
    if (!countries[s.owner]) throw new Error(`State ${s.id} belongs to unknown country ${s.owner}`);
    states[s.id] = { id: s.id, owner: s.owner, workshops: s.workshops, arsenals: s.arsenals ?? 0, infrastructure: s.infrastructure, slots: s.slots, resources: { ...(s.resources ?? {}) } };
    if (s.forts) states[s.id]!.forts = s.forts;
    if (s.antiAir) states[s.id]!.antiAir = s.antiAir;
    if (s.shipyards) states[s.id]!.shipyards = s.shipyards;
  }
  const state: GameState = { version: STATE_VERSION, hour: 0, rngState: options.seed >>> 0, countries, states, units: {}, nextUnitId: 0, marching: [], wars: [], control: {}, fleets: {}, nextFleetId: 0, navalBases: {}, ports: [], airfields: {}, wings: {}, nextWingId: 0, armies: {}, nextArmyId: 0 };
  for (const u of options.units ?? []) {
    if (!countries[u.owner]) throw new Error(`A formation belongs to unknown country ${u.owner}`);
    state.nextUnitId += 1;
    const id = `U${String(state.nextUnitId).padStart(7, '0')}`;
    state.units[id] = { id, owner: u.owner, formation: u.formation, province: u.province, strengthMilli: MILLI, organisationMilli: MILLI, lastCombatHour: -1, path: [], progressMilli: 0 };
  }
  for (const b of options.navalBases ?? []) state.navalBases[b.province] = b.level;
  state.ports = [...new Set([...(options.ports ?? []).map((x) => x.province), ...(options.navalBases ?? []).map((b) => b.province)])].sort((a, b) => a - b);
  for (const f of options.fleets ?? []) {
    if (!countries[f.owner]) throw new Error(`A fleet belongs to unknown country ${f.owner}`);
    if (state.navalBases[f.base] === undefined) throw new Error(`A fleet of ${f.owner} starts at province ${f.base}, which has no naval base`);
    state.nextFleetId += 1;
    const id = fleetId(state.nextFleetId);
    state.fleets[id] = newFleet(id, f.owner, f.base, f.ships);
  }
  for (const a of options.airfields ?? []) {
    if (!states[a.state]) throw new Error(`An airfield is in unknown state ${a.state}`);
    state.airfields[a.state] = a.level;
  }
  for (const w of options.wings ?? []) {
    if (!countries[w.owner]) throw new Error(`An air wing belongs to unknown country ${w.owner}`);
    if (state.airfields[w.base] === undefined) throw new Error(`An air wing of ${w.owner} starts in ${w.base}, which has no airfield`);
    state.nextWingId += 1;
    const id = wingId(state.nextWingId);
    state.wings[id] = newWing(id, w.owner, w.type, w.planes, w.base);
  }
  return state;
}

/** IDs of a record in stable, sorted order. Use this for every loop over game objects. */
export function sortedIds<T>(record: Record<string, T>): string[] {
  return Object.keys(record).sort();
}

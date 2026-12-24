/**
 * The whole game lives in one serialisable object (architecture rule 2).
 * Only plain data here: no classes, functions, Maps, Sets or Dates.
 * All quantities are whole numbers (rule 6). Fractions are stored in thousandths.
 */

import type { ConstructionProject, EquipmentId, ProductionLine, ResourceId } from './economy';
import type { EventsState } from './events';
import type { StrategicPlan } from './strategy';
import type { GameOptions } from './options';
import type { TradeDeal } from './trade';
import type { Licence } from './traderelations';
import type { LendLeaseShipment } from './shipping';
import type { Landing, LandingNews } from './landings';
import type { FormationId, UnitId, UnitState } from './land';
import { fleetId, newFleet, type FleetId, type FleetState, type StartingFleet } from './navy';
import { newWing, wingId, type AtomicStrikeRecord, type StartingWing, type WingId, type WingState } from './air';
import type { StartingIntel } from './intel';
import type { TemplateId, TemplateState, TrainingOrder } from './formations';
import type { ProvinceId } from './world';
import { emptyResearch, type CountryResearch } from './research';

import type { Conference, Occupation, Outcome, PeaceRecord } from './peace';
import { hourOfYear } from './calendar';

export const STATE_VERSION = 25;

/** The year a new game names its winner, unless the players choose another. Play can go on after it. */
export const DEFAULT_END_YEAR = 2100;
import { emptyDiplomacy, setupPolitics, type DiplomacyState, type PoliticsSetup, type PoliticsState } from './politics';
import type { AgendaState } from './agenda';
import type { CivilWarRecord } from './civilwar';
import type { ArmyId, ArmyState, General } from './operations';
import type { ExperiencePools } from './experience';
import type { Conflict } from './wars';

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
  /** Equipment made under licence from another country (src/sim/traderelations.ts). Absent when none; capped by the rules. */
  licences?: Licence[];
  /** Lend-lease streams this country is sending. Absent when none. */
  lendLease?: LendLeaseShipment[];
  /** Ships on order, front first. A refit (kind 'refit') names its fleet and carries the work it takes, fixed when ordered. */
  shipQueue?: { kind: string; progressMilli: number; fleet?: string; costMilli?: number }[];
  /** How well the yards build each kind of ship they have built, in thousandths (TradeRules.yardEfficiency). Absent kind: not built yet. */
  yardEfficiency?: Record<string, number>;
  /** Arsenal output while raw materials run short, in thousandths. Absent means full output. */
  industryMilli?: number;
  /** Convoys lost to raiders so far, and the part of the next one already lost, in thousandths. */
  convoysSunk: number;
  convoyLossMilli: number;
  /** Province of the capital, or 0 when none is on record. Supply flows from here. */
  capital: ProvinceId;
  /** Intelligence bureau, level 0 to 5. Paid for in Mandate each day. */
  intelBureau: number;
  /** Counter-intelligence, level 0 to 5. Takes intel off everyone watching this country. Paid for in Mandate each day. */
  intelCounter: number;
  /** The one country the bureau concentrates on, or ''. */
  intelFocus: CountryId;
  /** The country whose codes the bureau is working to break, or '', and the work done, in thousandths of a day. */
  decryptTarget: CountryId;
  decryptMilli: number;
  /** Countries whose codes this country reads, with the days left until they change them. At most one entry per country. */
  codesBroken: Record<CountryId, number>;
  /** Research slots, finished technologies and the bonuses they give. */
  research: CountryResearch;
  /** The country this one is a puppet of, or '' when it is independent. */
  overlord: CountryId;
  /** Armies raised so far; numbers the next one. */
  armiesRaised: number;
  /** Men who can be called up now, for new formations and to refill losses. */
  manpower: number;
  /** Men the country could call up in all; manpower grows each month by a share of this. */
  recruitable: number;
  /**
   * Men killed, wounded past return or taken prisoner since the last 1 January: they no longer come
   * forward to serve (`dailyTraining`), and leave the population at the next yearly round.
   */
  fallen?: number;
  /** Formations in training, oldest first. Capped by the land rules. */
  training: TrainingOrder[];
  /** Command power, in thousandths: spent on field marshals, generals' traits and army orders. Absent = none yet. */
  commandMilli?: number;
  /** Named generals relieved of their armies, as they were, by name (generals.ts). Absent = none. */
  reserveGenerals?: General[];
  /** How the country rules the land it occupies (peace rules, `occupation.laws`). Absent = the default law. */
  occupationLaw?: string;
  /** Men standing guard over occupied land, taken from manpower. Absent = none. */
  garrison?: number;
  /** Army, navy and air experience, in thousandths of a point (experience.ts). Absent = the starting amounts. */
  experience?: ExperiencePools;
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
  /** Coastal forts, level 0 to 5. Absent means none. Troops landing from the sea in the state arrive more disorganised. */
  coastalForts?: number;
  /** Radar stations, level 0 to 5. Absent means none. The owner's aircraft fight better over the state. */
  radar?: number;
  /** Refineries, level 0 to 3. Absent means none. Each level makes oil. */
  refineries?: number;
  /** Share of the state's Workshops and Arsenals put out of work by bombing, in thousandths. Absent means none. Repaired a little every day. */
  bombedMilli?: number;
  /** Resistance left over after the people rose and freed part of the state: an occupier who retakes it starts here. Absent means none. */
  unrestMilli?: number;
  /** Raw materials the state yields, in thousand tonnes a year. */
  resources: Record<ResourceId, number>;
  /** The country whose home ground this was in 1936. It can be liberated back to it. */
  core: CountryId;
  /** People living in the state. They stay with the state when it changes hands. */
  population: number;
  /** Live births and deaths a year per 10,000 people (190 is 19.0 per thousand). */
  births: number;
  deaths: number;
}

export interface GameState {
  /** Save format version. Bumped whenever the shape of this object changes. */
  version: number;
  /** Hours since 00:00 on 1 January 1936. There is no upper limit. */
  hour: number;
  /** State of the simulation's own random generator. */
  rngState: number;
  /**
   * The game's seed, kept apart from `rngState`: the computer's luck in close choices is worked
   * out from it (see `aiLuckMilli` in strategy.ts) without drawing from the generator. Absent in
   * games saved before it existed, where the computer has no luck.
   */
  aiSeed?: number;
  /** Countries played by people, in ID order (src/sim/options.ts). Absent when the computer plays them all, and in older saves until the game goes on. */
  players?: CountryId[];
  /**
   * The fortunes of battle, by the province fought over: the hour they are drawn again, and the
   * attackers' and defenders' fortune in thousandths (land.json combat.fortune). Only battles
   * being fought have an entry, so it never outgrows the map. Absent when nobody is fighting.
   */
  fortunes?: Record<number, [number, number, number]>;
  /** Defenders broken so far in each battle still going on, by province (see `combat.collapse`). */
  strain?: Record<number, number>;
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
  /** Wars as records with two sides and a leader each: the truth about who fights whom. See wars.ts. */
  conflicts: Conflict[];
  /** The number given to the last war. IDs are never reused. */
  nextConflictId: number;
  /** Every pair of countries at war, "A|B" with A before B, sorted. Rebuilt from `conflicts` by `syncWars`: never write it. */
  wars: string[];
  /** Provinces held by someone other than the owner of their state. At most one entry per province. */
  control: Record<number, CountryId>;
  /** Fleets keyed by ID. Capped per country by the navy rules. */
  fleets: Record<FleetId, FleetState>;
  /** The number given to the last fleet created. IDs are never reused. */
  nextFleetId: number;
  /** Naval bases: province to level. A base belongs to whoever holds its province. */
  navalBases: Record<number, number>;
  /** Mines by sea zone and the country that laid them, keyed "zone|country". Capped per key by the navy rules; empty keys are dropped. */
  mines: Record<string, number>;
  /** Provinces with a port, naval or commercial, in number order. Supplies cross the sea between ports. */
  ports: ProvinceId[];
  /** Airfields: state to level. An airfield belongs to whoever owns the state. */
  airfields: Record<StateId, number>;
  /** Air wings keyed by ID. Capped per country by the air rules. */
  wings: Record<WingId, WingState>;
  /** The number given to the last wing created. IDs are never reused. */
  nextWingId: number;
  /** The latest atomic strikes, oldest first. Capped by the air rules. */
  atomicStrikes: AtomicStrikeRecord[];
  /** Civil wars under way. Absent when there are none. At most one per country. */
  civilWars?: CivilWarRecord[];
  /** States held in full by an enemy, with how settled they are. Rebuilt each day from `control`. */
  occupation: Record<StateId, Occupation>;
  /** Peace conferences waiting for the winners' demands, oldest first. One per defeated country at most. */
  conferences: Conference[];
  /** What the last peace conferences decided, newest last. Capped by the peace rules. */
  peaceLog: PeaceRecord[];
  /** The hour the game names its winner if nobody has won before. */
  endHour: number;
  /** How the game was won, once it has been. Play can go on afterwards. */
  outcome: Outcome | null;
  /** Each country's government, laws and advisors. */
  politics: Record<CountryId, PoliticsState>;
  /** Alarm, factions, pacts, guarantees and offers between countries. */
  diplomacy: DiplomacyState;
  /** Each country's Agenda: the goal under way, the queue, what is done and its Conditions. Made on first use. */
  agendas: Record<CountryId, AgendaState>;
  /** Armies keyed by ID. Capped per country by the operation rules. */
  armies: Record<ArmyId, ArmyState>;
  /** The number given to the last army created. IDs are never reused. */
  nextArmyId: number;
  /** Events waiting for an answer and answered, and decisions taken. Absent until the first event fires. */
  events?: EventsState;
  /** The computer's plan for each country it plays (posture and rival), set monthly by `ai.plan`. Absent until the first plan. */
  strategy?: Record<CountryId, StrategicPlan>;
  /** Landings being prepared, in the order they were ordered. Absent when none. */
  landings?: Landing[];
  /** Landings and voyages that lately came to nothing, oldest first, for the player to be told. Absent until the first. */
  landingNews?: LandingNews[];
  /** Difficulty: a country's handicap or head start, as modifiers added to its Conditions. Absent when nobody has one. */
  handicaps?: Record<CountryId, { level: string; modifiers: Partial<Record<string, number>> }>;
  /** The hour the game began, when it did not begin on 1 January 1936. */
  startHour?: number;
  /** Game rules chosen at set-up that differ from the standard (see options.ts). Absent in a standard game. */
  options?: GameOptions;
  /** Countries' own Formation designs keyed by ID. Capped per country by the land rules. */
  templates: Record<TemplateId, TemplateState>;
  /** The number given to the last design created. IDs are never reused. */
  nextTemplateId: number;
}

export interface NewGameOptions {
  seed: number;
  countries: ReadonlyArray<{ id: CountryId; name: string; convoys?: number; capital?: ProvinceId; resourceStock?: Record<ResourceId, number>; stockpile?: Record<EquipmentId, number>; manpower?: number; recruitable?: number }>;
  /** Commercial ports. Naval bases count as ports too. */
  ports?: ReadonlyArray<{ province: ProvinceId }>;
  states?: ReadonlyArray<Omit<RegionState, 'arsenals' | 'resources' | 'core' | 'population' | 'births' | 'deaths'> & { core?: CountryId; arsenals?: number; resources?: Record<ResourceId, number>; population?: number; births?: number; deaths?: number }>;
  units?: ReadonlyArray<{ owner: CountryId; formation: FormationId; province: ProvinceId }>;
  navalBases?: ReadonlyArray<{ province: ProvinceId; level: number }>;
  fleets?: ReadonlyArray<StartingFleet>;
  airfields?: ReadonlyArray<{ state: StateId; level: number }>;
  wings?: ReadonlyArray<StartingWing>;
  /** Intelligence services at the start. Countries not listed start with none. */
  intel?: ReadonlyArray<StartingIntel>;
  /** The year the game names its winner if nobody has won before. 2100 when not given. */
  endYear?: number;
  /** Governments, treaties and wars at the start. Without it every country gets a quiet default. */
  politics?: PoliticsSetup;
}

/** A country as a new game makes it. Also used when a country comes into being during play (a civil war). */
export function newCountry(c: NewGameOptions['countries'][number]): CountryState {
  return { id: c.id, name: c.name, mandateMilli: 0, construction: [], production: [], stockpile: { ...(c.stockpile ?? {}) }, resourceStock: { ...(c.resourceStock ?? {}) }, convoys: c.convoys ?? 0, convoysSunk: 0, convoyLossMilli: 0, capital: c.capital ?? 0, manpower: c.manpower ?? 0, recruitable: c.recruitable ?? 0, training: [], intelBureau: 0, intelCounter: 0, intelFocus: '', decryptTarget: '', decryptMilli: 0, codesBroken: {}, research: emptyResearch(), overlord: '', armiesRaised: 0 };
}

export function createInitialState(options: NewGameOptions): GameState {
  const countries: Record<CountryId, CountryState> = {};
  for (const c of options.countries) {
    countries[c.id] = newCountry(c);
  }
  const states: Record<StateId, RegionState> = {};
  for (const s of options.states ?? []) {
    if (!countries[s.owner]) throw new Error(`State ${s.id} belongs to unknown country ${s.owner}`);
    states[s.id] = { id: s.id, owner: s.owner, workshops: s.workshops, arsenals: s.arsenals ?? 0, infrastructure: s.infrastructure, slots: s.slots, resources: { ...(s.resources ?? {}) }, core: s.core ?? s.owner, population: s.population ?? 0, births: s.births ?? 0, deaths: s.deaths ?? 0 };
    if (s.forts) states[s.id]!.forts = s.forts;
    if (s.antiAir) states[s.id]!.antiAir = s.antiAir;
    if (s.shipyards) states[s.id]!.shipyards = s.shipyards;
    if (s.coastalForts) states[s.id]!.coastalForts = s.coastalForts;
    if (s.radar) states[s.id]!.radar = s.radar;
    if (s.refineries) states[s.id]!.refineries = s.refineries;
  }
  const state: GameState = { version: STATE_VERSION, hour: 0, rngState: options.seed >>> 0, aiSeed: options.seed >>> 0, countries, states, units: {}, nextUnitId: 0, marching: [], conflicts: [], nextConflictId: 0, wars: [], control: {}, fleets: {}, nextFleetId: 0, navalBases: {}, mines: {}, ports: [], airfields: {}, wings: {}, nextWingId: 0, templates: {}, nextTemplateId: 0, atomicStrikes: [], occupation: {}, conferences: [], peaceLog: [], endHour: hourOfYear(options.endYear ?? DEFAULT_END_YEAR), outcome: null, politics: {}, diplomacy: emptyDiplomacy(), agendas: {}, armies: {}, nextArmyId: 0 };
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
  for (const i of options.intel ?? []) {
    const c = countries[i.country];
    if (!c) throw new Error(`Intelligence on record for unknown country ${i.country}`);
    c.intelBureau = i.bureau;
    c.intelCounter = i.counter;
    for (const b of i.broken ?? []) if (countries[b.target] && b.days > 0) c.codesBroken[b.target] = b.days;
  }
  setupPolitics(state, options.politics ?? { alarmMilli: 0, countries: [] });
  return state;
}

/** IDs of a record in stable, sorted order. Use this for every loop over game objects. */
export function sortedIds<T>(record: Record<string, T>): string[] {
  const keys = Object.keys(record);
  // Records usually keep their keys in order already (IDs are given out counting up): check before sorting.
  for (let i = 1; i < keys.length; i++) if (keys[i - 1]! > keys[i]!) return keys.sort();
  return keys;
}

/** Whether a state is held in full by an enemy of its owner (and not merely unsettled land its owner took at a peace). */
export function enemyHeld(state: GameState, id: StateId): boolean {
  const occ = state.occupation[id];
  return occ !== undefined && !occ.annexed;
}

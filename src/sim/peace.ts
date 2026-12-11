/**
 * How wars end and how the game ends.
 *
 * - Surrender: a country at war gives up when enough of its worth is held by enemies.
 *   Its forces lay down their arms and every war it is in stops.
 * - Peace conference: the countries that were at war with it share out its land. Each
 *   gets points for taking part and for the ground it holds, and spends them on demands
 *   (take a state, annex it all, make it a puppet, liberate a country), one at a time,
 *   most points first. What nobody takes goes back to the loser.
 * - Occupation: ground stays its owner's until a peace says otherwise. A state held in
 *   full by an enemy works for the occupier, poorly at first, better as it complies, and
 *   worse while it resists. Formations in the state hold resistance down.
 * - The end: one country (with its puppets) owning most of the world wins at once;
 *   otherwise the largest country leads when the end year comes. Play can go on.
 *
 * All rules here run once a day, after the armies. Numbers live in data/rules/peace.json.
 */

import { HOURS_PER_DAY, dateFromHour } from './calendar';
import { warSupportOf } from './politics';
import { atWar, setMarching, warKey, type LandData } from './land';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { leaveAllWars, makePeaceBetween } from './wars';
import type { ProvinceId } from './world';
import type { CivilWarRules } from './civilwar';
import { goIntoExile } from './wartime';

export interface PeaceRules {
  /** Civil wars. Without this block no country splits. */
  civilWar?: CivilWarRules;
  worth: { baseWeight: number; perWorkshop: number; perArsenal: number; capitalWeight: number };
  surrender: {
    surrenderAtMilli: number;
    capitalLostMilli: number;
    /** The surrender line moves with war support: lineLowMilli at war support supportLowMilli or less, lineHighMilli at supportHighMilli or more, straight between. Absent: surrenderAtMilli for all. */
    byWarSupport?: { supportLowMilli: number; lineLowMilli: number; supportHighMilli: number; lineHighMilli: number };
    /** No country gives up in its first days of war. */
    minWarDays?: number;
  };
  conference: {
    deadlineDays: number;
    joinShareMilli: number;
    heldValueMilli: number;
    heldDiscountMilli: number;
    annexCostMilli: number;
    puppetCostMilli: number;
    liberateCostMilli: number;
    maxDemands: number;
    aiAnnexShareMilli: number;
    logLength: number;
  };
  occupation: {
    startResistanceMilli: number;
    resistanceDailyMilli: number;
    suppressPerFormationMilli: number;
    complianceDailyMilli: number;
    complianceLossDailyMilli: number;
    calmMilli: number;
    yieldBaseMilli: number;
    yieldMaxMilli: number;
    uprisingMilli: number;
    uprisingReliefMilli: number;
    /** Ways to rule occupied land. Absent: one way, no garrisons. */
    laws?: Record<string, OccupationLaw>;
    defaultLaw?: string;
    /** Resistance added each day in a state with no garrison at all, and the share of a state's garrison lost each day at full resistance. */
    unguardedDailyMilli?: number;
    garrisonLossDailyMilli?: number;
  };
  victory: { dominationMilli: number; defaultEndYear: number };
  /** A war between computer countries in which neither side holds any of the other's land ends after this many days. */
  stalemate?: { days: number };
  /** After a peace that changes nothing, the two sides cannot go to war with each other again for this many days. */
  truceDays?: number;
}

/** One way of ruling occupied land. */
export interface OccupationLaw {
  /** Added to the daily growth of resistance and of compliance. */
  resistanceDailyMilli: number;
  complianceDailyMilli: number;
  /** What the occupier gets out of the land, as a share of the normal yield (1000 = the same). */
  yieldMilli: number;
  /** Men needed on guard for every million people, at middling resistance. */
  garrisonPerMillion: number;
}

/** The occupation law a country rules by. */
export function occupationLawOf(rules: PeaceRules, country: { occupationLaw?: string } | undefined): string {
  return country?.occupationLaw ?? rules.occupation.defaultLaw ?? '';
}

/** Men a state needs on guard under a law: more people and more resistance need more. */
export function garrisonNeedOf(law: OccupationLaw | undefined, population: number, resistanceMilli: number): number {
  if (!law) return 0;
  return Math.ceil((Math.floor(population / 1000) * law.garrisonPerMillion * (500 + resistanceMilli)) / (MILLI * 1000));
}

/** What a country's occupied land needs in garrison men, state by state. */
export function garrisonNeeds(state: GameState, rules: PeaceRules, country: CountryId): { total: number; states: Record<StateId, number> } {
  const law = rules.occupation.laws?.[occupationLawOf(rules, state.countries[country])];
  const out = { total: 0, states: {} as Record<StateId, number> };
  for (const id of sortedIds(state.occupation)) {
    const occ = state.occupation[id]!;
    if (occ.occupier !== country || state.states[id]!.core === country) continue;
    const need = garrisonNeedOf(law, state.states[id]!.population, occ.resistanceMilli);
    out.states[id] = need;
    out.total += need;
  }
  return out;
}

/** What a winner can ask for at a peace conference. */
export type Demand =
  | { kind: 'take'; state: StateId }
  | { kind: 'annex' }
  | { kind: 'puppet' }
  | { kind: 'liberate'; country: CountryId };

export interface ConferenceSeat {
  country: CountryId;
  /** Points to spend, in thousandths of worth. */
  pointsMilli: number;
  /** The winner's demands in the order it wants them, or null while it has not chosen. */
  demands: Demand[] | null;
}

export interface Conference {
  loser: CountryId;
  openedHour: number;
  /** When the conference settles even if some winners have not chosen. */
  deadlineHour: number;
  seats: ConferenceSeat[];
}

export interface PeaceResult {
  country: CountryId;
  demand: Demand;
  costMilli: number;
}

export interface PeaceRecord {
  hour: number;
  loser: CountryId;
  results: PeaceResult[];
}

export interface Occupation {
  occupier: CountryId;
  complianceMilli: number;
  resistanceMilli: number;
  /** Share of the state's industry and raw materials the occupier gets. */
  yieldMilli: number;
}

export interface Outcome {
  hour: number;
  kind: 'domination' | 'date';
  country: CountryId;
}

// ---------------------------------------------------------------- worth

/** The state holding a country's capital, or '' when it has none on the map. */
export function capitalState(state: GameState, land: LandData, country: CountryId): StateId {
  const p = state.countries[country]?.capital ?? 0;
  return p > 0 ? land.state[p] ?? '' : '';
}

/** What a state is worth to its owner: a base, plus its industry, plus more if it holds the capital. */
export function stateWorth(state: GameState, land: LandData, rules: PeaceRules, id: StateId): number {
  const region = state.states[id];
  if (!region) return 0;
  const w = rules.worth;
  let worth = w.baseWeight + region.workshops * w.perWorkshop + region.arsenals * w.perArsenal;
  if (capitalState(state, land, region.owner) === id) worth += w.capitalWeight;
  return worth;
}

/** States a country owns, in ID order. */
export function statesOf(state: GameState, country: CountryId): StateId[] {
  return sortedIds(state.states).filter((id) => state.states[id]!.owner === country);
}

/** A country's puppets, in ID order. */
export function puppetsOf(state: GameState, country: CountryId): CountryId[] {
  return sortedIds(state.countries).filter((id) => state.countries[id]!.overlord === country);
}

/** Whether a country still owns any ground. A country with none is out of the game. */
export function isAlive(state: GameState, country: CountryId): boolean {
  for (const id in state.states) if (state.states[id]!.owner === country) return true;
  return false;
}

// ---------------------------------------------------------------- wars and puppets

/** The wars a declaration opens: the declarer and its puppets against the target's overlord (or the target) and its puppets. */
export function warPairs(state: GameState, attacker: CountryId, target: CountryId): string[] {
  const top = state.countries[target]?.overlord || target;
  const a = [attacker, ...puppetsOf(state, attacker)];
  const d = [top, ...puppetsOf(state, top)];
  const keys = new Set<string>();
  for (const x of a) for (const y of d) if (x !== y && !atWar(state, x, y)) keys.add(warKey(x, y));
  return [...keys].sort();
}

/** Ends every war between the two sides of a peace (each country with its puppets) and hands occupied ground back. */
export function whitePeace(state: GameState, land: LandData | undefined, a: CountryId, b: CountryId): void {
  const sideA = new Set([a, ...puppetsOf(state, a)]);
  const sideB = new Set([b, ...puppetsOf(state, b)]);
  const truceDays = land?.peace?.truceDays ?? 0;
  const until = Math.floor(state.hour / 24) + truceDays;
  // The peace holds for a while: neither may attack the other again before the truce runs out.
  for (const key of makePeaceBetween(state, sideA, sideB)) if (truceDays > 0 && state.diplomacy) (state.diplomacy.truces ??= {})[key] = until;
  if (!land) return;
  for (const p of Object.keys(state.control)) {
    const holder = state.control[Number(p)]!;
    const owner = state.states[land.state[Number(p)] ?? '']?.owner ?? '';
    if ((sideA.has(holder) && sideB.has(owner)) || (sideB.has(holder) && sideA.has(owner))) delete state.control[Number(p)];
  }
}

/**
 * The wars in which ground has changed hands: war keys between countries (a puppet counts as
 * its overlord) where one side holds land of the other.
 */
export function warsWithGroundHeld(state: GameState, land: LandData): Set<string> {
  const held = new Set<string>();
  const top = (c: CountryId) => state.countries[c]?.overlord || c;
  for (const p in state.control) {
    const holder = state.control[Number(p)]!;
    const owner = state.states[land.state[Number(p)] ?? '']?.owner;
    if (owner === undefined || owner === holder) continue;
    const a = top(holder), b = top(owner);
    if (a !== b) held.add(warKey(a, b));
  }
  return held;
}

/** The conference deciding a country's fate, if one is sitting. */
export function conferenceFor(state: GameState, loser: CountryId): Conference | undefined {
  return state.conferences.find((c) => c.loser === loser);
}

// ---------------------------------------------------------------- surrender

export interface Surrender {
  country: CountryId;
  /** Everything the country owns, in worth. */
  worth: number;
  /** Worth held by enemies, in thousandths. A state partly held counts in proportion. */
  lostMilli: number;
  capitalLost: boolean;
  /** How close it is to giving up: at `limitMilli` it does. */
  pressureMilli: number;
  /** Its surrender line, which moves with war support. */
  limitMilli: number;
  /** War support the line was worked out from, in thousandths, when politics are in play. */
  warSupportMilli?: number;
  /** Days since it joined the oldest war it is in. */
  warDays: number;
}

/** Where a country's surrender line stands, from its war support (no politics rules: the flat line). */
export function surrenderLine(rules: PeaceRules, warSupportMilli: number | undefined): number {
  const r = rules.surrender, by = r.byWarSupport;
  if (!by || warSupportMilli === undefined) return r.surrenderAtMilli;
  if (warSupportMilli <= by.supportLowMilli) return by.lineLowMilli;
  if (warSupportMilli >= by.supportHighMilli) return by.lineHighMilli;
  return by.lineLowMilli + Math.floor(((warSupportMilli - by.supportLowMilli) * (by.lineHighMilli - by.lineLowMilli)) / (by.supportHighMilli - by.supportLowMilli));
}

/** True when this line of the surrender table means giving up now. */
export function mustSurrender(rules: PeaceRules, line: Surrender): boolean {
  return line.pressureMilli >= line.limitMilli && line.warDays >= (rules.surrender.minWarDays ?? 0);
}

/** Surrender pressure for every country at war, worked out in one pass over the map. */
export function surrenderTable(state: GameState, land: LandData, rules: PeaceRules): Map<CountryId, Surrender> {
  const table = new Map<CountryId, Surrender>();
  if (state.wars.length === 0) return table;
  for (const key of state.wars) for (const c of key.split('|')) if (!table.has(c)) table.set(c, { country: c, worth: 0, lostMilli: 0, capitalLost: false, pressureMilli: 0, limitMilli: rules.surrender.surrenderAtMilli, warDays: 0 });
  const enemyHeld: Record<StateId, number> = {};
  for (const p in state.control) {
    const s = land.state[Number(p)] ?? '';
    const owner = state.states[s]?.owner;
    if (owner !== undefined && table.has(owner) && atWar(state, owner, state.control[Number(p)]!)) enemyHeld[s] = (enemyHeld[s] ?? 0) + 1;
  }
  for (const id in state.states) {
    const line = table.get(state.states[id]!.owner);
    if (!line) continue;
    const worth = stateWorth(state, land, rules, id);
    line.worth += worth;
    const held = enemyHeld[id] ?? 0;
    if (held > 0) line.lostMilli += Math.floor((worth * MILLI * held) / (land.provincesOfState[id]?.length || 1));
  }
  for (const line of table.values()) {
    const capital = state.countries[line.country]?.capital ?? 0;
    const holder = capital > 0 ? state.control[capital] : undefined;
    line.capitalLost = holder !== undefined && atWar(state, line.country, holder);
    line.pressureMilli = line.worth === 0 ? MILLI : Math.floor(line.lostMilli / line.worth) + (line.capitalLost ? rules.surrender.capitalLostMilli : 0);
    const support = land.politicsRules && state.politics[line.country] ? warSupportOf(state, land.politicsRules, line.country).totalMilli : undefined;
    line.limitMilli = surrenderLine(rules, support);
    if (support !== undefined) line.warSupportMilli = support;
  }
  const today = Math.floor(state.hour / HOURS_PER_DAY);
  for (const conflict of state.conflicts) {
    for (const c of [...conflict.attackers, ...conflict.defenders]) {
      const line = table.get(c);
      if (line) line.warDays = Math.max(line.warDays, today - (conflict.joined[c] ?? conflict.sinceDay));
    }
  }
  return table;
}

/** A country gives up: its forces lay down their arms, its wars stop, and the winners meet to share out its land. */
export function capitulate(state: GameState, land: LandData, rules: PeaceRules, loser: CountryId): void {
  const winners = sortedIds(state.countries).filter((c) => atWar(state, loser, c));
  if (winners.length === 0 || conferenceFor(state, loser)) return;
  let total = 0;
  const heldMilli: Record<CountryId, number> = {};
  const counts: Record<string, number> = {};
  for (const p in state.control) {
    const s = land.state[Number(p)] ?? '';
    if (state.states[s]?.owner !== loser) continue;
    const key = `${s}|${state.control[Number(p)]}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  for (const id of statesOf(state, loser)) {
    const worth = stateWorth(state, land, rules, id);
    total += worth;
    for (const c of winners) {
      const held = counts[`${id}|${c}`] ?? 0;
      if (held > 0) heldMilli[c] = (heldMilli[c] ?? 0) + Math.floor((worth * MILLI * held) / (land.provincesOfState[id]?.length || 1));
    }
  }
  const conf = rules.conference;
  const seats: ConferenceSeat[] = winners.map((c) => ({
    country: c,
    pointsMilli: Math.floor((total * MILLI * conf.joinShareMilli) / MILLI) + Math.floor(((heldMilli[c] ?? 0) * conf.heldValueMilli) / MILLI),
    demands: null,
  }));
  // Friends still fighting take in those who get away.
  goIntoExile(state, land, loser);
  // The armed forces lay down their arms.
  for (const id of sortedIds(state.units)) if (state.units[id]!.owner === loser) { setMarching(state, id, false); delete state.units[id]; }
  for (const id of sortedIds(state.fleets)) if (state.fleets[id]!.owner === loser) delete state.fleets[id];
  for (const id of sortedIds(state.wings)) if (state.wings[id]!.owner === loser) delete state.wings[id];
  // Its armies are gone with their formations: an army must never list a formation that no longer exists.
  for (const id of sortedIds(state.armies)) if (state.armies[id]!.owner === loser) delete state.armies[id];
  if (state.landings) state.landings = state.landings.filter((l) => state.units[l.unit]);
  leaveAllWars(state, loser);
  // Ground it held abroad goes back to its owners. Its puppets go their own way.
  for (const p of Object.keys(state.control)) if (state.control[Number(p)] === loser) delete state.control[Number(p)];
  for (const c of puppetsOf(state, loser)) state.countries[c]!.overlord = '';
  // A puppet that surrenders on its own is cut loose: its overlord failed to protect it, and the winners decide its fate.
  state.countries[loser]!.overlord = '';
  state.conferences.push({ loser, openedHour: state.hour, deadlineHour: state.hour + conf.deadlineDays * 24, seats });
}

// ---------------------------------------------------------------- the conference

/** What a demand costs the winner now, in thousandths of worth, or -1 when it cannot be granted. */
export function demandCost(state: GameState, land: LandData, rules: PeaceRules, loser: CountryId, winner: CountryId, demand: Demand): number {
  const conf = rules.conference;
  const left = statesOf(state, loser);
  if (left.length === 0) return -1;
  const sum = (ids: StateId[]) => ids.reduce((n, id) => n + stateWorth(state, land, rules, id), 0) * MILLI;
  switch (demand.kind) {
    case 'take': {
      if (state.states[demand.state]?.owner !== loser) return -1;
      const cost = stateWorth(state, land, rules, demand.state) * MILLI;
      const held = (land.provincesOfState[demand.state] ?? []).every((p) => state.control[p] === winner);
      return held ? Math.floor((cost * conf.heldDiscountMilli) / MILLI) : cost;
    }
    case 'annex':
      return Math.floor((sum(left) * conf.annexCostMilli) / MILLI);
    case 'puppet':
      if (state.countries[winner]?.overlord !== '' || state.countries[loser]?.overlord !== '') return -1;
      return Math.floor((sum(left) * conf.puppetCostMilli) / MILLI);
    case 'liberate': {
      if (!state.countries[demand.country] || demand.country === loser || demand.country === winner) return -1;
      const freed = left.filter((id) => state.states[id]!.core === demand.country);
      return freed.length === 0 ? -1 : Math.floor((sum(freed) * conf.liberateCostMilli) / MILLI);
    }
  }
}

export function transfer(state: GameState, land: LandData, id: StateId, to: CountryId): void {
  state.states[id]!.owner = to;
  for (const p of land.provincesOfState[id] ?? []) delete state.control[p];
  delete state.occupation[id];
  delete state.states[id]!.unrestMilli;
}

/** Moves a country's capital to its most valuable state when the old one is lost, or clears it when nothing is left. */
export function fixCapital(state: GameState, land: LandData, rules: PeaceRules, country: CountryId): void {
  const c = state.countries[country];
  if (!c) return;
  const at = c.capital > 0 ? land.state[c.capital] : undefined;
  if (at !== undefined && state.states[at]?.owner === country) return;
  let best: StateId = '', bestWorth = -1;
  for (const id of statesOf(state, country)) {
    const worth = stateWorth(state, land, rules, id);
    if (worth > bestWorth) { best = id; bestWorth = worth; }
  }
  c.capital = best === '' ? 0 : land.provincesOfState[best]?.[0] ?? 0;
}

function grant(state: GameState, land: LandData, loser: CountryId, winner: CountryId, demand: Demand): void {
  switch (demand.kind) {
    case 'take':
      transfer(state, land, demand.state, winner);
      break;
    case 'annex':
      for (const id of statesOf(state, loser)) transfer(state, land, id, winner);
      state.countries[loser]!.overlord = '';
      break;
    case 'puppet':
      state.countries[loser]!.overlord = winner;
      break;
    case 'liberate':
      for (const id of statesOf(state, loser)) if (state.states[id]!.core === demand.country) transfer(state, land, id, demand.country);
      state.countries[demand.country]!.overlord = '';
      break;
  }
}

/** Settles a conference: winners take turns, most points first, each granted its next demand it can afford. */
export function settleConference(state: GameState, land: LandData, rules: PeaceRules, conference: Conference): PeaceRecord {
  const order = [...conference.seats].sort((a, b) => b.pointsMilli - a.pointsMilli || (a.country < b.country ? -1 : 1));
  const plans = order.map((seat) => (seat.demands ?? planPeaceDemands(state, land, rules, conference, seat.country)).slice(0, rules.conference.maxDemands));
  const left = order.map((seat) => seat.pointsMilli);
  const cursor = order.map(() => 0);
  const results: PeaceResult[] = [];
  const loser = conference.loser;
  for (let progress = true; progress; ) {
    progress = false;
    order.forEach((seat, i) => {
      // Once the loser is made a puppet, its remaining land is its overlord's to look after: nothing more is taken.
      if (state.countries[loser]!.overlord !== '') return;
      while (cursor[i]! < plans[i]!.length) {
        const demand = plans[i]![cursor[i]!++]!;
        const cost = demandCost(state, land, rules, loser, seat.country, demand);
        if (cost < 0 || cost > left[i]!) continue;
        grant(state, land, loser, seat.country, demand);
        left[i]! -= cost;
        results.push({ country: seat.country, demand, costMilli: cost });
        progress = true;
        break;
      }
    });
  }
  // What nobody took is handed back to the loser.
  for (const p of Object.keys(state.control)) {
    const owner = state.states[land.state[Number(p)] ?? '']?.owner;
    if (owner === loser && !atWar(state, loser, state.control[Number(p)]!)) delete state.control[Number(p)];
  }
  for (const id of Object.keys(state.occupation)) if (state.states[id]?.owner === loser && !atWar(state, loser, state.occupation[id]!.occupier)) delete state.occupation[id];
  const touched = new Set<CountryId>([loser, ...results.map((r) => r.country), ...results.flatMap((r) => (r.demand.kind === 'liberate' ? [r.demand.country] : []))]);
  for (const c of [...touched].sort()) fixCapital(state, land, rules, c);
  if (!isAlive(state, loser)) {
    state.countries[loser]!.overlord = '';
    for (const c of puppetsOf(state, loser)) state.countries[c]!.overlord = '';
  }
  return { hour: state.hour, loser, results };
}

/**
 * The computer's demands, also used for any winner that has not chosen by the deadline.
 * With most of the points it annexes. Otherwise it takes the states it holds, most of
 * each held first, then makes what is left a puppet if it can afford to.
 */
export function planPeaceDemands(state: GameState, land: LandData, rules: PeaceRules, conference: Conference, country: CountryId): Demand[] {
  const seat = conference.seats.find((s) => s.country === country);
  if (!seat) return [];
  const loser = conference.loser;
  const left = statesOf(state, loser);
  const worth = left.reduce((n, id) => n + stateWorth(state, land, rules, id), 0) * MILLI;
  const demands: Demand[] = [];
  if (worth > 0 && Math.floor((seat.pointsMilli * MILLI) / worth) >= rules.conference.aiAnnexShareMilli) demands.push({ kind: 'annex' });
  const held = left
    .map((id) => {
      const provinces = land.provincesOfState[id] ?? [];
      const mine = provinces.filter((p) => state.control[p] === country).length;
      return { id, share: Math.floor((mine * MILLI) / (provinces.length || 1)), worth: stateWorth(state, land, rules, id) };
    })
    .filter((x) => x.share > 0)
    .sort((a, b) => b.share - a.share || b.worth - a.worth || (a.id < b.id ? -1 : 1));
  for (const x of held) demands.push({ kind: 'take', state: x.id });
  demands.push({ kind: 'puppet' });
  return demands.slice(0, rules.conference.maxDemands);
}

// ---------------------------------------------------------------- occupation

/** Who holds every province of a state, when one enemy holds all of them. */
function fullyHeld(state: GameState, land: LandData): Map<StateId, CountryId> {
  const counts = new Map<string, number>();
  for (const p in state.control) {
    const key = `${land.state[Number(p)] ?? ''}|${state.control[Number(p)]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const held = new Map<StateId, CountryId>();
  for (const [key, n] of [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const [s, c] = key.split('|') as [string, string];
    if (n === (land.provincesOfState[s]?.length ?? -1)) held.set(s, c);
  }
  return held;
}

/** The day's round of occupation: settle, resist, rise up. */
export function dailyOccupation(state: GameState, land: LandData, rules: PeaceRules): void {
  const r = rules.occupation;
  const held = fullyHeld(state, land);
  for (const id of Object.keys(state.occupation)) if (held.get(id) !== state.occupation[id]!.occupier) delete state.occupation[id];
  // Garrisons: each occupier posts men from its manpower to guard what it holds, and gets back those no longer needed.
  const met: Record<CountryId, number> = {};
  for (const id of [...held.keys()].sort()) {
    if (state.occupation[id]) continue;
    // A state retaken after an uprising remembers it: resistance starts from what the uprising left.
    const region = state.states[id]!;
    state.occupation[id] = { occupier: held.get(id)!, complianceMilli: 0, resistanceMilli: Math.max(r.startResistanceMilli, region.unrestMilli ?? 0), yieldMilli: r.yieldBaseMilli };
    delete region.unrestMilli;
  }
  if (r.laws) {
    const need: Record<CountryId, number> = {};
    const losses: Record<CountryId, number> = {};
    for (const id of sortedIds(state.occupation)) {
      const occ = state.occupation[id]!;
      if (state.states[id]!.core === occ.occupier) continue;
      const law = r.laws[occupationLawOf(rules, state.countries[occ.occupier])];
      const n = garrisonNeedOf(law, state.states[id]!.population, occ.resistanceMilli);
      need[occ.occupier] = (need[occ.occupier] ?? 0) + n;
      losses[occ.occupier] = (losses[occ.occupier] ?? 0) + Math.floor((n * occ.resistanceMilli * (r.garrisonLossDailyMilli ?? 0)) / (MILLI * MILLI));
    }
    for (const id of sortedIds(state.countries)) {
      const c = state.countries[id]!;
      const want = need[id] ?? 0;
      let posted = Math.max(0, (c.garrison ?? 0) - (losses[id] ?? 0));
      if (posted < want) {
        const more = Math.min(want - posted, c.manpower);
        c.manpower -= more;
        posted += more;
      } else if (posted > want) {
        c.manpower += posted - want;
        posted = want;
      }
      if (posted > 0) c.garrison = posted;
      else delete c.garrison;
      met[id] = want === 0 ? MILLI : Math.floor((posted * MILLI) / want);
    }
  }
  if (held.size === 0) return;
  const garrison = new Map<string, number>();
  for (const id in state.units) {
    const unit = state.units[id]!;
    const key = `${land.state[unit.province] ?? ''}|${unit.owner}`;
    garrison.set(key, (garrison.get(key) ?? 0) + 1);
  }
  for (const id of [...held.keys()].sort()) {
    const occupier = held.get(id)!;
    const region = state.states[id]!;
    const occ = state.occupation[id]!;
    if (region.core === occupier) {
      // Taking back one's own home ground: the people welcome it.
      occ.resistanceMilli = 0;
      occ.complianceMilli = MILLI;
    } else {
      const troops = garrison.get(`${id}|${occupier}`) ?? 0;
      const law = r.laws?.[occupationLawOf(rules, state.countries[occupier])];
      const unguarded = law ? Math.floor(((MILLI - (met[occupier] ?? MILLI)) * (r.unguardedDailyMilli ?? 0)) / MILLI) : 0;
      occ.resistanceMilli = Math.max(0, Math.min(MILLI, occ.resistanceMilli + r.resistanceDailyMilli + (law?.resistanceDailyMilli ?? 0) + unguarded - troops * r.suppressPerFormationMilli));
      if (occ.resistanceMilli < r.calmMilli) occ.complianceMilli = Math.max(0, Math.min(MILLI, occ.complianceMilli + r.complianceDailyMilli + (law?.complianceDailyMilli ?? 0)));
      else occ.complianceMilli = Math.max(0, occ.complianceMilli - r.complianceLossDailyMilli);
    }
    const settled = r.yieldBaseMilli + Math.floor((occ.complianceMilli * (r.yieldMaxMilli - r.yieldBaseMilli)) / MILLI);
    const lawYield = region.core === occupier ? MILLI : (r.laws?.[occupationLawOf(rules, state.countries[occupier])]?.yieldMilli ?? MILLI);
    occ.yieldMilli = Math.min(MILLI, Math.floor((Math.floor((settled * (MILLI - occ.resistanceMilli)) / MILLI) * lawYield) / MILLI));
    if (occ.resistanceMilli >= r.uprisingMilli && atWar(state, region.owner, occupier)) {
      // The partisans free a province and hand it back to their own side.
      const first = land.provincesOfState[id]?.[0];
      if (first !== undefined) delete state.control[first];
      const unrest = occ.resistanceMilli - r.uprisingReliefMilli;
      if (unrest > 0) region.unrestMilli = unrest;
      delete state.occupation[id];
    }
  }
}

// ---------------------------------------------------------------- standings and the end

export interface Standing {
  country: CountryId;
  /** Worth of its own states. */
  worth: number;
  /** Worth of its own states and its puppets'. */
  blocWorth: number;
  /** Share of the world's worth held by it and its puppets. */
  shareMilli: number;
}

/** Every country still in the game with what it is worth, largest bloc first. Puppets count under their overlord too. */
export function standings(state: GameState, land: LandData, rules: PeaceRules): Standing[] {
  const own = new Map<CountryId, number>();
  let world = 0;
  for (const id in state.states) {
    const worth = stateWorth(state, land, rules, id);
    world += worth;
    const c = state.states[id]!.owner;
    own.set(c, (own.get(c) ?? 0) + worth);
  }
  const bloc = new Map<CountryId, number>(own);
  for (const [c, worth] of own) {
    const top = state.countries[c]?.overlord;
    if (top) bloc.set(top, (bloc.get(top) ?? 0) + worth);
  }
  return [...own.keys()]
    .map((c) => ({ country: c, worth: own.get(c)!, blocWorth: bloc.get(c)!, shareMilli: world === 0 ? 0 : Math.floor((bloc.get(c)! * MILLI) / world) }))
    .sort((a, b) => b.blocWorth - a.blocWorth || (a.country < b.country ? -1 : 1));
}

/**
 * Names the winner once one is clear. Land only changes hands at a peace, so the full
 * count runs after a treaty and on each New Year's Day (industry grows slowly); in between,
 * only the date is checked, which costs next to nothing.
 */
function checkOutcome(state: GameState, land: LandData, rules: PeaceRules, treaty: boolean): void {
  if (state.outcome) return;
  if (!treaty && state.hour < state.endHour) {
    const date = dateFromHour(state.hour);
    if (date.month !== 1 || date.day !== 1) return;
  }
  const table = standings(state, land, rules);
  const leader = table.find((s) => !state.countries[s.country]?.overlord);
  if (!leader) return;
  if (leader.shareMilli >= rules.victory.dominationMilli) state.outcome = { hour: state.hour, kind: 'domination', country: leader.country };
  else if (state.hour >= state.endHour) state.outcome = { hour: state.hour, kind: 'date', country: leader.country };
}

/** The daily round of peace: occupation, surrender, conferences that are ready, and the end of the game. */
export function dailyPeace(state: GameState, land: LandData): void {
  const rules = land.peace;
  if (!rules) return;
  dailyOccupation(state, land, rules);
  if (state.wars.length > 0) {
    const table = surrenderTable(state, land, rules);
    for (const c of [...table.keys()].sort()) {
      if (mustSurrender(rules, table.get(c)!) && state.wars.some((key) => key.split('|').includes(c))) capitulate(state, land, rules, c);
    }
  }
  let treaty = false;
  if (state.conferences.length > 0) {
    const waiting: Conference[] = [];
    for (const conference of state.conferences) {
      if (state.hour < conference.deadlineHour && conference.seats.some((s) => s.demands === null)) { waiting.push(conference); continue; }
      state.peaceLog.push(settleConference(state, land, rules, conference));
      treaty = true;
    }
    state.conferences = waiting;
    if (state.peaceLog.length > rules.conference.logLength) state.peaceLog.splice(0, state.peaceLog.length - rules.conference.logLength);
  }
  checkOutcome(state, land, rules, treaty);
}

/** Provinces a state has, for the interface. */
export function provincesIn(land: LandData, id: StateId): ProvinceId[] {
  return land.provincesOfState[id] ?? [];
}

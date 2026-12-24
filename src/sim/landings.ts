import { HOURS_PER_DAY } from './calendar';
import { atWar, controllerOf, fall, friendlyGround, seaDistances, setMarching, takeControl, type LandData, type UnitId, type UnitState } from './land';
import { tally } from './ledger';
import { presence, withinKm, wingsByTarget } from './air';
import { MILLI, type CountryId, type GameState, type StateId } from './state';
import type { ProvinceId } from './world';
import { formationRule } from './formations';
import { invasionArriveOrgMilli, invasionSupportPower } from './missions';
import { seaWeather } from './navy';
import { inAnyWar } from './warlist';

/**
 * Landings from the sea and drops by parachute, kept simple.
 *
 * - A sea landing starts from a port of the country's side (its own or an ally's) and goes to an enemy coast. It ties up
 *   convoys as transports while it is prepared, and goes in after `seaPrepDays` (a month). It
 *   needs naval superiority off the target when it goes in: if enemy warships are there, the
 *   country's own must be `navalSuperiorityMilli` of theirs or the landing is beaten back with losses.
 * - A parachute drop needs paratroopers standing in a state with an airfield, and a target within
 *   `dropRangeKm`. It goes in after `airPrepDays`, and needs `airSuperiorityMilli` of the air attack
 *   over the target when it is ordered and again when it jumps.
 * - A beach where enemy formations stand has to be stormed (`assault`): the formations fight an
 *   ordinary battle from their boats, worse than any river crossing, helped by warships, aircraft
 *   and a covering fleet. They come ashore when the defenders break, or go back to port with losses
 *   when they break themselves. A drop onto enemy formations is called off.
 * - Troops land disorganised, the more so against coastal forts.
 */

export interface LandingRules {
  seaPrepDays: number;
  airPrepDays: number;
  /** Convoys a sea landing ties up while it is prepared. */
  convoysPerLanding: number;
  dropRangeKm: number;
  /** Formations that may jump. */
  paratroopers: string[];
  /** Organisation the troops arrive with, and less per coastal fort level of the target state for a sea landing, in thousandths. */
  arriveOrgMilli: number;
  /** Organisation paratroopers arrive with, in thousandths. Absent: the same as `arriveOrgMilli`. */
  dropArriveOrgMilli?: number;
  /** Organisation marines (formations whose kind is `marine`) come ashore with, in thousandths. Absent: as everyone else. */
  marineArriveOrgMilli?: number;
  orgLossPerFortMilli: number;
  /** Strength lost when a sea landing is beaten back at sea, in thousandths. */
  repulsedStrengthLossMilli: number;
  /** Storming a beach where enemy formations stand. Absent: such a landing is called off. */
  assault?: AssaultRules;
  /** Naval superiority a sea landing needs off the target: own ship power as a share of the enemy's there, in thousandths. Absent: equal power will do. */
  navalSuperiorityMilli?: number;
  /** Air superiority a parachute drop needs over the target: own share of the air attack there, in thousandths. Absent: none needed. */
  airSuperiorityMilli?: number;
  /** Strength lost when a drop is called off for want of air superiority, in thousandths. */
  airRepulsedStrengthLossMilli?: number;
  /** An army's sea-landing plan (army.invade): coastal provinces beside the target it spreads over, and days the last formation to reach port waits. Absent: no army plans. */
  armyPlan?: { spreadProvinces: number; minPrepDays: number };
  /**
   * Sailing between ports of the country's own or its allies': a formation boards in one port and comes ashore in
   * another after `prepDays` of loading and the voyage at `kmPerDay`, tying up `convoys` while under
   * way. It arrives with at most `arriveOrgMilli` organisation. If enemy warships hold the sea at
   * either end when it sails in, it loses `sunkStrengthMilli` of its strength and stays where it was.
   * Absent: formations cannot sail.
   */
  ship?: { prepDays: number; kmPerDay: number; convoys: number; arriveOrgMilli: number; sunkStrengthMilli: number; homeKeepMilli?: number; threatShips?: number };
  /**
   * Straits troop ships cannot run past the guns of: the two sea zones each one joins, and the
   * provinces that open it. For a country at war it is open only while its own side holds one of
   * them; for a country at peace, unless an enemy does. Absent: every sea is open.
   */
  straits?: { id: string; seas: [number, number]; gates: ProvinceId[] }[];
  /** How the computer lands from the sea. Without it, it never does. */
  ai?: {
    /** Landings it prepares at once. */
    maxAtOnce: number;
    /** A formation needs this much strength to be sent, in thousandths. */
    minStrengthMilli: number;
    /** It looks for an enemy port within the first of these distances that has one, in km. */
    searchKm: number[];
    /** Idle formations it marches to a port each week, to wait for transports. */
    gatherPerWeek: number;
    /** Share of its formations it keeps as port guards, in thousandths, the most ports it guards, and new guards a round. */
    guardShareMilli: number;
    guardMax: number;
    guardsPerRound: number;
    /** Landing forces: a whole army put ashore together (`planInvasionOrders`). Absent: only single formations land. */
    force?: LandingForceRules;
  };
}

/** Attacking from the sea: an ordinary battle in which the attackers fight from their boats; see `assaultNote` in data/rules/land.json. */
export interface AssaultRules {
  /** What fighting from the sea does to a formation's attack, and to one of marines, in thousandths. */
  attackMilli: number;
  marineAttackMilli: number;
  /** Less attack for each level of the state's coastal forts, in thousandths. */
  perFortMilli: number;
  /** Strength a formation loses getting back to its ships when it breaks, or is called back, in thousandths. */
  withdrawStrengthLossMilli: number;
  /** Guarded beaches one army storms at a time at most, and the formations it wants for each. */
  beaches: number;
  perBeach: number;
  /** The odds the computer wants before it storms a beach (`battleForecaster`, thousandths), those below which it calls the landing off, and the coasts it studies closely each time. */
  ai?: { oddsMilli: number; giveUpOddsMilli: number; coasts: number };
}

/** How the computer picks a landing force and where it lands; see `forceNote` in data/rules/land.json. */
export interface LandingForceRules {
  /** Formations a force needs at least and takes at most. */
  minUnits: number;
  maxUnits: number;
  /** Unguarded beaches (the target and the coast beside it) a landing needs. */
  minBeaches: number;
  /** Landing forces prepared at a time. */
  atOnce: number;
  /** Days after which a force that has not sailed gives up. */
  giveUpDays: number;
  /** Enemy formations within two provinces of the coast it faces at most, against its own (thousandths). */
  maxNearFoesMilli: number;
  /** Points a coast needs before anyone sails for it. */
  minPoints: number;
  /** Points of a coast: for each open beach, for an unguarded port at hand, less for each enemy formation near and each province to the enemy's capital. */
  beachPoints: number;
  portPoints: number;
  nearFoePoints: number;
  inlandHopPoints: number;
  /** Kilometres of sea that cost one point. */
  kmPerPoint: number;
}

export interface Landing {
  unit: UnitId;
  target: ProvinceId;
  readyHour: number;
  /** From the sea onto an enemy coast, by parachute, or by ship to a port of the country's own side. */
  by: 'sea' | 'air' | 'ship';
  /** The hour it began to storm a beach where enemy formations stand. It fights there until they or its own men break. */
  storm?: number;
}

/** How a landing, a drop or a voyage that came to nothing ended. Kept so the player can be told; no rule reads it. */
export interface LandingNews {
  hour: number;
  country: CountryId;
  unit: UnitId;
  target: ProvinceId;
  /** Beaten back by enemy warships; the sky lost; enemy troops in the place; turned back at sea on a voyage; the port lost before a ship arrived; the beach being stormed; the assault broken; the beach stormed and won. */
  outcome: 'storming' | 'repulsed' | 'stormed' | 'beatenBack' | 'skyLost' | 'defended' | 'turnedBack' | 'portLost';
}

/** The most landing reports kept, the newest. */
export const LANDING_NEWS_CAP = 60;

function report(state: GameState, unit: UnitState, target: ProvinceId, outcome: LandingNews['outcome']): void {
  const news = (state.landingNews ??= []);
  news.push({ hour: state.hour, country: unit.owner, unit: unit.id, target, outcome });
  if (news.length > LANDING_NEWS_CAP) news.splice(0, news.length - LANDING_NEWS_CAP);
}

/** An army whose landing failed with nobody ashore gives its landing plan up, rather than trying again with beaten troops. */
function dropFailedPlans(state: GameState, land: LandData, failed: ReadonlySet<UnitId>, ashore: ReadonlySet<UnitId>): void {
  if (failed.size === 0) return;
  for (const id in state.armies) {
    const army = state.armies[id]!;
    if (!army.invasion || !army.units.some((u) => failed.has(u)) || army.units.some((u) => ashore.has(u))) continue;
    // Others of it still storm a beach, or came ashore on that coast before.
    if (state.landings?.some((l) => l.storm !== undefined && army.units.includes(l.unit))) continue;
    const coast = new Set([army.invasion.target, ...land.neighbours[army.invasion.target]!]);
    if (army.units.some((u) => state.units[u] && coast.has(state.units[u]!.province) && controllerOf(state, land, state.units[u]!.province) === army.owner)) continue;
    delete army.invasion;
    const mine = new Set(army.units);
    if (state.landings) state.landings = state.landings.filter((l) => !mine.has(l.unit));
  }
}

/** Convoys a country has tied up in landings being prepared and formations under way by ship. */
export function convoysInLandings(state: GameState, land: LandData, country: CountryId): number {
  const per = land.rules.landings?.convoysPerLanding ?? 0, ship = land.rules.landings?.ship?.convoys ?? 0;
  let n = 0;
  for (const l of state.landings ?? []) {
    if (state.units[l.unit]?.owner !== country) continue;
    n += l.by === 'sea' ? per : l.by === 'ship' ? ship : 0;
  }
  return n;
}

/** Kilometres by sea from one port to another, or -1 when no sea joins them. */
export function sailKm(land: LandData, from: ProvinceId, to: ProvinceId): number {
  const a = land.seaOf[from] ?? 0, b = land.seaOf[to] ?? 0;
  if (a <= 0 || b <= 0) return -1;
  return seaDistances(land, a).dist[b] ?? -1;
}

/** The closed strait troop ships of `country` would have to pass on the shortest way from one sea zone to another, or undefined when the way is open. */
export function closedStrait(state: GameState, land: LandData, country: CountryId, from: number, to: number): string | undefined {
  const straits = land.rules.landings?.straits;
  if (!straits || from <= 0 || to <= 0 || from === to) return undefined;
  const { dist, prev } = seaDistances(land, from);
  if ((dist[to] ?? -1) < 0) return undefined;
  const fighting = inAnyWar(state, country);
  const open = (gate: ProvinceId) => {
    const holder = controllerOf(state, land, gate);
    return friendlyGround(state, country, holder) || (!fighting && holder !== undefined);
  };
  for (let at = to; at !== from; at = prev[at]!) {
    const strait = straits.find((s) => s.seas.includes(at) && s.seas.includes(prev[at]!));
    if (strait && !strait.gates.some(open)) return strait.id;
  }
  return undefined;
}

/** Ports of the country's side from which troop ships can reach a coast: on a sea joined to it, by no closed strait. */
export function portsTowards(state: GameState, land: LandData, country: CountryId, target: ProvinceId): ProvinceId[] {
  const shut = new Map<number, boolean>();
  return state.ports.filter((p) => {
    const sea = land.seaOf[p] ?? 0;
    if (sea <= 0 || !friendlyGround(state, country, controllerOf(state, land, p))) return false;
    if (!shut.has(sea)) shut.set(sea, sailKm(land, p, target) < 0 || closedStrait(state, land, country, sea, land.seaOf[target] ?? 0) !== undefined);
    return !shut.get(sea);
  });
}

/** Days a voyage from one port to another takes, loading included. */
export function sailDays(land: LandData, from: ProvinceId, to: ProvinceId): number {
  const ship = land.rules.landings?.ship;
  const km = sailKm(land, from, to);
  if (!ship || km < 0) return -1;
  return ship.prepDays + Math.ceil(km / Math.max(1, ship.kmPerDay));
}

/** Why a formation cannot sail to a port, or null if it can. */
export function checkSail(state: GameState, land: LandData | undefined, country: CountryId, unitId: UnitId, to: ProvinceId): string | null {
  const ship = land?.rules.landings?.ship;
  if (!land || !ship || !land.navy) return 'Sailing is not in this game';
  const unit = state.units[unitId];
  if (!unit || unit.owner !== country) return 'No such formation';
  if ((state.landings ?? []).some((l) => l.unit === unitId)) return 'Already preparing a landing or under way';
  if (!state.ports.includes(unit.province) || !friendlyGround(state, country, controllerOf(state, land, unit.province))) return 'Formations board ships in a port you or an ally hold';
  if (!Number.isInteger(to) || to <= 0 || to >= land.neighbours.length) return 'No such province';
  if (to === unit.province) return 'It is there already';
  if (!state.ports.includes(to) || !friendlyGround(state, country, controllerOf(state, land, to))) return 'Formations sail to a port you or an ally hold';
  if (sailKm(land, unit.province, to) < 0) return 'No sea joins the two ports';
  if (closedStrait(state, land, country, land.seaOf[unit.province] ?? 0, land.seaOf[to] ?? 0)) return 'The way there leads through a strait your side does not hold';
  if (state.countries[country]!.convoys - convoysInLandings(state, land, country) < ship.convoys) return `Needs ${ship.convoys} free convoys as transports`;
  return null;
}

/** Puts a formation the caller has checked on board, bound for a port of its own side. */
export function orderSail(state: GameState, land: LandData, unitId: UnitId, to: ProvinceId): void {
  const unit = state.units[unitId]!;
  const days = sailDays(land, unit.province, to);
  unit.path = [];
  unit.progressMilli = 0;
  delete unit.railSteps;
  setMarching(state, unitId, false);
  (state.landings ??= []).push({ unit: unitId, target: to, readyHour: state.hour + days * HOURS_PER_DAY, by: 'ship' });
}

/** Whether `country` holds naval superiority in a sea zone: no enemy ships there, or its own power at least the rules' share of theirs. */
export function hasNavalSuperiority(state: GameState, land: LandData, country: CountryId, sea: number): boolean {
  const enemy = seaPower(state, land, sea, (o) => atWar(state, country, o));
  if (enemy === 0) return true;
  // Fleets covering the landing on an invasion support mission count for more.
  const own = seaPower(state, land, sea, (o) => o === country) + invasionSupportPower(state, land, country, sea);
  return own * MILLI >= enemy * (land.rules.landings?.navalSuperiorityMilli ?? MILLI);
}

/** The share of the air attack over a state that `country` holds, in thousandths: MILLI when no enemy aircraft are flying there. */
export function airShareOver(state: GameState, land: LandData, country: CountryId, target: StateId): number {
  if (!land.air) return MILLI;
  const wings = wingsByTarget(state).get(target) ?? [];
  const enemies = [...new Set(wings.map((w) => w.owner))].filter((o) => atWar(state, country, o));
  const theirs = presence(land.air, wings, enemies, state).airAttack;
  if (theirs === 0) return MILLI;
  const mine = presence(land.air, wings, [country], state).airAttack;
  return Math.floor((mine * MILLI) / (mine + theirs));
}

/** Why a landing cannot be ordered, or null if it can. */
export function checkLanding(state: GameState, land: LandData | undefined, country: CountryId, unitId: UnitId, target: ProvinceId, by: 'sea' | 'air'): string | null {
  const rules = land?.rules.landings;
  if (!land || !rules) return 'Landings are not in this game';
  const unit = state.units[unitId];
  if (!unit || unit.owner !== country) return 'No such formation';
  if ((state.landings ?? []).some((l) => l.unit === unitId)) return 'Already preparing a landing';
  if (!Number.isInteger(target) || target <= 0 || target >= land.neighbours.length) return 'No such province';
  const holder = controllerOf(state, land, target);
  if (!holder || !atWar(state, country, holder)) return 'The target must be held by a country you are at war with';
  if (by === 'sea') {
    if (!state.ports.includes(unit.province) || !friendlyGround(state, country, controllerOf(state, land, unit.province))) return "Sea landings start from a port of your own or your side's";
    if (!land.seaOf[target]) return 'The target must be on the coast';
    if (closedStrait(state, land, country, land.seaOf[unit.province] ?? 0, land.seaOf[target]!)) return 'The way there leads through a strait your side does not hold';
    if (state.countries[country]!.convoys - convoysInLandings(state, land, country) < rules.convoysPerLanding) return `Needs ${rules.convoysPerLanding} free convoys as transports`;
  } else {
    if (!rules.paratroopers.includes(unit.formation)) return 'Only paratroopers can jump';
    const from = land.state[unit.province]!;
    if (!state.airfields[from] || state.states[from]?.owner !== country) return 'Paratroopers jump from a state with an airfield you own';
    if (!withinKm(land, from, land.state[target]!, rules.dropRangeKm)) return `The target is more than ${rules.dropRangeKm} km away`;
    const need = rules.airSuperiorityMilli ?? 0;
    const share = airShareOver(state, land, country, land.state[target]!);
    if (share < need) return `Paratroopers need ${Math.floor(need / 10)}% of the air attack over the target; you hold ${Math.floor(share / 10)}%`;
  }
  return null;
}

/** Starts preparing a landing the caller has checked. The formation stops where it is. */
export function orderLanding(state: GameState, land: LandData, unitId: UnitId, target: ProvinceId, by: 'sea' | 'air'): void {
  const rules = land.rules.landings!;
  const unit = state.units[unitId]!;
  unit.path = [];
  unit.progressMilli = 0;
  setMarching(state, unitId, false);
  const days = by === 'sea' ? rules.seaPrepDays : rules.airPrepDays;
  (state.landings ??= []).push({ unit: unitId, target, readyHour: state.hour + days * HOURS_PER_DAY, by });
}

/**
 * The beaches an army storms when every one is guarded: the one its plan names, and beside it those
 * with the fewest defenders, as many as it has formations for.
 */
export function beachesToStorm(rules: AssaultRules, target: ProvinceId, beside: readonly ProvinceId[], defenders: (p: ProvinceId) => number, formations: number): ProvinceId[] {
  const n = Math.max(1, Math.min(rules.beaches, Math.floor(formations / Math.max(1, rules.perBeach))));
  return [target, ...[...beside].sort((a, b) => defenders(a) - defenders(b) || a - b)].slice(0, n);
}

/** Calls landings off. Men already storming a beach get back to their ships under fire. */
export function cancelLandings(state: GameState, land: LandData, units: ReadonlySet<UnitId>): void {
  if (!state.landings) return;
  for (const l of state.landings) if (l.storm !== undefined && units.has(l.unit) && state.units[l.unit]) withdraw(state, land, state.units[l.unit]!);
  state.landings = state.landings.filter((l) => !units.has(l.unit));
  if (state.landings.length === 0) delete state.landings;
}

/** A formation leaves the beach it stormed: what it loses on the way back to its ships. */
function withdraw(state: GameState, land: LandData, unit: UnitState): void {
  const lost = Math.min(unit.strengthMilli - 1, land.rules.landings?.assault?.withdrawStrengthLossMilli ?? 0);
  if (lost > 0) {
    unit.strengthMilli -= lost;
    fall(state, land, unit, lost);
    tally('landing.withdrawLoss', unit.owner, lost);
  }
  unit.lastCombatHour = state.hour;
}

/** Ship strength of one side in a sea zone: the sum of its ships' attack. */
export function seaPower(state: GameState, land: LandData, sea: number, side: (owner: CountryId) => boolean): number {
  let power = 0;
  for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    if (fleet.sea !== sea || !side(fleet.owner)) continue;
    for (const kind in fleet.ships) power += fleet.ships[kind]! * (land.navy?.classes[kind]?.attack ?? 0);
  }
  return power;
}

/**
 * A formation under way by ship comes into port: if the port is still its side's and no enemy
 * fleet holds the sea at either end. Turned back, it stays where it boarded.
 */
function arriveByShip(state: GameState, land: LandData, unit: UnitState, to: ProvinceId): void {
  const ship = land.rules.landings!.ship;
  if (!ship) return;
  if (!friendlyGround(state, unit.owner, controllerOf(state, land, to))) return report(state, unit, to, 'portLost');
  const from = land.seaOf[unit.province] ?? 0, there = land.seaOf[to] ?? 0;
  if ((from > 0 && !hasNavalSuperiority(state, land, unit.owner, from)) || !hasNavalSuperiority(state, land, unit.owner, there)) {
    tally('sail.sunk', unit.owner, Math.min(unit.strengthMilli - 1, ship.sunkStrengthMilli));
    unit.strengthMilli = Math.max(1, unit.strengthMilli - ship.sunkStrengthMilli);
    return report(state, unit, to, 'turnedBack');
  }
  unit.province = to;
  delete unit.dugInMilli;
  unit.organisationMilli = Math.min(unit.organisationMilli, ship.arriveOrgMilli);
  tally('sail.voyages', unit.owner, 1);
}

/** Every hour: landings whose time has come go in. */
export function hourlyLandings(state: GameState, land: LandData): void {
  const list = state.landings;
  if (!list || list.length === 0) return;
  const rules = land.rules.landings!;
  const assault = rules.assault;
  let due = list.filter((l) => l.readyHour <= state.hour);
  if (due.length === 0) return;
  // Nobody lands through a storm: the boats wait for it to blow over.
  const delay = land.navy?.weather?.landingDelayHours ?? 0;
  if (delay > 0) for (const l of due) if (l.by === 'sea' && l.storm === undefined && seaWeather(state, land, land.seaOf[l.target] ?? 0) === 'storm') l.readyHour = state.hour + delay;
  due = due.filter((l) => l.readyHour <= state.hour);
  state.landings = list.filter((l) => l.readyHour > state.hour);
  const failed = new Set<UnitId>(), ashore = new Set<UnitId>();
  for (const landing of due) {
    const unit = state.units[landing.unit];
    if (!unit) continue;
    if (landing.by === 'ship') { arriveByShip(state, land, unit, landing.target); continue; }
    const holder = controllerOf(state, land, landing.target);
    // The beach was taken by those who landed just before (or by its side meanwhile): the rest of the force comes ashore behind them.
    const behind = landing.by === 'sea' && friendlyGround(state, unit.owner, holder);
    // Peace was made, or a drop's target is already ours: nothing to do.
    if (!holder || (!behind && !atWar(state, unit.owner, holder))) continue;
    if (landing.storm !== undefined && unit.organisationMilli <= 0) {
      // Broken on the beach: what is left is taken off again.
      withdraw(state, land, unit);
      failed.add(unit.id);
      report(state, unit, landing.target, 'repulsed');
      continue;
    }
    if (landing.by === 'sea') {
      if (!hasNavalSuperiority(state, land, unit.owner, land.seaOf[landing.target]!)) {
        unit.strengthMilli = Math.max(1, unit.strengthMilli - rules.repulsedStrengthLossMilli);
        unit.organisationMilli = 0;
        unit.lastCombatHour = state.hour;
        failed.add(unit.id);
        report(state, unit, landing.target, 'beatenBack');
        continue;
      }
    }
    if (landing.by === 'air' && airShareOver(state, land, unit.owner, land.state[landing.target]!) < (rules.airSuperiorityMilli ?? 0)) {
      // The sky was lost while the paratroopers waited: the jump is called off after a rough time in the air.
      unit.strengthMilli = Math.max(1, unit.strengthMilli - (rules.airRepulsedStrengthLossMilli ?? 0));
      unit.lastCombatHour = state.hour;
      report(state, unit, landing.target, 'skyLost');
      continue;
    }
    const defended = Object.values(state.units).some((u) => u.province === landing.target && atWar(state, unit.owner, u.owner));
    if (defended && landing.by === 'sea' && assault) {
      // The beach has to be stormed: the battle is fought hour by hour like any other (`currentBattles`).
      if (landing.storm === undefined) {
        landing.storm = state.hour;
        delete unit.dugInMilli;
        report(state, unit, landing.target, 'storming');
        tally('landing.storms', unit.owner, 1);
      }
      state.landings.push(landing);
      continue;
    }
    if (defended) {
      if (landing.by === 'sea') failed.add(unit.id);
      report(state, unit, landing.target, 'defended');
      continue;
    }
    const forts = landing.by === 'sea' ? state.states[land.state[landing.target]!]?.coastalForts ?? 0 : 0;
    // Taken before the move, so the ground counts as the enemy's when the troops arrive.
    unit.province = landing.target;
    delete unit.dugInMilli;
    // Paratroopers come down in better order than men landing through the surf and the forts.
    // Marines are trained for it and come ashore in far better order.
    const marine = rules.marineArriveOrgMilli !== undefined && formationRule(state, land, unit.formation)?.unitType === 'marine';
    const arriving = landing.by === 'air' ? rules.dropArriveOrgMilli ?? rules.arriveOrgMilli : marine ? rules.marineArriveOrgMilli! : rules.arriveOrgMilli;
    // A covering fleet's guns and boats bring the men ashore in better order.
    const covered = landing.by === 'sea' ? invasionArriveOrgMilli(state, land, unit.owner, land.seaOf[landing.target] ?? 0) : 0;
    unit.organisationMilli = Math.min(unit.organisationMilli, Math.min(MILLI, Math.max(0, arriving + covered - forts * rules.orgLossPerFortMilli)));
    unit.lastCombatHour = state.hour;
    // The ground is taken as if the formation had marched in.
    if (!behind) takeControl(state, land, unit);
    if (landing.storm !== undefined) report(state, unit, landing.target, 'stormed');
    ashore.add(unit.id);
  }
  dropFailedPlans(state, land, failed, ashore);
  if (state.landings.length === 0) delete state.landings;
}

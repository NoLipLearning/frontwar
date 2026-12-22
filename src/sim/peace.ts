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
 *   worse while it resists. Resistance drifts towards a level set by its causes (the law, the
 *   garrison, compliance, whether its country fights on); it sabotages factories and kills
 *   garrison men, and at its height the people rise. Land taken at a peace stays unsettled,
 *   ruled as occupied land, until its people fully comply. With enough compliance the occupier
 *   can set up a collaboration government (see resistance.ts).
 * - The end: one country (with its puppets) owning most of the world wins at once;
 *   otherwise the largest country leads when the end year comes. Play can go on.
 *
 * All rules here run once a day, after the armies. Numbers live in data/rules/peace.json.
 */

import { formationRule } from './formations';
import { dateFromHour } from './calendar';
import { HOURS_PER_DAY } from './calendar';
import { atWar, setMarching, warKey, type LandData } from './land';
import { logEvent, truceInWar, warSupportOf } from './politics';
import { modifierOf } from './agenda';
import { randomInt } from './rng';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { conflictById, conflictsOf, leaveAllWars, leaveWar, makePeaceBetween, sideOf, syncWars } from './wars';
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
    /**
     * War weariness on the surrender line only: the war support the line is worked out from falls by
     * `perShareLostMilli` thousandths for each whole share of the country's worth in enemy hands, and
     * by `capitalMilli` while its capital is held, never below nothing. A people that sees half its
     * land taken and its capital fall gives up sooner, whatever its newspapers say. Not for the sides
     * of a civil war (they have their own rule). Absent: the line reads war support as it is.
     */
    weariness?: { perShareLostMilli: number; capitalMilli: number };
  };
  /**
   * A limited war (a border war) ends at the table before it becomes a war of survival: once the
   * defender is `settleAtLineShareMilli` of the way to its surrender line, after `minDays`, it gives
   * up the states the attacker holds in full (never its capital's) and the war ends. Absent: limited
   * wars end like any other.
   */
  borderWar?: { settleAtLineShareMilli: number; minDays: number };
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
    complianceDailyMilli: number;
    complianceLossDailyMilli: number;
    calmMilli: number;
    yieldBaseMilli: number;
    yieldMaxMilli: number;
    uprisingMilli: number;
    uprisingReliefMilli: number;
    /** What sets the level resistance drifts towards, and how fast it moves. */
    target: ResistanceTargetRules;
    /** Ways to rule occupied land. Absent: one way, no garrisons. */
    laws?: Record<string, OccupationLaw>;
    defaultLaw?: string;
    /** The share of a state's garrison lost each day at full resistance, and the share lost in a rising. */
    garrisonLossDailyMilli?: number;
    uprisingGarrisonLossMilli?: number;
    /** Sabotage. Absent: resistance only lowers what the land yields. */
    sabotage?: SabotageRules;
    /** Collaboration governments. Absent: none can be set up. */
    collaboration?: CollaborationRules;
    /** Land taken at a peace conference stays unsettled, starting with at least this much compliance. Absent: it is the new owner's at once. */
    annexed?: { startComplianceMilli: number };
    /** How the computer picks its occupation law. */
    ai?: OccupationAiRules;
  };
  victory: { dominationMilli: number; defaultEndYear: number };
  /** A war between computer countries in which neither side holds any of the other's land ends after this many days. */
  stalemate?: { days: number };
  /** After a peace that changes nothing, the two sides cannot go to war with each other again for this many days. */
  truceDays?: number;
}

/** The level resistance in a state drifts towards, in thousandths, is the sum of these causes. */
export interface ResistanceTargetRules {
  baseMilli: number;
  /** How far resistance moves towards its level in a day, up and down. */
  stepUpMilli: number;
  stepDownMilli: number;
  /** Taken off at full compliance (in proportion below that). */
  complianceMilli: number;
  /** Added when no garrison men are posted at all (in proportion when some are). */
  unguardedMilli: number;
  /** Taken off for each of the occupier's formations standing in the state, up to maxFormations. */
  perFormationMilli: number;
  maxFormations: number;
  /** Added while the people's own country is still at war with the occupier, and while it has a government in exile. */
  fightingOnMilli: number;
  exileMilli: number;
}

/** Sabotage: above fromMilli resistance a state may be struck each day; the chance reaches dailyChanceMilli at full resistance. */
export interface SabotageRules {
  fromMilli: number;
  dailyChanceMilli: number;
  /** Share of the state's Workshops and Arsenals put out of work (repaired like bomb damage), and of its garrison killed. */
  damageMilli: number;
  garrisonLossMilli: number;
}

/** Collaboration governments (see resistance.ts). */
export interface CollaborationRules {
  /** Average compliance needed in the land held, and the share of the country's worth that must be held in full. */
  minComplianceMilli: number;
  minShareMilli: number;
  costMandateMilli: number;
  /** Added to the level of resistance and to daily compliance in the land it runs; share of the usual garrison still needed. */
  targetMilli: number;
  complianceDailyMilli: number;
  garrisonMilli: number;
  /** Added to the country's surrender pressure, and the share of the usual price its occupier pays to make it a puppet. */
  surrenderMilli: number;
  puppetCostMilli: number;
}

/** The computer's choice of occupation law: its usual law by ideology, the law it turns to when average resistance is high, and the men it keeps back from garrison duty. */
export interface OccupationAiRules {
  prefer: Record<string, string>;
  highResistanceMilli: number;
  manpowerReserve: number;
}

/** One way of ruling occupied land. */
export interface OccupationLaw {
  /** Added to the level resistance drifts towards, and to the daily growth of compliance. */
  targetMilli: number;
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

/** The country whose people live in an occupied state: its owner, or for land taken at a peace the country it was taken from. */
export function occupiedPeopleOf(state: GameState, id: StateId, occ: Occupation): CountryId {
  return occ.annexed ? state.states[id]!.core : state.states[id]!.owner;
}

/** Who runs a collaboration government in a country, or undefined. */
export function collaboratorOf(state: GameState, country: CountryId): CountryId | undefined {
  return state.diplomacy.collaboration?.[country];
}

/** Men one occupied state needs on guard: fewer where a collaboration government polices it. */
export function garrisonNeedIn(state: GameState, rules: PeaceRules, id: StateId, lawId?: string): number {
  const occ = state.occupation[id];
  const region = state.states[id];
  if (!occ || !region || region.core === occ.occupier) return 0;
  const law = rules.occupation.laws?.[lawId ?? occupationLawOf(rules, state.countries[occ.occupier])];
  const need = garrisonNeedOf(law, region.population, occ.resistanceMilli);
  const collab = rules.occupation.collaboration;
  return collab && collaboratorOf(state, occupiedPeopleOf(state, id, occ)) === occ.occupier ? Math.ceil((need * collab.garrisonMilli) / MILLI) : need;
}

/** What a country's occupied land needs in garrison men, state by state (under `lawId` if given, else its law in force). */
export function garrisonNeeds(state: GameState, rules: PeaceRules, country: CountryId, lawId?: string): { total: number; states: Record<StateId, number> } {
  const out = { total: 0, states: {} as Record<StateId, number> };
  for (const id of sortedIds(state.occupation)) {
    const occ = state.occupation[id]!;
    if (occ.occupier !== country || state.states[id]!.core === country) continue;
    const need = garrisonNeedIn(state, rules, id, lawId);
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

/** A demand a conference turned down: it cost more than the winner had left ('cost'), or what it asked for was no longer there ('gone'). */
export interface PeaceRefusal {
  country: CountryId;
  demand: Demand;
  why: 'cost' | 'gone';
}

/** No record keeps more refusals than this for one winner. */
export const MAX_REFUSALS = 12;

export interface PeaceRecord {
  hour: number;
  loser: CountryId;
  results: PeaceResult[];
  /** What each winner had to spend and spent, most points first. Only peace conferences have it, not border wars. */
  seats?: { country: CountryId; pointsMilli: number; spentMilli: number }[];
  /** Demands made and not granted. */
  refused?: PeaceRefusal[];
  /** Winners whose own demands all failed, so their advisers chose for them. */
  advised?: CountryId[];
  /** Subjects of the loser that answer to someone else now. */
  passed?: { country: CountryId; to: CountryId }[];
}

export interface Occupation {
  occupier: CountryId;
  complianceMilli: number;
  resistanceMilli: number;
  /** Share of the state's industry and raw materials the occupier gets. */
  yieldMilli: number;
  /** Land taken at a peace conference and not yet settled: its new owner rules it as occupied land until its people fully comply. */
  annexed?: true;
  /** Acts of sabotage so far (capped), and the day of the last. */
  sabotages?: number;
  sabotageDay?: number;
}

/** No count of sabotage grows past this. */
export const MAX_SABOTAGES = 9999;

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
  // Calls to a war against the other side of this peace are void: the truce forbids answering them.
  if (truceDays > 0 && state.diplomacy?.offers) {
    state.diplomacy.offers = state.diplomacy.offers.filter((o) => {
      const conflict = o.kind === 'callToArms' ? conflictById(state, o.war!) : undefined;
      return !conflict || !truceInWar(state, o.to, conflict, o.side!);
    });
  }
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

/** What decides one country's surrender, without the map: the inputs `surrenderTable` reads from the game. */
export interface SurrenderInputs {
  /** Share of its worth held by enemies, thousandths. */
  lostShareMilli: number;
  capitalLost: boolean;
  /** A collaboration government sits in its land. */
  collaborator: boolean;
  /** War support, thousandths; undefined without politics (the flat line). */
  warSupportMilli: number | undefined;
  inCivilWar: boolean;
  /** Conditions that move the line (China's space for time). */
  lineModifierMilli: number;
}

/**
 * One country's surrender pressure and line from its inputs alone: a pure function, so a test bench
 * can sweep it over every war support, share lost and capital without playing a game.
 */
export function surrenderPoint(rules: PeaceRules, i: SurrenderInputs): { pressureMilli: number; limitMilli: number; wornSupportMilli: number | undefined } {
  const pressureMilli = i.lostShareMilli + (i.capitalLost ? rules.surrender.capitalLostMilli : 0) + (i.collaborator ? (rules.occupation.collaboration?.surrenderMilli ?? 0) : 0);
  // War weariness: land and capital lost wear down the will the line is worked out from.
  const tired = rules.surrender.weariness;
  const support = i.warSupportMilli;
  const worn = support === undefined || !tired || i.inCivilWar ? support : Math.max(0, support - Math.floor((i.lostShareMilli * tired.perShareLostMilli) / MILLI) - (i.capitalLost ? tired.capitalMilli : 0));
  // A people that will trade space for time (China's Condition from 1937) gives up later.
  return { pressureMilli, limitMilli: surrenderLine(rules, worn) + i.lineModifierMilli, wornSupportMilli: worn };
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
  const civil = rules.civilWar?.surrenderAtMilli;
  const civilSides: Surrender[] = [];
  for (const line of table.values()) {
    const capital = state.countries[line.country]?.capital ?? 0;
    const holder = capital > 0 ? state.control[capital] : undefined;
    line.capitalLost = holder !== undefined && atWar(state, line.country, holder);
    const support = land.politicsRules && state.politics[line.country] ? warSupportOf(state, land.politicsRules, line.country).totalMilli : undefined;
    const inCivilWar = state.civilWars?.some((w) => w.parent === line.country || w.rebel === line.country) ?? false;
    const point = surrenderPoint(rules, {
      lostShareMilli: line.worth === 0 ? MILLI : Math.floor(line.lostMilli / line.worth),
      capitalLost: line.capitalLost,
      collaborator: !!collaboratorOf(state, line.country),
      warSupportMilli: support,
      inCivilWar,
      lineModifierMilli: modifierOf(state, line.country, 'surrenderLineMilli'),
    });
    line.pressureMilli = point.pressureMilli;
    line.limitMilli = point.limitMilli;
    // A side in a civil war breaks sooner (below, once the war has run long enough).
    if (civil !== undefined && inCivilWar) civilSides.push(line);
    if (support !== undefined) line.warSupportMilli = support;
  }
  const today = Math.floor(state.hour / HOURS_PER_DAY);
  for (const conflict of state.conflicts) {
    for (const c of [...conflict.attackers, ...conflict.defenders]) {
      const line = table.get(c);
      if (line) line.warDays = Math.max(line.warDays, today - (conflict.joined[c] ?? conflict.sinceDay));
    }
  }
  // With the war long and plainly lost, a side in a civil war gives up at a lower line: its soldiers go home.
  if (civil !== undefined) for (const line of civilSides) {
    if (line.warDays >= (rules.civilWar?.surrenderAfterDays ?? 0)) line.limitMilli = Math.min(line.limitMilli, civil);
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
  // The winners occupy the whole country until the peace: what nobody held yet goes to whoever holds
  // most of its state, or else most of the country. Belgium and the Netherlands surrendered in May 1940
  // and stayed occupied; their ground did not turn neutral between the armies still fighting.
  let occupier = '';
  for (const c of winners) if ((heldMilli[c] ?? 0) > (heldMilli[occupier] ?? 0)) occupier = c;
  if (occupier) {
    for (const id of statesOf(state, loser)) {
      let local = occupier, most = 0;
      for (const c of winners) if ((counts[`${id}|${c}`] ?? 0) > most) { most = counts[`${id}|${c}`]!; local = c; }
      for (const p of land.provincesOfState[id] ?? []) {
        const holder = state.control[p];
        if (holder === undefined || !winners.includes(holder)) state.control[p] = local;
      }
    }
  }
  const conf = rules.conference;
  // Subjects speak through their overlord: it sits at the table with the ground they hold, and they get no seat of their own.
  const speaker = (c: CountryId) => { const lord = state.countries[c]!.overlord; return lord && winners.includes(lord) ? lord : c; };
  const blocMilli: Record<CountryId, number> = {};
  for (const c of winners) blocMilli[speaker(c)] = (blocMilli[speaker(c)] ?? 0) + (heldMilli[c] ?? 0);
  const seats: ConferenceSeat[] = winners.filter((c) => speaker(c) === c).map((c) => ({
    country: c,
    pointsMilli: Math.floor((total * MILLI * conf.joinShareMilli) / MILLI) + Math.floor((blocMilli[c]! * conf.heldValueMilli) / MILLI),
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
  subjectsGiveUp(state, loser);
  leaveAllWars(state, loser);
  // Ground it held abroad goes back to its owners. Its subjects wait with it for the peace.
  for (const p of Object.keys(state.control)) if (state.control[Number(p)] === loser) delete state.control[Number(p)];
  // A puppet that surrenders on its own is cut loose: its overlord failed to protect it, and the winners decide its fate.
  state.countries[loser]!.overlord = '';
  state.conferences.push({ loser, openedHour: state.hour, deadlineHour: state.hour + conf.deadlineDays * 24, seats });
}

/**
 * What a country's subjects do when it gives up. With its government in exile they fight on under
 * the host, as the Dutch and Belgian colonies did beside Britain; otherwise they leave its wars
 * with it, and the peace decides who they answer to (`passSubjects`).
 */
function subjectsGiveUp(state: GameState, loser: CountryId): void {
  const host = state.diplomacy?.exiles?.[loser] ?? '';
  for (const c of puppetsOf(state, loser)) {
    for (const conflict of conflictsOf(state, c)) {
      if (host && sideOf(conflict, host) === sideOf(conflict, c)) { conflict.why[c] = conflict.why[c] === 'leader' ? 'leader' : 'subject'; continue; }
      leaveWar(state, conflict.id, c, false);
    }
    if (host && c !== host) state.countries[c]!.overlord = host;
  }
  syncWars(state);
}

/** The winner holding at least half of a country's provinces, or ''. */
function mainHolder(state: GameState, land: LandData, country: CountryId, winners: ReadonlySet<CountryId>): CountryId {
  const held: Record<CountryId, number> = {};
  let all = 0;
  for (const id of statesOf(state, country)) {
    for (const p of land.provincesOfState[id] ?? []) {
      all++;
      const c = state.control[p];
      const top = c === undefined ? '' : winners.has(c) ? c : state.countries[c]?.overlord ?? '';
      if (winners.has(top)) held[top] = (held[top] ?? 0) + 1;
    }
  }
  let best = '';
  for (const c of sortedIds(held)) if (best === '' || held[c]! > held[best]!) best = c;
  return best !== '' && held[best]! * 2 >= all ? best : '';
}

/**
 * The loser's subjects follow it into the peace. A subject mostly in one winner's hands goes to that
 * winner. The others stay with a loser that is still its own master, follow one made a puppet to its
 * new overlord, and go to the winner who gained most when it is gone. With no such winner they are free.
 */
function passSubjects(state: GameState, land: LandData, loser: CountryId, winners: ReadonlySet<CountryId>, results: PeaceResult[]): { country: CountryId; to: CountryId }[] {
  const lord = state.countries[loser]!.overlord;
  const spent: Record<CountryId, number> = {};
  for (const r of results) spent[r.country] = (spent[r.country] ?? 0) + r.costMilli;
  let heir = '';
  for (const c of sortedIds(spent)) if (!state.countries[c]?.overlord && (heir === '' || spent[c]! > spent[heir]!)) heir = c;
  const passed: { country: CountryId; to: CountryId }[] = [];
  for (const c of puppetsOf(state, loser)) {
    const to = mainHolder(state, land, c, winners) || lord || (isAlive(state, loser) ? loser : heir);
    // The ground held in it is given back: the peace covers it too.
    for (const id of statesOf(state, c)) {
      for (const p of land.provincesOfState[id] ?? []) if (state.control[p] !== undefined && !atWar(state, c, state.control[p]!)) delete state.control[p];
      const occ = state.occupation[id];
      if (occ && !occ.annexed && !atWar(state, c, occ.occupier)) delete state.occupation[id];
    }
    if (to === loser || to === c) continue;
    state.countries[c]!.overlord = to;
    passed.push({ country: c, to });
  }
  return passed;
}

// ---------------------------------------------------------------- the conference

/** Whether a winner, with its subjects, holds every province of a state. */
export function heldBy(state: GameState, land: LandData, id: StateId, winner: CountryId): boolean {
  return (land.provincesOfState[id] ?? []).every((p) => { const c = state.control[p]; return c === winner || (c !== undefined && state.countries[c]?.overlord === winner); });
}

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
      const held = heldBy(state, land, demand.state, winner);
      return held ? Math.floor((cost * conf.heldDiscountMilli) / MILLI) : cost;
    }
    case 'annex':
      return Math.floor((sum(left) * conf.annexCostMilli) / MILLI);
    case 'puppet':
      if (state.countries[winner]?.overlord !== '' || state.countries[loser]?.overlord !== '') return -1;
      // A collaboration government is a puppet in waiting: the country that set it up pays less.
      return Math.floor((Math.floor((sum(left) * conf.puppetCostMilli) / MILLI) * (collaboratorOf(state, loser) === winner ? (rules.occupation.collaboration?.puppetCostMilli ?? MILLI) : MILLI)) / MILLI);
    case 'liberate': {
      if (!state.countries[demand.country] || demand.country === loser || demand.country === winner) return -1;
      const freed = left.filter((id) => state.states[id]!.core === demand.country);
      return freed.length === 0 ? -1 : Math.floor((sum(freed) * conf.liberateCostMilli) / MILLI);
    }
  }
}

/**
 * What a winner's list of demands would cost it with nobody else at the table, read only: each
 * demand's cost, or -1 for one it could not be given, and the points left. `after` is the land as it
 * would stand then, so the interface can price what is still on offer with `demandCost`.
 */
export function demandBudget(state: GameState, land: LandData, rules: PeaceRules, loser: CountryId, winner: CountryId, pointsMilli: number, demands: Demand[]): { costs: number[]; leftMilli: number; after: GameState } {
  const after: GameState = { ...state, states: { ...state.states }, countries: { ...state.countries } };
  const costs = demands.map(() => -1);
  let leftMilli = pointsMilli;
  for (let progress = true; progress; ) {
    progress = false;
    for (let i = 0; i < demands.length; i++) {
      if (costs[i]! >= 0) continue;
      const d = demands[i]!;
      const cost = after.countries[loser]!.overlord !== '' ? -1 : demandCost(after, land, rules, loser, winner, d);
      if (cost < 0 || cost > leftMilli) continue;
      costs[i] = cost;
      leftMilli -= cost;
      if (d.kind === 'puppet') after.countries[loser] = { ...after.countries[loser]!, overlord: winner };
      else for (const id of statesOf(after, loser)) {
        if (d.kind === 'take' ? id !== d.state : d.kind === 'liberate' && after.states[id]!.core !== d.country) continue;
        after.states[id] = { ...after.states[id]!, owner: d.kind === 'liberate' ? d.country : winner };
      }
      progress = true;
      break;
    }
  }
  return { costs, leftMilli, after };
}

export function transfer(state: GameState, land: LandData, id: StateId, to: CountryId): void {
  state.states[id]!.owner = to;
  for (const p of land.provincesOfState[id] ?? []) delete state.control[p];
  delete state.occupation[id];
  delete state.states[id]!.unrestMilli;
}

/** Hands a state over at a peace conference. Foreign land stays unsettled: the winner rules it as occupied land until its people comply. */
function annex(state: GameState, land: LandData, rules: PeaceRules, id: StateId, winner: CountryId): void {
  const before = state.occupation[id]?.occupier === winner ? state.occupation[id] : undefined;
  transfer(state, land, id, winner);
  const unsettled = rules.occupation.annexed;
  if (!unsettled || state.states[id]!.core === winner) return;
  state.occupation[id] = {
    occupier: winner,
    complianceMilli: Math.max(before?.complianceMilli ?? 0, unsettled.startComplianceMilli),
    resistanceMilli: before?.resistanceMilli ?? rules.occupation.startResistanceMilli,
    yieldMilli: before?.yieldMilli ?? rules.occupation.yieldBaseMilli,
    annexed: true,
  };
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

function grant(state: GameState, land: LandData, rules: PeaceRules, loser: CountryId, winner: CountryId, demand: Demand): void {
  switch (demand.kind) {
    case 'take':
      annex(state, land, rules, demand.state, winner);
      break;
    case 'annex':
      for (const id of statesOf(state, loser)) annex(state, land, rules, id, winner);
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

/**
 * Settles a conference. Winners take turns, most points first, each granted the first of its
 * demands it can pay for. A demand that costs too much stays on its list and is tried again every
 * turn, since annexing or a puppet gets cheaper as others take land. Making the loser a puppet ends
 * the conference, so it waits until nobody can be granted anything else. A winner that asked for
 * something and got nothing at all has its advisers choose.
 */
export function settleConference(state: GameState, land: LandData, rules: PeaceRules, conference: Conference): PeaceRecord {
  const order = [...conference.seats].sort((a, b) => b.pointsMilli - a.pointsMilli || (a.country < b.country ? -1 : 1));
  const plans = order.map((seat) => (seat.demands ?? planPeaceDemands(state, land, rules, conference, seat.country)).slice(0, rules.conference.maxDemands));
  const left = order.map((seat) => seat.pointsMilli);
  const got = order.map(() => 0);
  const results: PeaceResult[] = [];
  const refused: PeaceRefusal[] = [];
  const loser = conference.loser;
  const give = (i: number, demand: Demand, cost: number) => {
    const country = order[i]!.country;
    grant(state, land, rules, loser, country, demand);
    left[i]! -= cost;
    got[i]!++;
    results.push({ country, demand, costMilli: cost });
    plans[i]!.splice(plans[i]!.indexOf(demand), 1);
  };
  /** The first demand on a winner's list it can pay for now. */
  const next = (i: number) => {
    for (const demand of plans[i]!) {
      const cost = demandCost(state, land, rules, loser, order[i]!.country, demand);
      if (cost >= 0 && cost <= left[i]!) return { demand, cost };
    }
    return undefined;
  };
  const rounds = () => {
    for (let progress = true; progress; ) {
      progress = false;
      let puppet = -1;
      order.forEach((_, i) => {
        const n = next(i);
        if (!n) return;
        if (n.demand.kind === 'puppet') { if (puppet < 0) puppet = i; return; }
        give(i, n.demand, n.cost);
        progress = true;
      });
      if (progress || puppet < 0) continue;
      const n = next(puppet)!;
      give(puppet, n.demand, n.cost);
      return;
    }
  };
  const asked = conference.seats.filter((s) => s.demands !== null && s.demands.length > 0).map((s) => s.country);
  rounds();
  const refuse = () => order.forEach((seat, i) => {
    if (!asked.includes(seat.country)) return;
    for (const demand of plans[i]!.slice(0, MAX_REFUSALS)) refused.push({ country: seat.country, demand, why: demandCost(state, land, rules, loser, seat.country, demand) > left[i]! ? 'cost' : 'gone' });
  });
  refuse();
  const advised: CountryId[] = [];
  order.forEach((seat, i) => {
    plans[i] = [];
    if (got[i] || !asked.includes(seat.country) || state.countries[loser]!.overlord !== '' || !isAlive(state, loser)) return;
    plans[i] = planPeaceDemands(state, land, rules, conference, seat.country);
    advised.push(seat.country);
  });
  if (advised.length > 0) rounds();
  // What nobody took is handed back to the loser.
  for (const p of Object.keys(state.control)) {
    const owner = state.states[land.state[Number(p)] ?? '']?.owner;
    if (owner === loser && !atWar(state, loser, state.control[Number(p)]!)) delete state.control[Number(p)];
  }
  for (const id of Object.keys(state.occupation)) if (state.states[id]?.owner === loser && !atWar(state, loser, state.occupation[id]!.occupier)) delete state.occupation[id];
  // The peace settles what its collaboration government was for.
  endCollaboration(state, loser);
  const touched = new Set<CountryId>([loser, ...results.map((r) => r.country), ...results.flatMap((r) => (r.demand.kind === 'liberate' ? [r.demand.country] : []))]);
  for (const c of [...touched].sort()) fixCapital(state, land, rules, c);
  if (!isAlive(state, loser)) state.countries[loser]!.overlord = '';
  const passed = passSubjects(state, land, loser, new Set(order.map((x) => x.country)), results);
  const record: PeaceRecord = { hour: state.hour, loser, results, seats: order.map((x, i) => ({ country: x.country, pointsMilli: x.pointsMilli, spentMilli: x.pointsMilli - left[i]! })) };
  if (refused.length > 0) record.refused = refused;
  const helped = advised.filter((c) => got[order.findIndex((x) => x.country === c)]! > 0);
  if (helped.length > 0) record.advised = helped;
  if (passed.length > 0) record.passed = passed;
  return record;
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
  // Its collaboration government becomes the new government: the country is made a puppet whole.
  if (collaboratorOf(state, loser) === country) demands.push({ kind: 'puppet' });
  if (worth > 0 && Math.floor((seat.pointsMilli * MILLI) / worth) >= rules.conference.aiAnnexShareMilli) demands.push({ kind: 'annex' });
  const held = left
    .map((id) => {
      const provinces = land.provincesOfState[id] ?? [];
      const mine = provinces.filter((p) => { const c = state.control[p]; return c === country || (c !== undefined && state.countries[c]?.overlord === country); }).length;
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

/** Ends a country's collaboration government, if it has one. */
export function endCollaboration(state: GameState, country: CountryId): void {
  const all = state.diplomacy.collaboration;
  if (!all || !(country in all)) return;
  delete all[country];
  if (Object.keys(all).length === 0) delete state.diplomacy.collaboration;
}

/** One cause of resistance in a state, and what it adds to (or takes off) the level resistance drifts towards. */
export interface ResistanceCause {
  key: 'base' | 'law' | 'compliance' | 'unguarded' | 'troops' | 'fightingOn' | 'exile' | 'collaboration';
  milli: number;
}

/**
 * The level resistance in an occupied state drifts towards, with its causes. `troops` is how many
 * of the occupier's formations stand in the state; `metMilli` how much of its garrison need the
 * occupier has posted.
 */
export function resistanceTarget(state: GameState, rules: PeaceRules, id: StateId, occ: Occupation, troops: number, metMilli: number): { targetMilli: number; causes: ResistanceCause[] } {
  const r = rules.occupation;
  const t = r.target;
  const home = occupiedPeopleOf(state, id, occ);
  const law = r.laws?.[occupationLawOf(rules, state.countries[occ.occupier])];
  const causes: ResistanceCause[] = [{ key: 'base', milli: t.baseMilli }];
  const add = (key: ResistanceCause['key'], milli: number) => { if (milli !== 0) causes.push({ key, milli }); };
  add('law', law?.targetMilli ?? 0);
  add('compliance', -Math.floor((occ.complianceMilli * t.complianceMilli) / MILLI));
  if (law) add('unguarded', Math.floor(((MILLI - Math.min(MILLI, metMilli)) * t.unguardedMilli) / MILLI));
  add('troops', -Math.min(troops, t.maxFormations) * t.perFormationMilli);
  if (home !== occ.occupier && atWar(state, home, occ.occupier)) add('fightingOn', t.fightingOnMilli);
  if (state.diplomacy.exiles?.[home] !== undefined) add('exile', t.exileMilli);
  if (r.collaboration && collaboratorOf(state, home) === occ.occupier) add('collaboration', r.collaboration.targetMilli);
  let targetMilli = 0;
  for (const c of causes) targetMilli += c.milli;
  return { targetMilli: Math.max(0, Math.min(MILLI, targetMilli)), causes };
}

/** How much of its garrison need a country has posted, in thousandths. */
export function garrisonMetMilli(state: GameState, rules: PeaceRules, country: CountryId): number {
  if (!rules.occupation.laws) return MILLI;
  const want = garrisonNeeds(state, rules, country).total;
  return want === 0 ? MILLI : Math.min(MILLI, Math.floor(((state.countries[country]?.garrison ?? 0) * MILLI) / want));
}

/** Takes men off a country's garrison. */
function garrisonLoss(state: GameState, country: CountryId, men: number): void {
  const c = state.countries[country];
  if (!c || men <= 0 || !c.garrison) return;
  if (c.garrison > men) c.garrison -= men;
  else delete c.garrison;
}

/** The day's round of occupation: settle, resist, sabotage, rise up. */
export function dailyOccupation(state: GameState, land: LandData, rules: PeaceRules): void {
  const r = rules.occupation;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const held = fullyHeld(state, land);
  for (const id of Object.keys(state.occupation)) {
    const occ = state.occupation[id]!;
    const region = state.states[id]!;
    // Unsettled land stays so while its new owner keeps it; an enemy who overruns it occupies it afresh.
    const gone = occ.annexed ? region.owner !== occ.occupier || region.core === occ.occupier || held.has(id) : held.get(id) !== occ.occupier;
    if (gone) delete state.occupation[id];
  }
  for (const id of [...held.keys()].sort()) {
    if (state.occupation[id]) continue;
    const region = state.states[id]!;
    // Where the people rose before, resistance picks up where the rising left it.
    state.occupation[id] = { occupier: held.get(id)!, complianceMilli: 0, resistanceMilli: Math.max(r.startResistanceMilli, region.unrestMilli ?? 0), yieldMilli: r.yieldBaseMilli };
    delete region.unrestMilli;
  }
  // Collaboration governments last while their maker is at war with the country, or its peace is being made.
  const collaboration = state.diplomacy.collaboration;
  if (collaboration) {
    for (const country of Object.keys(collaboration).sort()) {
      const by = collaboration[country]!;
      if (atWar(state, by, country) || conferenceFor(state, country)) continue;
      endCollaboration(state, country);
      logEvent(state, 'collaborationEnded', by, country);
    }
  }
  const records = sortedIds(state.occupation);
  // Garrisons: each occupier posts men from its manpower to guard what it holds, and gets back those no longer needed.
  const met: Record<CountryId, number> = {};
  const needIn: Record<StateId, number> = {};
  if (r.laws) {
    const need: Record<CountryId, number> = {};
    const losses: Record<CountryId, number> = {};
    for (const id of records) {
      const occ = state.occupation[id]!;
      const n = (needIn[id] = garrisonNeedIn(state, rules, id));
      if (n === 0) continue;
      need[occ.occupier] = (need[occ.occupier] ?? 0) + n;
      losses[occ.occupier] = (losses[occ.occupier] ?? 0) + Math.floor((n * occ.resistanceMilli * (r.garrisonLossDailyMilli ?? 0)) / (MILLI * MILLI));
    }
    for (const id of sortedIds(state.countries)) {
      const c = state.countries[id]!;
      const want = need[id] ?? 0;
      if (want === 0 && !c.garrison) continue;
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
  if (records.length === 0) return;
  // Where each country's formations stand: by state, to hold resistance down, and by province, to face a rising.
  const troops = new Map<string, number>();
  const standing = new Set<string>();
  for (const id in state.units) {
    const unit = state.units[id]!;
    const key = `${land.state[unit.province] ?? ''}|${unit.owner}`;
    // Military police count for more in holding the people down.
    troops.set(key, (troops.get(key) ?? 0) + 1 + Math.floor((formationRule(state, land, unit.formation)?.effects?.suppression ?? 0) / MILLI));
    standing.add(`${unit.province}|${unit.owner}`);
  }
  const maxDamage = land.air?.bombing?.maxDamageMilli ?? 0;
  for (const id of records) {
    const occ = state.occupation[id]!;
    const occupier = occ.occupier;
    const region = state.states[id]!;
    const law = r.laws?.[occupationLawOf(rules, state.countries[occupier])];
    const home = occupiedPeopleOf(state, id, occ);
    if (region.core === occupier) {
      // Taking back one's own home ground: the people welcome it.
      occ.resistanceMilli = 0;
      occ.complianceMilli = MILLI;
    } else {
      const { targetMilli } = resistanceTarget(state, rules, id, occ, troops.get(`${id}|${occupier}`) ?? 0, met[occupier] ?? MILLI);
      if (occ.resistanceMilli < targetMilli) occ.resistanceMilli = Math.min(targetMilli, occ.resistanceMilli + r.target.stepUpMilli);
      else occ.resistanceMilli = Math.max(targetMilli, occ.resistanceMilli - r.target.stepDownMilli);
      const helped = r.collaboration && collaboratorOf(state, home) === occupier ? r.collaboration.complianceDailyMilli : 0;
      if (occ.resistanceMilli < r.calmMilli) occ.complianceMilli = Math.max(0, Math.min(MILLI, occ.complianceMilli + r.complianceDailyMilli + (law?.complianceDailyMilli ?? 0) + helped));
      else occ.complianceMilli = Math.max(0, occ.complianceMilli - r.complianceLossDailyMilli);
    }
    const settled = r.yieldBaseMilli + Math.floor((occ.complianceMilli * (r.yieldMaxMilli - r.yieldBaseMilli)) / MILLI);
    const lawYield = region.core === occupier ? MILLI : (law?.yieldMilli ?? MILLI);
    occ.yieldMilli = Math.min(MILLI, Math.floor((Math.floor((settled * (MILLI - occ.resistanceMilli)) / MILLI) * lawYield) / MILLI));
    if (region.core === occupier) continue;
    if (occ.annexed && occ.complianceMilli >= MILLI && occ.resistanceMilli < r.calmMilli) {
      // The people have settled under their new rulers: the land is the owner's like any other.
      delete state.occupation[id];
      continue;
    }
    const sabotage = r.sabotage;
    if (sabotage && occ.resistanceMilli > sabotage.fromMilli) {
      const chance = Math.floor((sabotage.dailyChanceMilli * (occ.resistanceMilli - sabotage.fromMilli)) / (MILLI - sabotage.fromMilli));
      if (chance > 0 && randomInt(state, MILLI) < chance) {
        // Sabotage: factories stop work (and are repaired like bomb damage) and garrison men die.
        if (maxDamage > 0 && region.workshops + region.arsenals > 0) region.bombedMilli = Math.min(maxDamage, (region.bombedMilli ?? 0) + sabotage.damageMilli);
        garrisonLoss(state, occupier, Math.ceil(((needIn[id] ?? 0) * sabotage.garrisonLossMilli) / MILLI));
        occ.sabotages = Math.min(MAX_SABOTAGES, (occ.sabotages ?? 0) + 1);
        occ.sabotageDay = day;
      }
    }
    if (occ.resistanceMilli >= r.uprisingMilli && home !== occupier && isAlive(state, home) && atWar(state, home, occupier)) {
      // The people rise while their country fights on. They free a province the occupier's formations do not stand in
      // and hand it to their own side; where every province is held down the rising is crushed. Either way it costs
      // garrison men, and resistance is spent: it falls by the relief.
      garrisonLoss(state, occupier, Math.ceil(((needIn[id] ?? 0) * (r.uprisingGarrisonLossMilli ?? 0)) / MILLI));
      const after = Math.max(0, occ.resistanceMilli - r.uprisingReliefMilli);
      const free = (land.provincesOfState[id] ?? []).find((p) => !standing.has(`${p}|${occupier}`));
      if (free === undefined) {
        occ.resistanceMilli = after;
        logEvent(state, 'uprisingCrushed', home, occupier, id);
      } else if (occ.annexed) {
        state.control[free] = home;
        occ.resistanceMilli = after;
        logEvent(state, 'uprising', home, occupier, id);
      } else {
        delete state.control[free];
        delete state.occupation[id];
        if (after > 0) region.unrestMilli = after;
        logEvent(state, 'uprising', home, occupier, id);
      }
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
  if (state.wars.length === 0) for (const c of sortedIds(state.politics)) delete state.politics[c]!.lostShareMilli;
  if (state.wars.length > 0) {
    const table = surrenderTable(state, land, rules);
    // War weariness for tomorrow's war support: the share of each country's worth enemies hold.
    for (const c of sortedIds(state.politics)) {
      const line = table.get(c), p = state.politics[c]!;
      const share = line && line.lostMilli > 0 ? (line.worth === 0 ? MILLI : Math.floor(line.lostMilli / line.worth)) : 0;
      if (share > 0) p.lostShareMilli = share;
      else delete p.lostShareMilli;
    }
    settleBorderWars(state, land, rules, table);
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

/** Border wars that have gone far enough end with the defender ceding what the attacker holds (see `PeaceRules.borderWar`). */
export function settleBorderWars(state: GameState, land: LandData, rules: PeaceRules, table: Map<CountryId, Surrender>): void {
  const r = rules.borderWar;
  if (!r) return;
  const today = Math.floor(state.hour / HOURS_PER_DAY);
  let held: Map<StateId, CountryId> | undefined;
  for (const conflict of [...state.conflicts].sort((a, b) => a.id - b.id)) {
    if (!conflict.limited || today - conflict.sinceDay < r.minDays) continue;
    const attacker = conflict.attackerLeader, defender = conflict.defenderLeader;
    const line = table.get(defender);
    if (!line || line.capitalLost || line.pressureMilli * MILLI < line.limitMilli * r.settleAtLineShareMilli) continue;
    held ??= fullyHeld(state, land);
    const capital = state.countries[defender]?.capital ?? 0;
    const capitalState = capital > 0 ? land.state[capital] : undefined;
    const ceded: StateId[] = [];
    for (const [id, holder] of held) if (holder === attacker && state.states[id]?.owner === defender && id !== capitalState) ceded.push(id);
    if (ceded.length === 0) continue;
    for (const id of ceded) annex(state, land, rules, id, attacker);
    whitePeace(state, land, attacker, defender);
    fixCapital(state, land, rules, defender);
    state.peaceLog.push({ hour: state.hour, loser: defender, results: ceded.map((id) => ({ country: attacker, demand: { kind: 'take', state: id }, costMilli: 0 })) });
    if (state.peaceLog.length > rules.conference.logLength) state.peaceLog.splice(0, state.peaceLog.length - rules.conference.logLength);
    logEvent(state, 'borderPeace', attacker, defender, String(ceded.length));
    held = undefined;
  }
}

/** Provinces a state has, for the interface. */
export function provincesIn(land: LandData, id: StateId): ProvinceId[] {
  return land.provincesOfState[id] ?? [];
}

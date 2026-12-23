import { HOURS_PER_DAY } from './calendar';
import { workshopTotals } from './economy';
import { modifierOf } from './conditions';
import { isPlayer } from './options';
import { MILLI, sortedIds, type CountryId, type GameState, enemyHeld } from './state';
import { conflictById, conflictsOf, countriesAtWar, joinWar, leaderOf, openWar, otherSide, sideOf, syncWars, type Conflict, type WarReason, type WarSide } from './wars';
import { treatyBreakWait, underTreaty, type GuaranteeOffer, TreatyOffer, type TreatyRules } from './treaties';
import type { LendLeaseStreamRules } from './shipping';
import type { PeaceOffer, RelationsRules } from './relations';

/**
 * Politics and diplomacy: governments, Mandate, laws, advisors, Alarm (world tension),
 * factions, defence pacts, guarantees and justified war goals.
 *
 * All of it lives in `GameState.politics` (one entry per country) and `GameState.diplomacy`.
 * Every number the player sees here comes from a function that also returns its causes
 * (`Breakdown`), so the interface can explain it in a tooltip.
 */

export type Ideology = string;
export const LAW_GROUPS = ['conscription', 'economy', 'trade'] as const;
export type LawGroup = (typeof LAW_GROUPS)[number];

export interface LawNeeds {
  /** Only while at war. */
  atWar?: boolean;
  /** War support at least this, unless at war (thousandths). */
  warSupportMilli?: number;
  /** A democracy at peace also needs this much Alarm (thousandths). */
  democracyAlarmMilli?: number;
}

export interface LawRule {
  id: string;
  stabilityMilli: number;
  needs?: LawNeeds;
  /** Conscription: share of the population that can be called up (thousandths). */
  recruitableMilli?: number;
  /** Economy: share of Workshops kept busy with civilian needs (thousandths). */
  civilianNeedsMilli?: number;
  /** Economy: change to the work it takes to convert a Workshop into an Arsenal or back (thousandths). */
  conversionCostMilli?: number;
  /** Trade: change to construction speed (thousandths). */
  constructionMilli?: number;
  /** Trade: share of raw materials offered for export, for the trade system (thousandths). */
  exportMilli?: number;
  /** Conscription: change to Arsenal output while the law is in force (thousandths, -100 is 10% less). Calling up men takes them from the factories. */
  outputMilli?: number;
}

export interface AdvisorRule {
  id: string;
  costMilli: number;
  mandateDailyMilli?: number;
  stabilityMilli?: number;
  warSupportMilli?: number;
  constructionMilli?: number;
  /** Change to the time a war goal takes (thousandths; -250 is 25% faster). */
  justifyDaysMilli?: number;
  /** Raises the popularity of this ideology each month. */
  promote?: Ideology;
}

export interface Ambition {
  country: CountryId;
  target: CountryId;
  /** "YYYY-MM-DD": the computer will not act on it earlier. */
  notBefore: string;
  /** "YYYY-MM-DD": the chance has passed after this day, so the ambition is dropped. */
  notAfter?: string;
  /** Only once the target is already at war with someone. */
  onlyIfTargetAtWar?: boolean;
  /** Strength wanted over the target's side, in thousandths. Defaults to the AI rule. */
  minRatioMilli?: number;
  /** Only while the country is at war with this one: the target is the way into it (Belgium into France). */
  onlyIfAtWarWith?: CountryId;
  /** May be prepared and acted on while the country is already at war (otherwise one war at a time). */
  whileAtWar?: boolean;
  /** Not while it is still at war with any of these and that one still holds its own capital: beat one great enemy before starting on the next. */
  notWhileFighting?: CountryId[];
}

export interface DiplomacyAiRules {
  affinityMilli: Record<Ideology, Record<Ideology, number>>;
  acceptFactionAffinityMilli: number;
  threatenedAcceptAffinityMilli: number;
  mandateReserveMilli: number;
  lawAlarmMilli: Record<string, number>;
  guaranteeMinAlarmMilli: number;
  guaranteeMinWorkshops: number;
  factionMinWorkshops: number;
  factionMinAlarmMilli: number;
  /** Alarm a country of each ideology waits for before joining a faction. */
  joinMinAlarmMilli: Record<Ideology, number>;
  /** "YYYY-MM-DD" before which a country will not found a faction. */
  factionNotBefore: Record<CountryId, string>;
  /** "YYYY-MM-DD" before which a country gives no guarantees and joins no faction (isolation). */
  commitmentsNotBefore: Record<CountryId, string>;
  strengthRatioMilli: number;
  factionNames: Record<string, string>;
  leanings: Record<CountryId, CountryId[]>;
  /** Dates before which a country does not act on its leanings (asks to join no faction). */
  leaningsFrom?: Record<CountryId, string>;
  ambitions: Ambition[];
  /** Affinity (thousandths) the computer adds per point of opinion it has earned of another country (relations.ts `earnedOpinion`), in thousandths. Absent = none. */
  opinionWeightMilli?: number;
  /** Free play: the computer's war choices when the game rule "Computer play" is Free (src/sim/freeplay.ts). Absent: Free play is the same as Historical. */
  free?: import('./freeplay').FreeRules;
  /** How the computer answers a call to arms. Absent = it always refuses. */
  callToArms?: {
    /** Score needed to say yes, in thousandths: affinity with the caller's government plus the bonuses. */
    acceptMilli: number;
    /** Added when the caller leads the faction the country is in, or is a member of it. */
    factionLeaderBonusMilli: number;
    factionMemberBonusMilli: number;
    /** Added when the country leans to the caller (`leanings`). */
    leaningBonusMilli: number;
    /** Added when the country guarantees the caller. Absent: nothing. */
    guarantorBonusMilli?: number;
    /** Strength of the side it would join against the other, in thousandths, below which it stays out. */
    minSideRatioMilli: number;
    /** An attacking side already this many times stronger (army count, thousandths) gets no help. */
    unneededRatioMilli?: number;
    /** "YYYY-MM-DD" before which a country turns down every call (Italy waited until June 1940); a key "DEU>CHN" only calls against that enemy. */
    notBefore: Record<string, string>;
  };
}

/**
 * How a value from 0 to 1000 (stability or war support) changes other numbers. At `pivotMilli` nothing
 * changes; below it each effect slides towards its `atZero` value, above it towards its `atFull` value.
 */
export interface MoraleScale {
  pivotMilli: number;
  atZero: Partial<Record<MoraleEffect, number>>;
  atFull: Partial<Record<MoraleEffect, number>>;
}

/**
 * outputMilli: Arsenal and shipyard output. orgRecoveryMilli: how fast formations get organisation back.
 * commandMilli: command power gained each day. All changes in thousandths.
 */
export type MoraleEffect = 'outputMilli' | 'orgRecoveryMilli' | 'commandMilli';

/** The change a value on a morale scale makes to one effect, in thousandths. Straight line either side of the pivot. */
export function moraleEffect(scale: MoraleScale | undefined, valueMilli: number, effect: MoraleEffect): number {
  if (!scale) return 0;
  const pivot = scale.pivotMilli;
  if (valueMilli < pivot) {
    const low = scale.atZero[effect] ?? 0;
    return pivot > 0 ? Math.trunc((low * (pivot - valueMilli)) / pivot) : 0;
  }
  const high = scale.atFull[effect] ?? 0;
  return pivot < MILLI ? Math.trunc((high * (valueMilli - pivot)) / (MILLI - pivot)) : 0;
}

/** What a country's stability does to one effect today, in thousandths (0 without the rule). */
export function stabilityEffect(state: GameState, rules: PoliticsRules | undefined, country: CountryId, effect: MoraleEffect): number {
  const scale = rules?.effects?.stability;
  if (!scale || !state.politics[country]) return 0;
  return moraleEffect(scale, stabilityOf(state, rules, country).totalMilli, effect);
}

/** What a country's war support does to one effect today, in thousandths (0 without the rule). */
export function warSupportEffect(state: GameState, rules: PoliticsRules | undefined, country: CountryId, effect: MoraleEffect): number {
  const scale = rules?.effects?.warSupport;
  if (!scale || !state.politics[country]) return 0;
  return moraleEffect(scale, warSupportOf(state, rules, country).totalMilli, effect);
}

/** Balance numbers, loaded from data/rules/politics.json, with the AI's from data/rules/diplomacy-ai.json. */
/**
 * A person who can lead a country: who comes to power when its government changes to `ideology`
 * (an election or a takeover), and who an Agenda goal or an event can install by name.
 */
export interface LeaderEntry {
  /** Head of government. */
  name: string;
  ideology: Ideology;
  party?: string;
  /** A new head of state who comes with this leader (a republic's president, a restored monarch). */
  state?: string;
}

export interface PoliticsRules {
  ideologies: Ideology[];
  /** Who leads each country when the government changes to an ideology, first match first. Absent = the seat is empty until an event fills it. */
  leaders?: Record<CountryId, LeaderEntry[]>;
  /**
   * Pacts made against particular countries, by pair "A|B" (A before B): such a pact binds its
   * members only when one of the named countries attacks. The Polish-Romanian alliance of 1921 was
   * aimed at the Soviet Union, and Romania stayed out when Germany invaded Poland. Absent = every
   * pact binds against anyone.
   */
  pactsAimedAt?: Record<string, CountryId[]>;
  mandate: { baseDailyMilli: number; capMilli: number; stabilityPivotMilli: number; lowStabilityLossMilli: number; highStabilityGainMilli: number };
  stability: { atWarMilli: number; defendingMilli: number; subjectDefaultMilli: number };
  warSupport: { fromAlarmMilli: number; atWarMilli: number; defendingMilli: number; /** Added for a country that started all its wars (usually below zero). */ attackingMilli?: number; /** Added for both sides of a civil war. */ civilWarMilli?: number; /** War weariness: war support lost for each whole share of the country's worth in enemy hands (`PoliticsState.lostShareMilli`). Absent = none. */ lostGroundMilli?: number };
  /** What stability and war support do to the rest of the game. Absent = nothing beyond Mandate, laws and surrender. */
  effects?: { stability?: MoraleScale; warSupport?: MoraleScale };
  lawChangeCostMilli: number;
  laws: Record<LawGroup, LawRule[]>;
  maxAdvisors: number;
  advisors: AdvisorRule[];
  popularity: { promoteMonthlyMilli: number; rulingMonthlyMilli: number; electionWinMilli: number; takeoverMinPopularityMilli: number; takeoverMaxStabilityMilli: number };
  alarm: { justifyBaseMilli: number; justifyPerTenWorkshopsMilli: number; justifyMaxMilli: number; declareMultiplier: number; declareWithoutGoalMilli: number; warMonthlyMilli: number; decayEveryDays: number; decayMilli: number };
  justify: { costMilli: number; baseDays: number; daysPerTenWorkshops: number; maxDays: number; maxAtOnce: number; warGoalDays: number; minAlarmMilli: Record<Ideology, number> };
  guarantee: { costMilli: number; max: number };
  /** Calls to arms: how long one stands and what turning down a faction friend costs. Absent = faction offer days, no cost. */
  callToArms?: { offerDays: number; declineCostMilli: number; quietLeaveDays?: number };
  /** `rejoinWaitDays`: days after leaving a faction before a country may join one again. Absent = no wait. */
  faction: { createCostMilli: number; maxMembers: number; offerDays: number; maxOffers: number; maxNameLength: number; minAlarmToCreateMilli: Record<Ideology, number>; rejoinWaitDays?: number };
  /** Days between general elections in a democracy. */
  electionEveryDays?: number;
  /** Sending arms to a country at war. Without this block nobody can. */
  lendLease?: {
    /** Share of each kind in store that one shipment from the map sends, in thousandths. */
    shipmentShareMilli: number;
    /** The computer at peace arms a country of its own ideology that was attacked. */
    /**
     * `rawShareMilli`: share of each raw material in `rawKinds` it has in store that it also sends, for
     * materials of which it holds more than `rawOverMilli` thousandths of what the friend holds and
     * none is already on its way there (absent: none).
     */
    ai?: { minAlarmMilli: number; keep: number; shareMilli: number; maxKinds: number; rawShareMilli?: number; rawOverMilli?: number; rawKinds?: string[]; atWar?: { shareMilli: number; keep: number } };
    /** Shipments leave the sender's store over days and travel by convoy (src/sim/shipping.ts). Absent = they arrive at once. */
    stream?: LendLeaseStreamRules;
  };
  ai?: DiplomacyAiRules;
  /** Non-aggression treaties (src/sim/treaties.ts). Without this block nobody can sign one. */
  treaty?: TreatyRules;
  /** Opinion, improving relations, demands, peace offers, autonomy, expeditions, risings (src/sim/relations.ts). Without it none of these. */
  relations?: RelationsRules;
}

export interface Justification {
  target: CountryId;
  daysLeft: number;
  totalDays: number;
}

export interface WarGoal {
  target: CountryId;
  /** Last day (days since 1 January 1936) on which it can be used. */
  untilDay: number;
}

/** One country's government and home politics. */
export interface PoliticsState {
  ideology: Ideology;
  headOfState: string;
  headOfGovernment: string;
  party: string;
  /** Support for each ideology, in thousandths; adds up to 1000. */
  popularity: Record<Ideology, number>;
  /** Stability and war support before laws, advisors and war (thousandths). */
  stabilityBaseMilli: number;
  warSupportBaseMilli: number;
  laws: Record<LawGroup, string>;
  advisors: string[];
  /** The country this one answers to (colony, protectorate, satellite), or ''. */
  overlord: CountryId;
  /** Day of the next general election, or -1. Only democracies hold them. */
  nextElectionDay: number;
  populationThousands: number;
  justifying: Justification[];
  warGoals: WarGoal[];
  /**
   * Share of its worth held by enemies at the last daily count, thousandths (written by `dailyPeace`
   * while at war, absent otherwise). War support falls with it (`warSupport.lostGroundMilli`).
   */
  lostShareMilli?: number;
}

export interface Faction {
  id: string;
  name: string;
  leader: CountryId;
  /** Members in ID order, the leader included. */
  members: CountryId[];
}

/**
 * An invitation into a faction (from its leader), a request to join (to its leader), or a call to
 * arms (join war `war` on `side`; `faction` is empty).
 */
export interface Offer {
  id: number;
  kind: 'invite' | 'request' | 'callToArms';
  from: CountryId;
  to: CountryId;
  faction: string;
  untilDay: number;
  war?: number;
  side?: WarSide;
  /** A call made again after the first: turning it down costs nothing. */
  renewed?: boolean;
}

export type PoliticalEventKind =
  | 'war' | 'joinedWar' | 'justify' | 'warGoal' | 'guarantee' | 'guaranteeEnded' | 'factionCreated' | 'factionJoined'
  | 'factionLeft' | 'election' | 'takeover' | 'law' | 'advisor' | 'civilWar' | 'civilWarEnded' | 'volunteers' | 'access' | 'exile'
  | 'treaty' | 'treatyBroken' | 'demand' | 'demandMet' | 'demandRefused'
  | 'uprising' | 'uprisingCrushed' | 'collaboration' | 'collaborationEnded' | 'borderPeace'
  | 'leader' | 'peaceOffered' | 'peaceRefused' | 'whitePeace' | 'factionKicked' | 'factionLeader' | 'subjectFreed' | 'subjectIntegrated' | 'expedition' | 'risingBacked'
  | 'annexed' | 'landCeded' | 'declined' | 'noAnswer';

/** Something that happened, for the news list. Kept short: the newest `MAX_EVENTS` only. */
export interface PoliticalEvent {
  day: number;
  kind: PoliticalEventKind;
  a: CountryId;
  b: CountryId;
  /** Extra detail: an ideology, a law, a faction name. */
  detail: string;
}

export interface DiplomacyState {
  /** Alarm: how close the world feels to a general war, in thousandths. */
  alarmMilli: number;
  factions: Record<string, Faction>;
  nextFactionId: number;
  /** Guarantees as "GUARANTOR>GUARANTEED", sorted. */
  guarantees: string[];
  /** Defence pacts as pairs "A|B" (A before B), sorted. */
  pacts: string[];
  /** Open offers, oldest first. Capped by the faction rules. */
  offers: Offer[];
  nextOfferId: number;
  /** Who started each war, by war key. Entries leave with the war. */
  warStarters: Record<string, CountryId>;
  /** The day each war began, by war key. Entries leave with the war. Absent in games begun before it was kept. */
  warSince?: Record<string, number>;
  /** The day each country last left a faction, for the rejoin wait. Entries leave when the wait is over. Absent when none. */
  leftFaction?: Record<CountryId, number>;
  /** Truces after a peace, by pair key: no war between the two before this day. Entries leave when they run out. */
  truces?: Record<string, number>;
  /** Leave to march given by one country to another, as "GUEST>HOST", sorted. Absent when none. */
  accessGrants?: string[];
  /** Who may march over whose ground ("GUEST>HOST"): leave given, and allies. Worked out afresh each week and when leave changes. */
  access?: Record<string, 1>;
  /** Governments in exile: the fallen country and the host its soldiers fight under. */
  exiles?: Record<CountryId, CountryId>;
  /** Collaboration governments: the occupied country and the occupier that set one up in it (src/sim/resistance.ts). Absent when none. */
  collaboration?: Record<CountryId, CountryId>;
  /** Non-aggression treaties by pair key "A|B": the day each runs out (src/sim/treaties.ts). Absent when none. */
  treaties?: Record<string, number>;
  /** The day each treaty in `treaties` was signed, for the first year in which it cannot be broken. Absent when none. */
  treatySigned?: Record<string, number>;
  /** Embargoes as "BY>TARGET", sorted: BY sells TARGET nothing and licenses it nothing (src/sim/traderelations.ts). Absent when none. */
  embargoes?: string[];
  /** Treaties offered and not yet answered. Absent when none; capped by the treaty rules. */
  treatyOffers?: TreatyOffer[];
  /** Guarantees a person has been asked for and not yet answered (src/sim/treaties.ts). */
  guaranteeOffers?: GuaranteeOffer[];
  /** Remembered opinion, by "FROM>TO" (what FROM thinks of TO), in thousandths of a point; fades daily (src/sim/relations.ts). Absent when none. */
  opinion?: Record<string, number>;
  /** Standing orders to improve relations, as "FROM>TO", sorted. Absent when none. */
  improving?: string[];
  /** Risings backed abroad, as "BACKER>TARGET", sorted. Absent when none. */
  risings?: string[];
  /** White peace offered and not yet answered (src/sim/relations.ts). Absent when none. */
  peaceOffers?: PeaceOffer[];
  /** Autonomy of subjects, 0 to 1000, where it has moved from the start (src/sim/relations.ts). Absent when none. */
  autonomy?: Record<CountryId, number>;
  events: PoliticalEvent[];
}

export const MAX_EVENTS = 100;
export const DAYS_PER_MONTH = 30;

export function emptyDiplomacy(alarmMilli = 0): DiplomacyState {
  return { alarmMilli, factions: {}, nextFactionId: 0, guarantees: [], pacts: [], offers: [], nextOfferId: 0, warStarters: {}, events: [] };
}

/** What a new game starts with. Built by tools/build-scenario.mjs from data/history. */
export interface StartingPolitics {
  country: CountryId;
  ideology: Ideology;
  headOfState?: string;
  headOfGovernment?: string;
  party?: string;
  popularity: Record<Ideology, number>;
  stabilityMilli: number;
  warSupportMilli: number;
  laws: Record<LawGroup, string>;
  overlord?: CountryId;
  nextElectionDay?: number;
  populationThousands?: number;
}

export interface PoliticsSetup {
  alarmMilli: number;
  countries: ReadonlyArray<StartingPolitics>;
  factions?: ReadonlyArray<{ name: string; leader: CountryId; members: CountryId[] }>;
  pacts?: ReadonlyArray<[CountryId, CountryId]>;
  guarantees?: ReadonlyArray<[CountryId, CountryId]>;
  /** Wars already under way: the side that started it first. */
  wars?: ReadonlyArray<[CountryId, CountryId]>;
}

const pairKey = (a: CountryId, b: CountryId) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const guaranteeKey = (by: CountryId, of: CountryId) => `${by}>${of}`;

/** Puts the starting politics into a new game. Countries with no record get a quiet default. */
export function setupPolitics(state: GameState, setup: PoliticsSetup): void {
  state.diplomacy = emptyDiplomacy(setup.alarmMilli);
  const given = new Map(setup.countries.map((c) => [c.country, c]));
  for (const id of sortedIds(state.countries)) {
    const c = given.get(id);
    if (c?.overlord && state.countries[c.overlord]) state.countries[id]!.overlord = c.overlord;
    state.politics[id] = {
      ideology: c?.ideology ?? 'authoritarian',
      headOfState: c?.headOfState ?? '',
      headOfGovernment: c?.headOfGovernment ?? '',
      party: c?.party ?? '',
      popularity: { ...(c?.popularity ?? { authoritarian: MILLI }) },
      stabilityBaseMilli: c?.stabilityMilli ?? 500,
      warSupportBaseMilli: c?.warSupportMilli ?? 100,
      laws: { ...(c?.laws ?? { conscription: 'volunteer', economy: 'civilian', trade: 'open_trade' }) },
      advisors: [],
      overlord: c?.overlord && state.countries[c.overlord] ? c.overlord : '',
      nextElectionDay: c?.nextElectionDay ?? -1,
      populationThousands: c?.populationThousands ?? 0,
      justifying: [],
      warGoals: [],
    };
  }
  for (const f of setup.factions ?? []) {
    const members = f.members.filter((m) => state.countries[m] && !factionOf(state, m)).sort();
    if (!members.includes(f.leader)) continue;
    const id = `F${++state.diplomacy.nextFactionId}`;
    state.diplomacy.factions[id] = { id, name: f.name, leader: f.leader, members };
  }
  const pacts = new Set<string>();
  for (const [a, b] of setup.pacts ?? []) if (a !== b && state.countries[a] && state.countries[b]) pacts.add(pairKey(a, b));
  state.diplomacy.pacts = [...pacts].sort();
  const guarantees = new Set<string>();
  for (const [a, b] of setup.guarantees ?? []) if (a !== b && state.countries[a] && state.countries[b]) guarantees.add(guaranteeKey(a, b));
  state.diplomacy.guarantees = [...guarantees].sort();
  for (const [a, b] of setup.wars ?? []) {
    if (a === b || !state.countries[a] || !state.countries[b] || isAtWar(state, a, b)) continue;
    openWar(state, a, b);
  }
}

// ---------------------------------------------------------------- relations

export function isAtWar(state: GameState, a: CountryId, b: CountryId): boolean {
  return a !== b && state.wars.includes(pairKey(a, b));
}

export function atWarAtAll(state: GameState, country: CountryId): boolean {
  for (const w of state.wars) if (w.startsWith(`${country}|`) || w.endsWith(`|${country}`)) return true;
  return false;
}

export function enemiesOf(state: GameState, country: CountryId): CountryId[] {
  const out: CountryId[] = [];
  for (const w of state.wars) {
    const [a, b] = w.split('|') as [string, string];
    if (a === country) out.push(b);
    else if (b === country) out.push(a);
  }
  return out.sort();
}

/** True when the country is at war and someone else started at least one of its wars. */
export function isDefending(state: GameState, country: CountryId): boolean {
  for (const w of state.wars) {
    if (!(w.startsWith(`${country}|`) || w.endsWith(`|${country}`))) continue;
    const starter = state.diplomacy.warStarters[w];
    if (starter !== undefined && starter !== country) return true;
  }
  return false;
}

export function factionOf(state: GameState, country: CountryId): Faction | undefined {
  for (const id of sortedIds(state.diplomacy.factions)) {
    const f = state.diplomacy.factions[id]!;
    if (f.members.includes(country)) return f;
  }
  return undefined;
}

export function sameFaction(state: GameState, a: CountryId, b: CountryId): boolean {
  const f = factionOf(state, a);
  return !!f && f.members.includes(b);
}

export function hasPact(state: GameState, a: CountryId, b: CountryId): boolean {
  return state.diplomacy.pacts.includes(pairKey(a, b));
}

export function pactPartners(state: GameState, country: CountryId): CountryId[] {
  const out: CountryId[] = [];
  for (const p of state.diplomacy.pacts) {
    const [a, b] = p.split('|') as [string, string];
    if (a === country) out.push(b);
    else if (b === country) out.push(a);
  }
  return out;
}

export function guarantees(state: GameState, by: CountryId, of: CountryId): boolean {
  return state.diplomacy.guarantees.includes(guaranteeKey(by, of));
}

export function guarantorsOf(state: GameState, country: CountryId): CountryId[] {
  const out: CountryId[] = [];
  for (const g of state.diplomacy.guarantees) {
    const [by, of] = g.split('>') as [string, string];
    if (of === country) out.push(by);
  }
  return out;
}

export function guaranteedBy(state: GameState, country: CountryId): CountryId[] {
  const out: CountryId[] = [];
  for (const g of state.diplomacy.guarantees) {
    const [by, of] = g.split('>') as [string, string];
    if (by === country) out.push(of);
  }
  return out;
}

export function overlordOf(state: GameState, country: CountryId): CountryId {
  // One record of who answers to whom: the country itself. Peace conferences change it there.
  return state.countries[country]?.overlord ?? '';
}

export function subjectsOf(state: GameState, country: CountryId): CountryId[] {
  return sortedIds(state.countries).filter((id) => state.countries[id]!.overlord === country);
}

/** Countries that are friends in war: same faction, a pact, a guarantee either way, or overlord and subject. */
export function areAllied(state: GameState, a: CountryId, b: CountryId): boolean {
  return (
    sameFaction(state, a, b) ||
    hasPact(state, a, b) ||
    guarantees(state, a, b) ||
    guarantees(state, b, a) ||
    overlordOf(state, a) === b ||
    overlordOf(state, b) === a
  );
}

/** Has `by` a usable war goal on `target` today? */
export function hasWarGoal(state: GameState, by: CountryId, target: CountryId): boolean {
  return state.politics[by]?.warGoals.some((g) => g.target === target) ?? false;
}

export function isJustifying(state: GameState, by: CountryId, target: CountryId): boolean {
  return state.politics[by]?.justifying.some((j) => j.target === target) ?? false;
}

function today(state: GameState): number {
  return Math.floor(state.hour / HOURS_PER_DAY);
}

// ---------------------------------------------------------------- numbers with their causes

export interface BreakdownPart {
  /** Language key of the cause, e.g. 'politics.cause.base'. */
  key: string;
  milli: number;
  /** Extra word for the cause (a law or advisor ID). */
  detail?: string;
}

export interface Breakdown {
  totalMilli: number;
  parts: BreakdownPart[];
}

function clampMilli(n: number): number {
  return n < 0 ? 0 : n > MILLI ? MILLI : n;
}

export function lawRule(rules: PoliticsRules, group: LawGroup, id: string): LawRule | undefined {
  return rules.laws[group].find((l) => l.id === id);
}

export function advisorRule(rules: PoliticsRules, id: string): AdvisorRule | undefined {
  return rules.advisors.find((a) => a.id === id);
}

export function stabilityOf(state: GameState, rules: PoliticsRules, country: CountryId): Breakdown {
  const p = state.politics[country];
  if (!p) return { totalMilli: rules.stability.subjectDefaultMilli, parts: [] };
  const parts: BreakdownPart[] = [{ key: 'base', milli: p.stabilityBaseMilli }];
  for (const group of LAW_GROUPS) {
    const law = lawRule(rules, group, p.laws[group]);
    if (law && law.stabilityMilli !== 0) parts.push({ key: 'law', milli: law.stabilityMilli, detail: law.id });
  }
  for (const id of p.advisors) {
    const a = advisorRule(rules, id);
    if (a?.stabilityMilli) parts.push({ key: 'advisor', milli: a.stabilityMilli, detail: id });
  }
  const fromConditions = modifierOf(state, country, 'stabilityMilli');
  if (fromConditions !== 0) parts.push({ key: 'conditions', milli: fromConditions });
  if (atWarAtAll(state, country)) {
    parts.push({ key: 'atWar', milli: rules.stability.atWarMilli });
    if (isDefending(state, country)) parts.push({ key: 'defending', milli: rules.stability.defendingMilli });
  }
  return { totalMilli: clampMilli(parts.reduce((s, x) => s + x.milli, 0)), parts };
}

export function warSupportOf(state: GameState, rules: PoliticsRules, country: CountryId): Breakdown {
  const p = state.politics[country];
  if (!p) return { totalMilli: 0, parts: [] };
  const parts: BreakdownPart[] = [{ key: 'base', milli: p.warSupportBaseMilli }];
  const fromAlarm = Math.floor((state.diplomacy.alarmMilli * rules.warSupport.fromAlarmMilli) / MILLI);
  if (fromAlarm !== 0) parts.push({ key: 'alarm', milli: fromAlarm });
  for (const id of p.advisors) {
    const a = advisorRule(rules, id);
    if (a?.warSupportMilli) parts.push({ key: 'advisor', milli: a.warSupportMilli, detail: id });
  }
  const fromConditions = modifierOf(state, country, 'warSupportMilli');
  if (fromConditions !== 0) parts.push({ key: 'conditions', milli: fromConditions });
  if (atWarAtAll(state, country)) {
    parts.push({ key: 'atWar', milli: rules.warSupport.atWarMilli });
    const civil = (state.civilWars ?? []).some((r) => r.parent === country || r.rebel === country);
    if (civil && rules.warSupport.civilWarMilli) parts.push({ key: 'civilWar', milli: rules.warSupport.civilWarMilli });
    else if (isDefending(state, country)) parts.push({ key: 'defending', milli: rules.warSupport.defendingMilli });
    else if (rules.warSupport.attackingMilli) parts.push({ key: 'attacking', milli: rules.warSupport.attackingMilli });
    // War weariness: ground in enemy hands wears the people's will down (civil-war sides keep theirs).
    const lost = Math.floor(((p.lostShareMilli ?? 0) * (rules.warSupport.lostGroundMilli ?? 0)) / MILLI);
    if (lost > 0 && !civil) parts.push({ key: 'lostGround', milli: -lost });
  }
  return { totalMilli: clampMilli(parts.reduce((s, x) => s + x.milli, 0)), parts };
}

/** Mandate gained each day: the base, advisors, then a change for high or low stability. */
export function mandateGainOf(state: GameState, rules: PoliticsRules, country: CountryId): Breakdown {
  const p = state.politics[country];
  const parts: BreakdownPart[] = [{ key: 'base', milli: rules.mandate.baseDailyMilli }];
  if (!p) return { totalMilli: rules.mandate.baseDailyMilli, parts };
  for (const id of p.advisors) {
    const a = advisorRule(rules, id);
    if (a?.mandateDailyMilli) parts.push({ key: 'advisor', milli: a.mandateDailyMilli, detail: id });
  }
  const before = parts.reduce((s, x) => s + x.milli, 0);
  const stability = stabilityOf(state, rules, country).totalMilli;
  const pivot = rules.mandate.stabilityPivotMilli;
  // Below the pivot, lose up to lowStabilityLoss of the gain at zero stability; above it, gain up to highStabilityGain at full.
  const factor = stability < pivot
    ? -Math.floor((rules.mandate.lowStabilityLossMilli * (pivot - stability)) / pivot)
    : Math.floor((rules.mandate.highStabilityGainMilli * (stability - pivot)) / (MILLI - pivot));
  const change = Math.trunc((before * factor) / MILLI);
  if (change !== 0) parts.push({ key: 'stability', milli: change });
  return { totalMilli: Math.max(0, before + change), parts };
}

/** Share of the population the conscription law lets the country call up (thousandths). */
export function recruitableMilli(state: GameState, rules: PoliticsRules, country: CountryId): number {
  const p = state.politics[country];
  return (p && lawRule(rules, 'conscription', p.laws.conscription)?.recruitableMilli) ?? 0;
}

/** People who may be called up, in thousands. Used by recruiting once it arrives. */
export function recruitableThousands(state: GameState, rules: PoliticsRules, country: CountryId): number {
  const p = state.politics[country];
  return p ? Math.floor((p.populationThousands * recruitableMilli(state, rules, country)) / MILLI) : 0;
}

/** Share of Workshops kept on civilian needs, set by the economy law. */
export function civilianNeedsFor(state: GameState, rules: PoliticsRules, country: CountryId): number | undefined {
  const p = state.politics?.[country];
  if (!p) return undefined;
  return lawRule(rules, 'economy', p.laws.economy)?.civilianNeedsMilli;
}

/** Change to the work of converting a factory from the economy law (thousandths). */
export function conversionCostFor(state: GameState, rules: PoliticsRules, country: CountryId): number {
  const p = state.politics?.[country];
  return (p && lawRule(rules, 'economy', p.laws.economy)?.conversionCostMilli) || 0;
}

/** Change to Arsenal output from the conscription law (thousandths, 0 or less). */
export function conscriptionOutputMilli(state: GameState, rules: PoliticsRules, country: CountryId): number {
  const p = state.politics?.[country];
  return (p && lawRule(rules, 'conscription', p.laws.conscription)?.outputMilli) || 0;
}

/** Change to construction speed from trade law and advisors (thousandths, 0 = none). */
export function constructionBonusFor(state: GameState, rules: PoliticsRules, country: CountryId): Breakdown {
  const p = state.politics?.[country];
  const parts: BreakdownPart[] = [];
  if (p) {
    const law = lawRule(rules, 'trade', p.laws.trade);
    if (law?.constructionMilli) parts.push({ key: 'law', milli: law.constructionMilli, detail: law.id });
    for (const id of p.advisors) {
      const a = advisorRule(rules, id);
      if (a?.constructionMilli) parts.push({ key: 'advisor', milli: a.constructionMilli, detail: id });
    }
  }
  return { totalMilli: parts.reduce((s, x) => s + x.milli, 0), parts };
}

// ---------------------------------------------------------------- Alarm and war goals

/** Alarm raised by justifying a war goal on `target`: more for a bigger target, up to a cap. */
export function justifyAlarmMilli(state: GameState, rules: PoliticsRules, target: CountryId, workshops?: Record<CountryId, number>): number {
  const w = (workshops ?? workshopTotals(state))[target] ?? 0;
  return Math.min(rules.alarm.justifyMaxMilli, rules.alarm.justifyBaseMilli + Math.floor(w / 10) * rules.alarm.justifyPerTenWorkshopsMilli);
}

/** Days a war goal on `target` takes for `country`. */
export function justifyDays(state: GameState, rules: PoliticsRules, country: CountryId, target: CountryId, workshops?: Record<CountryId, number>): number {
  const w = (workshops ?? workshopTotals(state))[target] ?? 0;
  let days = Math.min(rules.justify.maxDays, rules.justify.baseDays + Math.floor(w / 10) * rules.justify.daysPerTenWorkshops);
  let changeMilli = 0;
  for (const id of state.politics[country]?.advisors ?? []) changeMilli += advisorRule(rules, id)?.justifyDaysMilli ?? 0;
  days = Math.floor((days * (MILLI + changeMilli)) / MILLI);
  return Math.max(1, days);
}

function raiseAlarm(state: GameState, amount: number): void {
  state.diplomacy.alarmMilli = clampMilli(state.diplomacy.alarmMilli + amount);
}

export function logEvent(state: GameState, kind: PoliticalEventKind, a: CountryId, b = '', detail = ''): void {
  state.diplomacy.events.push({ day: today(state), kind, a, b, detail });
  if (state.diplomacy.events.length > MAX_EVENTS) state.diplomacy.events.splice(0, state.diplomacy.events.length - MAX_EVENTS);
}

/** Land handed over outside a battle: from whom, to whom, and up to four of the states by ID, then how many in all ("A,B|2"). */
export function logLand(state: GameState, from: CountryId, to: CountryId, states: readonly string[]): void {
  if (states.length > 0) logEvent(state, 'landCeded', from, to, `${[...states].sort().slice(0, 4).join()}|${states.length}`);
}

/** Tells a person that `by` turned down what they proposed ("treaty", "invite", "request" or "callToArms"), with a reason if there is one ("treaty.opinion"). */
export function tellDecline(state: GameState, by: CountryId, proposer: CountryId, what: string, why?: string): void {
  if (isPlayer(state, proposer)) logEvent(state, 'declined', by, proposer, why ? `${what}.${why}` : what);
}

/** Tells a person that what they proposed lapsed without an answer. */
export function tellNoAnswer(state: GameState, by: CountryId, proposer: CountryId, what: string): void {
  if (isPlayer(state, proposer)) logEvent(state, 'noAnswer', by, proposer, what);
}

// ---------------------------------------------------------------- going to war

/** One country brought into a war: on which side and why. */
export interface WarEntry { country: CountryId; side: WarSide; why: WarReason }

/**
 * Who a declaration brings in. `joins` enter at once: subjects, defence pact partners and the
 * target's guarantors (a guarantee answers this attack only). `calls` are asked and may refuse:
 * faction members of a side's leader, and of any faction leader who joins. A member that attacks
 * on its own calls only its faction leader. A limited war brings in nobody.
 */
export function planWarEntries(state: GameState, attacker: CountryId, target: CountryId, limited = false, aimedAt?: Record<string, CountryId[]>): { joins: WarEntry[]; calls: WarEntry[] } {
  const side = new Map<CountryId, WarSide>([[attacker, 'attackers'], [target, 'defenders']]);
  const joins: WarEntry[] = [];
  const calls: WarEntry[] = [];
  const called = new Set<CountryId>();
  const enemyLeader = (s: WarSide) => (s === 'attackers' ? target : attacker);
  // A country stays out if it is bound to the other side's leader or under truce with it.
  const blocked = (c: CountryId, s: WarSide) => {
    const foe = enemyLeader(s);
    return !state.countries[c] || areAllied(state, c, foe) || underTruce(state, c, foe) || (c !== attacker && c !== target && neutral(state, c));
  };
  const join = (c: CountryId, s: WarSide, why: WarReason) => {
    if (side.has(c) || blocked(c, s)) return;
    side.set(c, s);
    joins.push({ country: c, side: s, why });
    for (const sub of subjectsOf(state, c)) join(sub, s, 'subject');
  };
  const call = (c: CountryId, s: WarSide) => {
    if (side.has(c) || called.has(c) || blocked(c, s) || overlordOf(state, c)) return;
    called.add(c);
    calls.push({ country: c, side: s, why: 'called' });
  };
  const callFaction = (leader: CountryId, s: WarSide) => {
    const f = factionOf(state, leader);
    if (!f || f.leader !== leader) return;
    for (const m of f.members) call(m, s);
  };
  for (const sub of subjectsOf(state, attacker)) join(sub, 'attackers', 'subject');
  if (!limited) {
    for (const sub of subjectsOf(state, target)) join(sub, 'defenders', 'subject');
    // A pact or guarantee binds a country that is at peace. One already fighting another war is
    // asked instead and weighs a second enemy, as Britain and France did when the Soviet Union
    // invaded Poland in September 1939.
    const busy = new Set(countriesAtWar(state));
    for (const p of pactPartners(state, target)) {
      const against = aimedAt?.[pairKey(p, target)];
      if (against && !against.includes(attacker)) continue;
      if (busy.has(p)) call(p, 'defenders'); else join(p, 'defenders', 'pact');
    }
    for (const g of guarantorsOf(state, target)) if (busy.has(g)) call(g, 'defenders'); else join(g, 'defenders', 'guarantee');
    // The target's faction is called to defend it; an attacker's faction only by its leader.
    const theirs = factionOf(state, target);
    if (theirs) for (const m of theirs.members) call(m, 'defenders');
    const ours = factionOf(state, attacker);
    if (ours) {
      if (ours.leader === attacker) for (const m of ours.members) call(m, 'attackers');
      else call(ours.leader, 'attackers');
    }
    // A faction leader who joins brings its faction's call with it.
    for (const e of [...joins]) callFaction(e.country, e.side);
  }
  return { joins, calls: calls.filter((c) => !side.has(c.country)) };
}

/** Who fights on each side at once if `attacker` declares war on `target`, and who will be asked to join. */
export function warSides(state: GameState, attacker: CountryId, target: CountryId, rules?: PoliticsRules): { attackers: CountryId[]; defenders: CountryId[]; called: { attackers: CountryId[]; defenders: CountryId[] } } {
  const plan = planWarEntries(state, attacker, target, false, rules?.pactsAimedAt);
  const pick = (list: WarEntry[], s: WarSide) => list.filter((e) => e.side === s).map((e) => e.country);
  return {
    attackers: [attacker, ...pick(plan.joins, 'attackers')].sort(),
    defenders: [target, ...pick(plan.joins, 'defenders')].sort(),
    called: { attackers: pick(plan.calls, 'attackers').sort(), defenders: pick(plan.calls, 'defenders').sort() },
  };
}

/** Can `country` declare war on `target` now? Gives the reason when not. */
export function canDeclareWar(state: GameState, rules: PoliticsRules, country: CountryId, target: CountryId): { ok: true } | { ok: false; reason: string } {
  if (!state.countries[target] || target === country) return { ok: false, reason: 'No such country to declare war on' };
  if (isAtWar(state, country, target)) return { ok: false, reason: 'Already at war' };
  if (overlordOf(state, country)) return { ok: false, reason: 'A country that answers to an overlord cannot declare war' };
  if (overlordOf(state, target)) return { ok: false, reason: 'That country answers to an overlord: declare war on the overlord instead' };
  if (areAllied(state, country, target)) return { ok: false, reason: 'You are allied with that country' };
  if (underTruce(state, country, target)) return { ok: false, reason: 'A truce holds with that country' };
  if (underTreaty(state, country, target)) {
    const wait = treatyBreakWait(state, rules.treaty, country, target);
    return { ok: false, reason: wait > 0 ? `A non-aggression treaty holds with that country, and cannot be broken for ${wait} more days` : 'A non-aggression treaty holds with that country: break it first' };
  }
  if (hasWarGoal(state, country, target)) return { ok: true };
  // A war goal is not needed against a country preparing war on you,
  if (hasWarGoal(state, target, country) || isJustifying(state, target, country)) return { ok: true };
  // or against a country already fighting your friends.
  for (const enemy of enemiesOf(state, target)) if (areAllied(state, country, enemy)) return { ok: true };
  return { ok: false, reason: 'You need a war goal on that country first (Justify)' };
}

/** True while a truce from an earlier peace still holds between the two. */
/** A country whose Conditions make it neutral (an armistice government): it is drawn into no new war. */
export function neutral(state: GameState, country: CountryId): boolean {
  let sum = 0;
  for (const c of state.agendas[country]?.conditions ?? []) sum += c.modifiers.neutralityMilli ?? 0;
  return sum > 0;
}

export function underTruce(state: GameState, a: CountryId, b: CountryId): boolean {
  const until = state.diplomacy?.truces?.[a < b ? `${a}|${b}` : `${b}|${a}`];
  return until !== undefined && Math.floor(state.hour / HOURS_PER_DAY) < until;
}

/** True when a truce binds `country` to an independent member of the side it would fight in this war: a peace is not undone by joining a friend's war. */
export function truceInWar(state: GameState, country: CountryId, conflict: Conflict, side: WarSide): boolean {
  return conflict[otherSide(side)].some((foe) => !overlordOf(state, foe) && underTruce(state, country, foe));
}

/**
 * Starts a war the way a declaration does and returns its ID: the two leaders, everyone bound to
 * join at once, and a call to arms for those who may refuse. `limited` keeps it between the two.
 * Events and Agenda goals use this too. Without politics rules nobody is called.
 */
export function startWar(state: GameState, rules: PoliticsRules | undefined, attacker: CountryId, target: CountryId, opts: { limited?: boolean; why?: WarReason } = {}): number {
  const limited = !!opts.limited || !state.diplomacy;
  const plan = planWarEntries(state, attacker, target, limited, rules?.pactsAimedAt);
  const id = openWar(state, attacker, target, opts.why ?? 'leader', limited);
  for (const e of plan.joins) joinWar(state, id, e.country, e.side, e.why, false);
  syncWars(state);
  if (state.diplomacy) {
    logEvent(state, 'war', attacker, target);
    for (const e of plan.joins) if (!overlordOf(state, e.country)) logEvent(state, 'joinedWar', e.country, e.side === 'attackers' ? attacker : target, e.side === 'attackers' ? target : attacker);
    if (rules) for (const e of plan.calls) callToArms(state, rules, id, e.side === 'attackers' ? attacker : target, e.country, e.side);
    // Guarantees between enemies end.
    state.diplomacy.guarantees = state.diplomacy.guarantees.filter((g) => {
      const [by, of] = g.split('>') as [string, string];
      return !isAtWar(state, by, of);
    });
  }
  return id;
}

/** Asks `to` to join war `war` on `side`. The answer comes with `diplomacy.answer`. */
export function callToArms(state: GameState, rules: PoliticsRules, war: number, from: CountryId, to: CountryId, side: WarSide, renewed = false): void {
  const d = state.diplomacy;
  if (d.offers.some((o) => o.kind === 'callToArms' && o.war === war && o.to === to)) return;
  if (d.offers.length >= rules.faction.maxOffers) return;
  const conflict = conflictById(state, war);
  if (conflict && truceInWar(state, to, conflict, side)) return;
  const offer: Offer = { id: ++d.nextOfferId, kind: 'callToArms', from, to, faction: '', untilDay: today(state) + (rules.callToArms?.offerDays ?? rules.faction.offerDays), war, side };
  if (renewed) offer.renewed = true;
  d.offers.push(offer);
}

/**
 * Who a side's leader can call again to war `war`: members of its faction (or, for a member that
 * leads a side, its faction's leader) not yet in the war, not already asked, not answering to an
 * overlord, and not bound to or at truce with the other side's leader.
 */
export function alliesToCall(state: GameState, war: number, country: CountryId): CountryId[] {
  const conflict = conflictById(state, war);
  const side = conflict ? sideOf(conflict, country) : undefined;
  if (!conflict || !side || leaderOf(conflict, side) !== country) return [];
  const f = factionOf(state, country);
  if (!f) return [];
  const foe = leaderOf(conflict, otherSide(side));
  const asked = new Set(state.diplomacy.offers.filter((o) => o.kind === 'callToArms' && o.war === war).map((o) => o.to));
  const pool = f.leader === country ? f.members : [f.leader];
  return pool.filter((m) => m !== country && state.countries[m] && !sideOf(conflict, m) && !asked.has(m) && !overlordOf(state, m) && !areAllied(state, m, foe) && !truceInWar(state, m, conflict, side) && !neutral(state, m)).sort();
}

/** Joins a war on the side it was called to, with its subjects. Faction leaders who join call their own members. */
function answerCall(state: GameState, rules: PoliticsRules, offer: Offer): void {
  const conflict = conflictById(state, offer.war!);
  if (!conflict || sideOf(conflict, offer.to) || truceInWar(state, offer.to, conflict, offer.side!)) return;
  const side = offer.side!;
  joinWar(state, conflict.id, offer.to, side, 'called', false);
  for (const sub of subjectsOf(state, offer.to)) if (!sideOf(conflict, sub)) joinWar(state, conflict.id, sub, side, 'subject', false);
  syncWars(state);
  logEvent(state, 'joinedWar', offer.to, leaderOf(conflict, side), leaderOf(conflict, otherSide(side)));
  const f = factionOf(state, offer.to);
  // A faction leader joining a war for its own faction brings no one else: the side's leader
  // already called that faction. Only a leader of another faction calls its own members in.
  const sideFaction = factionOf(state, leaderOf(conflict, side));
  if (f && f.leader === offer.to && f !== sideFaction) for (const m of f.members) if (!sideOf(conflict, m)) callToArms(state, rules, conflict.id, offer.to, m, side);
}

/** Opens the war and calls in everyone bound to either side. */
export function declareWar(state: GameState, rules: PoliticsRules, country: CountryId, target: CountryId): void {
  const usedGoal = hasWarGoal(state, country, target);
  startWar(state, rules, country, target);
  const alarm = justifyAlarmMilli(state, rules, target) * rules.alarm.declareMultiplier + (usedGoal ? 0 : rules.alarm.declareWithoutGoalMilli);
  raiseAlarm(state, alarm);
  const p = state.politics[country];
  if (p) p.warGoals = p.warGoals.filter((g) => g.target !== target);
}

// ---------------------------------------------------------------- commands

export type PoliticsCommand =
  | { type: 'politics.setLaw'; country: CountryId; group: LawGroup; law: string }
  | { type: 'politics.hireAdvisor'; country: CountryId; advisor: string }
  | { type: 'politics.dismissAdvisor'; country: CountryId; advisor: string }
  /** Start preparing a war goal against a country. It takes days, costs Mandate and raises Alarm. */
  | { type: 'diplomacy.justify'; country: CountryId; target: CountryId }
  | { type: 'diplomacy.cancelJustify'; country: CountryId; target: CountryId }
  /** Promise to fight for a country if it is attacked. */
  | { type: 'diplomacy.guarantee'; country: CountryId; target: CountryId }
  | { type: 'diplomacy.endGuarantee'; country: CountryId; target: CountryId }
  | { type: 'diplomacy.createFaction'; country: CountryId; name: string }
  /** The leader of a faction invites a country into it. */
  | { type: 'diplomacy.invite'; country: CountryId; target: CountryId }
  /** Ask the leader of a faction to be let in. */
  | { type: 'diplomacy.askToJoin'; country: CountryId; faction: string }
  | { type: 'diplomacy.answer'; country: CountryId; offer: number; accept: boolean; /** Why the computer declined, for the news (`JoinDoubt`). */ why?: string }
  | { type: 'diplomacy.leaveFaction'; country: CountryId }
  /** A side's leader calls its faction again to a war it leads: those not yet in and not already asked. */
  | { type: 'diplomacy.callAllies'; country: CountryId; war: number };

export function isPoliticsCommand(command: { type: string }): command is PoliticsCommand {
  return command.type.startsWith('politics.') || (command.type.startsWith('diplomacy.') && command.type !== 'diplomacy.declareWar' && command.type !== 'diplomacy.makePeace' && command.type !== 'diplomacy.lendLease' && command.type !== 'diplomacy.stopLendLease');
}

type Result = { ok: true } | { ok: false; reason: string };
const ok: Result = { ok: true };
const no = (reason: string): Result => ({ ok: false, reason });

/** Whether the law's conditions are met (cost aside). */
export function lawAllowed(state: GameState, rules: PoliticsRules, country: CountryId, law: LawRule): Result {
  const needs = law.needs;
  if (!needs) return ok;
  const war = atWarAtAll(state, country);
  if (needs.atWar && !war) return no('Only in wartime');
  if (needs.warSupportMilli !== undefined && warSupportOf(state, rules, country).totalMilli < needs.warSupportMilli && !(war && !needs.atWar)) {
    return no(`Needs war support of ${needs.warSupportMilli / 10}%`);
  }
  if (!war && needs.democracyAlarmMilli !== undefined && state.politics[country]?.ideology === 'democratic' && state.diplomacy.alarmMilli < needs.democracyAlarmMilli) {
    return no(`A democracy at peace needs Alarm of ${needs.democracyAlarmMilli / 10}%`);
  }
  return ok;
}

/** Days a country must still wait before joining a faction after leaving one (0 when free). */
export function factionWaitDays(state: GameState, rules: PoliticsRules, country: CountryId): number {
  const left = state.diplomacy.leftFaction?.[country];
  if (left === undefined || !rules.faction.rejoinWaitDays) return 0;
  return Math.max(0, left + rules.faction.rejoinWaitDays - today(state));
}

/** Holds some ground of its own, still has an army, or governs from exile. */
function standing(state: GameState, country: CountryId): boolean {
  if (state.diplomacy.exiles?.[country]) return true;
  for (const id in state.states) if (state.states[id]!.owner === country && !enemyHeld(state, id)) return true;
  for (const id in state.units) if (state.units[id]!.owner === country) return true;
  return false;
}

/** A government that has lost all its ground and fights on from abroad. */
export function governsFromExile(state: GameState, country: CountryId): boolean {
  if (!state.diplomacy.exiles?.[country]) return false;
  for (const id in state.states) if (state.states[id]!.owner === country && !enemyHeld(state, id)) return false;
  return true;
}

function canJoinFaction(state: GameState, rules: PoliticsRules, country: CountryId, faction: Faction): Result {
  if (!state.countries[country]) return no('No such country');
  if (overlordOf(state, country)) return no('That country answers to an overlord');
  if (neutral(state, country)) return no('Bound by an armistice to stay neutral');
  if (factionOf(state, country)) return no('Already in a faction');
  if (!standing(state, country)) return no('A conquered country with no land or army cannot join a faction');
  const wait = factionWaitDays(state, rules, country);
  if (wait > 0) return no(`Left a faction recently: ${wait} more days before it may join one`);
  if (faction.members.length >= rules.faction.maxMembers) return no('The faction is full');
  for (const m of faction.members) if (isAtWar(state, m, country)) return no('At war with a member of the faction');
  return ok;
}

export function validatePoliticsCommand(state: GameState, rules: PoliticsRules | undefined, command: PoliticsCommand): Result {
  if (!rules) return no('Politics are not loaded');
  const country = state.countries[command.country];
  const p = state.politics[command.country];
  if (!country || !p) return no(`Unknown country ${command.country}`);
  const mandate = country.mandateMilli;
  const subject = country.overlord !== '';
  switch (command.type) {
    case 'politics.setLaw': {
      if (!LAW_GROUPS.includes(command.group)) return no('Unknown law');
      const law = lawRule(rules, command.group, command.law);
      if (!law) return no('Unknown law');
      if (p.laws[command.group] === command.law) return no('That law is already in force');
      if (mandate < rules.lawChangeCostMilli) return no('Not enough Mandate');
      return lawAllowed(state, rules, command.country, law);
    }
    case 'politics.hireAdvisor': {
      const a = advisorRule(rules, command.advisor);
      if (!a) return no('Unknown advisor');
      if (p.advisors.includes(a.id)) return no('Already hired');
      if (p.advisors.length >= rules.maxAdvisors) return no('No room for another advisor');
      if (mandate < a.costMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'politics.dismissAdvisor':
      return p.advisors.includes(command.advisor) ? ok : no('No such advisor');
    case 'diplomacy.justify': {
      const t = command.target;
      if (subject) return no('A country that answers to an overlord has no foreign policy of its own');
      if (!state.countries[t] || t === command.country) return no('No such country');
      if (overlordOf(state, t)) return no('That country answers to an overlord: justify against the overlord instead');
      if (isAtWar(state, command.country, t)) return no('Already at war');
      if (areAllied(state, command.country, t)) return no('You are allied with that country');
      if (isJustifying(state, command.country, t) || hasWarGoal(state, command.country, t)) return no('Already done');
      if (p.justifying.length >= rules.justify.maxAtOnce) return no('Already preparing as many war goals as you can');
      const need = rules.justify.minAlarmMilli[p.ideology] ?? 0;
      if (state.diplomacy.alarmMilli < need) return no(`Your government needs Alarm of ${need / 10}% to prepare a war`);
      if (mandate < rules.justify.costMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'diplomacy.cancelJustify':
      return isJustifying(state, command.country, command.target) ? ok : no('Not preparing a war goal on that country');
    case 'diplomacy.guarantee': {
      const t = command.target;
      if (subject) return no('A country that answers to an overlord has no foreign policy of its own');
      if (!state.countries[t] || t === command.country) return no('No such country');
      if (overlordOf(state, t)) return no('That country answers to an overlord');
      if (guarantees(state, command.country, t)) return no('Already guaranteed');
      if (isAtWar(state, command.country, t)) return no('You are at war with that country');
      if (atWarAtAll(state, t)) return no('That country is already at war');
      if (guaranteedBy(state, command.country).length >= rules.guarantee.max) return no('You cannot promise any more');
      if (hasWarGoal(state, command.country, t) || isJustifying(state, command.country, t)) return no('You are preparing war on that country');
      if (mandate < rules.guarantee.costMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'diplomacy.endGuarantee':
      return guarantees(state, command.country, command.target) ? ok : no('No such guarantee');
    case 'diplomacy.createFaction': {
      if (subject) return no('A country that answers to an overlord has no foreign policy of its own');
      if (factionOf(state, command.country)) return no('Already in a faction');
      const name = command.name.trim();
      if (name.length === 0 || name.length > rules.faction.maxNameLength) return no(`The name must be 1 to ${rules.faction.maxNameLength} characters`);
      const need = rules.faction.minAlarmToCreateMilli[p.ideology] ?? 0;
      if (state.diplomacy.alarmMilli < need) return no(`Your government needs Alarm of ${need / 10}% to found a faction`);
      if (mandate < rules.faction.createCostMilli) return no('Not enough Mandate');
      return ok;
    }
    case 'diplomacy.invite': {
      const f = factionOf(state, command.country);
      if (!f || f.leader !== command.country) return no('Only the leader of a faction can invite');
      if (command.target === command.country) return no('No such country');
      if (state.diplomacy.offers.some((o) => o.faction === f.id && (o.to === command.target || o.from === command.target))) return no('Already asked');
      if (state.diplomacy.offers.length >= rules.faction.maxOffers) return no('Too many open offers');
      return canJoinFaction(state, rules, command.target, f);
    }
    case 'diplomacy.askToJoin': {
      const f = state.diplomacy.factions[command.faction];
      if (!f) return no('No such faction');
      if (state.diplomacy.offers.some((o) => o.faction === f.id && (o.from === command.country || o.to === command.country))) return no('Already asked');
      if (state.diplomacy.offers.length >= rules.faction.maxOffers) return no('Too many open offers');
      return canJoinFaction(state, rules, command.country, f);
    }
    case 'diplomacy.answer': {
      const offer = state.diplomacy.offers.find((o) => o.id === command.offer);
      if (!offer || offer.to !== command.country) return no('No such offer');
      if (offer.kind === 'callToArms') {
        if (!command.accept) return ok;
        const conflict = conflictById(state, offer.war ?? -1);
        if (!conflict || sideOf(conflict, command.country)) return no('That war is over or you are already in it');
        if (overlordOf(state, command.country)) return no('A country that answers to an overlord follows it into war');
        if (areAllied(state, command.country, leaderOf(conflict, otherSide(offer.side!)))) return no('You are allied with the other side');
        if (truceInWar(state, command.country, conflict, offer.side!)) return no('A truce holds with a country on the other side');
        return ok;
      }
      if (!command.accept) return ok;
      const f = state.diplomacy.factions[offer.faction];
      if (!f) return no('That faction no longer exists');
      return canJoinFaction(state, rules, offer.kind === 'invite' ? offer.to : offer.from, f);
    }
    case 'diplomacy.leaveFaction':
      return factionOf(state, command.country) ? ok : no('Not in a faction');
    case 'diplomacy.callAllies': {
      const conflict = conflictById(state, command.war);
      if (!conflict) return no('No such war');
      const side = sideOf(conflict, command.country);
      if (!side || leaderOf(conflict, side) !== command.country) return no('Only the leader of a side can call allies');
      if (conflict.limited) return no('A limited war stays between its two leaders');
      if (alliesToCall(state, command.war, command.country).length === 0) return no('No ally left to call');
      if (state.diplomacy.offers.length >= rules.faction.maxOffers) return no('Too many open offers');
      return ok;
    }
  }
}

function joinFaction(state: GameState, faction: Faction, country: CountryId): void {
  faction.members = [...faction.members, country].sort();
  // Joining a faction at war means joining its leader's wars, on the leader's side.
  joinLeaderWars(state, faction, country);
  // Other offers for the newcomer are void now.
  state.diplomacy.offers = state.diplomacy.offers.filter((o) => !((o.kind === 'invite' && o.to === country) || (o.kind === 'request' && o.from === country)));
  logEvent(state, 'factionJoined', country, faction.leader, faction.name);
}

/** Puts a newcomer to a faction into every war its leader is fighting, on the leader's side. */
export function joinLeaderWars(state: GameState, faction: Faction, country: CountryId): void {
  for (const conflict of conflictsOf(state, faction.leader)) {
    const side = sideOf(conflict, faction.leader)!;
    if (sideOf(conflict, country) || conflict.limited) continue;
    const foe = leaderOf(conflict, otherSide(side));
    if (truceInWar(state, country, conflict, side) || faction.members.includes(foe)) continue;
    joinWar(state, conflict.id, country, side, 'faction', false);
    for (const sub of subjectsOf(state, country)) if (!sideOf(conflict, sub)) joinWar(state, conflict.id, sub, side, 'subject', false);
  }
  syncWars(state);
}

function leaveFaction(state: GameState, country: CountryId): void {
  const f = factionOf(state, country);
  if (!f) return;
  f.members = f.members.filter((m) => m !== country);
  state.diplomacy.leftFaction = { ...(state.diplomacy.leftFaction ?? {}), [country]: today(state) };
  logEvent(state, 'factionLeft', country, f.leader, f.name);
  if (f.members.length === 0) {
    delete state.diplomacy.factions[f.id];
    state.diplomacy.offers = state.diplomacy.offers.filter((o) => o.faction !== f.id);
    return;
  }
  if (f.leader === country) {
    // The member with the most Workshops takes over; ties go to the first by ID.
    const w = workshopTotals(state);
    let best = f.members[0]!;
    for (const m of f.members) if ((w[m] ?? 0) > (w[best] ?? 0)) best = m;
    f.leader = best;
    state.diplomacy.offers = state.diplomacy.offers.filter((o) => o.faction !== f.id);
  }
}

export function applyPoliticsCommand(state: GameState, rules: PoliticsRules, command: PoliticsCommand): void {
  const country = state.countries[command.country]!;
  const p = state.politics[command.country]!;
  switch (command.type) {
    case 'politics.setLaw':
      country.mandateMilli -= rules.lawChangeCostMilli;
      p.laws[command.group] = command.law;
      break;
    case 'politics.hireAdvisor':
      country.mandateMilli -= advisorRule(rules, command.advisor)!.costMilli;
      p.advisors.push(command.advisor);
      break;
    case 'politics.dismissAdvisor':
      p.advisors = p.advisors.filter((a) => a !== command.advisor);
      break;
    case 'diplomacy.justify': {
      const workshops = workshopTotals(state);
      country.mandateMilli -= rules.justify.costMilli;
      const days = justifyDays(state, rules, command.country, command.target, workshops);
      p.justifying.push({ target: command.target, daysLeft: days, totalDays: days });
      raiseAlarm(state, justifyAlarmMilli(state, rules, command.target, workshops));
      logEvent(state, 'justify', command.country, command.target);
      break;
    }
    case 'diplomacy.cancelJustify':
      p.justifying = p.justifying.filter((j) => j.target !== command.target);
      break;
    case 'diplomacy.guarantee':
      country.mandateMilli -= rules.guarantee.costMilli;
      state.diplomacy.guarantees = [...state.diplomacy.guarantees, guaranteeKey(command.country, command.target)].sort();
      logEvent(state, 'guarantee', command.country, command.target);
      break;
    case 'diplomacy.endGuarantee':
      state.diplomacy.guarantees = state.diplomacy.guarantees.filter((g) => g !== guaranteeKey(command.country, command.target));
      logEvent(state, 'guaranteeEnded', command.country, command.target);
      break;
    case 'diplomacy.createFaction': {
      country.mandateMilli -= rules.faction.createCostMilli;
      const id = `F${++state.diplomacy.nextFactionId}`;
      const name = command.name.trim();
      state.diplomacy.factions[id] = { id, name, leader: command.country, members: [command.country] };
      logEvent(state, 'factionCreated', command.country, '', name);
      break;
    }
    case 'diplomacy.invite': {
      const f = factionOf(state, command.country)!;
      state.diplomacy.offers.push({ id: ++state.diplomacy.nextOfferId, kind: 'invite', from: command.country, to: command.target, faction: f.id, untilDay: today(state) + rules.faction.offerDays });
      break;
    }
    case 'diplomacy.askToJoin': {
      const f = state.diplomacy.factions[command.faction]!;
      state.diplomacy.offers.push({ id: ++state.diplomacy.nextOfferId, kind: 'request', from: command.country, to: f.leader, faction: f.id, untilDay: today(state) + rules.faction.offerDays });
      break;
    }
    case 'diplomacy.answer': {
      const offer = state.diplomacy.offers.find((o) => o.id === command.offer)!;
      state.diplomacy.offers = state.diplomacy.offers.filter((o) => o.id !== offer.id);
      if (offer.kind === 'callToArms') {
        if (command.accept) answerCall(state, rules, offer);
        else if (!offer.renewed && sameFaction(state, offer.from, offer.to)) {
          // Turning down a friend in the same faction costs standing at home.
          const c = state.countries[offer.to]!;
          c.mandateMilli = Math.max(0, c.mandateMilli - (rules.callToArms?.declineCostMilli ?? 0));
        }
        if (!command.accept) tellDecline(state, offer.to, offer.from, offer.kind);
        break;
      }
      if (command.accept) joinFaction(state, state.diplomacy.factions[offer.faction]!, offer.kind === 'invite' ? offer.to : offer.from);
      else tellDecline(state, offer.to, offer.from, offer.kind, command.why);
      break;
    }
    case 'diplomacy.leaveFaction':
      leaveFaction(state, command.country);
      break;
    case 'diplomacy.callAllies': {
      const side = sideOf(conflictById(state, command.war)!, command.country)!;
      for (const m of alliesToCall(state, command.war, command.country)) callToArms(state, rules, command.war, command.country, m, side, true);
      break;
    }
  }
}

// ---------------------------------------------------------------- the daily round

/** Moves `amount` thousandths of support to `to`, taken from the others in proportion. Keeps the total. */
export function shiftPopularity(popularity: Record<Ideology, number>, ideologies: ReadonlyArray<Ideology>, to: Ideology, amount: number): void {
  const others = ideologies.filter((i) => i !== to);
  const pool = others.reduce((s, i) => s + (popularity[i] ?? 0), 0);
  const move = Math.min(amount, pool);
  if (move <= 0) return;
  let taken = 0;
  for (const i of others) {
    const share = Math.floor(((popularity[i] ?? 0) * move) / pool);
    popularity[i] = (popularity[i] ?? 0) - share;
    taken += share;
  }
  // Rounding leftovers come from the largest other ideology, the first by order on a tie.
  while (taken < move) {
    let biggest = others[0]!;
    for (const i of others) if ((popularity[i] ?? 0) > (popularity[biggest] ?? 0)) biggest = i;
    if ((popularity[biggest] ?? 0) <= 0) break;
    popularity[biggest] = popularity[biggest]! - 1;
    taken += 1;
  }
  popularity[to] = (popularity[to] ?? 0) + taken;
}

function mostPopular(p: PoliticsState, ideologies: ReadonlyArray<Ideology>): Ideology {
  let best = ideologies[0]!;
  for (const i of ideologies) if ((p.popularity[i] ?? 0) > (p.popularity[best] ?? 0)) best = i;
  return best;
}

/** Puts a new head of government (and optionally state and party) in place and says so in the news. */
export function installLeader(state: GameState, country: CountryId, who: { government?: string; state?: string; party?: string }): void {
  const p = state.politics[country];
  if (!p) return;
  if (who.government !== undefined) p.headOfGovernment = who.government;
  if (who.state !== undefined) p.headOfState = who.state;
  if (who.party !== undefined) p.party = who.party;
  logEvent(state, 'leader', country, '', who.government || who.state || '');
}

function changeGovernment(state: GameState, country: CountryId, ideology: Ideology, kind: 'election' | 'takeover', rules?: PoliticsRules): void {
  const p = state.politics[country]!;
  p.ideology = ideology;
  // Someone from the country's roster takes the seat when there is one for this ideology; the old ruler goes.
  const next = rules?.leaders?.[country]?.find((l) => l.ideology === ideology && l.name !== p.headOfGovernment);
  p.headOfGovernment = next?.name ?? '';
  p.party = next?.party ?? '';
  if (next?.state) p.headOfState = next.state;
  // A new government starts afresh abroad: plans for war are dropped.
  p.justifying = [];
  logEvent(state, kind, country, '', ideology);
}

/** One day of politics for every country: Mandate, war goals, elections, Alarm, offers. */
export function dailyPolitics(state: GameState, rules: PoliticsRules, ids: string[] = sortedIds(state.countries)): void {
  const day = today(state) - 1; // the day that has just ended
  const month = day % DAYS_PER_MONTH === 0;
  for (const id of ids) {
    const country = state.countries[id]!;
    const p = state.politics[id];
    if (!p) {
      country.mandateMilli = Math.min(rules.mandate.capMilli, country.mandateMilli + rules.mandate.baseDailyMilli);
      continue;
    }
    country.mandateMilli = Math.min(rules.mandate.capMilli, country.mandateMilli + mandateGainOf(state, rules, id).totalMilli);

    if (p.justifying.length > 0) {
      const still: Justification[] = [];
      for (const j of p.justifying) {
        // A plan against a country now allied, gone or already at war is dropped.
        if (!state.countries[j.target] || areAllied(state, id, j.target) || isAtWar(state, id, j.target)) continue;
        j.daysLeft -= 1;
        if (j.daysLeft > 0) still.push(j);
        else {
          p.warGoals.push({ target: j.target, untilDay: day + rules.justify.warGoalDays });
          logEvent(state, 'warGoal', id, j.target);
        }
      }
      p.justifying = still;
    }
    if (p.warGoals.length > 0) p.warGoals = p.warGoals.filter((g) => g.untilDay >= day && state.countries[g.target] !== undefined);

    if (p.ideology === 'democratic' && p.nextElectionDay >= 0 && p.nextElectionDay <= day) {
      const winner = mostPopular(p, rules.ideologies);
      p.nextElectionDay = day + (rules.electionEveryDays ?? 1461);
      if (winner !== p.ideology && (p.popularity[winner] ?? 0) >= rules.popularity.electionWinMilli) changeGovernment(state, id, winner, 'election', rules);
      // An election that changes nothing is not news.
    }

    if (month) {
      for (const a of p.advisors) {
        const promote = advisorRule(rules, a)?.promote;
        if (promote) shiftPopularity(p.popularity, rules.ideologies, promote, rules.popularity.promoteMonthlyMilli);
      }
      shiftPopularity(p.popularity, rules.ideologies, p.ideology, rules.popularity.rulingMonthlyMilli);
      if (p.ideology !== 'democratic') {
        const rival = mostPopular(p, rules.ideologies);
        if (
          rival !== p.ideology &&
          (p.popularity[rival] ?? 0) >= rules.popularity.takeoverMinPopularityMilli &&
          stabilityOf(state, rules, id).totalMilli <= rules.popularity.takeoverMaxStabilityMilli
        ) {
          changeGovernment(state, id, rival, 'takeover', rules);
          if (rival === 'democratic') p.nextElectionDay = day + (rules.electionEveryDays ?? 1461);
        }
      }
    }
  }

  const d = state.diplomacy;
  if (state.wars.length > 0) {
    // Each country waging a war it started keeps the world on edge, month after month.
    if (month) raiseAlarm(state, rules.alarm.warMonthlyMilli * new Set(Object.values(d.warStarters)).size);
  } else if (d.alarmMilli > 0 && rules.alarm.decayEveryDays > 0 && day % rules.alarm.decayEveryDays === 0) {
    d.alarmMilli = Math.max(0, d.alarmMilli - rules.alarm.decayMilli);
  }
  for (const o of d.offers) if (o.untilDay < day && offerStands(state, o)) tellNoAnswer(state, o.to, o.from, o.kind);
  if (d.offers.length > 0) d.offers = d.offers.filter((o) => o.untilDay >= day && offerStands(state, o));
  if (d.truces) for (const key of Object.keys(d.truces)) if (d.truces[key]! <= day) delete d.truces[key];
  if (d.leftFaction) {
    const wait = rules.faction.rejoinWaitDays ?? 0;
    for (const c of Object.keys(d.leftFaction)) if (d.leftFaction[c]! + wait <= day || !state.countries[c]) delete d.leftFaction[c];
    if (Object.keys(d.leftFaction).length === 0) delete d.leftFaction;
  }
}

/** An offer still means something: its faction exists, or its war goes on without the one asked. */
function offerStands(state: GameState, o: Offer): boolean {
  if (o.kind === 'callToArms') {
    const conflict = conflictById(state, o.war ?? -1);
    return !!conflict && !sideOf(conflict, o.to);
  }
  return state.diplomacy.factions[o.faction] !== undefined;
}

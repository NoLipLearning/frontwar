import { foesOf } from './warlist';
import type { Terrain } from './world';
import { note, noting } from './diary';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { atWar, battleForecaster, canEnter, controllerOf, findPath, friendsFinder, friendsOf, holdersOf, railStepsOf, setMarching, stackingMilli, supplyCapacityMilli, type LandData, type UnitId, type UnitState } from './land';
import type { ProvinceId } from './world';
import { formationRule } from './formations';
import { beachesToStorm, checkLanding, checkSail, closedStrait, convoysInLandings, hasNavalSuperiority, orderLanding, orderSail, portsTowards, sailDays, sailKm } from './landings';
import { HOURS_PER_DAY } from './calendar';
import type { CommandRules } from './wartime';
import { isPlayer } from './options';
import { bestCut, formationsAt } from './pockets';

/**
 * Armies, generals and Operations (battle plans).
 *
 * An army is a group of formations under one general. The player gives the army a plan
 * and the simulation carries it out: formations spread themselves along the plan's line,
 * and when an offensive is running they attack towards its target on their own.
 *
 * Plans:
 * - A front: the border with one enemy (or with every country at war with the army's
 *   country). Optionally limited to a sector of states, which grows as the army advances,
 *   so it can share a long border with other armies.
 * - A defensive line: provinces the player paints, held and never left.
 * - An offensive arrow on a front: a target province. Broad: every formation on the front
 *   pushes towards it. Spearhead: spare formations gather on the part of the front nearest
 *   the target and only that part attacks.
 *
 * Planning: an army that holds its plan without attacking builds a planning bonus each
 * day (faster and higher with a better general). It adds to attack in full and to defence
 * by half, and wears off while the offensive runs.
 *
 * Everything here is a game rule run by the simulation at fixed hours, so every machine
 * makes the same moves. Players and the computer only change plans through commands.
 */

export type ArmyId = string;
export type PlanKind = 'none' | 'front' | 'line';
export type ArrowStyle = 'broad' | 'spearhead';
export type Aggression = 'careful' | 'balanced' | 'bold';
export const AGGRESSIONS: readonly Aggression[] = ['careful', 'balanced', 'bold'];
export const ARROW_STYLES: readonly ArrowStyle[] = ['broad', 'spearhead'];

export interface General {
  /** The general's name, or '' for an unnamed officer (the interface numbers them). */
  name: string;
  /** 1 to 5. Raises attack, defence and how fast and how far planning builds. Grows with battle experience. */
  skill: number;
  /** Hours its formations have fought on the attack and in defence (one per formation per hour). Absent = none yet. */
  attackHours?: number;
  defenceHours?: number;
  /** Traits earned in battle, sorted. */
  traits?: string[];
  /** Hours counted towards each trait that asks for a kind of ground or of formation, by trait. Absent = none yet. */
  traitHours?: Record<string, number>;
  /** A field marshal: his army holds more formations and fights better. */
  fieldMarshal?: boolean;
  /** 1 to 5: how well the general keeps his army fed; each level above 1 cuts its formations' supply needs. Absent = 1. */
  logistics?: number;
  /** Formation-days the army has spent short of supply, which teach logistics. Absent = none yet. */
  logisticsDays?: number;
}

/**
 * A trait a general earns after enough hours of one kind of fighting, and what it adds, in thousandths.
 * A trait with `ground` or `unitTypes` counts only hours fought on that ground, or by formations of
 * those kinds, and adds its bonus only there and to them.
 */
export interface TraitRule {
  earn: 'attack' | 'defence' | 'any';
  hours: number;
  attackMilli?: number;
  defenceMilli?: number;
  ground?: Terrain[];
  unitTypes?: string[];
}

/** Where a formation is fighting, for traits that only count there. */
export interface Fighting {
  terrain: Terrain;
  unitType: string;
}

/** Whether a trait counts for this fight. A trait bound to ground or kind counts for nothing when the fight is not given. */
export function traitApplies(trait: TraitRule, where: Fighting | undefined): boolean {
  if (!trait.ground && !trait.unitTypes) return true;
  if (!where) return false;
  return (!trait.ground || trait.ground.includes(where.terrain)) && (!trait.unitTypes || trait.unitTypes.includes(where.unitType));
}

/** No count of battle hours grows past this, so a game to 2100 stays bounded. */
export const MAX_BATTLE_HOURS = 1_000_000;

/** A general on record for a country, from data/history/commanders_1936.csv. */
export interface Commander {
  name: string;
  skill: number;
}

export interface ArmyState {
  id: ArmyId;
  owner: CountryId;
  /** Counts up per country: the 1st army, the 2nd army and so on. Never reused. */
  number: number;
  general: General;
  /** Formations in the army, in ID order. */
  units: UnitId[];
  plan: PlanKind;
  /** Front: the enemy whose border it is, or '' for every country at war with the owner. */
  enemy: CountryId;
  /** Front: states the front is limited to, in ID order. Empty means the whole border. */
  sector: string[];
  /** Defensive line: the provinces to hold, in the order painted. */
  line: ProvinceId[];
  /** Offensive arrow: the province to drive towards, or 0 for none. */
  target: ProvinceId;
  style: ArrowStyle;
  /** The other army of a pincer: both drive at the same `target`, and hold once the ring is closed. Absent = none. */
  pincer?: ArmyId;
  /** With `pincer`: the hour the two were first sent out together. */
  pincerHour?: number;
  /** A spearhead's point of main effort: the enemy province it is massed against (see `focus`). Absent = none picked yet. */
  focus?: ProvinceId;
  aggression: Aggression;
  /** True while the offensive runs. */
  executing: boolean;
  /** Planning bonus built up, in thousandths. */
  planningMilli: number;
  /** An order from the high command being carried out, and the day it ends. */
  order?: string;
  orderUntilDay?: number;
  /** Fallback line: provinces behind the front where worn formations rest and dig in (`fallback` rules). Absent = none. */
  fallback?: ProvinceId[];
  /** The hour it last took the target of its arrow. Absent = never. */
  tookHour?: number;
  /** A sea-landing plan: the coastal province to land on and the hour the plan was drawn. Absent = none. */
  invasion?: { target: ProvinceId; since: number };
}

export interface OperationRules {
  maxArmiesPerCountry: number;
  maxUnitsPerArmy: number;
  maxSectorStates: number;
  maxLineProvinces: number;
  /** How often, in hours, armies look over their plans and give their formations orders. */
  executeEveryHours: number;
  /** The same for countries the computer plays: a multiple of `executeEveryHours`. Absent: as often as people's. */
  computerEveryHours?: number;
  /** Planning gained a day, and the most there can be, at skill 1; and what each further level of skill adds to each. */
  planningDailyMilli: number;
  planningMaxMilli: number;
  planningDailyPerSkillMilli: number;
  planningMaxPerSkillMilli: number;
  /** Planning lost each day while the offensive runs. */
  planningDecayDailyMilli: number;
  /** Share of planning that counts on defence. */
  planningDefenceShareMilli: number;
  /** Attack and defence each level of skill above 1 adds. */
  skillAttackMilli: number;
  skillDefenceMilli: number;
  /** Attackers wanted for each defender before going in, in thousandths, by aggression. */
  oddsMilli: Record<Aggression, number>;
  /** A formation does not attack with less organisation than this. */
  readyOrganisationMilli: number;
  /**
   * How far past what a state can feed an attacking army may mass on its part of the line, in
   * thousandths of the state's supply capacity (also on enemy ground, at that ground's lower
   * capacity). Absent: an attacking army is never thinned and enemy ground has no limit.
   */
  attackSurgeMilli?: number;
  /** Massed attacks: an army sends every formation that can reach its best point in together, then looks again (see runOperations). Absent: each formation picks its own target. */
  massAttacks?: boolean;
  /**
   * Odds before an attack come from the battle itself, worked out by the rules it would be fought by
   * (`battleForecaster`), not from attack and defence figures alone, which left out armour, research,
   * supply, air support and dug-in defenders: tanks that beat infantry in every trial were held back.
   */
  forecastOdds?: boolean;
  /**
   * With `forecastOdds`: how many formations may go in at one province, in thousandths of those that
   * fight there without crowding. The commander tries the plain number and this one, and takes the
   * better odds: a deeper attack is a little crowded but has fresh formations to put in.
   */
  deepAttackMilli?: number;
  /**
   * A province that falls to the enemy halts the formations the plan was marching to it or through
   * it, so the army weighs anew whether to attack there. Absent: they march on into the enemy.
   */
  haltAtLost?: boolean;
  /**
   * The reserve of an army (formations its line cannot feed) waits within this many states of the
   * line. Absent: it stays wherever it is fed, however far from the front that is.
   */
  reserveWithin?: number;
  /**
   * Exploitation: formations at least `fastKmPerDay` fast, in an army on the offensive, drive on
   * through up to `provinces` provinces of empty enemy ground in one order, once they have
   * `readyOrganisationMilli` of their organisation, and do not halt before beaten enemies (under
   * `beatenOrganisationMilli`). They stay within `maxLead` provinces (over the country's own ground)
   * of its slower formations or home ground, so the corridor behind them can be held; formations
   * already cut off fight their way back towards it instead. Absent: every attack is one province deep.
   */
  exploit?: { provinces: number; fastKmPerDay: number; readyOrganisationMilli: number; beatenOrganisationMilli: number; maxLead?: number };
  /**
   * Encirclement: an army on the offensive may also attack sideways or backwards, into provinces on
   * the drive that would cut the most enemy formations off from their capital (at most `maxDepth`
   * provinces deep, and only when it would cut off at least `minFormations`), and into pockets of at
   * most `maxPocketProvinces` provinces already cut off. Odds at a province on such a drive count
   * `preferMilli` when it chooses where to attack (not when it asks whether to). Absent: attacks
   * only ever go towards the army's target.
   */
  encircle?: { maxDepth: number; minFormations: number; maxPocketProvinces: number; preferMilli: number };
  /**
   * A spearhead keeps one point of main effort: the enemy province that is the cheapest way in. It
   * is massed there, `shareMilli` of the army on the (at most `spearheadProvinces`) front provinces
   * round it, the fast formations first, and changes its mind only when another way in costs less by
   * `switchMilli`. Absent: the cheapest front provinces anywhere on the line, picked afresh every
   * round, with one formation on every other province first. `broadShareMilli`: a broad front
   * masses this share at a point of its own too, each army of a country at a different one. Absent: spread evenly.
   */
  focus?: { shareMilli: number; switchMilli: number; broadShareMilli?: number; marchMilli?: number };
  /** How many formations over its share a front province may keep before they are sent along the line. Absent: none. */
  settleExtra?: number;
  /** Places on the line go to the nearest formations, matched over the whole army (fillNearest). Without it formations choose in the order they were raised. */
  nearestFill?: boolean;
  /** Formations attacking out of a province still hold their place in it until they have won and moved on. */
  attackersHold?: boolean;
  /** Every formation of a spearhead army in touch with the enemy may join its attacks, not only those beside the point of main effort. */
  wholeLineAttacks?: boolean;
  /** For a spearhead: how many front provinces nearest the target attack. */
  spearheadProvinces: number;
  /** Extra weight a spearhead province gets when spreading formations. */
  spearheadWeight: number;
  /**
   * A spearhead goes in where the enemy is weakest on the way to the target: one province nearer the
   * target is worth this many defending formations (each weighed by forts and ground). Absent: the
   * nearest way, however strongly held.
   */
  spearheadHopFormations?: number;
  /**
   * When a commander weighs the odds, a formation counts by its readiness to fight: power times
   * its organisation, but never less than this share (a beaten formation still holds ground).
   * Absent = by strength alone, however worn.
   */
  estimateOrgFloorMilli?: number;
  /** How many provinces from the target the offensive looks. Further than this counts as far. */
  targetSearchDepth: number;
  /** Battle hours (attack and defence together) at which a general reaches skill 2, 3, 4 and 5. Absent: generals never improve. */
  skillHours?: number[];
  /** What each level of logistics above 1 takes off the supply its formations need, in thousandths. Absent: no logistics skill. */
  logisticsCutMilli?: number;
  /** Formation-days short of supply at which a general's logistics reaches 2, 3, 4 and 5. Absent: logistics never improves. */
  logisticsDays?: number[];
  traits?: Record<string, TraitRule>;
  /** Command power, field marshals and army orders (wartime.ts). Absent: no high command. */
  command?: CommandRules;
  /** Fallback lines: a formation below `wornBelowMilli` organisation leaves the front for the line and returns above `returnAboveMilli`. Absent: no fallback lines. */
  fallback?: { wornBelowMilli: number; returnAboveMilli: number };
}

/** Takes an army out of its pincer, and its partner with it. */
export function unlinkPincer(state: GameState, id: ArmyId): void {
  const army = state.armies[id];
  if (!army?.pincer) return;
  const partner = state.armies[army.pincer];
  if (partner?.pincer === id) { delete partner.pincer; delete partner.pincerHour; }
  delete army.pincer;
  delete army.pincerHour;
}

/**
 * Whether a pincer's ring is closed: the meeting province is held by the army's side and both
 * armies have a formation in it or next to it.
 */
export function pincerClosed(state: GameState, land: LandData, army: ArmyState, held: readonly CountryId[], side: ReadonlySet<CountryId> = friendsOf(state, army.owner)): boolean {
  const partner = army.pincer ? state.armies[army.pincer] : undefined;
  if (!partner || army.target === 0 || partner.target !== army.target || !side.has(held[army.target]!)) return false;
  const near = new Set<ProvinceId>([army.target, ...land.neighbours[army.target]!]);
  return [army, partner].every((a) => a.units.some((u) => near.has(state.units[u]?.province ?? 0)));
}

/**
 * What the objective means for an army this round. On its own, an army that holds its target has
 * finished its offensive. A pincer army keeps its arrow instead, and once the ring is closed it
 * returns true: no more attacks, hold the ring. (Should the target be lost again, it drives on.)
 */
function atObjective(state: GameState, land: LandData, army: ArmyState, held: readonly CountryId[]): boolean {
  // A partner that is gone, or has no formations left, can close nothing.
  const partner = army.pincer ? state.armies[army.pincer] : undefined;
  if (army.pincer && (partner?.pincer !== army.id || partner.units.length === 0)) unlinkPincer(state, army.id);
  if (army.pincer) return pincerClosed(state, land, army, held);
  if (army.target > 0 && held[army.target] === army.owner) {
    if (army.executing) army.tookHour = state.hour;
    army.target = 0;
    army.executing = false;
  }
  return false;
}

export const armyId = (n: number) => `A${String(n).padStart(7, '0')}`;

export function newArmy(id: ArmyId, owner: CountryId, number: number, general: General): ArmyState {
  return { id, owner, number, general, units: [], plan: 'none', enemy: '', sector: [], line: [], target: 0, style: 'broad', aggression: 'balanced', executing: false, planningMilli: 0 };
}

/** The general a country's next army gets: the next on record who is not leading an army, else an unnamed officer. */
export function nextGeneral(state: GameState, land: LandData, country: CountryId): General {
  const pool = land.commanders?.[country] ?? [];
  const taken = new Set<string>();
  for (const id in state.armies) if (state.armies[id]!.owner === country) taken.add(state.armies[id]!.general.name);
  for (const c of pool) if (!taken.has(c.name)) return { name: c.name, skill: c.skill };
  return { name: '', skill: 1 };
}

/** A general's logistics level, 1 to 5. */
export const logisticsOf = (general: General): number => Math.max(1, Math.min(5, general.logistics ?? 1));

/** What a general's logistics takes off his formations' supply needs, in thousandths. */
export function logisticsCutMilli(rules: OperationRules | undefined, general: General): number {
  return Math.max(0, logisticsOf(general) - 1) * (rules?.logisticsCutMilli ?? 0);
}

/** The cut in supply need of every formation in an army whose general has logistics above 1. Empty when nobody's has. */
export function logisticsCuts(state: GameState, rules: OperationRules | undefined): Map<UnitId, number> {
  const cuts = new Map<UnitId, number>();
  if (!rules?.logisticsCutMilli) return cuts;
  for (const id in state.armies) {
    const army = state.armies[id]!;
    const cut = logisticsCutMilli(rules, army.general);
    if (cut > 0) for (const u of army.units) cuts.set(u, cut);
  }
  return cuts;
}

/** A day of an army's formations going short teaches its general logistics; `short` is how many went short today. */
export function generalLearnsLogistics(general: General, short: number, rules: OperationRules | undefined): void {
  const steps = rules?.logisticsDays;
  if (!steps || short <= 0) return;
  general.logisticsDays = Math.min(MAX_BATTLE_HOURS, (general.logisticsDays ?? 0) + short);
  let level = logisticsOf(general);
  while (level <= steps.length && general.logisticsDays >= steps[level - 1]!) level++;
  if (level > 1) general.logistics = level;
}

/** The army a formation belongs to, by formation. Built when needed; armies are few. */
export function armyOfUnits(state: GameState): Map<UnitId, ArmyState> {
  const map = new Map<UnitId, ArmyState>();
  for (const id of sortedIds(state.armies)) {
    const army = state.armies[id]!;
    for (const u of army.units) map.set(u, army);
  }
  return map;
}

/** Takes formations out of whatever army they are in. */
export function releaseUnits(state: GameState, units: readonly UnitId[]): void {
  if (units.length === 0) return;
  const drop = new Set(units);
  for (const id in state.armies) {
    const army = state.armies[id]!;
    if (army.units.some((u) => drop.has(u))) army.units = army.units.filter((u) => !drop.has(u));
  }
}

export function addUnitsToArmy(state: GameState, army: ArmyState, units: readonly UnitId[]): void {
  releaseUnits(state, units);
  army.units = [...new Set([...army.units, ...units])].sort();
}

/** How much a formation's army adds to its attack or defence, in thousandths: the general's skill and the plan. */
export function armyBonusMilli(rules: OperationRules, army: ArmyState | undefined, attacking: boolean, where?: Fighting): number {
  if (!army) return 0;
  const skill = Math.max(0, army.general.skill - 1) * (attacking ? rules.skillAttackMilli : rules.skillDefenceMilli);
  const plan = attacking ? army.planningMilli : Math.floor((army.planningMilli * rules.planningDefenceShareMilli) / MILLI);
  let traits = 0;
  for (const id of army.general.traits ?? []) {
    const trait = rules.traits?.[id];
    if (trait && traitApplies(trait, where)) traits += (attacking ? trait.attackMilli : trait.defenceMilli) ?? 0;
  }
  const cmd = rules.command;
  if (cmd && army.general.fieldMarshal) traits += attacking ? cmd.marshalAttackMilli : cmd.marshalDefenceMilli;
  if (cmd && army.order) traits += (attacking ? cmd.orders[army.order]?.attackMilli : cmd.orders[army.order]?.defenceMilli) ?? 0;
  return skill + plan + traits;
}

/** One kind of fighting in an hour: how many of the army's formations of one kind attacked and defended on one kind of ground. */
export interface FoughtKind extends Fighting {
  attacking: number;
  defending: number;
}

/** Hours a general has towards a trait. */
export function traitHoursOf(general: General, id: string, trait: TraitRule): number {
  if (trait.ground || trait.unitTypes) return general.traitHours?.[id] ?? 0;
  const attack = general.attackHours ?? 0, defence = general.defenceHours ?? 0;
  return trait.earn === 'attack' ? attack : trait.earn === 'defence' ? defence : Math.min(MAX_BATTLE_HOURS, attack + defence);
}

/**
 * A general learns from an hour in which `attacking` and `defending` of the army's formations fought:
 * the hours are counted, skill rises at the rules' totals, and traits are earned. `kinds` says on what
 * ground and with what kinds of formation, for the traits that ask.
 */
export function generalLearns(rules: OperationRules, general: General, attacking: number, defending: number, kinds: readonly FoughtKind[] = []): void {
  if (!rules.skillHours && !rules.traits) return;
  if (attacking > 0) general.attackHours = Math.min(MAX_BATTLE_HOURS, (general.attackHours ?? 0) + attacking);
  if (defending > 0) general.defenceHours = Math.min(MAX_BATTLE_HOURS, (general.defenceHours ?? 0) + defending);
  const attack = general.attackHours ?? 0, defence = general.defenceHours ?? 0;
  const steps = rules.skillHours ?? [];
  while (general.skill >= 1 && general.skill <= steps.length && attack + defence >= steps[general.skill - 1]!) general.skill++;
  if (!rules.traits) return;
  for (const id of Object.keys(rules.traits).sort()) {
    const trait = rules.traits[id]!;
    if (general.traits?.includes(id)) continue;
    if (trait.ground || trait.unitTypes) {
      let more = 0;
      for (const kind of kinds) if (traitApplies(trait, kind)) more += (trait.earn === 'defence' ? 0 : kind.attacking) + (trait.earn === 'attack' ? 0 : kind.defending);
      if (more > 0) (general.traitHours ??= {})[id] = Math.min(MAX_BATTLE_HOURS, (general.traitHours?.[id] ?? 0) + more);
    }
    if (traitHoursOf(general, id, trait) < trait.hours) continue;
    general.traits = [...(general.traits ?? []), id].sort();
    // The count has done its work.
    if (general.traitHours) { delete general.traitHours[id]; if (Object.keys(general.traitHours).length === 0) delete general.traitHours; }
  }
}

/** What a formation's battle experience adds to its attack and defence, in thousandths. */
export function experienceBonusMilli(combat: { experience?: { maxBonusMilli: number } }, unit: { experienceMilli?: number }): number {
  return combat.experience ? Math.floor(((unit.experienceMilli ?? 0) * combat.experience.maxBonusMilli) / MILLI) : 0;
}

export function planningMaxMilli(rules: OperationRules, army: ArmyState): number {
  return rules.planningMaxMilli + Math.max(0, army.general.skill - 1) * rules.planningMaxPerSkillMilli;
}

export function planningDailyMilli(rules: OperationRules, army: ArmyState): number {
  return rules.planningDailyMilli + Math.max(0, army.general.skill - 1) * rules.planningDailyPerSkillMilli;
}

/** Who holds each province, by province number. Worked out once per round of orders. */
export function holders(state: GameState, land: LandData): CountryId[] {
  return holdersOf(state, land);
}

/** A place where a country's ground touches another's: its province, the other's, and who holds that. */
export interface Contact {
  own: ProvinceId;
  foe: ProvinceId;
  enemy: CountryId;
}

/** Every place a country's ground touches ground held by another country, in province order. */
export function contactsOf(land: LandData, held: CountryId[], country: CountryId): Contact[] {
  const out: Contact[] = [];
  for (let p = 1; p < held.length; p++) {
    if (held[p] !== country) continue;
    for (const n of land.neighbours[p]!) {
      const h = held[n]!;
      if (h !== '' && h !== country) out.push({ own: p, foe: n, enemy: h });
    }
  }
  return out;
}

/**
 * Places where ground of an ally or subject touches an enemy of `country` that `country` cannot face
 * from its home ground (the ground joined to its capital): there its armies fight that enemy beside
 * the ally, as the British did in France in 1939 and the Italians in Russia in 1942. In province
 * order. `own` is the country's own contacts.
 */
export function alliedContacts(state: GameState, land: LandData, held: readonly CountryId[], country: CountryId, own: readonly Contact[], friends: ReadonlySet<CountryId> = friendsOf(state, country), edges?: readonly ProvinceId[]): Contact[] {
  if (friends.size <= 1) return [];
  const enemies = new Set(foesOf(state, country));
  if (enemies.size === 0) return [];
  // The enemies it already faces from home ground need no ally's help.
  const capital = state.countries[country]?.capital ?? 0;
  const home = new Uint8Array(held.length);
  if (own.length > 0 && capital > 0 && held[capital] === country) {
    home[capital] = 1;
    const queue = [capital];
    while (queue.length > 0) for (const n of land.neighbours[queue.pop()!]!) if (!home[n] && held[n] === country) { home[n] = 1; queue.push(n); }
  }
  // Except where one of its armies was given a sector on the ally's ground: it stands there beside
  // the ally against any enemy, as the French and British armies moved up into Belgium in May 1940.
  const forward = new Set<string>();
  for (const id in state.armies) {
    const a = state.armies[id]!;
    if (a.owner === country && a.plan === 'front') for (const s of a.sector) if (state.states[s]?.owner !== country) forward.add(s);
  }
  const all = new Set(enemies);
  for (const c of own) if (home[c.own]) enemies.delete(c.enemy);
  if (enemies.size === 0 && forward.size === 0) return [];
  const out: Contact[] = [];
  const count = edges ? edges.length : held.length;
  let last: CountryId = country, isFriend = false;
  for (let i = edges ? 0 : 1; i < count; i++) {
    const p = edges ? edges[i]! : i;
    const h = held[p]!;
    if (h !== last) { last = h; isFriend = h !== country && friends.has(h); }
    if (!isFriend) continue;
    const facing = forward.has(land.state[p]!) ? all : enemies;
    if (facing.size === 0) continue;
    for (const n of land.neighbours[p]!) if (facing.has(held[n]!)) out.push({ own: p, foe: n, enemy: held[n]! });
  }
  return out;
}

/** The provinces with a neighbour somebody else holds, in ID order: the only ones two countries can face each other from. */
function edgesOf(land: LandData, held: readonly CountryId[]): ProvinceId[] {
  const out: ProvinceId[] = [];
  for (let p = 1; p < held.length; p++) {
    const h = held[p], near = land.neighbours[p]!;
    for (let i = 0; i < near.length; i++) if (held[near[i]!] !== h) { out.push(p); break; }
  }
  return out;
}

/** Every place an army of `country` may face an enemy from: its own ground's contacts, then its allies' (`alliedContacts`). */
export function armyContacts(state: GameState, land: LandData, held: readonly CountryId[], country: CountryId, own?: readonly Contact[], friends?: ReadonlySet<CountryId>, edges?: readonly ProvinceId[]): Contact[] {
  const mine = own ?? contactsOf(land, held as CountryId[], country);
  const allied = alliedContacts(state, land, held, country, mine, friends, edges);
  return allied.length > 0 ? [...mine, ...allied] : [...mine];
}

/** `contactsOf` for several countries in one pass over the map, in the same order. */
function contactsOfMany(land: LandData, held: CountryId[], countries: ReadonlySet<CountryId>): Map<CountryId, Contact[]> {
  const out = new Map<CountryId, Contact[]>();
  for (const c of countries) out.set(c, []);
  for (let p = 1; p < held.length; p++) {
    const country = held[p]!;
    const list = out.get(country);
    if (!list) continue;
    for (const n of land.neighbours[p]!) {
      const h = held[n]!;
      if (h !== '' && h !== country) list.push({ own: p, foe: n, enemy: h });
    }
  }
  return out;
}

/** The part of a country's contacts that makes up an army's front. */
export function frontContacts(state: GameState, land: LandData, army: ArmyState, contacts: readonly Contact[]): Contact[] {
  const sector = army.sector.length > 0 ? new Set(army.sector) : null;
  return contacts.filter((c) =>
    (army.enemy === '' ? atWar(state, army.owner, c.enemy) : c.enemy === army.enemy) &&
    (!sector || sector.has(land.state[c.own]!) || sector.has(land.state[c.foe]!)),
  );
}

/** Hops from a province to every other over land, up to a depth; -1 beyond it. */
export function hopsFrom(land: LandData, from: ProvinceId, depth: number): Int32Array {
  const dist = new Int32Array(land.neighbours.length).fill(-1);
  if (!land.neighbours[from]) return dist;
  dist[from] = 0;
  let frontier = [from];
  for (let d = 1; d <= depth && frontier.length > 0; d++) {
    const next: ProvinceId[] = [];
    for (const at of frontier) {
      for (const n of land.neighbours[at]!) {
        if (dist[n] === -1) { dist[n] = d; next.push(n); }
      }
    }
    frontier = next;
  }
  return dist;
}

/**
 * Hops to a target, kept between rounds. The map never changes, so neither does the answer:
 * this is a cache of fixed facts about the map, not game state, and is the same on every machine.
 */
const hopCache = new WeakMap<LandData, Map<number, Int32Array>>();
export function targetHopsOf(land: LandData, target: ProvinceId, depth: number): Int32Array {
  let cache = hopCache.get(land);
  if (!cache) { cache = new Map(); hopCache.set(land, cache); }
  const key = target * 1000 + depth;
  let hops = cache.get(key);
  if (!hops) {
    if (cache.size >= 64) cache.clear();
    hops = hopsFrom(land, target, depth);
    cache.set(key, hops);
  }
  return hops;
}

/** What an army means to do: where its formations should stand, and the attacks to make. Shown to the player and carried out by `runOperations`. */
export interface OperationPicture {
  army: ArmyId;
  /** The provinces the army holds, in order, and the contacts along them. */
  front: ProvinceId[];
  contacts: Contact[];
  /** For a spearhead: the front provinces it attacks from. */
  spearhead: ProvinceId[];
  /** For a spearhead: the enemy province it is massed against. */
  focus?: ProvinceId;
  /** Formations wanted on each front province, matching `front`. */
  wanted: number[];
  /** Formations held back in reserve because the front's states cannot feed more (`runOperations`). */
  reserve?: number;
}

/** Whether one list of numbers sorts before another, first difference deciding. */
const lexLess = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
};

const far = (dist: Int32Array | undefined, p: ProvinceId) => {
  const d = dist ? dist[p]! : -1;
  return d < 0 ? 1 << 20 : d;
};

/** Works out an army's line and how its formations should spread along it. */
/** Provinces an army's formations can reach over their own side's ground (their country's and its allies'), by province number. */
export function reachOf(state: GameState, land: LandData, army: ArmyState, held: CountryId[], side: ReadonlySet<CountryId> = friendsOf(state, army.owner)): Uint8Array {
  const seen = new Uint8Array(land.neighbours.length);
  const queue: ProvinceId[] = [];
  for (const id of army.units) {
    const p = state.units[id]?.province;
    if (p !== undefined && !seen[p]) { seen[p] = 1; queue.push(p); }
  }
  while (queue.length > 0) {
    const at = queue.pop()!;
    for (const n of land.neighbours[at]!) if (!seen[n] && side.has(held[n]!)) { seen[n] = 1; queue.push(n); }
  }
  return seen;
}

/** `reach`, when given, leaves out parts of the line the army cannot get to. */
export function operationPicture(state: GameState, land: LandData, army: ArmyState, held: CountryId[], contacts: readonly Contact[], targetHops?: Int32Array, reach?: Uint8Array, foreign?: ProvinceCounts, room?: (stateId: string) => number, ways?: WayWeights): OperationPicture {
  const picture = linePicture(state, land, army, held, contacts, targetHops, reach, foreign, ways);
  if (room) capBySupply(land, picture, army.units.length, room, army.executing === true, land.rules.operations?.attackSurgeMilli);
  return picture;
}

/**
 * No more of the army's formations on a state's part of the line than the state can feed (`room`,
 * after the country's other formations there), keeping at least one on each front province that
 * had one: the rest stand back in reserve. Massed on one state of the border, an army starved and
 * wasted away before it ever attacked (Germany's west front over the winter of 1939-40).
 */
function capBySupply(land: LandData, picture: OperationPicture, n: number, room: (stateId: string) => number, attacking: boolean, surgeMilli?: number): void {
  const byState = new Map<string, number[]>();
  picture.front.forEach((p, i) => {
    const id = land.state[p]!;
    const list = byState.get(id);
    if (list) list.push(i);
    else byState.set(id, [i]);
  });
  for (const id of [...byState.keys()].sort()) {
    const list = byState.get(id)!;
    const least = list.reduce((k, i) => k + (picture.wanted[i]! > 0 ? 1 : 0), 0);
    // An attacking army may mass past what the state feeds, by attackSurgeMilli, for the short time an attack lasts.
    const feeds = attacking && surgeMilli !== undefined ? Math.floor((Math.max(0, room(id)) * surgeMilli) / MILLI) : room(id);
    let over = list.reduce((k, i) => k + picture.wanted[i]!, 0) - Math.max(least, feeds);
    // Taken from the most crowded province first (ties: the lower province number), never below one,
    // and from the spearhead only once the rest of the line is down to one each: the main effort is
    // the last to be thinned. While the army attacks, not at all: an attack is massed for a short
    // time, whatever the roads behind it carry. (Before, an attacking army still thinned every
    // province outside its spearhead, so a broad-front army, which has none, stood a third of its
    // formations back in reserve and marched them about behind the line: Germany against France
    // in 1940 had 44 of 126 formations near the border and took nothing.)
    const head = new Set(picture.spearhead);
    for (const fromHead of attacking && surgeMilli === undefined ? [] : [false, true]) {
      while (over > 0) {
        let at = -1;
        for (const i of list) if (head.has(picture.front[i]!) === fromHead && picture.wanted[i]! > 1 && (at < 0 || picture.wanted[i]! > picture.wanted[at]! || (picture.wanted[i] === picture.wanted[at] && picture.front[i]! < picture.front[at]!))) at = i;
        if (at < 0) break;
        picture.wanted[at]!--;
        over--;
      }
    }
  }
  const placed = picture.wanted.reduce((a, b) => a + b, 0);
  if (placed < n) picture.reserve = n - placed;
}

function linePicture(state: GameState, land: LandData, army: ArmyState, held: CountryId[], contacts: readonly Contact[], targetHops?: Int32Array, reach?: Uint8Array, foreign?: ProvinceCounts, ways?: WayWeights): OperationPicture {
  const rules = land.rules.operations;
  const picture: OperationPicture = { army: army.id, front: [], contacts: [], spearhead: [], wanted: [] };
  if (army.plan === 'front') {
    picture.contacts = frontContacts(state, land, army, contacts);
    picture.front = [...new Set(picture.contacts.map((c) => c.own))].sort((a, b) => a - b);
  } else if (army.plan === 'line') {
    picture.front = army.line.filter((p) => held[p] === army.owner);
  }
  if (reach) {
    picture.front = picture.front.filter((p) => reach[p]);
    picture.contacts = picture.contacts.filter((c) => reach[c.own]);
  }
  const front = picture.front;
  if (front.length === 0 || !rules) return picture;
  // How hard each province is pressed: enemy formations next door, worked out once.
  const enemiesNear = new Map<ProvinceId, number>();
  if (picture.contacts.length > 0) {
    const count = foreign ?? foreignUnitsAt(state, army.owner);
    for (const c of picture.contacts) enemiesNear.set(c.own, (enemiesNear.get(c.own) ?? 0) + (count.get(c.foe) ?? 0));
  }
  let weights = front.map(() => 1);
  if (army.plan === 'front' && army.target > 0 && (army.style === 'spearhead' || rules.focus?.broadShareMilli) && targetHops) {
    // The front provinces whose way into enemy ground costs least: nearest the target, and (with
    // `spearheadHopFormations`) least strongly held, so the main effort goes round a fortified line.
    const best = new Map<ProvinceId, number>();
    const cost = wayCost(state, land, army.owner, targetHops, ways);
    for (const c of picture.contacts) best.set(c.own, Math.min(best.get(c.own) ?? Number.MAX_SAFE_INTEGER, cost(c.foe)));
    if (rules.focus) {
      let aim = 0, least = Number.MAX_SAFE_INTEGER, kept = Number.MAX_SAFE_INTEGER;
      // A broad front has a point of main effort too, but not where another army of the country has its own already.
      const broad = army.style !== 'spearhead';
      const taken = new Set<ProvinceId>();
      if (broad) for (const id in state.armies) { const a = state.armies[id]!; if (a.id !== army.id && a.owner === army.owner && a.focus) taken.add(a.focus); }
      const open = broad && picture.contacts.some((c) => !taken.has(c.foe));
      // What it costs to gather there: formations of the army that would still have to walk to stand next to it.
      const gather = rules.focus.marchMilli ?? 0;
      const beside = new Map<ProvinceId, number>();
      if (gather > 0) {
        const at = new Map<ProvinceId, number>();
        for (const id of army.units) { const p = state.units[id]!.province; at.set(p, (at.get(p) ?? 0) + 1); }
        for (const c of picture.contacts) beside.set(c.foe, (beside.get(c.foe) ?? 0) + (at.get(c.own) ?? 0));
      }
      const wantedThere = Math.ceil((army.units.length * (broad ? rules.focus.broadShareMilli! : rules.focus.shareMilli)) / MILLI);
      const short = (foe: ProvinceId) => Math.max(0, wantedThere - (beside.get(foe) ?? 0)) * gather;
      for (const c of picture.contacts) {
        if (open && taken.has(c.foe)) continue;
        const n = cost(c.foe) + short(c.foe);
        if (c.foe === army.focus) kept = n;
        if (n < least || (n === least && c.foe < aim)) { least = n; aim = c.foe; }
      }
      if (kept < Number.MAX_SAFE_INTEGER && Math.floor((kept * (MILLI - rules.focus.switchMilli)) / MILLI) <= least) aim = army.focus!;
      picture.focus = aim;
      picture.spearhead = front.filter((p) => land.neighbours[p]!.includes(aim)).sort((a, b) => best.get(a)! - best.get(b)! || a - b).slice(0, rules.spearheadProvinces).sort((a, b) => a - b);
      return massOnHead(picture, army.units.length, broad ? rules.focus.broadShareMilli! : rules.focus.shareMilli, enemiesNear);
    }
    picture.spearhead = [...front].sort((a, b) => best.get(a)! - best.get(b)! || a - b).slice(0, rules.spearheadProvinces).sort((a, b) => a - b);
    weights = front.map((p) => (picture.spearhead.includes(p) ? rules.spearheadWeight : 1));
  }
  const n = army.units.length;
  if (n < front.length) {
    // Too few to cover it all: the most pressed provinces first, then those nearest the target.
    const order = front.map((p, i) => i).sort((a, b) =>
      weights[b]! - weights[a]! || (enemiesNear.get(front[b]!) ?? 0) - (enemiesNear.get(front[a]!) ?? 0) || far(targetHops, front[a]!) - far(targetHops, front[b]!) || front[a]! - front[b]!);
    picture.wanted = front.map(() => 0);
    for (let k = 0; k < n; k++) picture.wanted[order[k]!] = 1;
    return picture;
  }
  // Enough for all: one each, and the rest shared out by weight, the remainder to the most pressed.
  const total = weights.reduce((a, b) => a + b, 0);
  const spare = n - front.length;
  picture.wanted = weights.map((w) => 1 + Math.floor((spare * w) / total));
  let left = n - picture.wanted.reduce((a, b) => a + b, 0);
  const order = front.map((p, i) => i).sort((a, b) => weights[b]! - weights[a]! || (enemiesNear.get(front[b]!) ?? 0) - (enemiesNear.get(front[a]!) ?? 0) || front[a]! - front[b]!);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) picture.wanted[order[k]!]! += 1;
  return picture;
}

/** The spearhead's places: a share of the army evenly round its point of main effort, then one on each other front province, the most pressed first, and whatever is left at the head too. */
function massOnHead(picture: OperationPicture, n: number, shareMilli: number, enemiesNear: ReadonlyMap<ProvinceId, number>): OperationPicture {
  const head = new Set(picture.spearhead);
  picture.wanted = picture.front.map(() => 0);
  const heads = picture.front.map((_, i) => i).filter((i) => head.has(picture.front[i]!));
  const rest = picture.front.map((_, i) => i).filter((i) => !head.has(picture.front[i]!)).sort((a, b) => (enemiesNear.get(picture.front[b]!) ?? 0) - (enemiesNear.get(picture.front[a]!) ?? 0) || picture.front[a]! - picture.front[b]!);
  const cover = Math.min(rest.length, n - Math.ceil((n * shareMilli) / MILLI));
  for (const i of rest.slice(0, cover)) picture.wanted[i] = 1;
  for (let k = 0; k < n - cover; k++) picture.wanted[heads[k % heads.length]!]!++;
  return picture;
}

/** What `wayCost` works out about the enemy's formations, kept for one round of orders and shared by a country's armies. */
interface WayWeights {
  /** Formations by province, once somebody asks. */
  at?: Map<ProvinceId, UnitState[]>;
  /** By country on the way: what holds each enemy province, weighed by forts and ground. */
  held: Map<CountryId, Map<ProvinceId, number>>;
}

/**
 * What it costs a spearhead to go in at an enemy province: its distance from the target in hops,
 * each worth `spearheadHopFormations` formations, plus the formations holding it, each weighed by
 * the state's forts and the ground (in thousandths of a formation). Without the rule: hops alone.
 */
function wayCost(state: GameState, land: LandData, owner: CountryId, targetHops: Int32Array, ways: WayWeights = { held: new Map() }): (foe: ProvinceId) => number {
  const per = land.rules.operations?.spearheadHopFormations;
  if (per === undefined) return (foe) => far(targetHops, foe);
  const fort = land.rules.combat.fortDefencePerLevelMilli ?? 0;
  let held = ways.held.get(owner)!;
  if (!held) ways.held.set(owner, (held = new Map()));
  return (foe) => {
    let weight = held.get(foe);
    if (weight === undefined) {
      let at = ways.at;
      if (!at) {
        // Formations by province, once (a sum below, so the order does not matter).
        ways.at = at = new Map();
        for (const id in state.units) {
          const u = state.units[id]!;
          const list = at.get(u.province);
          if (list) list.push(u);
          else at.set(u.province, [u]);
        }
      }
      const region = state.states[land.state[foe] ?? ''];
      const ground = land.terrainRules.terrain[land.terrain[foe]!]?.defenceMilli ?? 0;
      let n = 0;
      for (const u of at.get(foe) ?? []) {
        if (u.owner === owner || !atWar(state, owner, u.owner)) continue;
        n += Math.floor((u.strengthMilli * Math.max(0, MILLI + ground + (region?.owner === u.owner ? (region.forts ?? 0) * fort : 0))) / MILLI);
      }
      held.set(foe, (weight = n));
    }
    return far(targetHops, foe) * per * MILLI + weight;
  };
}

/** Counts by province: a `Map` or anything that answers `get` the same way. */
export interface ProvinceCounts { get(province: ProvinceId): number | undefined }

/** Formations of every other country, by the province they stand in. */
export function foreignUnitsAt(state: GameState, country: CountryId): Map<ProvinceId, number> {
  const count = new Map<ProvinceId, number>();
  for (const id in state.units) {
    const u = state.units[id]!;
    if (u.owner !== country) count.set(u.province, (count.get(u.province) ?? 0) + 1);
  }
  return count;
}

/**
 * `foreignUnitsAt` for many countries from one pass over the formations: every formation by
 * province, less the country's own. Gives the same counts, without looping over every formation
 * once per country.
 */
function foreignCounter(state: GameState): (country: CountryId) => ProvinceCounts {
  const all = new Map<ProvinceId, number>();
  const own = new Map<CountryId, Map<ProvinceId, number>>();
  for (const id in state.units) {
    const u = state.units[id]!;
    all.set(u.province, (all.get(u.province) ?? 0) + 1);
    let mine = own.get(u.owner);
    if (!mine) own.set(u.owner, (mine = new Map()));
    mine.set(u.province, (mine.get(u.province) ?? 0) + 1);
  }
  return (country) => {
    const mine = own.get(country);
    return { get: (p) => { const n = all.get(p); return n === undefined ? undefined : n - (mine?.get(p) ?? 0); } };
  };
}

/** The states within `steps` states of these, themselves included. */
function statesWithin(land: LandData, from: ReadonlySet<string>, steps: number): Set<string> {
  const out = new Set(from);
  let edge = [...from];
  for (let i = 0; i < steps && edge.length > 0; i++) {
    const next: string[] = [];
    for (const id of edge) for (const n of land.stateNeighbours[land.stateIndex[id]!]!) {
      const at = land.stateIds[n]!;
      if (!out.has(at)) { out.add(at); next.push(at); }
    }
    edge = next;
  }
  return out;
}

/** The nearest province with room, by hops over the army's own ground, from where a formation stands. */
/** Marks for one search at a time, reused between searches: a province is seen when its mark is the search's number. */
interface SearchMarks { mark: Int32Array; round: number }

function nearestOpening(land: LandData, held: CountryId[], side: ReadonlySet<CountryId>, from: ProvinceId, open: Map<ProvinceId, number>, marks?: SearchMarks): ProvinceId {
  if ((open.get(from) ?? 0) > 0) return from;
  const m = marks ?? { mark: new Int32Array(land.neighbours.length), round: 0 };
  const round = ++m.round;
  const seen = { has: (p: ProvinceId) => m.mark[p] === round, add: (p: ProvinceId) => { m.mark[p] = round; } };
  seen.add(from);
  let frontier = [from];
  for (let d = 0; d < 80 && frontier.length > 0; d++) {
    const next: ProvinceId[] = [];
    let found = 0;
    for (const at of frontier) {
      for (const n of land.neighbours[at]!) {
        if (seen.has(n) || !side.has(held[n]!)) continue;
        seen.add(n);
        if ((open.get(n) ?? 0) > 0 && (found === 0 || n < found)) found = n;
        next.push(n);
      }
    }
    if (found) return found;
    frontier = next;
  }
  // No opening can be reached over home ground (an exclave, say): stay put.
  return 0;
}

/**
 * Who goes to which open place on the line: the nearest pair first, then the next nearest, over the
 * whole army. Formations with no place (`must`) take any open one; those already standing on the line
 * (`may`) leave it only for a place nobody covers, and only when none without a place is as near.
 * (Before, formations chose in the order they were raised: the first in the list walked to the gap,
 * however far off, past others standing beside it, and the next then filled the hole it had left.)
 */
export function fillNearest(land: LandData, held: readonly CountryId[], side: ReadonlySet<CountryId>, must: readonly UnitState[], may: readonly UnitState[], open: ReadonlyMap<ProvinceId, number>, covered: ReadonlySet<ProvinceId>, marks: SearchMarks): Map<UnitId, ProvinceId> {
  const out = new Map<UnitId, ProvinceId>();
  const places = [...open.keys()].filter((p) => open.get(p)! > 0 && (must.length > 0 || !covered.has(p))).sort((a, b) => a - b);
  if (places.length === 0 || must.length + may.length === 0) return out;
  const at = new Map<ProvinceId, { u: UnitState; settled: boolean }[]>();
  for (const [list, settled] of [[must, false], [may, true]] as const) for (const u of list) {
    const here = at.get(u.province);
    if (here) here.push({ u, settled });
    else at.set(u.province, [{ u, settled }]);
  }
  const pairs: { d: number; settled: boolean; u: UnitState; p: ProvinceId }[] = [];
  for (const p of places) {
    const round = ++marks.round;
    marks.mark[p] = round;
    let ring = [p], found = 0;
    for (let d = 0; d < 80 && ring.length > 0 && found < at.size; d++) {
      const next: ProvinceId[] = [];
      for (const q of ring) {
        const here = at.get(q);
        if (here) { found++; for (const h of here) if (!h.settled || !covered.has(p)) pairs.push({ d, settled: h.settled, u: h.u, p }); }
        for (const n of land.neighbours[q]!) if (marks.mark[n] !== round && side.has(held[n]!)) { marks.mark[n] = round; next.push(n); }
      }
      ring = next;
    }
  }
  pairs.sort((a, b) => a.d - b.d || (a.settled ? 1 : 0) - (b.settled ? 1 : 0) || a.p - b.p || (a.u.id < b.u.id ? -1 : 1));
  const left = new Map(open), filled = new Set(covered);
  for (const { settled, u, p } of pairs) {
    if (out.has(u.id) || left.get(p)! <= 0 || (settled && filled.has(p))) continue;
    out.set(u.id, p);
    left.set(p, left.get(p)! - 1);
    filled.add(p);
  }
  return out;
}

/** The nearest province of the country's own, from `from`, in a state that `fits`; 0 when none is in reach. */
function nearestRoom(land: LandData, held: CountryId[], country: CountryId, from: ProvinceId, fits: (stateId: string) => boolean, marks: SearchMarks, depth = 20): ProvinceId {
  const round = ++marks.round;
  marks.mark[from] = round;
  let frontier = [from];
  for (let d = 0; d < depth && frontier.length > 0; d++) {
    const next: ProvinceId[] = [];
    let found = 0;
    for (const at of frontier) {
      for (const n of land.neighbours[at]!) {
        if (marks.mark[n] === round || held[n] !== country) continue;
        marks.mark[n] = round;
        if (fits(land.state[n]!) && (found === 0 || n < found)) found = n;
        next.push(n);
      }
    }
    if (found) return found;
    frontier = next;
  }
  return 0;
}

/** Sends a formation to a place on the line by the quickest way over its own side's ground. */
function march(state: GameState, land: LandData, unit: UnitState, to: ProvinceId, held?: readonly CountryId[], standing?: Map<ProvinceId, UnitState[]>): boolean {
  // A formation preparing a landing waits at its port.
  if (to === unit.province || state.landings?.some((l) => l.unit === unit.id)) return false;
  const path = findPath(state, land, unit.owner, unit.formation, unit.province, to, 'friendly');
  if (!path || path.length === 0) return false;
  // Carrying on towards the same next province keeps the ground already covered.
  if (unit.path[0] !== path[0]) unit.progressMilli = 0;
  unit.path = path;
  unit.planned = true;
  // A long way over its own ground goes by train, as far as the train runs (src/sim/land.ts).
  const rail = land.rules.redeploy && path.length >= land.rules.redeploy.minSteps ? railStepsOf(state, land, unit.owner, path, held, standing) : 0;
  if (rail >= (land.rules.redeploy?.minSteps ?? 1)) {
    if ((unit.railSteps ?? 0) === 0 && unit.progressMilli > 0) unit.progressMilli = 0;
    unit.railSteps = rail;
  }
  else delete unit.railSteps;
  setMarching(state, unit.id, true);
  return true;
}

/**
 * One round of orders for every army with a plan. Runs every few hours.
 * Only formations standing still get new orders, so a march or an attack under way is
 * never cut short, and a formation the player sends somewhere by hand comes back to its
 * place in the plan once it gets there.
 */
export function runOperations(state: GameState, land: LandData): void {
  const rules = land.rules.operations;
  if (!rules) return;
  // Between the computer's own rounds only the armies of countries people play are looked at.
  const everyones = rules.computerEveryHours === undefined || state.hour % rules.computerEveryHours === 0;
  const ids = sortedIds(state.armies).filter((id) => everyones || isPlayer(state, state.armies[id]!.owner));
  if (ids.length === 0) return;
  const held = holders(state, land);
  const contactsByCountry = new Map<CountryId, Contact[]>();
  // Who is already heading where, so attacks are counted once.
  let committed: Map<ProvinceId, number> | undefined;
  let standing: Map<ProvinceId, UnitState[]> | undefined;
  // Formations lost or changed hands leave their armies first; nothing below changes who owns what.
  for (const id of ids) {
    const army = state.armies[id]!;
    army.units = army.units.filter((u) => state.units[u]?.owner === army.owner);
  }
  // Worked out once for the round: formations do not change province or army while orders are given.
  let armies: Map<UnitId, ArmyState> | undefined;
  const foreignByOwner = new Map<CountryId, ProvinceCounts>();
  let foreignOf: ((country: CountryId) => ProvinceCounts) | undefined;
  // What holds the ways into enemy ground: also the same for every army of a country this round.
  const ways: WayWeights = { held: new Map() };
  let marks: SearchMarks | undefined;
  // Each country's side: itself and the allies and subjects whose ground its armies may use.
  const sideOf = friendsFinder(state);
  // Formations of each country by the state they stand in or are bound for, and what each state can feed.
  const loads = new Map<CountryId, Map<string, number>>();
  const capacity = new Map<string, number>();
  // Countries with no state left that has room this round: their reserve stops looking.
  const noRoom = new Set<CountryId>();
  // Where each country on the offensive may turn in to cut enemies off, and where its enemies stand: worked out once per round.
  const rings = new Map<CountryId, ReadonlySet<ProvinceId>>();
  const stands = new Map<CountryId, ReadonlySet<ProvinceId>>();
  let placed: ReturnType<typeof formationsAt> | undefined;
  let soil: (CountryId | undefined)[] | undefined;
  // Which stretch of joined ground each province of a side lies in: worked out once for each country.
  const pieces = new Map<CountryId, Int32Array>();
  const piecesOf = (country: CountryId) => {
    let at = pieces.get(country);
    if (!at) pieces.set(country, (at = groundPieces(land, held, sideOf(country))));
    return at;
  };
  const standsOf = (country: CountryId) => {
    let at = stands.get(country);
    if (!at) stands.set(country, (at = enemyStands(state, country, (placed ??= formationsAt(state)))));
    return at;
  };
  // How far ahead of its slower formations each country's ground is, and the way back for those cut off.
  const leads = new Map<CountryId, Leads>();
  const leadsOf = (country: CountryId) => {
    let at = leads.get(country);
    if (!at) leads.set(country, (at = corridorLeads(state, land, country, held, rules.exploit!, (soil ??= soilOf(state, land)))));
    return at;
  };
  let forecast: ReturnType<typeof battleForecaster> | undefined;
  const oddsOf = (province: ProvinceId, coming: UnitState[], defenders: UnitState[]) => {
    if (rules.forecastOdds) {
      if (!forecast) {
        // Supply only for those who may meet in these battles: the countries attacking, and whoever stands next to their ground.
        const inWar = new Set<CountryId>();
        for (const other of ids) if (state.armies[other]!.executing) inWar.add(state.armies[other]!.owner);
        const attackers = new Set(inWar);
        for (const uid in state.units) {
          const u = state.units[uid]!;
          if (!inWar.has(u.owner) && land.neighbours[u.province]!.some((n) => attackers.has(held[n]!) && atWar(state, u.owner, held[n]!))) inWar.add(u.owner);
        }
        forecast = battleForecaster(state, land, inWar);
      }
      return forecast(province, coming, defenders);
    }
    const attack = estimatePower(state, land, coming, province, true, armies!, new Set(coming.map((m) => m.province)).size);
    return Math.floor((attack * MILLI) / Math.max(1, estimatePower(state, land, defenders, province, false, armies!)));
  };
  for (const id of ids) {
    const army = state.armies[id]!;
    if (army.invasion && runInvasion(state, land, army, held)) continue;
    if (army.plan === 'none' || army.units.length === 0) continue;
    let contacts = contactsByCountry.get(army.owner);
    if (!contacts) {
      // Every planning country's contacts at once, in one pass over the map.
      const owners = new Set<CountryId>();
      for (const other of ids) {
        const a = state.armies[other]!;
        if (a.plan !== 'none' && a.units.length > 0 && !contactsByCountry.has(a.owner)) owners.add(a.owner);
      }
      const edges = edgesOf(land, held);
      for (const [c, list] of contactsOfMany(land, held, owners)) contactsByCountry.set(c, armyContacts(state, land, held, c, list, sideOf(c), edges));
      contacts = contactsByCountry.get(army.owner)!;
    }
    // The objective taken: the offensive is over (or, for a pincer, the ring held).
    const ringHeld = atObjective(state, land, army, held);
    // The sector follows the army into enemy states it takes.
    if (army.plan === 'front' && army.sector.length > 0) growSector(state, land, army, rules.maxSectorStates, contacts);
    const targetHops = army.target > 0 ? targetHopsOf(land, army.target, rules.targetSearchDepth) : undefined;
    let foreign = foreignByOwner.get(army.owner);
    if (!foreign) foreignByOwner.set(army.owner, (foreign = (foreignOf ??= foreignCounter(state))(army.owner)));
    const side = sideOf(army.owner);
    // What each state can feed: the country's formations there or on their way, against its supply capacity.
    if (loads.size === 0) {
      // Counted once for every country (a sum, so the order does not matter).
      for (const id in state.units) {
        const u = state.units[id]!;
        let byState = loads.get(u.owner);
        if (!byState) loads.set(u.owner, (byState = new Map()));
        const at = land.state[u.path.length > 0 ? u.path[u.path.length - 1]! : u.province]!;
        byState.set(at, (byState.get(at) ?? 0) + 1);
      }
    }
    let load = loads.get(army.owner);
    if (!load) loads.set(army.owner, (load = new Map()));
    const feeds = (id: string) => {
      const key = `${army.owner}|${id}`;
      let n = capacity.get(key);
      if (n === undefined) capacity.set(key, (n = Math.floor(supplyCapacityMilli(state, land, army.owner, id) / MILLI)));
      return n;
    };
    const mine = new Map<string, number>();
    for (const uid of army.units) {
      const u = state.units[uid]!;
      const at = land.state[u.path.length > 0 ? u.path[u.path.length - 1]! : u.province]!;
      mine.set(at, (mine.get(at) ?? 0) + 1);
    }
    const countryLoad = load;
    // Only on the country's own ground: an army that waits massed at home starves for nothing, while
    // one advancing on enemy ground outruns its supply for a while, as armies did (Japan in China).
    // With attackSurgeMilli, enemy and allied ground is capped too, at the lower capacity it gives this
    // country: before, Germany massed 50 to 65 formations in one state of the Netherlands or Luxembourg
    // that fed 20 to 30, and its attackers fought at a third to half supply.
    const surge = rules.attackSurgeMilli;
    const room = land.rules.supply ? (id: string) => surge === undefined && state.states[id]?.owner !== army.owner ? Number.MAX_SAFE_INTEGER : feeds(id) - ((countryLoad.get(id) ?? 0) - (mine.get(id) ?? 0)) : undefined;
    const picture = operationPicture(state, land, army, held, contacts, targetHops, reachOf(state, land, army, held, side), foreign, room, ways);
    if (picture.focus) army.focus = picture.focus;
    else if (army.focus !== undefined) delete army.focus;
    if (picture.front.length === 0) {
      // The whole line is across the water from the army: it goes by ship.
      sailToLine(state, land, army, army.units.map((u) => state.units[u]!), wholeLine(state, land, army, held, contacts), held, side, (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }), piecesOf(army.owner));
      continue;
    }
    let units = army.units.map((u) => state.units[u]!);
    // Worn formations leave the front to rest on the fallback line, and come back once rested.
    if (army.fallback && rules.fallback) units = sendToFallback(state, land, army, units, held, rules.fallback, side);
    // Attacks first, from formations already in place, so their places count as kept.
    const attacking = new Set<UnitId>();
    const offensive = !ringHeld && army.plan === 'front' && army.executing && army.target > 0 && targetHops;
    if (offensive) {
      committed ??= commitments(state);
      standing ??= standingUnits(state);
      const contactsAt = new Map<ProvinceId, Contact[]>();
      for (const c of picture.contacts) {
        if (!atWar(state, army.owner, c.enemy)) continue;
        const list = contactsAt.get(c.own);
        if (list) list.push(c);
        else contactsAt.set(c.own, [c]);
      }
      const from = army.style === 'spearhead' ? new Set(picture.spearhead) : null;
      let headCost: ((foe: ProvinceId) => number) | undefined;
      armies ??= armyOfUnits(state);
      const defendersAt = (p: ProvinceId) => (standing!.get(p) ?? []).filter((d) => atWar(state, army.owner, d.owner));
      const plans = new Map<ProvinceId, UnitState[]>();
      let ring = rings.get(army.owner);
      if (!ring) rings.set(army.owner, (ring = rules.encircle ? encirclement(state, land, army.owner, held, rules.encircle, standsOf(army.owner), () => (placed ??= formationsAt(state))) : new Set()));
      const turnIn = ring;
      const mayAttack = (own: ProvinceId, foe: ProvinceId) => far(targetHops, foe) <= far(targetHops, own) || turnIn.has(foe);
      const leash = rules.exploit?.maxLead !== undefined ? leadsOf(army.owner) : undefined;
      /** Whether a formation may go in at a neighbouring enemy province: not too far ahead of the army, and back towards it when cut off. */
      const mayGo = (u: UnitState, foe: ProvinceId, sideways: boolean) => {
        if (leash) {
          const lead = leash.lead[u.province]!;
          if (lead === 0) return leash.back[foe]! > 0 && leash.back[foe]! < (leash.back[u.province]! || Number.MAX_SAFE_INTEGER);
          if (lead > rules.exploit!.maxLead! && isFast(state, land, u, rules.exploit!.fastKmPerDay)) return false;
        }
        return sideways ? turnIn.has(foe) : mayAttack(u.province, foe);
      };
      // No more go at one province than fight there at full strength: the rest crowd in for nothing.
      // Attackers from several sides fight on a wider front (flanking), so more of them fit.
      const free = land.rules.combat.stacking?.freeFormations ?? Number.MAX_SAFE_INTEGER;
      const flank = land.rules.combat.flanking;
      const sides = new Map<ProvinceId, number>();
      // Sides counted only where the army has formations to attack from.
      const standOn = new Set(units.map((u) => u.province));
      for (const c of picture.contacts) if (standOn.has(c.own)) sides.set(c.foe, (sides.get(c.foe) ?? 0) + 1);
      const crowdAt = (p: ProvinceId) => {
        // (Before, the wider front counted only against more than `free` defenders, so on a short
        // border most of the army stood crowded out behind three full provinces.)
        if (!flank || free === Number.MAX_SAFE_INTEGER) return free;
        const extra = Math.min(flank.maxExtraProvinces, Math.max(0, (sides.get(p) ?? 1) - 1));
        return free + Math.floor((free * flank.perProvinceMilli * extra) / MILLI);
      };
      // For the diary: what became of each formation of the army this round.
      const tell = noting();
      let fighting = 0, moving = 0, notReady = 0, behind = 0, crowded = 0, noWay = 0, refused = 0, attacked = 0;
      // Massed attacks (rules.massAttacks): the army looks for the point where all the formations
      // that can reach it give the best odds, sends them all in together, and looks again with
      // those left, as an attack was concentrated on a narrow front (Sedan, May 1940). Before, each
      // formation picked its own target, so the army split into small groups that each fell short
      // of the odds and waited: Germany against France held back 58% of its formation-rounds and
      // fought one to three battles at a time along the whole front.
      if (rules.massAttacks) {
        const ready: { u: UnitState; foes: ProvinceId[] }[] = [];
        for (const u of units) {
          if (u.path.length > 0) { if (tell) { const to = held[u.path[u.path.length - 1]!]!; if (to !== army.owner && atWar(state, army.owner, to)) fighting++; else moving++; } continue; }
          if (u.organisationMilli < rules.readyOrganisationMilli) { if (tell) notReady++; continue; }
          const ahead = !from || rules.wholeLineAttacks === true || from.has(u.province);
          const alone = leash !== undefined && leash.lead[u.province] === 0;
          if (!ahead && !alone && !(contactsAt.get(u.province) ?? []).some((c) => turnIn.has(c.foe))) { if (tell) behind++; continue; }
          const foes: ProvinceId[] = [];
          for (const c of contactsAt.get(u.province) ?? []) if (mayGo(u, c.foe, !ahead) && canEnter(state, land, u.owner, c.foe) && !foes.includes(c.foe)) foes.push(c.foe);
          if (foes.length === 0) { if (tell) noWay++; continue; }
          ready.push({ u, foes });
        }
        const punch = (u: UnitState) => Math.floor(((formationRule(state, land, u.formation)?.attack ?? 0) * u.strengthMilli) / MILLI);
        const candidates = [...new Set(ready.flatMap((r) => r.foes))].sort((a, b) => a - b);
        const taken = new Set<UnitId>();
        let full = false;
        // The search looks at the same groups again after each choice: their odds are worked out once.
        const known = new Map<string, number>();
        // The country's formations already on the way in, by the province they enter next (nobody sets off during the search).
        const entering = new Map<ProvinceId, UnitState[]>();
        for (const id of state.marching) {
          const m = state.units[id]!;
          if (m.owner !== army.owner || m.path.length === 0) continue;
          const list = entering.get(m.path[0]!);
          if (list) list.push(m);
          else entering.set(m.path[0]!, [m]);
        }
        const oddsFor = (foe: ProvinceId, group: UnitState[], defenders: UnitState[]) => {
          const key = `${foe}:${group.map((u) => u.id).join(',')}`;
          let odds = known.get(key);
          if (odds === undefined) known.set(key, (odds = oddsOf(foe, group, defenders)));
          return odds;
        };
        for (;;) {
          let best = 0, bestScore = -1, bestRatio = -1, bestFar = 0, bestGroup: UnitState[] = [];
          for (const foe of candidates) {
            const space = crowdAt(foe) - (committed.get(foe) ?? 0) - (plans.get(foe)?.length ?? 0);
            const can = ready.filter((r) => !taken.has(r.u.id) && r.foes.includes(foe)).map((r) => r.u);
            if (can.length === 0) continue;
            if (space <= 0) { full = true; continue; }
            const strongest = can.sort((a, b) => punch(b) - punch(a) || (a.id < b.id ? -1 : 1));
            let group = strongest.slice(0, space);
            const defenders = defendersAt(foe);
            let ratio = Number.MAX_SAFE_INTEGER;
            if (defenders.length > 0) {
              const onTheWay = entering.get(foe) ?? [];
              const coming = [...onTheWay, ...group];
              ratio = oddsFor(foe, coming, defenders);
              const deep = rules.forecastOdds && rules.deepAttackMilli ? space + Math.floor((crowdAt(foe) * (rules.deepAttackMilli - MILLI)) / MILLI) : 0;
              if (deep > space && strongest.length > space) {
                const more = strongest.slice(0, deep);
                const odds = oddsFor(foe, [...onTheWay, ...more], defenders);
                if (odds > ratio) { ratio = odds; group = more; }
              }
            }
            const hops = far(targetHops, foe);
            const score = defenders.length > 0 && turnIn.has(foe) ? Math.floor((ratio * rules.encircle!.preferMilli) / MILLI) : ratio;
            if (best === 0 || score > bestScore || (score === bestScore && (hops < bestFar || (hops === bestFar && foe < best)))) { best = foe; bestScore = score; bestRatio = ratio; bestFar = hops; bestGroup = group; }
          }
          if (best === 0 || (army.aggression !== 'bold' && bestRatio < rules.oddsMilli[army.aggression])) break;
          plans.set(best, bestGroup);
          for (const u of bestGroup) taken.add(u.id);
        }
        if (tell) for (const r of ready) if (!taken.has(r.u.id)) { if (full && plans.size === 0) crowded++; else refused++; }
      }
      for (const u of rules.massAttacks ? [] : units) {
        if (u.path.length > 0) { if (tell) { const to = held[u.path[u.path.length - 1]!]!; if (to !== army.owner && atWar(state, army.owner, to)) fighting++; else moving++; } continue; }
        if (u.organisationMilli < rules.readyOrganisationMilli) { if (tell) notReady++; continue; }
        if (from && !from.has(u.province)) { if (tell) behind++; continue; }
        let full = false;
        // Never attack away from the target. A spearhead drives straight at it; a broad
        // front leans on the weakest point that is no further away.
        let best = 0, bestKey: number[] = [];
        for (const c of contactsAt.get(u.province) ?? []) {
          if (!mayAttack(u.province, c.foe) || !canEnter(state, land, u.owner, c.foe)) continue;
          const load = (plans.get(c.foe)?.length ?? 0) + (committed.get(c.foe) ?? 0);
          if (load >= crowdAt(c.foe)) { full = true; continue; }
          const key = army.style === 'spearhead'
            ? [(headCost ??= wayCost(state, land, army.owner, targetHops, ways))(c.foe), defendersAt(c.foe).length, c.foe]
            : [state.states[land.state[c.foe] ?? '']?.forts ?? 0, defendersAt(c.foe).length, load, far(targetHops, c.foe), c.foe];
          if (best === 0 || lexLess(key, bestKey)) { best = c.foe; bestKey = key; }
        }
        if (best === 0) { if (tell) { if (full) crowded++; else noWay++; } continue; }
        const list = plans.get(best);
        if (list) list.push(u);
        else plans.set(best, [u]);
      }
      for (const target of [...plans.keys()].sort((a, b) => a - b)) {
        const group = plans.get(target)!;
        const defenders = defendersAt(target);
        if (defenders.length > 0 && army.aggression !== 'bold') {
          // Weigh the odds as a commander would: the strength that fits on the ground, both sides.
          const onTheWay = state.marching.map((id) => state.units[id]!).filter((m) => m.owner === army.owner && m.path[0] === target);
          const coming = [...onTheWay, ...group];
          if (oddsOf(target, coming, defenders) < rules.oddsMilli[army.aggression]) { if (tell) refused += group.length; continue; }
        }
        if (tell) attacked += group.length;
        for (const u of group) {
          u.path = rules.exploit ? driveOn(state, land, u, target, held, targetHops!, turnIn, rules.exploit, standsOf(army.owner), leash?.lead[u.province]) : [target];
          u.progressMilli = 0;
          u.planned = true;
          delete u.railSteps;
          setMarching(state, u.id, true);
          attacking.add(u.id);
          committed.set(target, (committed.get(target) ?? 0) + 1);
        }
      }
      // Exploitation: fast formations not yet rested enough to attack still pour into empty ground, two to a province.
      const drive = rules.exploit;
      if (drive) for (const u of units) {
        if (u.path.length > 0 || u.organisationMilli < drive.readyOrganisationMilli || !isFast(state, land, u, drive.fastKmPerDay)) continue;
        let into = 0;
        for (const c of contactsAt.get(u.province) ?? []) {
          if (standsOf(army.owner).has(c.foe) || !mayGo(u, c.foe, false) || (committed.get(c.foe) ?? 0) > 1 || !canEnter(state, land, u.owner, c.foe)) continue;
          if (into === 0 || far(targetHops, c.foe) < far(targetHops, into) || (far(targetHops, c.foe) === far(targetHops, into) && c.foe < into)) into = c.foe;
        }
        if (into === 0) continue;
        u.path = driveOn(state, land, u, into, held, targetHops, turnIn, drive, standsOf(army.owner), leash?.lead[u.province]);
        u.progressMilli = 0;
        u.planned = true;
        delete u.railSteps;
        setMarching(state, u.id, true);
        attacking.add(u.id);
        committed.set(into, (committed.get(into) ?? 0) + 1);
      }
      if (tell) note(state.hour, army.owner, army.id, 'exec.round', { units: units.length, attacked, fighting, refused, crowded, moving, notReady, behind, noWay, target: army.target });
    }
    // Then fill the line. Places taken by formations already there or on their way count first;
    // idle formations left over go to the nearest place still open.
    const open = new Map<ProvinceId, number>();
    picture.front.forEach((p, i) => open.set(p, picture.wanted[i]!));
    const take = (p: ProvinceId) => {
      const room = open.get(p) ?? 0;
      if (room <= 0) return false;
      open.set(p, room - 1);
      return true;
    };
    const spare: UnitState[] = [];
    // A spearhead's places at its point of main effort go to its fast formations first: those not
    // there yet have theirs kept for them, and march there before anyone else is sent anywhere.
    // (Before, places were filled in the order formations were raised, so Germany's tanks of May
    // 1940 stood one to a province along the whole front.)
    const point = picture.focus && rules.exploit ? new Set(picture.spearhead) : undefined;
    const quick = (u: UnitState) => point !== undefined && isFast(state, land, u, rules.exploit!.fastKmPerDay);
    let kept = 0;
    if (point) for (const u of units) if (!attacking.has(u.id) && u.path.length === 0 && quick(u) && !point.has(u.province)) kept++;
    const pointOpen = () => { let n = 0; for (const p of point!) n += Math.max(0, open.get(p) ?? 0); return n; };
    // A formation going in at the enemy still stands in its place until the battle is won, and holds
    // it (rules.attackersHold). (Before, an attack left its places open for the days it lasted, and the
    // rest of the army set off along the line to fill them.)
    const goingIn = (u: UnitState) => rules.attackersHold === true && u.path.length > 0 && !side.has(held[u.path[0]!]!);
    for (const u of units) {
      if (goingIn(u)) { take(u.province); continue; }
      if (attacking.has(u.id) || u.path.length === 0) continue;
      const to = u.path[u.path.length - 1]!;
      // Sent by the plan to a place on its own side that is no longer part of this front (the army
      // was given another theatre, or the line moved): sent again from where it is, rather than
      // walking on for weeks to the old place. A march ordered by hand is left alone.
      if (u.planned && side.has(held[to]!) && !open.has(to)) { spare.push(u); continue; }
      take(to);
    }
    const idle = units.filter((u) => !attacking.has(u.id) && u.path.length === 0);
    if (point) {
      const rush: UnitState[] = [];
      for (const u of idle) if (quick(u) && !(point.has(u.province) && take(u.province))) rush.push(u);
      for (const u of rush) {
        const places = new Map([...point].map((p) => [p, open.get(p) ?? 0] as const));
        const to = nearestOpening(land, held, side, u.province, places, (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }));
        if (to !== 0 && to !== u.province && march(state, land, u, to, held, land.rules.redeploy ? (standing ??= standingUnits(state)) : undefined)) { take(to); kept--; }
        else if (!take(u.province)) spare.push(u);
      }
      for (const u of idle) if (!quick(u) && !((!point.has(u.province) || pointOpen() > Math.max(0, kept)) && take(u.province))) spare.push(u);
    } else for (const u of idle) if (!take(u.province)) spare.push(u);
    // Formations and places are matched nearest first, over the whole army (rules.nearestFill): see fillNearest.
    if (rules.nearestFill) {
      const covered = new Set<ProvinceId>();
      for (const u of units) if (goingIn(u)) covered.add(u.province); else if (!attacking.has(u.id)) covered.add(u.path.length > 0 ? u.path[u.path.length - 1]! : u.province);
      const extra = new Map<ProvinceId, number>();
      const must: UnitState[] = [], may: UnitState[] = [];
      for (const u of spare) {
        const n = (extra.get(u.province) ?? 0) + 1;
        if (u.path.length > 0 || !open.has(u.province) || n > (rules.settleExtra ?? 0)) { must.push(u); continue; }
        extra.set(u.province, n);
        may.push(u);
      }
      const sent = fillNearest(land, held, side, must, may, open, covered, (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }));
      spare.length = 0;
      for (const u of must) {
        const to = sent.get(u.id);
        // (Resting in place counts as arrived; one still walking there carries on.)
        if (to === undefined) { spare.push(u); continue; }
        if (to === u.province) { u.path = []; u.progressMilli = 0; delete u.railSteps; setMarching(state, u.id, false); take(to); continue; }
        if (march(state, land, u, to, held, land.rules.redeploy ? (standing ??= standingUnits(state)) : undefined)) take(to);
        else spare.push(u);
      }
      for (const u of may) {
        const to = sent.get(u.id);
        if (to !== undefined && march(state, land, u, to, held, land.rules.redeploy ? (standing ??= standingUnits(state)) : undefined)) take(to);
      }
    } else // Formations already on the line stay there: they leave it only for a place nobody covers, or when
    // more than `settleExtra` too many stand in one province. (Before, the shares moved a little with
    // every province won or lost, and half of an army was always marching along the line.)
    if (rules.settleExtra !== undefined && spare.length > 0) {
      const covered = new Set<ProvinceId>();
      for (const u of units) if (goingIn(u)) covered.add(u.province); else if (!attacking.has(u.id)) covered.add(u.path.length > 0 ? u.path[u.path.length - 1]! : u.province);
      let gaps = 0;
      for (const [p, n] of open) if (n > 0 && !covered.has(p)) gaps++;
      const extra = new Map<ProvinceId, number>();
      const movers: UnitState[] = [];
      for (const u of spare) {
        const n = (extra.get(u.province) ?? 0) + 1;
        if (u.path.length > 0 || !open.has(u.province) || n > rules.settleExtra || movers.length < gaps) { movers.push(u); continue; }
        extra.set(u.province, n);
      }
      spare.length = 0;
      spare.push(...movers);
    }
    let left: UnitState[] = [];
    // Once every place on the line is taken, the rest need not search for one (the reserve).
    let openings = 0;
    for (const n of open.values()) openings += n;
    for (const u of spare) {
      if (openings <= 0) { left.push(u); continue; }
      const to = nearestOpening(land, held, side, u.province, open, (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }));
      if (to !== 0 && march(state, land, u, to, held, land.rules.redeploy ? (standing ??= standingUnits(state)) : undefined)) { take(to); openings--; }
      else left.push(u);
    }
    // The reserve: formations the line's states cannot feed wait where they are fed, or go back to
    // the nearest state of their own that has room.
    if (room && (picture.reserve ?? 0) > 0 && left.length > 0 && !noRoom.has(army.owner)) {
      const lineStates = new Set(picture.front.map((p) => land.state[p]!));
      const still: UnitState[] = [];
      let close: Set<string> | undefined, noBehind = false;
      for (const u of left) {
        if (u.path.length > 0) continue;
        const here = land.state[u.province]!;
        // Too far off to be of use: it waits in the nearest state behind the line that has room.
        if (rules.reserveWithin !== undefined && !(close ??= statesWithin(land, lineStates, rules.reserveWithin)).has(here) && !noBehind) {
          const to = nearestRoom(land, held, army.owner, u.province, (id) => !lineStates.has(id) && close!.has(id) && (countryLoad.get(id) ?? 0) < feeds(id), (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }), 80);
          if (to === 0) noBehind = true;
          else if (march(state, land, u, to, held, land.rules.redeploy ? (standing ??= standingUnits(state)) : undefined)) {
            countryLoad.set(here, (countryLoad.get(here) ?? 0) - 1);
            countryLoad.set(land.state[to]!, (countryLoad.get(land.state[to]!) ?? 0) + 1);
            continue;
          }
        }
        if (state.states[here]?.owner !== army.owner || (countryLoad.get(here) ?? 0) <= feeds(here)) continue;
        const to = noRoom.has(army.owner) ? 0 : nearestRoom(land, held, army.owner, u.province, (id) => !lineStates.has(id) && (countryLoad.get(id) ?? 0) < feeds(id), (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }));
        if (to === 0) noRoom.add(army.owner);
        if (to !== 0 && march(state, land, u, to, held, land.rules.redeploy ? (standing ??= standingUnits(state)) : undefined)) {
          countryLoad.set(here, (countryLoad.get(here) ?? 0) - 1);
          countryLoad.set(land.state[to]!, (countryLoad.get(land.state[to]!) ?? 0) + 1);
        } else still.push(u);
      }
      left = still;
    }
    // Places out of reach (across the sea, or beyond enemy ground) leave formations over:
    // they join the nearest part of the line they can reach.
    for (let round = 0; round < 3 && left.length > 0; round++) {
      const anywhere = new Map<ProvinceId, number>(picture.front.map((p) => [p, 1]));
      const still: UnitState[] = [];
      for (const u of left) {
        const to = nearestOpening(land, held, side, u.province, anywhere, (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }));
        if (to !== 0 && (to === u.province || march(state, land, u, to, held, land.rules.redeploy ? (standing ??= standingUnits(state)) : undefined))) anywhere.set(to, anywhere.get(to)! - 1);
        else still.push(u);
      }
      left = still;
    }
    // Formations that cannot walk to any part of the line sail to it.
    if (left.length > 0) sailToLine(state, land, army, left, wholeLine(state, land, army, held, contacts), held, side, (marks ??= { mark: new Int32Array(land.neighbours.length), round: 0 }), piecesOf(army.owner));
  }
}

const isFast = (state: GameState, land: LandData, u: UnitState, kmPerDay: number) => (formationRule(state, land, u.formation)?.speedKmPerDay ?? 0) >= kmPerDay;

interface Leads {
  /** By province of the country's own ground: 1 + hops from its slower formations or its side's own soil; 0 = cut off (or not its ground). */
  lead: Int32Array;
  /** By enemy or cut-off province: 1 + hops to ground that is not cut off; 0 = no way found within reach. */
  back: Int32Array;
}

/** See `exploit.maxLead`: how far each province a country holds is ahead of the ground its army has behind it. */
function corridorLeads(state: GameState, land: LandData, country: CountryId, held: readonly CountryId[], rule: NonNullable<OperationRules['exploit']>, soil: readonly (CountryId | undefined)[]): Leads {
  const lead = new Int32Array(land.neighbours.length), back = new Int32Array(land.neighbours.length);
  // The ground joined to home: the country's own soil, and what its side holds next to it.
  const side = friendsOf(state, country);
  const joined = new Uint8Array(land.neighbours.length);
  let ring: ProvinceId[] = [];
  for (let p = 1; p < land.neighbours.length; p++) {
    if (soil[p] !== held[p] || !side.has(held[p]!)) continue;
    joined[p] = 1;
    ring.push(p);
    lead[p] = 1;
  }
  for (let i = 0; i < ring.length; i++) for (const n of land.neighbours[ring[i]!]!) if (!joined[n] && side.has(held[n]!)) { joined[n] = 1; ring.push(n); }
  const home = ring;
  for (const id in state.units) {
    const u = state.units[id]!;
    if (u.owner === country && joined[u.province] && !isFast(state, land, u, rule.fastKmPerDay)) lead[u.province] = 1;
  }
  ring = home.filter((p) => lead[p] === 1);
  for (let i = 0; i < ring.length; i++) for (const n of land.neighbours[ring[i]!]!) if (joined[n] && lead[n] === 0) { lead[n] = lead[ring[i]!]! + 1; ring.push(n); }
  // The way back: out from the joined ground over enemy or cut-off ground, a dozen provinces at most.
  let edge = home;
  for (let d = 1; d <= 12 && edge.length > 0; d++) {
    const next: ProvinceId[] = [];
    for (const at of edge) for (const n of land.neighbours[at]!) if (!joined[n] && back[n] === 0) { back[n] = d + 1; next.push(n); }
    edge = next;
  }
  return { lead, back };
}

/** The owner of each province's state. */
function soilOf(state: GameState, land: LandData): (CountryId | undefined)[] {
  const out: (CountryId | undefined)[] = new Array(land.neighbours.length).fill(undefined);
  for (const id in state.states) for (const p of land.provincesOfState[id] ?? []) out[p] = state.states[id]!.owner;
  return out;
}

/** Numbers the stretches of a side's ground that hang together overland, from 1; 0 = not the side's. */
function groundPieces(land: LandData, held: readonly CountryId[], side: ReadonlySet<CountryId>): Int32Array {
  const out = new Int32Array(land.neighbours.length);
  let n = 0;
  for (let p = 1; p < out.length; p++) {
    if (out[p] !== 0 || !side.has(held[p]!)) continue;
    out[p] = ++n;
    const queue = [p];
    for (let i = 0; i < queue.length; i++) for (const q of land.neighbours[queue[i]!]!) if (out[q] === 0 && side.has(held[q]!)) { out[q] = n; queue.push(q); }
  }
  return out;
}

/** The provinces formations at war with a country stand in (a set only asked for membership, or sorted first). */
function enemyStands(state: GameState, country: CountryId, placed: ReadonlyMap<CountryId, ReadonlyMap<ProvinceId, number>>): Set<ProvinceId> {
  const out = new Set<ProvinceId>();
  for (const [owner, at] of placed) if (atWar(state, country, owner)) for (const p of at.keys()) out.add(p);
  return out;
}

/** The way of an attack into `first`: for a fast formation, on through empty enemy ground, towards the target or along the ring. */
function driveOn(state: GameState, land: LandData, u: UnitState, first: ProvinceId, held: readonly CountryId[], targetHops: Int32Array, ring: ReadonlySet<ProvinceId>, rule: NonNullable<OperationRules['exploit']>, stands: ReadonlySet<ProvinceId>, lead?: number): ProvinceId[] {
  const path = [first];
  if (!isFast(state, land, u, rule.fastKmPerDay)) return path;
  // `lead` is one more than the hops behind it (0 when cut off: then one province at a time, home).
  const most = lead === undefined || rule.maxLead === undefined ? rule.provinces : lead === 0 ? 1 : Math.min(rule.provinces, rule.maxLead + 1 - lead);
  while (path.length < most) {
    const at = path[path.length - 1]!;
    let best = 0, bestKey: number[] = [];
    for (const n of land.neighbours[at]!) {
      if (n === u.province || path.includes(n) || stands.has(n) || !atWar(state, u.owner, held[n]!) || !canEnter(state, land, u.owner, n)) continue;
      const hops = far(targetHops, n);
      if (hops >= far(targetHops, at) && !ring.has(n)) continue;
      const key = [ring.has(n) ? 0 : 1, hops, n];
      if (best === 0 || lexLess(key, bestKey)) { best = n; bestKey = key; }
    }
    if (best === 0) break;
    path.push(best);
  }
  return path;
}

/**
 * Where a country on the offensive may turn sideways: the best drive to cut each neighbouring
 * enemy's armies off from its capital, and the small pockets of enemy ground, with formations in
 * them, that no longer join any enemy capital overland.
 */
function encirclement(state: GameState, land: LandData, country: CountryId, held: CountryId[], rule: NonNullable<OperationRules['encircle']>, stands: ReadonlySet<ProvinceId>, formations: () => Map<CountryId, Map<ProvinceId, number>>): Set<ProvinceId> {
  const out = new Set<ProvinceId>();
  const foes = foesOf(state, country);
  if (foes.size === 0) return out;
  const near = new Set<CountryId>();
  for (let p = 1; p < held.length; p++) if (held[p] === country) for (const n of land.neighbours[p]!) if (foes.has(held[n]!)) near.add(held[n]!);
  for (const foe of [...near].sort()) {
    // A country with fewer formations than a pocket must hold can never give one.
    const standing = formations().get(foe);
    let total = 0;
    if (standing) for (const n of standing.values()) total += n;
    if (total < rule.minFormations) continue;
    const cut = bestCut(state, land, held, country, foe, rule.maxDepth, standing);
    if (cut && cut.formations >= rule.minFormations) for (const p of cut.drive) out.add(p);
  }
  const mark = new Uint8Array(held.length);
  const queue: ProvinceId[] = [];
  const spread = (from: number) => { for (let i = from; i < queue.length; i++) for (const n of land.neighbours[queue[i]!]!) if (mark[n] === 0 && foes.has(held[n]!)) { mark[n] = 1; queue.push(n); } };
  for (const foe of [...foes].sort()) {
    const capital = state.countries[foe]?.capital ?? 0;
    if (capital > 0 && held[capital] === foe && mark[capital] === 0) { mark[capital] = 1; queue.push(capital); }
  }
  spread(0);
  for (const p of [...stands].sort((a, b) => a - b)) {
    if (mark[p] !== 0 || !foes.has(held[p]!)) continue;
    const start = queue.length;
    mark[p] = 1;
    queue.push(p);
    spread(start);
    if (queue.length - start <= rule.maxPocketProvinces) for (let i = start; i < queue.length; i++) out.add(queue[i]!);
  }
  return out;
}

/** Every province of an army's line, reachable on foot or not. */
function wholeLine(state: GameState, land: LandData, army: ArmyState, held: CountryId[], contacts: readonly Contact[]): ProvinceId[] {
  if (army.plan === 'front') return [...new Set(frontContacts(state, land, army, contacts).map((c) => c.own))].sort((a, b) => a - b);
  if (army.plan === 'line') return army.line.filter((p) => held[p] === army.owner);
  return [];
}

/**
 * Formations of an army that cannot walk to its line go by ship (`landings.ship`): each marches to
 * the nearest port of its own, boards there and sails to the port of its own nearest the line that
 * the sea reaches, as far as free convoys allow. Formations already on board or marching are left be.
 */
/** Whether an enemy of the country has at least `ships` warships: a fleet that could carry an army to its shores. */
function seaThreat(state: GameState, country: CountryId, ships: number): boolean {
  const count = new Map<CountryId, number>();
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    let n = 0;
    for (const k in f.ships) n += f.ships[k]!;
    count.set(f.owner, (count.get(f.owner) ?? 0) + n);
  }
  for (const [owner, n] of count) if (n >= ships && atWar(state, owner, country)) return true;
  return false;
}

function sailToLine(state: GameState, land: LandData, army: ArmyState, units: UnitState[], line: readonly ProvinceId[], held: CountryId[], side: ReadonlySet<CountryId>, marks: SearchMarks, pieces: Int32Array): void {
  const ship = land.rules.landings?.ship;
  if (!ship || !land.navy || line.length === 0) return;
  const boarding = new Set((state.landings ?? []).map((l) => l.unit));
  const idle = units.filter((u) => u.path.length === 0 && !boarding.has(u.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (idle.length === 0) return;
  // Everyone stands on ground joined to the line: nobody sails (the usual case, told without a search).
  if (line.every((p) => pieces[p] !== 0)) {
    const joined = new Set(line.map((p) => pieces[p]!));
    if (idle.every((u) => joined.has(pieces[u.province]!))) return;
  }
  // Ports of its own side: it boards in one and comes ashore in another (an ally's will do).
  const ports = state.ports.filter((p) => (land.seaOf[p] ?? 0) > 0 && side.has(held[p]!));
  if (ports.length === 0) return;
  // Hops from the line over its side's ground: the ports on the line's side of the water, nearest first.
  const hops = new Int32Array(land.neighbours.length).fill(-1);
  for (const p of line) hops[p] = 0;
  let ring = [...line];
  for (let d = 1; ring.length > 0; d++) {
    const next: ProvinceId[] = [];
    for (const at of ring) for (const n of land.neighbours[at]!) if (hops[n] === -1 && side.has(held[n]!)) { hops[n] = d; next.push(n); }
    ring = next;
  }
  // Everyone can walk there: nobody sails.
  if (idle.every((u) => hops[u.province] !== -1)) return;
  const landingPorts = ports.filter((p) => hops[p] !== -1).sort((a, b) => hops[a]! - hops[b]! || a - b);
  if (landingPorts.length === 0) return;
  let free = Math.floor((state.countries[army.owner]!.convoys - convoysInLandings(state, land, army.owner)) / Math.max(1, ship.convoys));
  // A home guard: while an enemy fleet could carry an army across, a share of the formations stays home.
  let spare = Number.MAX_SAFE_INTEGER;
  if (ship.homeKeepMilli && seaThreat(state, army.owner, ship.threatShips ?? 1)) {
    let all = 0, home = 0;
    for (const id in state.units) {
      const u = state.units[id]!;
      if (u.owner !== army.owner) continue;
      all++;
      if (!boarding.has(u.id) && held[u.province] === army.owner && state.states[land.state[u.province]!]?.owner === army.owner) home++;
    }
    spare = home - Math.ceil((all * ship.homeKeepMilli) / MILLI);
  }
  const open = new Map<ProvinceId, number>(ports.filter((p) => hops[p] === -1).map((p) => [p, 1 << 20]));
  let sailed = 0, from = 0, to = 0;
  const clear = new Map<number, boolean>();
  const seaClear = (sea: number) => {
    let ok = clear.get(sea);
    if (ok === undefined) clear.set(sea, (ok = hasNavalSuperiority(state, land, army.owner, sea)));
    return ok;
  };
  for (const u of idle) {
    if (hops[u.province] !== -1) continue;
    const port = nearestOpening(land, held, side, u.province, open, marks);
    if (port === 0) continue;
    // Not into a sea an enemy fleet holds, nor out of one: the ships would only be turned back with losses, week after week.
    const dest = seaClear(land.seaOf[port]!) ? landingPorts.find((p) => sailKm(land, port, p) >= 0 && seaClear(land.seaOf[p]!) && !closedStrait(state, land, army.owner, land.seaOf[port]!, land.seaOf[p]!)) : undefined;
    if (dest === undefined) continue;
    const atHome = held[u.province] === army.owner && state.states[land.state[u.province]!]?.owner === army.owner;
    if (atHome && spare <= 0) continue;
    if (port !== u.province) { march(state, land, u, port); continue; }
    if (free <= 0 || checkSail(state, land, army.owner, u.id, dest) !== null) continue;
    orderSail(state, land, u.id, dest);
    free--;
    if (atHome) spare--;
    sailed++;
    from = port;
    to = dest;
  }
  if (sailed > 0 && noting()) note(state.hour, army.owner, army.id, 'army.sail', { units: sailed, from, to, days: sailDays(land, from, to) });
}

/**
 * Fallback line: formations of the army that are worn out (and not fighting this hour) march to
 * the nearest province of the line and rest there until their organisation is back. Returns the
 * formations left for the front.
 */
function sendToFallback(state: GameState, land: LandData, army: ArmyState, units: UnitState[], held: CountryId[], rule: { wornBelowMilli: number; returnAboveMilli: number }, side: ReadonlySet<CountryId>): UnitState[] {
  const line = army.fallback!.filter((p) => held[p] === army.owner);
  if (line.length === 0) return units;
  const onLine = new Set(line);
  const room = new Map<ProvinceId, number>(line.map((p) => [p, units.length]));
  const front: UnitState[] = [];
  for (const u of units) {
    const resting = u.path.length === 0 && u.lastCombatHour < state.hour &&
      (u.organisationMilli < rule.wornBelowMilli || (onLine.has(u.province) && u.organisationMilli < rule.returnAboveMilli));
    // On its way back to the line: leave it be.
    const goingBack = u.path.length > 0 && onLine.has(u.path[u.path.length - 1]!) && u.organisationMilli < rule.returnAboveMilli;
    if (!resting && !goingBack) { front.push(u); continue; }
    if (resting && !onLine.has(u.province)) {
      const to = nearestOpening(land, held, side, u.province, room);
      if (to !== 0) march(state, land, u, to);
    }
  }
  return front;
}

/** The beaches an army's landing plan goes in on, as things stand: the open ones of the coast it names, or the guarded ones it storms when none is open. */
export function landingBeaches(state: GameState, land: LandData, army: ArmyState, held: readonly CountryId[] = holdersOf(state, land)): ProvinceId[] {
  const invasion = army.invasion, rules = land.rules.landings, plan = rules?.armyPlan;
  if (!invasion || !rules || !plan) return [];
  // The target and the enemy coast beside it on the same sea, to spread the landing over.
  const sea = land.seaOf[invasion.target]!;
  const beside = land.neighbours[invasion.target]!.filter((n) => land.seaOf[n] === sea && held[n] !== '' && held[n] !== army.owner && atWar(state, army.owner, held[n]!)).sort((a, b) => a - b);
  // The open beaches are taken. Only when there is none are guarded ones stormed: the one the plan
  // names and those beside it with the fewest defenders, few enough that the army is not thinned out.
  const guarded = new Map<ProvinceId, number>();
  const near = new Set([invasion.target, ...beside]);
  for (const id in state.units) { const u = state.units[id]!; if (near.has(u.province) && atWar(state, army.owner, u.owner)) guarded.set(u.province, (guarded.get(u.province) ?? 0) + 1); }
  const all = [invasion.target, ...beside];
  const openBeaches = all.filter((p) => !guarded.has(p));
  const stormed = rules.assault ? beachesToStorm(rules.assault, invasion.target, beside, (p) => guarded.get(p) ?? 0, army.units.length) : all;
  return (openBeaches.length > 0 ? openBeaches : stormed).slice(0, 1 + plan.spreadProvinces);
}

/**
 * An army's sea-landing plan, carried out each round of orders: its formations make for the
 * nearest port, each prepares a landing there, and all go ashore together on the target and the
 * coast beside it. When they are ashore the army fights on with a front against the target's holder.
 * Returns true while the plan is running, so the army takes no other orders.
 */
function runInvasion(state: GameState, land: LandData, army: ArmyState, held: CountryId[]): boolean {
  const invasion = army.invasion!;
  const rules = land.rules.landings, plan = rules?.armyPlan;
  const mine = new Set(army.units);
  const pending = (state.landings ?? []).filter((l) => mine.has(l.unit));
  const holder = held[invasion.target] ?? '';
  if (!rules || !plan || holder === '' || holder === army.owner || !atWar(state, army.owner, holder)) {
    // Taken already, or peace was made: the plan is over and any landings still being prepared are called off.
    if (state.landings && pending.length > 0) {
      // Those storming a beach beside it fight on.
      state.landings = state.landings.filter((l) => !mine.has(l.unit) || (l.storm !== undefined && holder !== '' && atWar(state, army.owner, held[l.target] ?? '')));
      if (state.landings.length === 0) delete state.landings;
    }
    delete army.invasion;
    // Taken by this army: it takes the fight inland, against the enemy who holds most of the ground
    // around the beach (on occupied soil that is not the country the coast belongs to).
    if (holder === army.owner && army.plan === 'none') {
      const around = new Map<CountryId, number>();
      for (const n of land.neighbours[invasion.target]!) if (held[n] !== '' && atWar(state, army.owner, held[n]!)) around.set(held[n]!, (around.get(held[n]!) ?? 0) + 1);
      const owner = state.states[land.state[invasion.target]!]?.owner ?? '';
      const enemy = [...around.keys()].sort((a, b) => around.get(b)! - around.get(a)! || (a < b ? -1 : 1))[0] ?? (owner !== '' && atWar(state, army.owner, owner) ? owner : '');
      if (enemy !== '') Object.assign(army, { plan: 'front', enemy, sector: [], line: [], target: 0, executing: false });
    }
    return false;
  }
  const sea = land.seaOf[invasion.target]!;
  const targets = landingBeaches(state, land, army, held);
  const waitFor = invasion.since + rules.seaPrepDays * HOURS_PER_DAY;
  let goHour = Math.max(waitFor, ...pending.map((l) => l.readyHour));
  const busy = new Set(pending.map((l) => l.unit));
  // Those ashore: on the coast the plan was drawn for, held by the army's country now.
  const coast = new Set([invasion.target, ...land.neighbours[invasion.target]!.filter((n) => land.seaOf[n] === sea)]);
  const landed = (u: UnitState) => state.hour >= waitFor && coast.has(u.province) && held[u.province] === army.owner;
  const storming = pending.some((l) => l.storm !== undefined);
  if (pending.every((l) => l.storm !== undefined) && army.units.some((id) => state.units[id] && landed(state.units[id]!))) {
    // The landing is made: the army takes the fight inland, and anyone left behind follows by ship.
    delete army.invasion;
    if (army.plan === 'none') Object.assign(army, { plan: 'front', enemy: holder, sector: [], line: [], target: 0, executing: false });
    return false;
  }
  // While some still fight for a beach nobody else sets out.
  if (storming) return true;
  const side = friendsOf(state, army.owner);
  const ports = new Map<ProvinceId, number>();
  for (const p of portsTowards(state, land, army.owner, invasion.target)) ports.set(p, army.units.length);
  let k = pending.length;
  for (const id of army.units) {
    const u = state.units[id];
    // Ashore already, or waiting in port for the ships.
    if (!u || busy.has(id) || !side.has(held[u.province]!) || landed(u)) continue;
    if (u.path.length > 0) continue;
    if (ports.has(u.province)) {
      const target = targets[k % targets.length]!;
      if (checkLanding(state, land, army.owner, id, target, 'sea') !== null) continue;
      orderLanding(state, land, id, target, 'sea');
      goHour = Math.max(goHour, state.hour + plan.minPrepDays * HOURS_PER_DAY);
      k++;
    } else {
      const to = nearestOpening(land, held, side, u.province, ports);
      if (to !== 0) march(state, land, u, to, held);
    }
  }
  // They sail together: every landing of the plan goes in at the latest hour any of them is ready.
  for (const l of state.landings ?? []) if (mine.has(l.unit)) l.readyHour = goHour;
  return true;
}

/** Adds to a front's sector the enemy states it now touches next to states already in it, within the cap. */
function growSector(state: GameState, land: LandData, army: ArmyState, cap: number, contacts: readonly Contact[]): void {
  const sector = new Set(army.sector);
  const add = new Set<string>();
  // An army facing several enemies grows only toward those it already faces in its sector: a
  // border with a neutral, an ally or an enemy of another theatre is no part of its front
  // (counting them made the sector and the computer's plan for it differ every day, and the
  // formations walked between the two).
  const facing = new Set<CountryId>();
  if (army.enemy === '') {
    for (const c of contacts) if ((sector.has(land.state[c.own]!) || sector.has(land.state[c.foe]!)) && atWar(state, army.owner, c.enemy)) facing.add(c.enemy);
  }
  for (const c of contacts) {
    if (army.enemy !== '' ? c.enemy !== army.enemy : !facing.has(c.enemy)) continue;
    const own = land.state[c.own]!, foe = land.state[c.foe]!;
    // Only ground taken from someone else joins: the army's own country's states stay as the sector was drawn.
    if (sector.has(own) || state.states[own]?.owner === army.owner || controllerOf(state, land, c.own) !== army.owner) continue;
    // Ground taken beyond the sector joins it: when it faces a sector state, or lies next to one
    // (the first provinces taken inside an enemy state border the army's own starting states).
    if (sector.has(foe) || land.neighbours[c.own]!.some((n) => sector.has(land.state[n]!))) add.add(own);
  }
  // Not what another of the country's armies facing the same enemy has already: two armies claiming the
  // same states wandered into each other's stretches as both advanced.
  if (add.size > 0) for (const id in state.armies) {
    const other = state.armies[id]!;
    if (other.id !== army.id && other.owner === army.owner && other.plan === 'front' && other.enemy === army.enemy) for (const s of other.sector) add.delete(s);
  }
  if (add.size === 0) return;
  // Ground the army has taken: the states it holds that were enemy states before. Cap by dropping the states touching no contact.
  const merged = [...new Set([...army.sector, ...add])].sort();
  if (merged.length > cap) {
    const live = new Set<string>();
    for (const c of contacts) { live.add(land.state[c.own]!); live.add(land.state[c.foe]!); }
    army.sector = merged.filter((s) => live.has(s)).slice(0, cap);
  } else {
    army.sector = merged;
  }
}

/**
 * A rough reckoning of the strength one side can bring to bear in a province: as many formations
 * as fit on the ground, strongest first, with the ground, the general, the plan and crowding (too
 * many formations in one place get in each other's way). Attackers coming from several provinces
 * (`fromProvinces`) get the wider front the battle gives them. Supply, rivers and aircraft are left
 * out; the battle itself counts them.
 */
export function estimatePower(state: GameState, land: LandData, units: readonly UnitState[], province: ProvinceId, attacking: boolean, armies: Map<UnitId, ArmyState>, fromProvinces = 1): number {
  const rules = land.rules.operations!;
  const ground = land.terrainRules.terrain[land.terrain[province]!];
  const flank = land.rules.combat.flanking;
  const extra = attacking && flank ? Math.min(flank.maxExtraProvinces, Math.max(0, fromProvinces - 1)) : 0;
  const width = ground.combatWidth + (flank ? Math.floor((ground.combatWidth * flank.perProvinceMilli * extra) / MILLI) : 0);
  const crowding = stackingMilli(land.rules.combat, units.length);
  // Forts help the state's own formations in defence, as in battle (src/sim/land.ts).
  const region = attacking ? undefined : state.states[land.state[province] ?? ''];
  const fort = (region?.forts ?? 0) * (land.rules.combat.fortDefencePerLevelMilli ?? 0);
  const each = units.map((u) => {
    const f = formationRule(state, land, u.formation);
    const own = land.terrainRules.unitTypes[f?.unitType ?? '']?.[land.terrain[province]!];
    const base = attacking ? f?.attack ?? 0 : f?.defence ?? 0;
    const terrain = attacking ? ground.attackMilli + (own?.attackMilli ?? 0) : ground.defenceMilli + (own?.defenceMilli ?? 0) + (region?.owner === u.owner ? fort : 0);
    const modifier = Math.max(land.rules.combat.minModifierMilli, MILLI + terrain + crowding) + armyBonusMilli(rules, armies.get(u.id), attacking) + experienceBonusMilli(land.rules.combat, u);
    const ready = rules.estimateOrgFloorMilli === undefined ? MILLI : Math.max(rules.estimateOrgFloorMilli, Math.min(MILLI, u.organisationMilli));
    return { width: f?.width ?? 0, power: Math.floor((Math.floor((Math.floor((base * u.strengthMilli) / MILLI) * modifier) / MILLI) * ready) / MILLI), id: u.id };
  }).sort((a, b) => b.power - a.power || (a.id < b.id ? -1 : 1));
  let used = 0, total = 0;
  for (const e of each) {
    if (total > 0 && used + e.width > width) break;
    used += e.width;
    total += e.power;
  }
  return total;
}

function commitments(state: GameState): Map<ProvinceId, number> {
  const map = new Map<ProvinceId, number>();
  for (const id of state.marching) {
    const u = state.units[id];
    const goal = u?.path[u.path.length - 1];
    if (goal !== undefined) map.set(goal, (map.get(goal) ?? 0) + 1);
  }
  return map;
}

function standingUnits(state: GameState): Map<ProvinceId, UnitState[]> {
  const map = new Map<ProvinceId, UnitState[]>();
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    const list = map.get(u.province);
    if (list) list.push(u);
    else map.set(u.province, [u]);
  }
  return map;
}

/** The daily round for plans: planning builds while an army holds its plan and wears off while it attacks. */
export function dailyOperations(state: GameState, land: LandData): void {
  const rules = land.rules.operations;
  if (!rules) return;
  for (const id of sortedIds(state.armies)) {
    const army = state.armies[id]!;
    if (army.plan === 'none' || army.units.length === 0) { army.planningMilli = 0; continue; }
    if (army.executing) {
      army.planningMilli = Math.max(0, army.planningMilli - rules.planningDecayDailyMilli);
      continue;
    }
    // Only formations in place and standing still plan: at least half the army must be.
    let still = 0;
    for (const u of army.units) if ((state.units[u]?.path.length ?? 1) === 0) still++;
    if (still * 2 < army.units.length) continue;
    let gain = planningDailyMilli(rules, army);
    const order = army.order ? rules.command?.orders[army.order] : undefined;
    if (order?.planningSpeedMilli) gain += Math.floor((gain * order.planningSpeedMilli) / MILLI);
    army.planningMilli = Math.min(planningMaxMilli(rules, army), army.planningMilli + gain);
  }
}

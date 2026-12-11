import { formationRule } from './formations';
import { HOURS_PER_DAY } from './calendar';
import type { Command } from './commands';
import { atWar, unitCount, type LandData } from './land';
import { armyOfUnits } from './operations';
import {
  MAX_SABOTAGES,
  collaboratorOf,
  conferenceFor,
  garrisonMetMilli,
  garrisonNeedIn,
  garrisonNeeds,
  occupiedPeopleOf,
  isAlive,
  occupationLawOf,
  resistanceTarget,
  stateWorth,
  statesOf,
  type PeaceRules,
  type ResistanceCause,
} from './peace';
import { areAllied, enemiesOf, guarantees, hasPact, logEvent, overlordOf, type PoliticsRules } from './politics';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { planOf, strategyOf, type StrategyBook } from './strategy';
import { validateWartimeCommand, volunteerLimits } from './wartime';

/**
 * Resistance and collaboration, beside the daily occupation rules in peace.ts.
 *
 * - Collaboration governments: an occupier still at war with a country, holding a good part of
 *   it in full with enough compliance, sets up a government of its own there for Mandate. The
 *   land it runs resists less, complies sooner and needs a smaller garrison; the country is
 *   nearer to giving up; and at the peace its maker can turn it into a puppet for less.
 * - `occupationReport` explains one occupied state for the interface: the level resistance is
 *   heading for and every cause of it.
 * - The computer's choices: its occupation law, when to set up a collaboration government, and
 *   sending volunteers to a friendly side in someone else's war.
 *
 * Rules: data/rules/peace.json (`occupation`) and data/rules/land.json (`wartime.volunteers.ai`).
 */

export type ResistanceCommand =
  /** Set up a collaboration government in a country you are at war with and partly occupy. */
  { type: 'occupation.collaborate'; country: CountryId; target: CountryId };

export function isResistanceCommand(command: { type: string }): command is ResistanceCommand {
  return command.type === 'occupation.collaborate';
}

type Result = { ok: true } | { ok: false; reason: string };
const ok: Result = { ok: true };
const no = (reason: string): Result => ({ ok: false, reason });

/** What `country` holds of `target`: the share of its worth held in full, and the average compliance there (by people). */
export function collaborationCase(state: GameState, land: LandData, rules: PeaceRules, country: CountryId, target: CountryId): { shareMilli: number; complianceMilli: number; states: number } {
  let worth = 0, heldWorth = 0, people = 0, weighed = 0, states = 0;
  for (const id of statesOf(state, target)) {
    const w = stateWorth(state, land, rules, id);
    worth += w;
    const occ = state.occupation[id];
    if (!occ || occ.annexed || occ.occupier !== country) continue;
    const thousands = Math.floor(state.states[id]!.population / 1000) + 1;
    heldWorth += w;
    people += thousands;
    weighed += thousands * occ.complianceMilli;
    states++;
  }
  return { shareMilli: worth === 0 ? 0 : Math.floor((heldWorth * MILLI) / worth), complianceMilli: people === 0 ? 0 : Math.floor(weighed / people), states };
}

export function validateResistanceCommand(state: GameState, command: ResistanceCommand, land: LandData | undefined): Result {
  const rules = land?.peace;
  const collab = rules?.occupation.collaboration;
  if (!land || !rules || !collab) return no('Collaboration governments are not in this game');
  const { country, target } = command;
  if (!state.countries[target] || target === country) return no('No such country');
  if (!atWar(state, country, target)) return no('You are not at war with that country');
  if (conferenceFor(state, target)) return no('That country has already given up');
  const by = collaboratorOf(state, target);
  if (by !== undefined) return no(by === country ? 'You already have a collaboration government there' : 'Another country already has a collaboration government there');
  const held = collaborationCase(state, land, rules, country, target);
  if (held.shareMilli < collab.minShareMilli) return no(`You must hold ${Math.floor(collab.minShareMilli / 10)}% of that country's worth in full (you hold ${Math.floor(held.shareMilli / 10)}%)`);
  if (held.complianceMilli < collab.minComplianceMilli) return no(`Compliance in the land you hold must average ${Math.floor(collab.minComplianceMilli / 10)}% (it is ${Math.floor(held.complianceMilli / 10)}%)`);
  if ((state.countries[country]?.mandateMilli ?? 0) < collab.costMandateMilli) return no('Not enough Mandate');
  return ok;
}

export function applyResistanceCommand(state: GameState, command: ResistanceCommand, land: LandData): void {
  const collab = land.peace!.occupation.collaboration!;
  state.countries[command.country]!.mandateMilli -= collab.costMandateMilli;
  (state.diplomacy.collaboration ??= {})[command.target] = command.country;
  logEvent(state, 'collaboration', command.country, command.target);
}

/** One occupied state explained: where resistance stands, where it is heading and why. */
export interface OccupationReport {
  id: StateId;
  occupier: CountryId;
  /** The country whose people live there. */
  home: CountryId;
  annexed: boolean;
  resistanceMilli: number;
  complianceMilli: number;
  yieldMilli: number;
  /** The level resistance moves towards, and what makes it up. */
  targetMilli: number;
  causes: ResistanceCause[];
  garrisonNeed: number;
  /** Chance of sabotage in a day, in thousandths. */
  sabotageChanceMilli: number;
  sabotages: number;
  /** Days since the last act of sabotage, or -1 when there has been none. */
  sabotageDaysAgo: number;
  /** Whether the people would rise at the uprising level: their country must be alive and at war with the occupier. */
  canRise: boolean;
}

/** How many of each country's formations stand in each state, as "STATE|COUNTRY". Build once for many reports. */
export function troopsByState(state: GameState, land: LandData): Map<string, number> {
  const troops = new Map<string, number>();
  for (const id in state.units) {
    const unit = state.units[id]!;
    const key = `${land.state[unit.province] ?? ''}|${unit.owner}`;
    // Military police count for more in holding the people down.
    troops.set(key, (troops.get(key) ?? 0) + 1 + Math.floor((formationRule(state, land, unit.formation)?.effects?.suppression ?? 0) / MILLI));
  }
  return troops;
}

export function occupationReport(state: GameState, land: LandData, rules: PeaceRules, id: StateId, troops: Map<string, number> = troopsByState(state, land)): OccupationReport | undefined {
  const occ = state.occupation[id];
  const region = state.states[id];
  if (!occ || !region) return undefined;
  const home = occupiedPeopleOf(state, id, occ);
  const own = region.core === occ.occupier;
  const { targetMilli, causes } = own ? { targetMilli: 0, causes: [] } : resistanceTarget(state, rules, id, occ, troops.get(`${id}|${occ.occupier}`) ?? 0, garrisonMetMilli(state, rules, occ.occupier));
  const s = rules.occupation.sabotage;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  return {
    id,
    occupier: occ.occupier,
    home,
    annexed: occ.annexed === true,
    resistanceMilli: occ.resistanceMilli,
    complianceMilli: occ.complianceMilli,
    yieldMilli: occ.yieldMilli,
    targetMilli,
    causes,
    garrisonNeed: garrisonNeedIn(state, rules, id),
    sabotageChanceMilli: s && !own && occ.resistanceMilli > s.fromMilli ? Math.floor((s.dailyChanceMilli * (occ.resistanceMilli - s.fromMilli)) / (MILLI - s.fromMilli)) : 0,
    sabotages: Math.min(MAX_SABOTAGES, occ.sabotages ?? 0),
    sabotageDaysAgo: occ.sabotageDay === undefined ? -1 : day - occ.sabotageDay,
    canRise: !own && home !== occ.occupier && isAlive(state, home) && atWar(state, home, occ.occupier),
  };
}

// ---------------------------------------------------------------- the computer

/**
 * The computer's monthly look at the land it occupies. It rules by the law its kind of
 * government prefers; when resistance runs high it takes the calmest law it has the men to
 * garrison; and when it cannot man its law at all it takes the one that needs fewest men.
 * It sets up a collaboration government wherever it can pay for one.
 */
export function planOccupationOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  const rules = land.peace;
  const laws = rules?.occupation.laws;
  const ai = rules?.occupation.ai;
  const c = state.countries[country];
  if (!rules || !laws || !ai || !c) return [];
  const out: Command[] = [];
  let people = 0, weighed = 0;
  for (const id of sortedIds(state.occupation)) {
    const occ = state.occupation[id]!;
    if (occ.occupier !== country || state.states[id]!.core === country) continue;
    const thousands = Math.floor(state.states[id]!.population / 1000) + 1;
    people += thousands;
    weighed += thousands * occ.resistanceMilli;
  }
  if (people === 0) return out;
  const now = occupationLawOf(rules, c);
  const men = (c.garrison ?? 0) + Math.max(0, c.manpower - ai.manpowerReserve);
  const affordable = (law: string) => garrisonNeeds(state, rules, country, law).total <= men;
  const ids = Object.keys(laws).sort();
  const preferred = laws[ai.prefer[state.politics[country]?.ideology ?? ''] ?? ''] ? ai.prefer[state.politics[country]!.ideology]! : (rules.occupation.defaultLaw ?? now);
  const calmest = [...ids].sort((a, b) => laws[a]!.targetMilli - laws[b]!.targetMilli || (a < b ? -1 : 1));
  const cheapest = [...ids].sort((a, b) => laws[a]!.garrisonPerMillion - laws[b]!.garrisonPerMillion || (a < b ? -1 : 1))[0]!;
  let want = preferred;
  if (Math.floor(weighed / people) >= ai.highResistanceMilli) want = calmest.find(affordable) ?? cheapest;
  else if (!affordable(want)) want = cheapest;
  if (want !== now && laws[want]) out.push({ type: 'occupation.setLaw', country, law: want });

  const collab = rules.occupation.collaboration;
  if (collab && c.mandateMilli >= collab.costMandateMilli) {
    for (const target of enemiesOf(state, country).sort()) {
      const command: ResistanceCommand = { type: 'occupation.collaborate', country, target };
      if (!validateResistanceCommand(state, command, land).ok) continue;
      out.push(command);
      break;
    }
  }
  return out;
}

/** How the computer weighs sending volunteers (data/rules/land.json, `wartime.volunteers.ai`). */
export interface VolunteerAiRules {
  /** It sends none with fewer formations than this. */
  minFormations: number;
  /** The score a side needs before it is sent help. */
  minScoreMilli: number;
  /** Added when the side's enemy is the sender's rival; when the side is a friend; when its enemy has an ideology the sender's is set against. */
  rivalMilli: number;
  friendMilli: number;
  foeMilli: number;
  /** Ideologies each ideology is set against. */
  foes: Record<string, string[]>;
  /** Governments of these ideologies send no formations abroad (the democracies' non-intervention in Spain). */
  stayOut?: string[];
}

/**
 * How much `country` wants to help `target` in its wars, or -1 when it will not: the nearness of
 * their governments, less the nearness to the nearest of target's enemies, plus what the rules
 * add for a rival on the other side, a friend on this one and an ideology it is set against.
 */
export function volunteerScore(state: GameState, ai: VolunteerAiRules, politics: PoliticsRules | undefined, book: StrategyBook | undefined, country: CountryId, target: CountryId): number {
  const mine = state.politics[country]?.ideology ?? '';
  const theirs = state.politics[target]?.ideology ?? '';
  const enemies = enemiesOf(state, target);
  if (enemies.length === 0 || enemies.includes(country) || ai.stayOut?.includes(mine)) return -1;
  const affinity = (a: string, b: string) => politics?.ai?.affinityMilli[a]?.[b] ?? (a === b ? MILLI : 0);
  const attitudes = book ? strategyOf(book, country).attitudes : {};
  const rival = planOf(state, country)?.rival ?? '';
  const leans = (a: CountryId, b: CountryId) => politics?.ai?.leanings[a]?.includes(b) ?? false;
  let nearest = 0, bonus = 0, againstRival = false, againstFoe = false;
  for (const enemy of enemies) {
    // Nobody arms the enemy of a friend.
    if (areAllied(state, country, enemy) || hasPact(state, country, enemy) || guarantees(state, country, enemy) || overlordOf(state, enemy) === country || overlordOf(state, country) === enemy) return -1;
    if ((attitudes[enemy] ?? 0) > 0 || leans(country, enemy)) return -1;
    const ideology = state.politics[enemy]?.ideology ?? '';
    nearest = Math.max(nearest, affinity(mine, ideology));
    if (enemy === rival || (attitudes[enemy] ?? 0) < 0) againstRival = true;
    if (ideology !== theirs && (ai.foes[mine] ?? []).includes(ideology)) againstFoe = true;
  }
  if (againstRival) bonus += ai.rivalMilli;
  if (againstFoe) bonus += ai.foeMilli;
  if ((attitudes[target] ?? 0) > 0 || leans(country, target) || leans(target, country)) bonus += ai.friendMilli;
  return Math.max(0, affinity(mine, theirs) - nearest + bonus);
}

/**
 * The computer and volunteers, monthly. At war it calls its volunteers home. At peace, with a
 * big enough army and no war of its own in sight, it sends what the rules allow to the side it
 * most wants to win.
 */
export function planVolunteerOrders(state: GameState, land: LandData, politics: PoliticsRules | undefined, book: StrategyBook | undefined, country: CountryId): Command[] {
  const ai = land.rules.wartime?.volunteers.ai;
  if (!ai || !state.countries[country]) return [];
  const fighting = state.wars.some((w) => w.split('|').includes(country));
  const posture = planOf(state, country)?.posture ?? 'build';
  if (fighting || posture === 'war' || posture === 'defend') {
    const hosts = new Set<CountryId>();
    for (const id in state.units) if (state.units[id]!.volunteerOf === country) hosts.add(state.units[id]!.owner);
    return [...hosts].sort().map((target) => ({ type: 'volunteers.recall' as const, country, target }));
  }
  const { abroad, limit } = volunteerLimits(state, land, country);
  const room = limit - abroad;
  if (room <= 0 || unitCount(state, country) < ai.minFormations) return [];
  let best: CountryId = '', bestScore = ai.minScoreMilli - 1;
  const sides = new Set<CountryId>();
  for (const war of state.wars) for (const side of war.split('|')) sides.add(side);
  for (const target of [...sides].sort()) {
    if (target === country || !isAlive(state, target)) continue;
    const score = volunteerScore(state, ai, politics, book, country, target);
    if (score > bestScore) { best = target; bestScore = score; }
  }
  if (best === '') return [];
  // Formations that belong to no army go first, then (at peace, a border watch can hold every
  // formation in an army) ones from its armies; never ones that are themselves guests.
  const inArmy = armyOfUnits(state);
  const spare: string[] = [];
  for (const pass of [false, true]) {
    for (const id of sortedIds(state.units)) {
      if (spare.length === room) break;
      const unit = state.units[id]!;
      if (unit.owner !== country || unit.volunteerOf || unit.exileOf || inArmy.has(id) !== pass) continue;
      spare.push(id);
    }
  }
  if (spare.length === 0) return [];
  const command = { type: 'volunteers.send' as const, country, target: best, units: spare };
  return validateWartimeCommand(state, command, land).ok ? [command] : [];
}

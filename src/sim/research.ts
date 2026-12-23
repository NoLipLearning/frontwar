import { HOURS_PER_DAY, hourOfYearStart } from './calendar';
import { factionOf } from './politics';
import { modifierOf } from './conditions';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';

/**
 * Research: a country works on a few technologies at a time, one per research slot.
 * Finished technologies add bonuses (better whole-item equipment, faster industry,
 * doctrines). The bonuses are summed into `research.bonus` whenever a technology
 * finishes, so the rules that use them only look a number up.
 */

/** One technology, from data/rules/research.json. */
export interface TechRule {
  id: string;
  branch: string;
  /** The year it was first fielded. Working on it earlier costs more time, later less. */
  year: number;
  /** Days of one research slot at normal speed. */
  days: number;
  /** Every one of these must be finished first. */
  requires: string[];
  /** Mutually exclusive paths: once a country takes one path of a group, the others close. */
  path?: { group: string; name: string };
  /** A new generation of a whole equipment type. No part designers. */
  model?: { family: string; generation: number };
  /** Bonuses, in thousandths (research.slots in whole slots). */
  effects: Record<string, number>;
}

export interface ResearchRules {
  slots: { base: number; byFactories: { factories: number; slots: number }[]; max: number };
  /** New effects of a finished technology build up over this many days. Absent = they count at once. */
  phaseInDays?: number;
  /** Research speed from friends: `perMemberMilli` for each other member of the country's faction, `maxMilli` at most. Absent = none. */
  ally?: { perMemberMilli: number; maxMilli: number };
  aheadPerYearMilli: number;
  aheadMaxMilli: number;
  behindPerYearMilli: number;
  behindMaxMilli: number;
  branches: string[];
  techs: TechRule[];
  start: { all: string[]; countries: Record<CountryId, string[]> };
  ai: { branchOrder: string[]; paths: Record<CountryId, Record<string, string>>; priority?: Record<CountryId, string[]> };
}

export interface ResearchProject {
  tech: string;
  /** Work done, in thousandths of a slot-day. */
  progressMilli: number;
  /** A research bonus from an Agenda goal taken by this project (see `CountryResearch.boosts`). */
  boost?: { branch: string; milli: number };
}

/** A research bonus waiting to be used: the next `uses` technologies started in `branch` go `milli` faster. */
export interface ResearchBoost {
  branch: string;
  milli: number;
  uses: number;
}

/** At most this many different research bonuses wait at once; the weakest go first. */
export const MAX_RESEARCH_BOOSTS = 12;

export interface CountryResearch {
  /** What the slots are working on, one entry per busy slot. */
  active: ResearchProject[];
  /** Finished technologies, sorted. */
  done: string[];
  /** Work kept from technologies taken out of a slot. At most one entry per technology, so it is bounded. */
  partial: Record<string, number>;
  /** All finished technologies' effects added up, by effect key. Rebuilt whenever one finishes. */
  bonus: Record<string, number>;
  /** Technologies finished lately whose effects are still building up (see `phaseInDays`). Absent when none; a few at most. */
  phase?: PhasingTech[];
  /** Research bonuses from Agenda goals, waiting for a technology of their branch. Absent when none. */
  boosts?: ResearchBoost[];
  /** Research slots from Agenda goals, on top of those from industry and research. Absent when none. */
  extraSlots?: number;
}

/** Adds research bonuses to a country's waiting list, merging with one of the same branch and size. */
export function addResearchBoost(research: CountryResearch, branch: string, milli: number, uses: number): void {
  if (uses <= 0 || milli === 0) return;
  const boosts = (research.boosts ??= []);
  const same = boosts.find((b) => b.branch === branch && b.milli === milli);
  if (same) same.uses += uses;
  else boosts.push({ branch, milli, uses });
  boosts.sort((a, b) => b.milli - a.milli || (a.branch < b.branch ? -1 : a.branch > b.branch ? 1 : 0));
  if (boosts.length > MAX_RESEARCH_BOOSTS) boosts.length = MAX_RESEARCH_BOOSTS;
}

/** Takes the biggest waiting bonus for a branch, or none. */
function takeBoost(research: CountryResearch, branch: string): { branch: string; milli: number } | undefined {
  const boosts = research.boosts;
  if (!boosts) return undefined;
  const i = boosts.findIndex((b) => b.branch === branch);
  if (i < 0) return undefined;
  const found = boosts[i]!;
  found.uses -= 1;
  if (found.uses <= 0) boosts.splice(i, 1);
  if (boosts.length === 0) delete research.boosts;
  return { branch: found.branch, milli: found.milli };
}

/** A project leaves its slot unfinished: its work is kept and its bonus goes back on the list. */
function shelve(research: CountryResearch, project: ResearchProject): void {
  if (project.progressMilli > 0) research.partial[project.tech] = project.progressMilli;
  if (project.boost) addResearchBoost(research, project.boost.branch, project.boost.milli, 1);
}

/** The effects of one recently finished technology, which count for more each hour until `until`. */
export interface PhasingTech {
  tech: string;
  /** The hours at which the effects began and reach full strength. */
  from: number;
  until: number;
  /** The effects that build up (whole-slot effects count at once and are left out). */
  effects: Record<string, number>;
}

export function emptyResearch(): CountryResearch {
  return { active: [], done: [], partial: {}, bonus: {} };
}

const DAYS_PER_YEAR = 365;

const indexes = new WeakMap<ResearchRules, Map<string, TechRule>>();

/** Technologies by ID. Built once per rules object; derived from the rules only, so it cannot affect determinism. */
export function techIndex(rules: ResearchRules): Map<string, TechRule> {
  let index = indexes.get(rules);
  if (!index) {
    index = new Map(rules.techs.map((t) => [t.id, t]));
    indexes.set(rules, index);
  }
  return index;
}

/** A research bonus a country has, in thousandths (0 when none). Cheap: one lookup. */
export function techBonus(state: GameState, country: CountryId, key: string): number {
  const research = state.countries[country]?.research;
  const full = research?.bonus[key] ?? 0;
  const phase = research?.phase;
  if (!phase) return full;
  // Effects of recently finished technologies are only partly in force yet.
  let waiting = 0;
  for (const p of phase) {
    const effect = p.effects[key];
    if (effect && state.hour < p.until) waiting += Math.trunc((effect * (p.until - state.hour)) / Math.max(1, p.until - p.from));
  }
  return full - waiting;
}

/** Scales a value by a bonus in thousandths: 100 means +10%. Never below zero. */
export function withBonus(value: number, bonusMilli: number): number {
  return Math.max(0, Math.floor((value * (MILLI + bonusMilli)) / MILLI));
}

/** Adds up the effects of every finished technology. */
export function researchBonus(rules: ResearchRules, done: ReadonlyArray<string>): Record<string, number> {
  const index = techIndex(rules);
  const bonus: Record<string, number> = {};
  for (const id of done) {
    const tech = index.get(id);
    if (!tech) continue;
    for (const key of Object.keys(tech.effects).sort()) bonus[key] = (bonus[key] ?? 0) + tech.effects[key]!;
  }
  return bonus;
}

/** Workshops and Arsenals of every country, in one pass. A sum, so order does not matter. */
export function factoryTotals(state: GameState): Record<CountryId, number> {
  const totals: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    totals[s.owner] = (totals[s.owner] ?? 0) + s.workshops + s.arsenals;
  }
  return totals;
}

/** How many research slots a country has, and why. */
export interface SlotBreakdown {
  base: number;
  /** Slots from the size of industry, on top of the base. */
  fromIndustry: number;
  factories: number;
  /** Factories needed for the next slot, or 0 when industry gives no more. */
  nextAt: number;
  fromResearch: number;
  /** Slots granted by Agenda goals, counted on top of the limit. */
  fromAgenda: number;
  total: number;
}

export function researchSlots(state: GameState, rules: ResearchRules, country: CountryId, totals?: Record<CountryId, number>): SlotBreakdown {
  const factories = (totals ?? factoryTotals(state))[country] ?? 0;
  let industry = rules.slots.base;
  let nextAt = 0;
  for (const step of rules.slots.byFactories) {
    if (factories >= step.factories) industry = Math.max(industry, step.slots);
    else if (nextAt === 0) nextAt = step.factories;
  }
  const fromResearch = techBonus(state, country, 'research.slots');
  const fromAgenda = state.countries[country]?.research.extraSlots ?? 0;
  const total = Math.max(1, Math.min(rules.slots.max, industry + fromResearch)) + fromAgenda;
  return { base: rules.slots.base, fromIndustry: industry - rules.slots.base, factories, nextAt, fromResearch, fromAgenda, total };
}

export type TechStatus = 'done' | 'active' | 'available' | 'locked' | 'closed';

/** Whether a country can work on a technology. `closed` means another path of its group was taken. */
export function techStatus(state: GameState, rules: ResearchRules, country: CountryId, id: string): TechStatus {
  const research = state.countries[country]?.research;
  const tech = techIndex(rules).get(id);
  if (!research || !tech) return 'locked';
  if (research.done.includes(id)) return 'done';
  if (research.active.some((p) => p.tech === id)) return 'active';
  if (tech.path && pathTaken(rules, research, tech.path.group, tech.path.name)) return 'closed';
  return tech.requires.every((r) => research.done.includes(r)) ? 'available' : 'locked';
}

/** True when the country has finished or is working on a technology of another path in the group. */
function pathTaken(rules: ResearchRules, research: CountryResearch, group: string, name: string): boolean {
  const index = techIndex(rules);
  const other = (id: string) => {
    const p = index.get(id)?.path;
    return !!p && p.group === group && p.name !== name;
  };
  return research.done.some(other) || research.active.some((p) => other(p.tech));
}

/** The path a country has taken in a group, or '' when none yet. */
export function chosenPath(state: GameState, rules: ResearchRules, country: CountryId, group: string): string {
  const research = state.countries[country]?.research;
  if (!research) return '';
  const index = techIndex(rules);
  for (const id of [...research.done, ...research.active.map((p) => p.tech)]) {
    const p = index.get(id)?.path;
    if (p && p.group === group) return p.name;
  }
  return '';
}

/** What the date does to a technology's cost, and the day's work it gets. */
export interface ResearchPace {
  /** Extra time for working ahead of the year, in thousandths. */
  aheadMilli: number;
  /** Time saved for working behind the year, in thousandths. */
  behindMilli: number;
  /** Research speed from finished technologies, in thousandths. */
  speedMilli: number;
  /** Research speed from the other members of the country's faction, in thousandths. */
  allyMilli: number;
  /** Research speed from an Agenda goal's bonus on this project, in thousandths. */
  boostMilli: number;
  /** Research speed from the country's Conditions (may be negative), in thousandths. */
  conditionMilli: number;
  /** Work done per day, in thousandths of a slot-day. */
  dailyMilli: number;
  costMilli: number;
}

export function researchPace(state: GameState, rules: ResearchRules, country: CountryId, tech: TechRule, hour = state.hour, allyMilli = allyResearchMilli(state, rules, country), boostMilli = 0): ResearchPace {
  const days = Math.floor((hourOfYearStart(tech.year) - hour) / HOURS_PER_DAY);
  const aheadMilli = days > 0 ? Math.min(rules.aheadMaxMilli, Math.floor((days * rules.aheadPerYearMilli) / DAYS_PER_YEAR)) : 0;
  const behindMilli = days < 0 ? Math.min(rules.behindMaxMilli, Math.floor((-days * rules.behindPerYearMilli) / DAYS_PER_YEAR)) : 0;
  const speedMilli = techBonus(state, country, 'research.speed');
  const conditionMilli = modifierOf(state, country, 'researchSpeedMilli');
  const timeMilli = Math.max(1, MILLI + aheadMilli - behindMilli);
  const dailyMilli = Math.max(1, Math.floor((MILLI * Math.max(100, MILLI + speedMilli + allyMilli + boostMilli + conditionMilli)) / timeMilli));
  return { aheadMilli, behindMilli, speedMilli, allyMilli, boostMilli, conditionMilli, dailyMilli, costMilli: tech.days * MILLI };
}

/** Whole days left on a project at today's pace. */
export function daysToFinish(state: GameState, rules: ResearchRules, country: CountryId, tech: TechRule, progressMilli: number, boostMilli = 0): number {
  const pace = researchPace(state, rules, country, tech, state.hour, undefined, boostMilli);
  return Math.ceil(Math.max(0, pace.costMilli - progressMilli) / pace.dailyMilli);
}

/** The newest generation of an equipment family a country has, or 0 when it has none on record. */
export function modelGeneration(state: GameState, rules: ResearchRules, country: CountryId, family: string): number {
  const research = state.countries[country]?.research;
  if (!research) return 0;
  const index = techIndex(rules);
  let best = 0;
  for (const id of research.done) {
    const model = index.get(id)?.model;
    if (model && model.family === family && model.generation > best) best = model.generation;
  }
  return best;
}

function finish(rules: ResearchRules, research: CountryResearch, id: string, hour: number): void {
  const fresh = !research.done.includes(id);
  if (fresh) {
    research.done.push(id);
    research.done.sort();
  }
  delete research.partial[id];
  research.bonus = researchBonus(rules, research.done);
  // The effects of what was just learned build up over time instead of arriving at once.
  const tech = techIndex(rules).get(id);
  if (fresh && tech && rules.phaseInDays) {
    const effects: Record<string, number> = {};
    for (const key of Object.keys(tech.effects).sort()) if (key !== 'research.slots' && tech.effects[key] !== 0) effects[key] = tech.effects[key]!;
    if (Object.keys(effects).length > 0) research.phase = [...(research.phase ?? []), { tech: id, from: hour, until: hour + rules.phaseInDays * HOURS_PER_DAY, effects }];
  }
}

/** Research speed from friends: a share for each other member of the country's faction, up to a limit. */
export function allyResearchMilli(state: GameState, rules: ResearchRules, country: CountryId): number {
  if (!rules.ally || !state.diplomacy) return 0;
  const faction = factionOf(state, country);
  if (!faction) return 0;
  return Math.min(rules.ally.maxMilli, (faction.members.length - 1) * rules.ally.perMemberMilli);
}

/** Gives every country what it knew on 1 January 1936. Call once, on a new game. */
export function grantStartingResearch(state: GameState, rules: ResearchRules): void {
  const index = techIndex(rules);
  for (const id of sortedIds(state.countries)) {
    const research = state.countries[id]!.research;
    for (const tech of [...rules.start.all, ...(rules.start.countries[id] ?? [])]) {
      if (!index.has(tech)) throw new Error(`Starting technology ${tech} of ${id} is not in the research rules`);
      if (!research.done.includes(tech)) research.done.push(tech);
    }
    research.done.sort();
    research.bonus = researchBonus(rules, research.done);
  }
}

/** Puts a technology in a slot. Work done on it earlier is picked up again. The project it replaces keeps its work. */
export function startResearch(state: GameState, rules: ResearchRules, country: CountryId, tech: string, slot: number): void {
  const research = state.countries[country]!.research;
  const project: ResearchProject = { tech, progressMilli: research.partial[tech] ?? 0 };
  delete research.partial[tech];
  const old = research.active[slot];
  // The project it replaces gives its bonus back first, so a tech of the same branch can take it.
  if (old) shelve(research, old);
  const branch = techIndex(rules).get(tech)?.branch;
  const boost = branch ? takeBoost(research, branch) : undefined;
  if (boost) project.boost = boost;
  if (old) {
    research.active[slot] = project;
  } else {
    research.active.push(project);
  }
}

/** Takes a technology out of its slot, keeping the work done. */
export function stopResearch(state: GameState, country: CountryId, tech: string): void {
  const research = state.countries[country]!.research;
  const i = research.active.findIndex((p) => p.tech === tech);
  if (i < 0) return;
  const [old] = research.active.splice(i, 1);
  shelve(research, old!);
}

/** One day of research for every country. */
export function dailyResearch(state: GameState, rules: ResearchRules, ids: string[] = sortedIds(state.countries)): void {
  let totals: Record<CountryId, number> | undefined;
  for (const id of ids) {
    const research = state.countries[id]!.research;
    // Effects that have finished building up stop being tracked.
    if (research.phase) {
      research.phase = research.phase.filter((p) => p.until > state.hour);
      if (research.phase.length === 0) delete research.phase;
    }
    if (research.active.length === 0) continue;
    totals ??= factoryTotals(state);
    // A country that has lost industry loses slots: the last projects wait, keeping their work.
    const slots = researchSlots(state, rules, id, totals).total;
    while (research.active.length > slots) shelve(research, research.active.pop()!);
    const index = techIndex(rules);
    const finished: string[] = [];
    const ally = allyResearchMilli(state, rules, id);
    for (const project of research.active) {
      const tech = index.get(project.tech);
      if (!tech) continue;
      const pace = researchPace(state, rules, id, tech, state.hour, ally, project.boost?.milli ?? 0);
      project.progressMilli += pace.dailyMilli;
      if (project.progressMilli >= pace.costMilli) finished.push(project.tech);
    }
    if (finished.length === 0) continue;
    research.active = research.active.filter((p) => !finished.includes(p.tech));
    for (const tech of finished) finish(rules, research, tech, state.hour);
  }
}

/** Technologies a country could start now, in the order the computer prefers them. One pass over the tree. */
export function availableTechs(state: GameState, rules: ResearchRules, country: CountryId): TechRule[] {
  const research = state.countries[country]?.research;
  if (!research) return [];
  const index = techIndex(rules);
  const known = new Set(research.done);
  for (const p of research.active) known.add(p.tech);
  const finished = new Set(research.done);
  // The path taken in each group, from finished and active technologies.
  const taken = new Map<string, string>();
  for (const id of known) {
    const p = index.get(id)?.path;
    if (p && !taken.has(p.group)) taken.set(p.group, p.name);
  }
  const branchRank = (b: string) => {
    const i = rules.ai.branchOrder.indexOf(b);
    return i < 0 ? rules.ai.branchOrder.length : i;
  };
  return rules.techs
    .filter((t) => !known.has(t.id) && (!t.path || (taken.get(t.path.group) ?? t.path.name) === t.path.name) && t.requires.every((r) => finished.has(r)))
    .sort((a, b) => a.year - b.year || branchRank(a.branch) - branchRank(b.branch) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

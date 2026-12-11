import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import type { ResearchRules } from './research';
import { techIndex } from './research';
import type { Composition } from './formations';

/**
 * Army, navy and air experience: three pools per country, earned slowly in peace (exercises
 * and manoeuvres) and fast in war, and spent on Formation designs (army) and on doctrines
 * (whichever pool the doctrine belongs to). Rules in data/rules/land.json (`experiencePools`).
 *
 * The pools live on the country as `experience` (absent = the starting amounts, so older saves
 * need no migration), in thousandths of a point.
 */

export type Pool = 'army' | 'navy' | 'air';
export const POOLS: readonly Pool[] = ['army', 'navy', 'air'];

export interface ExperiencePoolRules {
  /** Points each pool holds in 1936 (and in a save from before the pools). */
  start: Record<Pool, number>;
  /** No pool grows past this many points. */
  max: number;
  /** Gained each day in peace and war, in thousandths of a point. */
  peaceDailyMilli: Record<Pool, number>;
  /** Army: thousandths of a point for each formation-hour of land battle. */
  perFormationHourMilli: number;
  /** Navy: thousandths of a point for each ship in a fleet that fought at sea that day. */
  perShipDayMilli: number;
  /** Air: thousandths of a point for each air wing that fought in the air that day. */
  perWingDayMilli: number;
  /** Army points a new design costs, and a changed design for each battalion or company added or removed (at least `designMinEdit`). */
  designCreate: number;
  designPerPart: number;
  designMinEdit: number;
  /** Spending on a doctrine: `cost` points put `shareMilli` of the doctrine's days into the slot working on it. */
  doctrine: { cost: number; shareMilli: number };
  /** Which pool pays for each group of doctrines (a technology's `path.group`). */
  doctrinePools: Record<string, Pool>;
  /** The computer keeps this many points in each pool (army: for designs) and spends the rest on doctrines. */
  ai?: { keep: Record<Pool, number> };
}

/** A country's pools, in thousandths of a point. */
export type ExperiencePools = Record<Pool, number>;

/** What a country has in a pool, in thousandths of a point. */
export function poolMilli(state: GameState, rules: ExperiencePoolRules | undefined, country: CountryId, pool: Pool): number {
  const c = state.countries[country];
  if (!c || !rules) return 0;
  return c.experience?.[pool] ?? rules.start[pool] * MILLI;
}

function poolsOf(state: GameState, rules: ExperiencePoolRules, country: CountryId): ExperiencePools {
  const c = state.countries[country]!;
  return (c.experience ??= { army: rules.start.army * MILLI, navy: rules.start.navy * MILLI, air: rules.start.air * MILLI });
}

/** Adds experience to a pool, up to the cap. */
export function gainExperience(state: GameState, rules: ExperiencePoolRules | undefined, country: CountryId, pool: Pool, milli: number): void {
  if (!rules || milli <= 0 || !state.countries[country]) return;
  const pools = poolsOf(state, rules, country);
  pools[pool] = Math.min(rules.max * MILLI, pools[pool] + milli);
}

/** Takes whole points from a pool. The caller has checked there are enough. */
export function spendExperience(state: GameState, rules: ExperiencePoolRules, country: CountryId, pool: Pool, points: number): void {
  const pools = poolsOf(state, rules, country);
  pools[pool] = Math.max(0, pools[pool] - points * MILLI);
}

/** The daily round: every country's pools grow a little, war or peace. */
export function dailyExperiencePools(state: GameState, rules: ExperiencePoolRules | undefined): void {
  if (!rules) return;
  for (const id of sortedIds(state.countries)) {
    for (const pool of POOLS) gainExperience(state, rules, id, pool, rules.peaceDailyMilli[pool]);
  }
}

/** Army points a design costs: a new one, or the change from `before` to `after`. */
export function designCost(rules: ExperiencePoolRules | undefined, before: Composition | undefined, after: Composition): number {
  if (!rules) return 0;
  if (!before) return rules.designCreate;
  let changed = 0;
  for (const table of ['battalions', 'support'] as const) {
    const keys = new Set([...Object.keys(before[table]), ...Object.keys(after[table])]);
    for (const k of keys) changed += Math.abs((before[table][k] ?? 0) - (after[table][k] ?? 0));
  }
  return changed === 0 ? 0 : Math.max(rules.designMinEdit, changed * rules.designPerPart);
}

/** The pool that pays for a doctrine, or undefined when the technology is not a doctrine. */
export function doctrinePool(rules: ExperiencePoolRules | undefined, research: ResearchRules | undefined, tech: string): Pool | undefined {
  if (!rules || !research) return undefined;
  const group = techIndex(research).get(tech)?.path?.group;
  return group ? rules.doctrinePools[group] : undefined;
}

/** Why a country cannot spend experience on a doctrine now, or null if it can. */
export function checkDoctrineBoost(state: GameState, rules: ExperiencePoolRules | undefined, research: ResearchRules | undefined, country: CountryId, tech: string): string | null {
  if (!rules || !research) return 'Experience is not in this game';
  const pool = doctrinePool(rules, research, tech);
  if (!pool) return 'Only doctrines can be paid for with experience';
  if (!state.countries[country]?.research.active.some((p) => p.tech === tech)) return 'Put the doctrine in a research slot first';
  if (poolMilli(state, rules, country, pool) < rules.doctrine.cost * MILLI) return `Needs ${rules.doctrine.cost} ${pool} experience`;
  return null;
}

/** Spends a pool's points on a doctrine being researched: a share of its days goes into its slot. Checked by `checkDoctrineBoost`. */
export function boostDoctrine(state: GameState, rules: ExperiencePoolRules, research: ResearchRules, country: CountryId, tech: string): void {
  const pool = doctrinePool(rules, research, tech)!;
  const project = state.countries[country]!.research.active.find((p) => p.tech === tech)!;
  const days = techIndex(research).get(tech)!.days;
  spendExperience(state, rules, country, pool, rules.doctrine.cost);
  project.progressMilli += Math.floor((days * MILLI * rules.doctrine.shareMilli) / MILLI);
}

/** The day's war experience: navy from every ship in a fleet that fought at sea, air from every wing that fought in the air. */
export function dailyWarExperience(state: GameState, rules: ExperiencePoolRules | undefined, seaFought: ReadonlySet<string>, airFought: ReadonlySet<string>): void {
  if (!rules) return;
  for (const id of [...seaFought].sort()) {
    const fleet = state.fleets[id];
    if (!fleet) continue;
    let ships = 0;
    for (const kind in fleet.ships) ships += fleet.ships[kind]!;
    gainExperience(state, rules, fleet.owner, 'navy', ships * rules.perShipDayMilli);
  }
  for (const id of [...airFought].sort()) {
    const wing = state.wings[id];
    if (wing) gainExperience(state, rules, wing.owner, 'air', rules.perWingDayMilli);
  }
}

/** The computer's use of experience, once a week: what it holds beyond its keep goes on the doctrines it is researching, one per pool. */
export function planDoctrineBoosts(state: GameState, rules: ExperiencePoolRules | undefined, research: ResearchRules | undefined, country: CountryId): { type: 'experience.doctrine'; country: CountryId; tech: string }[] {
  if (!rules || !research) return [];
  const active = state.countries[country]?.research.active ?? [];
  const out: { type: 'experience.doctrine'; country: CountryId; tech: string }[] = [];
  const used = new Set<Pool>();
  for (const project of [...active].sort((a, b) => (a.tech < b.tech ? -1 : 1))) {
    const pool = doctrinePool(rules, research, project.tech);
    if (!pool || used.has(pool)) continue;
    if (poolMilli(state, rules, country, pool) < (rules.doctrine.cost + (rules.ai?.keep[pool] ?? 0)) * MILLI) continue;
    used.add(pool);
    out.push({ type: 'experience.doctrine', country, tech: project.tech });
  }
  return out;
}

import type { LandData } from './land';
import { fleetSize } from './navy';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';

/**
 * Intelligence at the scale of nations. There are no agents to manage: each country runs a
 * bureau (0 to 5) and counter-intelligence (0 to 5), may focus on one country and work on
 * breaking one country's codes. What one country knows of another is a score from 0 to 100
 * in four fields, worked out fresh from its causes. Only the budget, the code-breaking work
 * and the codes already broken are kept in the game state.
 */

export const INTEL_FIELDS = ['army', 'navy', 'air', 'industry'] as const;
export type IntelField = (typeof INTEL_FIELDS)[number];
export type FieldPoints = Record<IntelField, number>;

export interface IntelRules {
  maxLevel: number;
  bureauCostDailyMilli: number;
  counterCostDailyMilli: number;
  points: {
    perBureauLevel: number;
    focus: number;
    sharedBorder: FieldPoints;
    atWar: FieldPoints;
    airRecon: FieldPoints;
    navalContact: FieldPoints;
    codesBroken: FieldPoints;
  };
  counterCutPerLevel: number;
  decryption: { workNeededMilli: number; workPerBureauLevelMilli: number; breakLastsDays: number };
  estimates: { unknownBelow: number; exactFrom: number; spreadMilliPerMissingPoint: number; detailFrom: number; freshEveryDays: number };
  /** Below this army, navy or air intel, foreign numbers away from the front show as a question mark. */
  contactBlurBelow: number;
  /** Added to a side's strength in land battles against a country whose codes it reads, in thousandths. */
  codesBrokenCombatMilli: number;
}

/** Where a country's intel comes from, before any of it starts. */
export interface StartingIntel {
  country: CountryId;
  bureau: number;
  counter: number;
  /** Codes already read at the start, with the days left before they change. */
  broken?: ReadonlyArray<{ target: CountryId; days: number }>;
}

/** The causes of one country's intel on another, for the tooltip. */
export type IntelCause = 'bureau' | 'focus' | 'sharedBorder' | 'atWar' | 'airRecon' | 'navalContact' | 'codesBroken' | 'counter';

export interface IntelReport {
  /** The final score in each field, 0 to 100. */
  levels: FieldPoints;
  /** Every cause with what it adds (or, for counter-intelligence, takes away) in each field. */
  causes: { cause: IntelCause; points: FieldPoints }[];
}

const zero = (): FieldPoints => ({ army: 0, navy: 0, air: 0, industry: 0 });
const all = (n: number): FieldPoints => ({ army: n, navy: n, air: n, industry: n });

/** Countries with land next to the observer's land, in ID order. Built once for a screen or a report. */
export function landNeighbours(state: GameState, land: LandData, observer: CountryId): CountryId[] {
  const found = new Set<CountryId>();
  for (const stateId of sortedIds(state.states)) {
    if (state.states[stateId]!.owner !== observer) continue;
    for (const p of land.provincesOfState[stateId] ?? []) {
      for (const n of land.neighbours[p] ?? []) {
        const owner = state.states[land.state[n] ?? '']?.owner;
        if (owner && owner !== observer) found.add(owner);
      }
    }
  }
  return [...found].sort();
}

/** Countries whose land the observer's air wings are flying missions over. */
export function reconTargets(state: GameState, observer: CountryId): Set<CountryId> {
  const found = new Set<CountryId>();
  for (const id of sortedIds(state.wings)) {
    const wing = state.wings[id]!;
    if (wing.owner !== observer || wing.mission === 'rest' || wing.planes <= 0) continue;
    const owner = state.states[wing.target]?.owner;
    if (owner && owner !== observer) found.add(owner);
  }
  return found;
}

/** Countries whose fleets share a sea zone with the observer's fleets at sea, or whose naval bases look out on it. */
export function navalContacts(state: GameState, land: LandData, observer: CountryId): Set<CountryId> {
  const zones = new Set<number>();
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.owner === observer && fleet.sea > 0) zones.add(fleet.sea);
  }
  const found = new Set<CountryId>();
  if (zones.size === 0) return found;
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.owner !== observer && fleet.sea > 0 && zones.has(fleet.sea)) found.add(fleet.owner);
  }
  for (const key of Object.keys(state.navalBases)) {
    const p = Number(key);
    if (!zones.has(land.seaOf[p] ?? 0)) continue;
    const owner = state.states[land.state[p] ?? '']?.owner;
    if (owner && owner !== observer) found.add(owner);
  }
  return found;
}

/** What is known about the observer's surroundings, worked out once and shared by every report on one screen. */
export interface IntelContext {
  neighbours: CountryId[];
  recon: Set<CountryId>;
  naval: Set<CountryId>;
}

export function intelContext(state: GameState, land: LandData, observer: CountryId): IntelContext {
  return { neighbours: landNeighbours(state, land, observer), recon: reconTargets(state, observer), naval: navalContacts(state, land, observer) };
}

/** The intel one country has on another, field by field, with every cause. A country knows itself fully. */
export function intelReport(state: GameState, rules: IntelRules, context: IntelContext, observer: CountryId, target: CountryId): IntelReport {
  if (observer === target) return { levels: all(100), causes: [] };
  const me = state.countries[observer];
  const them = state.countries[target];
  const causes: IntelReport['causes'] = [];
  if (!me || !them) return { levels: zero(), causes };
  const p = rules.points;
  if (me.intelBureau > 0) causes.push({ cause: 'bureau', points: all(me.intelBureau * p.perBureauLevel) });
  if (me.intelFocus === target) causes.push({ cause: 'focus', points: all(p.focus) });
  if (context.neighbours.includes(target)) causes.push({ cause: 'sharedBorder', points: { ...p.sharedBorder } });
  const a = observer < target ? `${observer}|${target}` : `${target}|${observer}`;
  if (state.wars.includes(a)) causes.push({ cause: 'atWar', points: { ...p.atWar } });
  if (context.recon.has(target)) causes.push({ cause: 'airRecon', points: { ...p.airRecon } });
  if (context.naval.has(target)) causes.push({ cause: 'navalContact', points: { ...p.navalContact } });
  if ((me.codesBroken[target] ?? 0) > 0) causes.push({ cause: 'codesBroken', points: { ...p.codesBroken } });
  if (them.intelCounter > 0) causes.push({ cause: 'counter', points: all(-them.intelCounter * rules.counterCutPerLevel) });
  const levels = zero();
  for (const field of INTEL_FIELDS) {
    let sum = 0;
    for (const c of causes) sum += c.points[field];
    levels[field] = Math.max(0, Math.min(100, sum));
  }
  return { levels, causes };
}

/** Days of work a country needs to break another's codes at its present budget, or 0 when it cannot. */
export function decryptionDays(state: GameState, rules: IntelRules, observer: CountryId, target: CountryId): number {
  const me = state.countries[observer];
  const them = state.countries[target];
  if (!me || !them || me.intelBureau <= 0) return 0;
  const pace = decryptionPaceMilli(rules, me.intelBureau, them.intelCounter);
  const left = rules.decryption.workNeededMilli - (me.decryptTarget === target ? me.decryptMilli : 0);
  return Math.ceil(left / pace);
}

/** Work done in a day, in thousandths of a day at bureau level 1 against no counter-intelligence. */
export function decryptionPaceMilli(rules: IntelRules, bureau: number, counter: number): number {
  return Math.max(1, Math.floor((bureau * rules.decryption.workPerBureauLevelMilli) / (1 + counter)));
}

/** Mandate a country's intelligence costs each day, in thousandths. */
export function intelCostMilli(rules: IntelRules, bureau: number, counter: number): number {
  return bureau * rules.bureauCostDailyMilli + counter * rules.counterCostDailyMilli;
}

/**
 * The daily round of intelligence, for every country in ID order.
 * - The bureau and counter-intelligence are paid for in Mandate. A country that cannot pay
 *   loses a level of the bureau first, then of counter-intelligence, until it can.
 * - Work on breaking codes goes on; when it is done the codes are read for a year.
 * - Codes being read count down to the day they are changed.
 */
export function dailyIntel(state: GameState, rules: IntelRules, ids: ReadonlyArray<string> = sortedIds(state.countries)): void {
  for (const id of ids) {
    const country = state.countries[id]!;
    while (country.intelBureau + country.intelCounter > 0 && country.mandateMilli < intelCostMilli(rules, country.intelBureau, country.intelCounter)) {
      if (country.intelBureau > 0) country.intelBureau -= 1;
      else country.intelCounter -= 1;
    }
    country.mandateMilli -= intelCostMilli(rules, country.intelBureau, country.intelCounter);
    for (const target of Object.keys(country.codesBroken).sort()) {
      const left = country.codesBroken[target]! - 1;
      if (left <= 0) delete country.codesBroken[target];
      else country.codesBroken[target] = left;
    }
    const target = country.decryptTarget;
    if (target === '') continue;
    const them = state.countries[target];
    if (!them || country.intelBureau <= 0) continue;
    country.decryptMilli += decryptionPaceMilli(rules, country.intelBureau, them.intelCounter);
    if (country.decryptMilli >= rules.decryption.workNeededMilli) {
      country.codesBroken[target] = rules.decryption.breakLastsDays;
      country.decryptTarget = '';
      country.decryptMilli = 0;
    }
  }
}

/** What the player sees of a figure: unknown, a range, or the exact number. */
export type Estimate = { kind: 'unknown' } | { kind: 'range'; low: number; high: number } | { kind: 'exact'; value: number };

/** A small whole-number hash of a text, so the same estimate is shown all week on every machine. */
function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/** Rounds a range outwards to a tidy step for its size. */
function tidy(low: number, high: number): [number, number] {
  const width = high - low;
  const step = width >= 2000 ? 100 : width >= 200 ? 10 : width >= 20 ? 5 : 1;
  return [Math.max(0, Math.floor(low / step) * step), Math.ceil(high / step) * step];
}

/**
 * The figure the observer sees for a true value at a level of intel. The true value is always
 * inside the range, at a place that changes once a week, so the middle of the range gives
 * nothing away. `key` names the figure (observer, target and what is counted).
 */
export function estimate(rules: IntelRules, value: number, level: number, key: string, hour: number): Estimate {
  const e = rules.estimates;
  if (level >= e.exactFrom) return { kind: 'exact', value };
  if (level < e.unknownBelow) return { kind: 'unknown' };
  const week = Math.floor(hour / (24 * e.freshEveryDays));
  // Width of the range, at least 2 so a range is never a single number.
  const width = Math.max(2, Math.floor((value * (100 - level) * e.spreadMilliPerMissingPoint) / MILLI));
  // Where the truth sits, between 10% and 90% of the way up the range.
  const place = 100 + (hashText(`${key}|${week}`) % 801);
  const low = value - Math.floor((width * place) / MILLI);
  const [a, b] = tidy(low, low + width);
  return { kind: 'range', low: a, high: b };
}

/** The true figures behind the intelligence tab, for one country. */
export interface NationFigures {
  formations: number;
  formationsByKind: Record<string, number>;
  ships: number;
  shipsByClass: Record<string, number>;
  aircraft: number;
  aircraftByType: Record<string, number>;
  workshops: number;
  arsenals: number;
  /** Equipment its production lines make, in line order. */
  producing: string[];
}

export function nationFigures(state: GameState, country: CountryId): NationFigures {
  const f: NationFigures = { formations: 0, formationsByKind: {}, ships: 0, shipsByClass: {}, aircraft: 0, aircraftByType: {}, workshops: 0, arsenals: 0, producing: [] };
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    if (u.owner !== country) continue;
    f.formations += 1;
    f.formationsByKind[u.formation] = (f.formationsByKind[u.formation] ?? 0) + 1;
  }
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.owner !== country) continue;
    f.ships += fleetSize(fleet);
    for (const kind of Object.keys(fleet.ships).sort()) f.shipsByClass[kind] = (f.shipsByClass[kind] ?? 0) + fleet.ships[kind]!;
  }
  for (const id of sortedIds(state.wings)) {
    const wing = state.wings[id]!;
    if (wing.owner !== country) continue;
    f.aircraft += wing.planes;
    f.aircraftByType[wing.type] = (f.aircraftByType[wing.type] ?? 0) + wing.planes;
  }
  for (const id of sortedIds(state.states)) {
    const s = state.states[id]!;
    if (s.owner !== country) continue;
    f.workshops += s.workshops;
    f.arsenals += s.arsenals;
  }
  for (const line of state.countries[country]?.production ?? []) f.producing.push(line.equipment);
  return f;
}

/** Provinces where the observer sees foreign formations up close: where its own formations stand and next to them. */
export function contactProvinces(state: GameState, land: LandData, observer: CountryId): Set<number> {
  const seen = new Set<number>();
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    if (u.owner !== observer) continue;
    seen.add(u.province);
    for (const n of land.neighbours[u.province] ?? []) seen.add(n);
  }
  return seen;
}

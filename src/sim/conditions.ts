// Conditions' modifiers: the summing and capping, kept apart from the Agenda trees so that politics,
// research and manpower can read them without importing the trees.
import type { CountryId, GameState } from './state';

/** Ongoing effects a Condition can carry. All in thousandths, added to the normal value. */
export const MODIFIERS = [
  /** Construction speed. 100 means 10% faster building. */
  'constructionSpeedMilli',
  /** Arsenal output. 100 means 10% more equipment. */
  'productionOutputMilli',
  /** Share of Workshops busy with the population's needs. -50 frees 5 points of every 100. */
  'civilianNeedsMilli',
  /** Extra Mandate a day, in thousandths of a point. */
  'dailyMandateMilli',
  /** Strength of the country's formations when attacking and defending. */
  'attackMilli',
  'defenceMilli',
  /** Moves the country's surrender line: 100 means it gives up only once 10 points more of its worth is lost. */
  'surrenderLineMilli',
  /** Men the country can call up: -250 leaves a quarter of its recruitable people out of reach. */
  'recruitableMilli',
  /** Research speed. -100 means every project goes 10% slower. */
  'researchSpeedMilli',
  /** Flat change to stability, in thousandths: -100 is ten points less. */
  'stabilityMilli',
  /** Flat change to war support, in thousandths. */
  'warSupportMilli',
  /** Above 0: the country joins no faction and is drawn into no new war (an armistice government). */
  'neutralityMilli',
] as const;
export type Modifier = (typeof MODIFIERS)[number];
/** The most (or least) the Conditions of one country may add up to for one modifier that is a share: 50%. */
export const MODIFIER_CAP_MILLI = 500;
/** The cap is on shares of a normal value; extra Mandate a day is a flat amount and has none. */
const CAPPED = (key: Modifier) => key !== 'dailyMandateMilli';
export type Modifiers = Partial<Record<Modifier, number>>;

/** Sum of one modifier over a country's Conditions. Cheap: a handful of Conditions at most. */
export function modifierOf(state: GameState, country: CountryId, key: Modifier): number {
  const handicap = state.handicaps?.[country]?.modifiers[key] ?? 0;
  const agenda = state.agendas[country];
  if (!agenda) return handicap;
  let sum = 0;
  for (const c of agenda.conditions) sum += c.modifiers[key] ?? 0;
  // Conditions pile up, so their sum stops at half the normal value either way; difficulty is added on top.
  return (CAPPED(key) ? Math.max(-MODIFIER_CAP_MILLI, Math.min(MODIFIER_CAP_MILLI, sum)) : sum) + handicap;
}

/** True when the Conditions' sum for a modifier is cut short by the cap (for tooltips). */
export function modifierCapped(state: GameState, country: CountryId, key: Modifier): boolean {
  let sum = 0;
  for (const c of state.agendas[country]?.conditions ?? []) sum += c.modifiers[key] ?? 0;
  return CAPPED(key) && Math.abs(sum) > MODIFIER_CAP_MILLI;
}

/** Each Condition's share of one modifier, for tooltips. */
export function modifierSources(state: GameState, country: CountryId, key: Modifier): { condition: string; milli: number }[] {
  return (state.agendas[country]?.conditions ?? []).filter((c) => c.modifiers[key]).map((c) => ({ condition: c.id, milli: c.modifiers[key]! }));
}

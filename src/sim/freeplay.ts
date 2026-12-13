import { HOURS_PER_DAY } from './calendar';
import type { LandData } from './land';
import { aiLuck } from './strategy';
import { guarantees, hasWarGoal, isAtWar, isJustifying, overlordOf, type DiplomacyAiRules } from './politics';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';

/**
 * Free play: the computer's war choices when the game rule "Computer play" is Free. No dates:
 * each country weighs every neighbour it could attack by what it would gain, what it fears, what
 * it believes, who is busy elsewhere and what it would cost, scaled by its character. Every
 * choice has a breakdown (`FreeScore.parts`), so the reason for a war can always be read.
 * Rules in data/ai/diplomacy-ai.json (`free`). The war itself is declared by the same commands
 * as any other (justify, then declare), only the choice of target differs from Historical play.
 */

/** A country's temperament, in thousandths: 500 is middling. */
export interface FreeCharacter {
  /** How much the good things count: gain, ideology, opening, odds. */
  aggression: number;
  /** How much the costs count. */
  caution: number;
  /** How much a hostile ideology counts. */
  zeal: number;
  /** How much a target busy elsewhere counts. */
  opportunism: number;
}

export interface FreeRules {
  /** Characters by country; `default` for the others. */
  characters: Record<string, FreeCharacter>;
  /** No free war before this many days into the game. */
  notBeforeDay: number;
  /** World Alarm (thousandths) below which no country starts a war of choice. */
  minAlarmMilli: number;
  /** Strength (army count) against the target and its core, in thousandths, needed to go to war. */
  minRatioMilli: number;
  /** Wars a country already fights above which it starts no new one. */
  maxOwnWars: number;
  /** Score needed to act, in thousandths. */
  scoreMinMilli: number;
  /** Gain per factory (Workshop or Arsenal) of the target, and the most it adds. */
  perFactoryMilli: number;
  gainCapMilli: number;
  /** Added when the target holds land that was once the attacker's own (`core`), per state, and the most. */
  claimMilli: number;
  claimCapMilli: number;
  /** Ideology: zeal times this, times how hostile the two ideologies are (affinity below 0). */
  ideologyMilli: number;
  /** Added times opportunism when the target is already fighting someone else. */
  openingMilli: number;
  /** Added when the target has a war goal on, or is justifying one against, the attacker: striking first. */
  threatMilli: number;
  /** Odds: added per thousandth of strength ratio above the minimum, and the most. */
  oddsPerMilli: number;
  oddsCapMilli: number;
  /** Costs, times caution: each war already under way, and each country that guarantees the target. */
  warCostMilli: number;
  guarantorCostMilli: number;
  /** The monthly wobble of the score, in thousandths either way (`aiLuck`). */
  luckMilli: number;
}

export interface FreeScore {
  target: CountryId;
  totalMilli: number;
  /** Strength ratio, in thousandths, of the attacker's side against the target's core. */
  ratioMilli: number;
  parts: { label: string; milli: number }[];
}

const ADJACENT = new WeakMap<GameState, { hour: number; map: Map<CountryId, Set<CountryId>> }>();

/** Which countries border which by land, from who owns each province's state (worked out once an hour at most). */
export function countryNeighbours(state: GameState, land: LandData): Map<CountryId, Set<CountryId>> {
  const cached = ADJACENT.get(state);
  if (cached && cached.hour === state.hour) return cached.map;
  const map = new Map<CountryId, Set<CountryId>>();
  const ownerOf = (p: number) => state.states[land.state[p] ?? '']?.owner;
  for (let p = 1; p < land.state.length; p++) {
    const a = ownerOf(p);
    if (!a) continue;
    for (const n of land.neighbours[p] ?? []) {
      const b = ownerOf(n);
      if (!b || b === a) continue;
      (map.get(a) ?? map.set(a, new Set()).get(a)!).add(b);
    }
  }
  ADJACENT.set(state, { hour: state.hour, map });
  return map;
}

/** Every neighbour the country could attack, best first, with the reasons. Empty while the rules say it is too soon or too calm. */
export function freeWarScores(
  state: GameState,
  ai: DiplomacyAiRules,
  country: CountryId,
  land: LandData,
  armyOf: (id: CountryId) => number,
  sidesOf: (target: CountryId) => { ours: CountryId[]; theirs: CountryId[] },
  ownWars: number,
): FreeScore[] {
  const rules = ai.free;
  if (!rules) return [];
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  if (day < rules.notBeforeDay || state.diplomacy.alarmMilli < rules.minAlarmMilli || ownWars > rules.maxOwnWars) return [];
  const me = state.politics[country];
  if (!me) return [];
  const character = rules.characters[country] ?? rules.characters.default!;
  const factories: Record<CountryId, number> = {};
  const claims: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    factories[s.owner] = (factories[s.owner] ?? 0) + s.workshops + s.arsenals;
    if (s.core === country && s.owner !== country) claims[s.owner] = (claims[s.owner] ?? 0) + 1;
  }
  const out: FreeScore[] = [];
  for (const target of [...(countryNeighbours(state, land).get(country) ?? [])].sort()) {
    const them = state.politics[target];
    if (!them || !state.countries[target] || isAtWar(state, country, target) || overlordOf(state, target)) continue;
    const sides = sidesOf(target);
    const ours = sides.ours.reduce((n, x) => n + armyOf(x), 0);
    const theirs = sides.theirs.reduce((n, x) => n + armyOf(x), 0);
    const ratioMilli = theirs === 0 ? 10 * MILLI : Math.trunc((ours * MILLI) / theirs);
    if (ratioMilli < rules.minRatioMilli) continue;
    const parts: FreeScore['parts'] = [];
    const add = (label: string, milli: number) => { if (milli !== 0) parts.push({ label, milli }); };
      const gain = Math.min(rules.gainCapMilli, (factories[target] ?? 0) * rules.perFactoryMilli);
    add('gain: its industry', gain);
    const claim = Math.min(rules.claimCapMilli, (claims[target] ?? 0) * rules.claimMilli);
    add('claim: land that was ours', claim);
    const hostility = Math.max(0, -(ai.affinityMilli[me.ideology]?.[them.ideology] ?? 0));
    const ideology = Math.trunc((character.zeal * hostility * rules.ideologyMilli) / (MILLI * MILLI));
    add('ideology: a rival creed', ideology);
    const opening = isBusy(state, target, country) ? Math.trunc((rules.openingMilli * character.opportunism) / MILLI) : 0;
    add('opening: it is fighting elsewhere', opening);
    const odds = Math.min(rules.oddsCapMilli, Math.trunc(((ratioMilli - rules.minRatioMilli) * rules.oddsPerMilli) / MILLI));
    add('odds: our strength against theirs', odds);
    const good = gain + claim + ideology + opening + odds;
    let total = Math.trunc((good * character.aggression) / 500);
    const threat = hasWarGoal(state, target, country) || isJustifying(state, target, country) ? rules.threatMilli : 0;
    add('threat: it is preparing against us', threat);
    total += threat;
    let guarantors = 0;
    for (const g of sortedIds(state.politics)) if (g !== country && g !== target && guarantees(state, g, target)) guarantors++;
    const cost = ownWars * rules.warCostMilli + guarantors * rules.guarantorCostMilli;
    const costScaled = Math.trunc((cost * character.caution) / 500);
    add('cost: wars under way and guarantors', -costScaled);
    total -= costScaled;
    const luck = rules.luckMilli > 0 ? aiLuck(state, country, `free:${target}`, 2 * rules.luckMilli + 1) - rules.luckMilli : 0;
    add('luck', luck);
    total += luck;
    out.push({ target, totalMilli: total, ratioMilli, parts });
  }
  return out.sort((a, b) => b.totalMilli - a.totalMilli || (a.target < b.target ? -1 : 1));
}

/** True when the target is at war with someone other than `country`. */
function isBusy(state: GameState, target: CountryId, country: CountryId): boolean {
  for (const c of state.conflicts) {
    const members = [...c.attackers, ...c.defenders];
    if (members.includes(target) && !members.includes(country)) return true;
  }
  return false;
}

/** The best target worth acting on, or undefined. */
export function bestFreeWar(scores: readonly FreeScore[], ai: DiplomacyAiRules): FreeScore | undefined {
  const rules = ai.free;
  if (!rules) return undefined;
  return scores.find((s) => s.totalMilli >= rules.scoreMinMilli);
}

/** A sentence for the war log: the best reasons first. */
export function freeReason(score: FreeScore): string {
  return score.parts
    .filter((p) => p.milli > 0)
    .sort((a, b) => b.milli - a.milli || (a.label < b.label ? -1 : 1))
    .slice(0, 3)
    .map((p) => p.label)
    .join('; ');
}

/**
 * Fighting power: one measure of how much a formation counts in a fight, used by the computer's
 * plans wherever they weigh one side against another (theatres, holding, posture), in place of
 * counting formations. A full-strength, fully organised standard infantry formation is about
 * `POWER_PER_INFANTRY`; a worn, half-strength one counts for much less, an armoured one for more.
 *
 * Power = (soft attack + hard attack + defence) of its design, times its strength, times a factor
 * for organisation running from a half (none left) to one (full). Whole numbers only. The rules of
 * battle never read it: it is the computer's estimate, not a rule.
 */
import { formationRule } from './formations';
import type { LandData, UnitState } from './land';
import { MILLI, type CountryId, type GameState } from './state';

/** Power of a standard infantry formation at full strength and organisation, for reading figures. */
export const POWER_PER_INFANTRY = 100;

const SCALE = new WeakMap<LandData, number>();

/** Thousandths that turn a design's attack + defence into power, so standard infantry comes to `POWER_PER_INFANTRY`. */
function scaleOf(land: LandData): number {
  let s = SCALE.get(land);
  if (s === undefined) {
    const inf = land.rules.formations.infantry;
    const base = inf ? inf.attack + (inf.hardAttack ?? 0) + inf.defence : 0;
    s = base > 0 ? Math.max(1, Math.round((POWER_PER_INFANTRY * MILLI) / base)) : MILLI;
    SCALE.set(land, s);
  }
  return s;
}

/** One formation's fighting power. */
export function unitPower(state: GameState, land: LandData, unit: UnitState): number {
  const rule = formationRule(state, land, unit.formation);
  if (!rule) return 0;
  const base = rule.attack + (rule.hardAttack ?? 0) + rule.defence;
  const org = MILLI / 2 + Math.floor(Math.max(0, Math.min(MILLI, unit.organisationMilli)) / 2);
  const scaled = Math.floor((base * scaleOf(land)) / MILLI);
  return Math.floor((scaled * Math.max(0, unit.strengthMilli) * org) / (MILLI * MILLI));
}

/** Every country's fighting power on land. */
export function powerByCountry(state: GameState, land: LandData): Record<CountryId, number> {
  const out: Record<CountryId, number> = {};
  for (const id in state.units) {
    const u = state.units[id]!;
    out[u.owner] = (out[u.owner] ?? 0) + unitPower(state, land, u);
  }
  return out;
}

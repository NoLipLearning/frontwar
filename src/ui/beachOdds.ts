import { MILLI, atWar, battleForecaster, estimate, intelContext, intelReport, landingBeaches, type ArmyState, type GameState, type IntelRules, type LandData, type UnitState } from '../sim';
import { showEstimate } from './IntelPanel';

/** What waits for an army on the beaches its landing plan goes in on. */
export interface BeachOdds {
  /** Formations already fighting on a beach. */
  storming: number;
  /** Enemy formations on the beaches, as well as intelligence can count them; '' when the beaches are open. */
  guards: string;
  /** How long the army would stand against how long the defenders would, at the beach it does best on (1000 = as long). */
  ratioMilli: number;
}

/** Works out a landing plan's beaches as the army itself will choose them, and the staff's study of storming them. Changes nothing. */
export function beachOdds(state: GameState, land: LandData, intel: IntelRules, army: ArmyState): BeachOdds | undefined {
  const landings = (state.landings ?? []).filter((l) => army.units.includes(l.unit));
  const fighting = landings.filter((l) => l.storm !== undefined);
  // Those on the beach fight where they are; before that the plan may still pick another beach.
  const beaches = fighting.length > 0 ? [...new Set(fighting.map((l) => l.target))] : landingBeaches(state, land, army);
  if (beaches.length === 0 || !land.rules.landings?.assault) return undefined;
  const at = new Map<number, UnitState[]>(beaches.map((p) => [p, []]));
  const owners = new Map<string, number>();
  for (const id of Object.keys(state.units).sort()) {
    const u = state.units[id]!;
    if (!at.has(u.province) || !atWar(state, army.owner, u.owner)) continue;
    at.get(u.province)!.push(u);
    owners.set(u.owner, (owners.get(u.owner) ?? 0) + 1);
  }
  if (owners.size === 0) return { storming: fighting.length, guards: '', ratioMilli: MILLI * MILLI };
  const context = intelContext(state, land, army.owner);
  const guards = [...owners].map(([owner, n]) => {
    const level = fighting.length > 0 ? 100 : intelReport(state, intel, context, army.owner, owner).levels.army;
    return showEstimate(estimate(intel, n, level, `${army.owner}|${owner}|beach${beaches[0]}`, state.hour));
  }).join(' + ');
  const forecast = battleForecaster(state, land, new Set([army.owner, ...owners.keys()]));
  const men = army.units.map((id) => state.units[id]!).filter(Boolean);
  const ratioMilli = Math.max(...beaches.map((p, i) => {
    const group = fighting.length > 0 ? fighting.filter((l) => l.target === p).map((l) => state.units[l.unit]!).filter(Boolean) : men.filter((_, k) => k % beaches.length === i);
    return group.length > 0 && at.get(p)!.length > 0 ? forecast(p, group, at.get(p)!, true) : 0;
  }));
  return { storming: fighting.length, guards, ratioMilli };
}

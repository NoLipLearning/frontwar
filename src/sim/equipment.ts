import { productionLedger, type EconomyRules, type EquipmentId } from './economy';
import type { LandData } from './land';
import { MILLI, type CountryId, type GameState } from './state';
import { formationRule } from './formations';

/** One kind of equipment as a country stands with it: in store, being made, in use and missing. */
export interface EquipmentLine {
  equipment: EquipmentId;
  /** In the stockpile, ready to hand out. */
  stock: number;
  /** Made per day by the Arsenals on it, in thousandths of an item. */
  madeDailyMilli: number;
  /** Arsenals working on it. */
  arsenals: number;
  /** Held by formations in the field. */
  inUse: number;
  /** What formations lack to be at full strength. */
  missing: number;
  /** Missing more than the stockpile can cover. */
  shortfall: number;
}

/**
 * The equipment picture for one country, for the Equipment tab. Pure: changes nothing.
 * Formations hold their equipment in proportion to their strength; air wings hold the aircraft fit to fly.
 */
export function equipmentLedger(state: GameState, rules: EconomyRules, land: LandData | undefined, country: CountryId): EquipmentLine[] {
  const own = state.countries[country];
  const kinds = new Set<EquipmentId>(Object.keys(rules.equipment));
  const inUse: Record<EquipmentId, number> = {}, missing: Record<EquipmentId, number> = {};
  if (land) {
    for (const id in state.units) {
      const unit = state.units[id]!;
      if (unit.owner !== country) continue;
      const kit = formationRule(state, land, unit.formation)?.equipment ?? {};
      for (const kind in kit) {
        kinds.add(kind);
        const full = kit[kind]!;
        const have = Math.floor((full * unit.strengthMilli) / MILLI);
        inUse[kind] = (inUse[kind] ?? 0) + have;
        missing[kind] = (missing[kind] ?? 0) + full - have;
      }
    }
  }
  // Aircraft: what the wings fly, and what they lack to be at full size.
  for (const id in state.wings) {
    const wing = state.wings[id]!;
    if (wing.owner !== country) continue;
    kinds.add(wing.type);
    inUse[wing.type] = (inUse[wing.type] ?? 0) + wing.planes;
    missing[wing.type] = (missing[wing.type] ?? 0) + Math.max(0, wing.size - wing.planes);
  }
  const made: Record<EquipmentId, { daily: number; arsenals: number }> = {};
  for (const line of productionLedger(state, rules, country).lines) {
    const m = (made[line.equipment] ??= { daily: 0, arsenals: 0 });
    m.daily += Math.floor((line.itemsDailyMilli * (own?.industryMilli ?? MILLI)) / MILLI);
    m.arsenals += line.arsenals;
  }
  for (const kind in own?.stockpile ?? {}) kinds.add(kind);
  return [...kinds].sort().map((equipment) => {
    const stock = own?.stockpile[equipment] ?? 0;
    const lacking = missing[equipment] ?? 0;
    return { equipment, stock, madeDailyMilli: made[equipment]?.daily ?? 0, arsenals: made[equipment]?.arsenals ?? 0, inUse: inUse[equipment] ?? 0, missing: lacking, shortfall: Math.max(0, lacking - stock) };
  });
}

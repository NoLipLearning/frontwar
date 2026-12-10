import type { Terrain } from './world';

/** What a kind of ground does to an army standing or fighting on it. */
export interface TerrainEffect {
  /** Time to move through, in thousandths: 1000 is normal, 1800 takes 80% longer. */
  movementCostMilli: number;
  /** Change to the attacker's strength, in thousandths: -350 is 35% weaker. */
  attackMilli: number;
  /** Change to the defender's strength, in thousandths. */
  defenceMilli: number;
  /** How much of each side can fight at once. Plains are 100. */
  combatWidth: number;
  /** How much supply gets through, in thousandths of normal. */
  supplyMilli: number;
  /** Extra daily wear on men and equipment, in thousandths of a percent. */
  attritionMilli: number;
}

export type RiverSize = 'river' | 'greatRiver';
export type UnitType = string;

/** Balance numbers for ground, loaded from data/rules/terrain.json. */
export interface TerrainRules {
  terrain: Record<Terrain, TerrainEffect>;
  /** Attacking or moving across a river. */
  rivers: Record<RiverSize, { attackMilli: number; movementCostMilli: number }>;
  /** Changes for particular kinds of unit on particular ground or river crossings. */
  unitTypes: Record<UnitType, Partial<Record<Terrain | RiverSize, Partial<TerrainEffect>>>>;
  /** Seasons. Absent: the weather is always clear. */
  weather?: WeatherRules;
}

export type Weather = 'clear' | 'mud' | 'snow';

/**
 * Seasons by latitude. Each band covers latitudes from `fromDegrees` up to the next band's, north
 * or south of the equator, and lists the months of mud and of snow as the northern half of the
 * world has them; the southern half has them six months later. Weather is never stored: it
 * follows from the date and the place.
 */
export interface WeatherRules {
  bands: { fromDegrees: number; mud: number[]; snow: number[] }[];
  /** What bad weather does: extra time to march in (thousandths, 500 = half as long again) and the change to an attacker's strength. */
  effects: Record<'mud' | 'snow', { movementCostMilli: number; attackMilli: number }>;
}

/** The weather in a month (1 to 12) at a latitude in hundredths of a degree, north positive. */
export function weatherAt(rules: WeatherRules | undefined, latCentidegrees: number, month: number): Weather {
  if (!rules) return 'clear';
  const degrees = Math.floor(Math.abs(latCentidegrees) / 100);
  let band: WeatherRules['bands'][number] | undefined;
  for (const b of rules.bands) if (degrees >= b.fromDegrees && (!band || b.fromDegrees > band.fromDegrees)) band = b;
  if (!band) return 'clear';
  const northern = latCentidegrees >= 0 ? month : ((month + 5) % 12) + 1;
  return band.snow.includes(northern) ? 'snow' : band.mud.includes(northern) ? 'mud' : 'clear';
}

/** The effect of a terrain on one kind of unit: the base effect plus that unit's own changes. */
export function terrainEffectFor(rules: TerrainRules, terrain: Terrain, unitType?: UnitType): TerrainEffect {
  const base = rules.terrain[terrain];
  const own = unitType ? rules.unitTypes[unitType]?.[terrain] : undefined;
  return {
    // Nothing moves faster than twice normal speed, whatever bonuses stack up.
    movementCostMilli: Math.max(500, base.movementCostMilli + (own?.movementCostMilli ?? 0)),
    attackMilli: base.attackMilli + (own?.attackMilli ?? 0),
    defenceMilli: base.defenceMilli + (own?.defenceMilli ?? 0),
    combatWidth: base.combatWidth + (own?.combatWidth ?? 0),
    supplyMilli: base.supplyMilli + (own?.supplyMilli ?? 0),
    attritionMilli: Math.max(0, base.attritionMilli + (own?.attritionMilli ?? 0)),
  };
}

/** The attacker's penalty for crossing a river, for one kind of unit. Never better than no penalty. */
export function riverCrossingAttackMilli(rules: TerrainRules, size: RiverSize, unitType?: UnitType): number {
  const own = unitType ? rules.unitTypes[unitType]?.[size]?.attackMilli ?? 0 : 0;
  return Math.min(0, rules.rivers[size].attackMilli + own);
}

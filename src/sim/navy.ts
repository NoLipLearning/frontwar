/**
 * Navies: fleets of ships kept as counts by class, the naval bases they lie at, and each
 * country's merchant convoys. Sea zones, missions and sea battles build on this.
 */

import type { CountryId, GameState } from './state';
import type { ProvinceId } from './world';

export type ShipClassId = string;
export type FleetId = string;

export interface ShipClassRule {
  /** Capital ships do the heavy fighting, screens protect them, submarines hunt convoys. */
  role: 'capital' | 'screen' | 'submarine';
}

export interface NavyRules {
  /** Cap on fleets per country (architecture rule 9). */
  maxFleetsPerCountry: number;
  classes: Record<ShipClassId, ShipClassRule>;
  /** Level of a naval base by its kind in the historical list. */
  baseLevels: Record<string, number>;
}

/** A fleet: ships by class, lying at a naval base. */
export interface FleetState {
  id: FleetId;
  owner: CountryId;
  /** Province of the naval base the fleet lies at. */
  base: ProvinceId;
  /** How many ships of each class. Classes with none are left out. */
  ships: Record<ShipClassId, number>;
}

export interface StartingFleet {
  owner: CountryId;
  base: ProvinceId;
  ships: Record<ShipClassId, number>;
}

export const fleetId = (n: number): FleetId => `F${String(n).padStart(6, '0')}`;

/** Who holds a naval base: the occupier of its province, or the owner of its state. Needs the state of each province. */
export function baseHolder(state: GameState, stateOfProvince: ReadonlyArray<string>, province: ProvinceId): CountryId | undefined {
  return state.control[province] ?? state.states[stateOfProvince[province]!]?.owner;
}

/** A country's ships of every class, over all its fleets. */
export function shipTotals(state: GameState, country: CountryId): Record<ShipClassId, number> {
  const totals: Record<ShipClassId, number> = {};
  for (const id in state.fleets) {
    const fleet = state.fleets[id]!;
    if (fleet.owner !== country) continue;
    for (const kind in fleet.ships) totals[kind] = (totals[kind] ?? 0) + fleet.ships[kind]!;
  }
  return totals;
}

export function fleetSize(fleet: FleetState): number {
  let n = 0;
  for (const kind in fleet.ships) n += fleet.ships[kind]!;
  return n;
}

export function fleetCount(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id in state.fleets) if (state.fleets[id]!.owner === country) n++;
  return n;
}

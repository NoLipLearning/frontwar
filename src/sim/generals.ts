import type { LandData } from './land';
import type { ArmyId, General } from './operations';
import type { CountryId, GameState } from './state';
import { armyCapacity } from './wartime';

/**
 * Choosing who leads an army: two armies change generals, or a general who leads none takes over
 * and the one he relieves waits on the reserve list with all he has learnt. A new general starts
 * his planning afresh. Only people do this; the computer keeps the generals its armies were given.
 */
export type GeneralCommand =
  /** Give an army the general of another army of the same country (`from`), who gets this one's in return. */
  | { type: 'army.swapGeneral'; country: CountryId; army: ArmyId; from: ArmyId }
  /** Give an army a general who leads no army, by name. */
  | { type: 'army.appoint'; country: CountryId; army: ArmyId; general: string };

export const isGeneralCommand = (command: { type: string }): command is GeneralCommand => command.type === 'army.swapGeneral' || command.type === 'army.appoint';

/** The generals of a country who lead no army: those relieved of one, as they were, then the rest on record. */
export function freeGenerals(state: GameState, land: LandData | undefined, country: CountryId): General[] {
  const leading = new Set<string>();
  for (const id in state.armies) if (state.armies[id]!.owner === country) leading.add(state.armies[id]!.general.name);
  const reserve = (state.countries[country]?.reserveGenerals ?? []).filter((g) => !leading.has(g.name));
  const known = new Set(reserve.map((g) => g.name));
  const onRecord = (land?.commanders?.[country] ?? []).filter((c) => !leading.has(c.name) && !known.has(c.name));
  return [...reserve, ...onRecord.map((c) => ({ name: c.name, skill: c.skill }))];
}

/** A general as he was when relieved, if he is on the reserve list; he leaves the list to take up his army. */
export function recallGeneral(state: GameState, country: CountryId, general: General): General {
  const own = state.countries[country]!;
  const back = own.reserveGenerals?.find((g) => g.name === general.name);
  if (!back || general.name === '') return general;
  own.reserveGenerals = own.reserveGenerals!.filter((g) => g !== back);
  if (own.reserveGenerals.length === 0) delete own.reserveGenerals;
  return back;
}

type Result = { ok: true } | { ok: false; reason: string };
const no = (reason: string): Result => ({ ok: false, reason });

export function validateGeneralCommand(state: GameState, command: GeneralCommand, land: LandData | undefined): Result {
  if (!land) return no('The map is not loaded');
  const army = state.armies[command.army];
  if (!army || army.owner !== command.country) return no('No such army');
  const tooLarge = (units: number, general: General) => units > armyCapacity(land, { general });
  if (command.type === 'army.swapGeneral') {
    const other = state.armies[command.from];
    if (!other || other.owner !== command.country) return no('No such army');
    if (other.id === army.id) return no('That general already leads this army');
    if (tooLarge(army.units.length, other.general) || tooLarge(other.units.length, army.general)) return no('Too many formations for that general');
    return { ok: true };
  }
  const general = freeGenerals(state, land, command.country).find((g) => g.name === command.general);
  if (!general || command.general === '') return no('That general is not free');
  if (tooLarge(army.units.length, general)) return no('Too many formations for that general');
  return { ok: true };
}

export function applyGeneralCommand(state: GameState, command: GeneralCommand, land: LandData | undefined): void {
  const army = state.armies[command.army]!;
  if (command.type === 'army.swapGeneral') {
    const other = state.armies[command.from]!;
    [army.general, other.general] = [other.general, army.general];
    other.planningMilli = 0;
  } else {
    const general = freeGenerals(state, land, command.country).find((g) => g.name === command.general)!;
    const relieved = army.general;
    army.general = recallGeneral(state, command.country, general);
    // An unnamed officer goes back to his staff; a named one waits for another army. Names come from the record, so the list is never longer than it.
    if (relieved.name !== '') state.countries[command.country]!.reserveGenerals = [...(state.countries[command.country]!.reserveGenerals ?? []), relieved].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  army.planningMilli = 0;
}

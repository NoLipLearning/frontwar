import pkg from '../../package.json';
import { valueFingerprint } from '../sim';
import { AIR_RULES, EVENTS, INTEL_RULES, LAND_RULES, MODS_IN_USE, NAVY_RULES, PEACE_RULES, RULES, TERRAIN_RULES } from './setup';

/** The version of FrontWar, as package.json gives it. Raise it for every build given to players. */
export const GAME_VERSION: string = pkg.version;

/**
 * A fingerprint of every rule book the game is played with (and, from the mods, whatever they
 * change). Saves carry it, so the game can say when a save was played under other rules, and
 * multiplayer refuses a player whose rules differ.
 */
export const RULES_FINGERPRINT: string = valueFingerprint({ RULES, LAND_RULES, NAVY_RULES, AIR_RULES, INTEL_RULES, TERRAIN_RULES, PEACE_RULES, EVENTS });

/** The stamp every save made now carries. */
export const SAVE_STAMP = { game: GAME_VERSION, rules: RULES_FINGERPRINT, ...(MODS_IN_USE.length > 0 ? { mods: MODS_IN_USE.map((m) => `${m.id}@${m.version}`) } : {}) };

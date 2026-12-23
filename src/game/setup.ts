import rulesJson from '../../data/rules/economy.json';
import airJson from '../../data/rules/air.json';
import intelJson from '../../data/rules/intel.json';
import landJson from '../../data/rules/land.json';
import eventsJson from '../../data/rules/events.json';
import populationJson from '../../data/rules/population.json';
import difficultyJson from '../../data/rules/difficulty.json';
import navyJson from '../../data/rules/navy.json';
import researchJson from '../../data/rules/research.json';
import peaceJson from '../../data/rules/peace.json';
import terrainJson from '../../data/rules/terrain.json';
import politicsJson from '../../data/rules/politics.json';
import diplomacyAiJson from '../../data/rules/diplomacy-ai.json';
import { AGENDAS } from './agendaBook';
import { applyStartingConditions } from '../sim/agenda';
import { activeMods, applyMods, type BookId, type Mod } from './mods';
import { STRATEGIES } from './strategyBook';
import anchorsJson from '../../data/ai/anchors.json';
import {
  buildLandData,
  createInitialState,
  grantStartingResearch,
  type AirRules,
  type DifficultyRules,
  type EconomyRules,
  type EventsData,
  type GameState,
  type IntelRules,
  refreshAccess,
  type LandData,
  type LandRules,
  type NavyRules,
  type NewGameOptions,
  type PeaceRules,
  type PoliticsRules,
  type PoliticsSetup,
  type PopulationRules,
  type RegionState,
  type ResearchRules,
  type TerrainRules,
  type WorldMap,
} from '../sim';
import type { AnchorBook } from '../sim/anchors';

/**
 * The whole game put together: every rule book, and how a new game starts from the 1936
 * scenario. The interface and the test tools (tools/observe.ts) both start games from here,
 * so a game watched in a tool is the same game a player gets.
 */

/** The game's own rule books, as the data files give them, by the names mods use. */
export const BASE_BOOKS: Record<BookId, unknown> = {
  economy: rulesJson,
  air: airJson,
  intel: intelJson,
  land: landJson,
  events: eventsJson,
  population: populationJson,
  difficulty: difficultyJson,
  navy: navyJson,
  research: researchJson,
  peace: peaceJson,
  terrain: terrainJson,
  politics: politicsJson,
  'diplomacy-ai': diplomacyAiJson,
  agendas: AGENDAS,
  strategy: STRATEGIES,
};

/** The rule books played with: the game's own with the mods that are on laid over them (none outside a browser). */
const MODDED = applyMods(BASE_BOOKS, activeMods());
const book = <T>(id: BookId) => MODDED.books[id] as unknown as T;
/** The mods in use, in load order. */
export const MODS_IN_USE: Mod[] = MODDED.used;
/** Words the mods add or change, by text key (English). */
export const MOD_TEXT: Record<string, string> = MODDED.text;

export const RESEARCH_RULES = book<ResearchRules>('research');
export const POLITICS_RULES = { ...book<object>('politics'), ai: book<unknown>('diplomacy-ai') } as unknown as PoliticsRules;
/** Economy rules, with research, politics, people and the Agendas attached so the simulation can find them. */
export const RULES: EconomyRules = { ...book<EconomyRules>('economy'), research: RESEARCH_RULES, politics: POLITICS_RULES, agendas: book<EconomyRules['agendas']>('agendas'), strategy: book<EconomyRules['strategy']>('strategy'), anchors: anchorsJson as unknown as AnchorBook, population: book<PopulationRules>('population'), difficulty: book<DifficultyRules>('difficulty') };
export const LAND_RULES = book<LandRules>('land');
export const NAVY_RULES = book<NavyRules>('navy');
export const AIR_RULES = book<AirRules>('air');
export const INTEL_RULES = book<IntelRules>('intel');
export const TERRAIN_RULES = book<TerrainRules>('terrain');
export const PEACE_RULES = book<PeaceRules>('peace');
export const EVENTS = book<EventsData>('events');

/** The 1936 start as tools/build-scenario.mjs writes it (public/scenario/1936.json). */
export interface Scenario {
  countries: { id: string; name: string; populationThousands: number | null; incomePerPersonUsd: number | null; basis: string }[];
  states: RegionState[];
  units?: NewGameOptions['units'];
  navalBases?: { province: number; name: string; level: number }[];
  fleets?: NewGameOptions['fleets'];
  ports?: { province: number; name: string }[];
  airfields?: { state: string; level: number; names?: string[] }[];
  wings?: NewGameOptions['wings'];
  intel?: NewGameOptions['intel'];
  politics?: PoliticsSetup;
  commanders?: LandData['commanders'];
  admirals?: LandData['admirals'];
}

/** A new game from the scenario (an empty world while it has not loaded yet). */
export function newGameState(scenario: Scenario | null, seed = 1936): GameState {
  const state = createInitialState({
    seed,
    countries: scenario?.countries ?? [],
    states: scenario?.states ?? [],
    units: scenario?.units ?? [],
    navalBases: scenario?.navalBases ?? [],
    ports: scenario?.ports ?? [],
    fleets: scenario?.fleets ?? [],
    airfields: scenario?.airfields ?? [],
    wings: scenario?.wings ?? [],
    intel: scenario?.intel ?? [],
    politics: scenario?.politics,
  });
  grantStartingResearch(state, RESEARCH_RULES);
  if (scenario) applyStartingConditions(state, AGENDAS);
  // Overlords and allies may march over each other's ground from the first hour, not only after the first day's round.
  refreshAccess(state);
  return state;
}

/** The map as the simulation sees it, with every rule book that rides on it. */
export function buildLand(world: WorldMap, scenario: Scenario | null): LandData {
  const land = buildLandData(world, LAND_RULES, TERRAIN_RULES, NAVY_RULES, AIR_RULES, { intel: INTEL_RULES, peace: PEACE_RULES });
  land.commanders = scenario?.commanders;
  land.admirals = scenario?.admirals;
  land.events = EVENTS;
  land.politicsRules = POLITICS_RULES;
  return land;
}

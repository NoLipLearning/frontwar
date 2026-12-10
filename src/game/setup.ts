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
import { STRATEGIES } from './strategyBook';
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

/**
 * The whole game put together: every rule book, and how a new game starts from the 1936
 * scenario. The interface and the test tools (tools/observe.ts) both start games from here,
 * so a game watched in a tool is the same game a player gets.
 */

export const RESEARCH_RULES = researchJson as unknown as ResearchRules;
export const POLITICS_RULES = { ...politicsJson, ai: diplomacyAiJson } as unknown as PoliticsRules;
/** Economy rules, with research, politics, people and the Agendas attached so the simulation can find them. */
export const RULES: EconomyRules = { ...(rulesJson as unknown as EconomyRules), research: RESEARCH_RULES, politics: POLITICS_RULES, agendas: AGENDAS, strategy: STRATEGIES, population: populationJson as unknown as PopulationRules, difficulty: difficultyJson as unknown as DifficultyRules };
export const LAND_RULES = landJson as unknown as LandRules;
export const NAVY_RULES = navyJson as unknown as NavyRules;
export const AIR_RULES = airJson as unknown as AirRules;
export const INTEL_RULES = intelJson as unknown as IntelRules;
export const TERRAIN_RULES = terrainJson as unknown as TerrainRules;
export const PEACE_RULES = peaceJson as unknown as PeaceRules;
export const EVENTS = eventsJson as unknown as EventsData;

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
  return state;
}

/** The map as the simulation sees it, with every rule book that rides on it. */
export function buildLand(world: WorldMap, scenario: Scenario | null): LandData {
  const land = buildLandData(world, LAND_RULES, TERRAIN_RULES, NAVY_RULES, AIR_RULES, { intel: INTEL_RULES, peace: PEACE_RULES });
  land.commanders = scenario?.commanders;
  land.events = EVENTS;
  land.politicsRules = POLITICS_RULES;
  return land;
}

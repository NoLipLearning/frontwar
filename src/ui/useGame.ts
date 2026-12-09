import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import rulesJson from '../../data/rules/economy.json';
import airJson from '../../data/rules/air.json';
import landJson from '../../data/rules/land.json';
import navyJson from '../../data/rules/navy.json';
import terrainJson from '../../data/rules/terrain.json';
import politicsJson from '../../data/rules/politics.json';
import diplomacyAiJson from '../../data/rules/diplomacy-ai.json';
import {
  GameSession,
  buildLandData,
  createInitialState,
  loadGame,
  type AirRules,
  saveGame,
  type Command,
  type CommandResult,
  type EconomyRules,
  type GameState,
  type LandData,
  type LandRules,
  type NavyRules,
  type NewGameOptions,
  type PoliticsRules,
  type PoliticsSetup,
  type RegionState,
  type TerrainRules,
  type WorldMap,
} from '../sim';

const SAVE_KEY = 'frontwar.save';

/** Game hours simulated per second of real time at each speed. Speed 0 is paused. */
export const SPEED_HOURS_PER_SECOND = [0, 2, 8, 24, 96, 480];

export const POLITICS_RULES = { ...politicsJson, ai: diplomacyAiJson } as unknown as PoliticsRules;
export const RULES = { ...rulesJson, politics: POLITICS_RULES } as unknown as EconomyRules;
export const LAND_RULES = landJson as unknown as LandRules;
export const NAVY_RULES = navyJson as unknown as NavyRules;
export const AIR_RULES = airJson as unknown as AirRules;
export const TERRAIN_RULES = terrainJson as unknown as TerrainRules;

interface Scenario {
  countries: { id: string; name: string; populationThousands: number | null; incomePerPersonUsd: number | null; basis: string }[];
  states: RegionState[];
  units?: NewGameOptions['units'];
  navalBases?: { province: number; name: string; level: number }[];
  fleets?: NewGameOptions['fleets'];
  ports?: { province: number; name: string }[];
  airfields?: { state: string; level: number; names?: string[] }[];
  wings?: NewGameOptions['wings'];
  politics?: PoliticsSetup;
}

function newState(scenario: Scenario | null): GameState {
  return createInitialState({
    seed: 1936,
    countries: scenario?.countries ?? [],
    states: scenario?.states ?? [],
    units: scenario?.units ?? [],
    navalBases: scenario?.navalBases ?? [],
    ports: scenario?.ports ?? [],
    fleets: scenario?.fleets ?? [],
    airfields: scenario?.airfields ?? [],
    wings: scenario?.wings ?? [],
    politics: scenario?.politics,
  });
}

/**
 * Connects the interface to a game session. The interface only reads state and
 * sends commands. The session moves to a background thread once the simulation
 * does enough work to need it.
 */
export function useGame() {
  const sessionRef = useRef<GameSession>(null);
  if (sessionRef.current === null) sessionRef.current = new GameSession(newState(null), RULES);
  const scenarioRef = useRef<Scenario | null>(null);
  const landRef = useRef<LandData | undefined>(undefined);
  const playerRef = useRef('');
  const [ready, setReady] = useState(false);
  const [speed, setSpeed] = useState(0);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    let cancelled = false;
    fetch(`${import.meta.env.BASE_URL}scenario/1936.json`)
      .then((r) => r.json() as Promise<Scenario>)
      .then((scenario) => {
        if (cancelled) return;
        scenarioRef.current = scenario;
        sessionRef.current = new GameSession(newState(scenario), RULES, landRef.current);
        setReady(true);
      })
      .catch(() => setReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const hoursPerSecond = SPEED_HOURS_PER_SECOND[speed] ?? 0;
    if (hoursPerSecond === 0) return;
    const framesPerSecond = 20;
    let carry = 0;
    const timer = setInterval(() => {
      carry += hoursPerSecond / framesPerSecond;
      const whole = Math.floor(carry);
      if (whole > 0) {
        carry -= whole;
        sessionRef.current!.advance(whole);
        redraw();
      }
    }, 1000 / framesPerSecond);
    return () => clearInterval(timer);
  }, [speed]);

  /** Sends a command. It takes effect at once when paused, so the screen never lags behind a click. */
  const issue = useCallback((command: Command): CommandResult => {
    const result = sessionRef.current!.issue(command);
    redraw();
    return result;
  }, []);

  const save = useCallback(() => {
    localStorage.setItem(SAVE_KEY, saveGame(sessionRef.current!.state));
  }, []);

  const load = useCallback((): boolean => {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return false;
    sessionRef.current = new GameSession(loadGame(text), RULES, landRef.current);
    setSpeed(0);
    redraw();
    return true;
  }, []);

  const restart = useCallback(() => {
    sessionRef.current = new GameSession(newState(scenarioRef.current), RULES, landRef.current);
    setSpeed(0);
    redraw();
  }, []);

  /** Tells the game which country the person is playing. The computer moves the armies of all the others. */
  const setPlayer = useCallback((player: string) => {
    playerRef.current = player;
  }, []);

  /** Hands the loaded map to the simulation, so armies know the ground they march over. */
  const setWorld = useCallback((world: WorldMap) => {
    landRef.current = buildLandData(world, LAND_RULES, TERRAIN_RULES, NAVY_RULES, AIR_RULES);
    sessionRef.current!.land = landRef.current;
    redraw();
  }, []);

  const fingerprint = useCallback(() => sessionRef.current!.fingerprint(), []);

  const session = sessionRef.current;
  // Kept current on every draw, so new games, loaded games and a change of country all pick it up.
  session.aiCountries = Object.keys(session.state.countries).filter((id) => id !== playerRef.current);
  const baseNames = [...(scenarioRef.current?.navalBases ?? []), ...(scenarioRef.current?.ports ?? [])];
  const airfieldNames: Record<string, string[]> = {};
  for (const a of scenarioRef.current?.airfields ?? []) if (a.names && a.names.length > 0) airfieldNames[a.state] = a.names;
  return { airfieldNames, baseNames, state: session.state, land: session.land, setWorld, setPlayer, ready, fingerprint, speed, setSpeed, issue, save, load, restart };
}

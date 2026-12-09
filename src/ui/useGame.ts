import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import rulesJson from '../../data/rules/economy.json';
import airJson from '../../data/rules/air.json';
import landJson from '../../data/rules/land.json';
import navyJson from '../../data/rules/navy.json';
import terrainJson from '../../data/rules/terrain.json';
import {
  GameSession,
  buildLandData,
  createInitialState,
  loadGame,
  newStatsHistory,
  type AirRules,
  saveGame,
  type Command,
  type CommandResult,
  type EconomyRules,
  type GameState,
  isStatsHistory,
  type LandData,
  type LandRules,
  type NavyRules,
  type NewGameOptions,
  type RegionState,
  type TerrainRules,
  type WorldMap,
} from '../sim';

const SAVE_KEY = 'frontwar.save';
/** The Charts history is saved beside the game, not inside it, so it never changes the save format. */
const STATS_KEY = 'frontwar.stats';

/** Game hours simulated per second of real time at each speed. Speed 0 is paused. */
export const SPEED_HOURS_PER_SECOND = [0, 2, 8, 24, 96, 480];

export const RULES = rulesJson as unknown as EconomyRules;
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
    localStorage.setItem(STATS_KEY, JSON.stringify(sessionRef.current!.stats));
  }, []);

  const load = useCallback((): boolean => {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return false;
    sessionRef.current = new GameSession(loadGame(text), RULES, landRef.current);
    try {
      const stats = JSON.parse(localStorage.getItem(STATS_KEY) ?? 'null');
      // Only history that ends where the save does belongs to it.
      if (isStatsHistory(stats) && stats.hours[stats.hours.length - 1] !== undefined && stats.hours[stats.hours.length - 1]! <= sessionRef.current.state.hour) {
        sessionRef.current.stats = stats;
        sessionRef.current.sampleStats();
      }
    } catch {
      // A damaged history is dropped; the charts start again from the loaded date.
    }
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
    const session = sessionRef.current!;
    session.land = landRef.current;
    // The first sample was taken before the map arrived, so it lacks provinces: take it again.
    if (session.stats.hours.length === 1 && session.stats.hours[0] === session.state.hour) {
      session.stats = newStatsHistory();
      session.sampleStats();
    }
    redraw();
  }, []);

  /** Runs the game forward as fast as the machine allows, a little each frame so the screen stays alive. */
  const [running, setRunning] = useState<{ left: number; total: number } | null>(null);
  const runFor = useCallback((hours: number, done?: () => void) => {
    setSpeed(0);
    let left = hours;
    setRunning({ left, total: hours });
    const frame = () => {
      const started = performance.now();
      while (left > 0 && performance.now() - started < 30) {
        const step = Math.min(24, left);
        sessionRef.current!.advance(step);
        left -= step;
      }
      setRunning(left > 0 ? { left, total: hours } : null);
      redraw();
      if (left > 0) requestAnimationFrame(frame);
      else done?.();
    };
    requestAnimationFrame(frame);
  }, []);

  const fingerprint = useCallback(() => sessionRef.current!.fingerprint(), []);

  const session = sessionRef.current;
  // Kept current on every draw, so new games, loaded games and a change of country all pick it up.
  session.aiCountries = Object.keys(session.state.countries).filter((id) => id !== playerRef.current);
  const baseNames = [...(scenarioRef.current?.navalBases ?? []), ...(scenarioRef.current?.ports ?? [])];
  const airfieldNames: Record<string, string[]> = {};
  for (const a of scenarioRef.current?.airfields ?? []) if (a.names && a.names.length > 0) airfieldNames[a.state] = a.names;
  return { stats: session.stats, cheatsAllowed: session.allowCheats, runFor, running, airfieldNames, baseNames, state: session.state, land: session.land, setWorld, setPlayer, ready, fingerprint, speed, setSpeed, issue, save, load, restart };
}

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import rulesJson from '../../data/rules/economy.json';
import airJson from '../../data/rules/air.json';
import intelJson from '../../data/rules/intel.json';
import landJson from '../../data/rules/land.json';
import eventsJson from '../../data/rules/events.json';
import populationJson from '../../data/rules/population.json';
import navyJson from '../../data/rules/navy.json';
import researchJson from '../../data/rules/research.json';
import peaceJson from '../../data/rules/peace.json';
import terrainJson from '../../data/rules/terrain.json';
import { NetClient } from '../net/client';
import { SPEED_HOURS_PER_SECOND } from '../net/protocol';
import politicsJson from '../../data/rules/politics.json';
import diplomacyAiJson from '../../data/rules/diplomacy-ai.json';
import { AGENDAS } from './agendaBook';
import {
  GameSession,
  buildLandData,
  createInitialState,
  grantStartingResearch,
  loadGame,
  newStatsHistory,
  type AirRules,
  type IntelRules,
  saveGame,
  type Command,
  type CommandResult,
  type EconomyRules,
  type EventsData,
  type PopulationRules,
  type GameState,
  isStatsHistory,
  type LandData,
  type LandRules,
  type NavyRules,
  type PeaceRules,
  type NewGameOptions,
  type PoliticsRules,
  type PoliticsSetup,
  type RegionState,
  type ResearchRules,
  type TerrainRules,
  type WorldMap,
} from '../sim';

const SAVE_KEY = 'frontwar.save';
/** The Charts history is saved beside the game, not inside it, so it never changes the save format. */
const STATS_KEY = 'frontwar.stats';

export { SPEED_HOURS_PER_SECOND };

/**
 * Where the multiplayer server is. The game served by the server itself (npm run host) talks to
 * the same address; the development server forwards /net to it (see vite.config.ts).
 */
export function defaultServerUrl(): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/net`;
}

export const RESEARCH_RULES = researchJson as unknown as ResearchRules;
export const POLITICS_RULES = { ...politicsJson, ai: diplomacyAiJson } as unknown as PoliticsRules;
/** Economy rules, with research, politics and the Agendas attached so the simulation can find them. */
export const RULES: EconomyRules = { ...(rulesJson as unknown as EconomyRules), research: RESEARCH_RULES, politics: POLITICS_RULES, agendas: AGENDAS, population: populationJson as unknown as PopulationRules };
export const LAND_RULES = landJson as unknown as LandRules;
export const NAVY_RULES = navyJson as unknown as NavyRules;
export const AIR_RULES = airJson as unknown as AirRules;
export const INTEL_RULES = intelJson as unknown as IntelRules;
export const TERRAIN_RULES = terrainJson as unknown as TerrainRules;
export const PEACE_RULES = peaceJson as unknown as PeaceRules;

interface Scenario {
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

function newState(scenario: Scenario | null): GameState {
  const state = createInitialState({
    seed: 1936,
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
  const netRef = useRef<NetClient | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${import.meta.env.BASE_URL}scenario/1936.json`)
      .then((r) => r.json() as Promise<Scenario>)
      .then((scenario) => {
        if (cancelled) return;
        scenarioRef.current = scenario;
        if (landRef.current) landRef.current.commanders = scenario.commanders;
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

  /**
   * Sends a command. It takes effect at once when paused, so the screen never lags behind a click.
   * In multiplayer it goes to the server, which gives it an hour on every machine.
   */
  const issue = useCallback((command: Command): CommandResult => {
    const net = netRef.current;
    const result = net?.session ? net.submit(command) : sessionRef.current!.issue(command);
    redraw();
    return result;
  }, []);

  /** Opens a multiplayer room (no code) or joins a friend's (with their code). */
  const connect = useCallback((url: string, name: string, room?: string) => {
    netRef.current?.close();
    setSpeed(0);
    netRef.current = new NetClient(url, name, room, {
      makeSession: (snapshot) => {
        const session = GameSession.fromSnapshot(snapshot, RULES, landRef.current);
        session.checkpointEveryDays = 365;
        // Cheats would be refused by the other machines and split the game: off for everyone.
        session.allowCheats = false;
        return session;
      },
      onChange: redraw,
    });
    redraw();
  }, []);

  /** Leaves the multiplayer game. This machine keeps the game as it stood, to carry on alone or save. */
  const disconnect = useCallback(() => {
    const net = netRef.current;
    netRef.current = null;
    if (net?.session) sessionRef.current = net.session;
    net?.close();
    redraw();
  }, []);

  /** Host: starts the multiplayer game from the game on this screen (new, or loaded from a save). */
  const startMultiplayer = useCallback(() => {
    netRef.current?.start(sessionRef.current!);
  }, []);

  const save = useCallback(() => {
    const session = netRef.current?.session ?? sessionRef.current!;
    localStorage.setItem(SAVE_KEY, saveGame(session.state));
    localStorage.setItem(STATS_KEY, JSON.stringify(session.stats));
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
    landRef.current = buildLandData(world, LAND_RULES, TERRAIN_RULES, NAVY_RULES, AIR_RULES, { intel: INTEL_RULES, peace: PEACE_RULES });
    landRef.current.commanders = scenarioRef.current?.commanders;
    landRef.current.events = eventsJson as unknown as EventsData;
    sessionRef.current!.land = landRef.current;
    if (netRef.current?.session) netRef.current.session.land = landRef.current;
    // The first sample was taken before the map arrived, so it lacks provinces: take it again.
    const first = sessionRef.current!;
    if (first.stats.hours.length === 1 && first.stats.hours[0] === first.state.hour) {
      first.stats = newStatsHistory();
      first.sampleStats();
    }
    redraw();
  }, []);

  /** Runs the game forward as fast as the machine allows, a little each frame so the screen stays alive. Single player only. */
  const [running, setRunning] = useState<{ left: number; total: number } | null>(null);
  const runFor = useCallback((hours: number, done?: () => void) => {
    if (netRef.current?.session) return;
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

  const fingerprint = useCallback(() => (netRef.current?.session ?? sessionRef.current!).fingerprint(), []);

  const net = netRef.current;
  const online = net?.session ?? null;
  const session = online ?? sessionRef.current;
  // Kept current on every draw, so new games, loaded games and a change of country all pick it up.
  // In multiplayer the server decides who the computer plays, the same on every machine.
  if (!online) session.aiCountries = Object.keys(session.state.countries).filter((id) => id !== playerRef.current);
  const baseNames = [...(scenarioRef.current?.navalBases ?? []), ...(scenarioRef.current?.ports ?? [])];
  const airfieldNames: Record<string, string[]> = {};
  for (const a of scenarioRef.current?.airfields ?? []) if (a.names && a.names.length > 0) airfieldNames[a.state] = a.names;
  const shownSpeed = online ? net!.speed : speed;
  const changeSpeed = online ? (n: number) => net!.setSpeed(n) : setSpeed;
  return { stats: session.stats, cheatsAllowed: session.allowCheats, runFor, running, airfieldNames, baseNames, state: session.state, land: session.land, setWorld, setPlayer, ready, fingerprint, speed: shownSpeed, setSpeed: changeSpeed, issue, save, load, restart, net, connect, disconnect, startMultiplayer };
}

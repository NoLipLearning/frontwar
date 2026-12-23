import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { NetClient } from '../net/client';
import { SPEED_HOURS_PER_SECOND } from '../net/protocol';
import { AIR_RULES, INTEL_RULES, LAND_RULES, NAVY_RULES, PEACE_RULES, POLITICS_RULES, RESEARCH_RULES, RULES, TERRAIN_RULES, buildLand, newGameState as newState, type Scenario } from '../game/setup';
import {
  GameSession,
  readSaveStamp,
  buildLandData,
  createInitialState,
  grantStartingResearch,
  loadGame,
  replayEnd,
  newStatsHistory,
  type AirRules,
  type IntelRules,
  saveGame,
  startingOrders,
  type Command,
  type CommandResult,
  type EconomyRules,
  type EventsData,
  type PopulationRules,
  type GameState,
  isStatsHistory,
  isBattleLog,
  isReplayHistory,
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

import { GAME_VERSION, RULES_FINGERPRINT, SAVE_STAMP } from '../game/version';

/** Secrets the multiplayer server gave this browser, by room code, to take back a place after a drop. */
const TOKENS_KEY = 'frontwar.netTokens';
function readTokens(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}
import { bootFail, bootStep } from './boot';
import { fetchFile, readJson } from './fetchFile';
import { lastTook, note } from './perf';
import { setRescue } from './rescue';
import { plainReason, plainResult } from './refusals';
import { getSave, newGameId, newestSave, putSave, type SaveKind } from './saveStore';
import { t } from './lang/en';
import { saveProblemKind } from './shell';

/** While the clock runs, the screens are redrawn at most this often (milliseconds)... */
const MIN_REDRAW_MS = 150;
/** ...and the screens may take at most a sixth of the time between redraws. */
const REDRAW_COST_FACTOR = 6;
/** While the clock runs the game gets a turn this often (milliseconds), about once a frame... */
const TURN_MS = 16;
/** ...and works at most about this long in it, or this long while it is falling behind the chosen speed. */
const BUDGET_MS = 6;
const BUSY_BUDGET_MS = 11;
/** The longest stretch of real time one turn is asked to make up, and how far the game may fall behind before hours are dropped. */
const MAX_GAP_MS = 250;
const CATCH_UP_MS = 750;
/** Turns in a row behind the clock (about half a second) before the player is told the machine cannot keep up. */
const LAG_TURNS = 30;

const SAVE_KEY = 'frontwar.save';
/** The Charts history is saved beside the game, not inside it, so it never changes the save format. */
const STATS_KEY = 'frontwar.stats';
const PLAYER_KEY = 'frontwar.player';
/** Marks a save file as FrontWar's. */
const FILE_FORMAT = 'frontwar-save';

export { SPEED_HOURS_PER_SECOND };

/**
 * What the player should know about where a save came from: made by another version of the game,
 * or played under other rules (a mod, say). '' when it matches this game, or carries no stamp.
 */
export function saveNote(text: string): string {
  const stamp = readSaveStamp(text);
  if (!stamp) return '';
  if (stamp.game !== SAVE_STAMP.game) return t('saves.otherVersion', { version: stamp.game, now: SAVE_STAMP.game });
  if (stamp.rules !== SAVE_STAMP.rules) return t('saves.otherRules');
  return '';
}

/**
 * Where the multiplayer server is. The game served by the server itself (npm run host) talks to
 * the same address; the development server forwards /net to it (see vite.config.ts).
 */
export function defaultServerUrl(): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/net`;
}

export { AIR_RULES, INTEL_RULES, LAND_RULES, NAVY_RULES, PEACE_RULES, POLITICS_RULES, RESEARCH_RULES, RULES, TERRAIN_RULES };

/** The orders a country a person plays starts the game with. A refused one is left out: it is only a head start. */
function prepare(session: GameSession, country: string): void {
  session.settle();
  for (const command of startingOrders(session.state, RULES, session.land, country)) session.issue(command);
}

/**
 * Connects the interface to a game session. The interface only reads state and
 * sends commands. The session moves to a background thread once the simulation
 * does enough work to need it.
 *
 * `onRefused` is told, in plain words, about every order of the player's that the game refuses, whichever screen
 * sent it. The computer's orders never pass through here.
 */
export function useGame(onRefused?: (text: string) => void) {
  const refusedRef = useRef(onRefused);
  refusedRef.current = onRefused;
  const sessionRef = useRef<GameSession>(null);
  if (sessionRef.current === null) sessionRef.current = new GameSession(newState(null), RULES);
  const scenarioRef = useRef<Scenario | null>(null);
  const landRef = useRef<LandData | undefined>(undefined);
  const playerRef = useRef('');
  const [ready, setReady] = useState(false);
  const [speed, setSpeed] = useState(0);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** Counts orders given, so what the screens keep between redraws (useFresh.ts) is worked out again after one. */
  const ordersRef = useRef(0);
  const netRef = useRef<NetClient | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchFile('scenario/1936.json', readJson<Scenario>)
      .then((scenario) => {
        if (cancelled) return;
        scenarioRef.current = scenario;
        if (landRef.current) { landRef.current.commanders = scenario.commanders; landRef.current.admirals = scenario.admirals; }
        sessionRef.current = new GameSession(newState(scenario), RULES, landRef.current);
        setReady(true);
        bootStep('scenario');
      })
      // Without the 1936 start there is no game: say so rather than open an empty world.
      .catch((error: unknown) => { if (!cancelled) bootFail('file', error instanceof Error ? error.message : String(error)); });
    return () => {
      cancelled = true;
    };
  }, []);

  /** True while this machine cannot keep up with the chosen speed: the game then runs as fast as it can instead. */
  const [lagging, setLagging] = useState(false);
  /** An error in the simulation stops the clock and goes to the crash screen, which offers to save the game (Crash.tsx). */
  const [broken, setBroken] = useState<{ error: unknown } | null>(null);
  if (broken) throw broken.error;
  useEffect(() => {
    const hoursPerSecond = SPEED_HOURS_PER_SECOND[speed] ?? 0;
    if (hoursPerSecond === 0) {
      setLagging(false);
      return;
    }
    let owed = 0;
    let behind = 0;
    let last = performance.now();
    // The screens are redrawn less often than the game moves: often enough for the clock and the counters to
    // look alive, never so often that redrawing them takes the time the map needs to pan smoothly. A slow
    // machine (redraws that take long) redraws less often still.
    let lastDraw = 0;
    let drawnHour = -1;
    const timer = setInterval(() => {
      const session = sessionRef.current!;
      const started = performance.now();
      // Real time since the last turn, but never a long gap (another tab was in front, or the machine slept).
      owed += (hoursPerSecond * Math.min(MAX_GAP_MS, started - last)) / 1000;
      last = started;
      // Hours there was no time for are let go rather than piled up, so the clock never races to catch up.
      const most = Math.max(1, (hoursPerSecond * CATCH_UP_MS) / 1000);
      behind = owed > most ? Math.min(LAG_TURNS * 2, behind + 1) : Math.max(0, behind - 1);
      owed = Math.min(owed, most);
      setLagging(behind >= LAG_TURNS);
      // The screens get a turn of their own, between two hours and apart from the game's work.
      if (!session.midHour && session.state.hour !== drawnHour && started - lastDraw >= Math.max(MIN_REDRAW_MS, lastTook('screens') * REDRAW_COST_FACTOR)) {
        lastDraw = started;
        drawnHour = session.state.hour;
        redraw();
        return;
      }
      if (owed < 1 && !session.midHour) return;
      // An hour is played in parts (GameSession.stepPart), so the heavy end of a day is spread over several
      // turns and the map keeps moving in between.
      const budget = behind > 0 ? BUSY_BUDGET_MS : BUDGET_MS;
      try {
        do {
          if (session.stepPart()) owed -= 1;
        } while ((owed >= 1 || session.midHour) && performance.now() - started < budget);
      } catch (error) {
        clearInterval(timer);
        setBroken({ error });
      }
      note('simulation', performance.now() - started);
    }, TURN_MS);
    return () => clearInterval(timer);
  }, [speed]);

  /**
   * Sends a command. It takes effect at once when paused, so the screen never lags behind a click.
   * In multiplayer it goes to the server, which gives it an hour on every machine.
   * This one keeps the simulation's own words for a refusal and tells nobody: for the test console, which prints them.
   */
  const issueQuietly = useCallback((command: Command): CommandResult => {
    const net = netRef.current;
    const result = net?.session ? net.submit(command) : sessionRef.current!.issue(command);
    ordersRef.current++;
    redraw();
    return result;
  }, []);

  /** Sends one of the player's orders. A refusal always reaches the player, and comes back in plain words. */
  const issue = useCallback((command: Command): CommandResult => {
    const result = plainResult(command, issueQuietly(command));
    if (!result.ok) refusedRef.current?.(result.reason);
    return result;
  }, [issueQuietly]);

  /** Opens a multiplayer room (no code) or joins a friend's (with their code). */
  const connect = useCallback((url: string, name: string, room?: string, password?: string) => {
    netRef.current?.close();
    setSpeed(0);
    let lastDraw = 0, begun = false;
    netRef.current = new NetClient(url, name, room, {
      makeSession: (snapshot) => {
        const session = GameSession.fromSnapshot(snapshot, RULES, landRef.current);
        // A game of its own on this screen, with its own autosaves; being sent the host's copy again later is not a new one.
        if (!begun) {
          begun = true;
          gameIdRef.current = newGameId();
          setGameNo((n) => n + 1);
        }
        session.checkpointEveryDays = 365;
        // Cheats would be refused by the other machines and split the game: off for everyone.
        session.allowCheats = false;
        // An order can be overtaken by events between being sent and its hour: the player who gave it is told.
        session.onRefused = (command, reason) => {
          if (command.country === netRef.current?.country) refusedRef.current?.(plainReason(reason, command.type));
        };
        return session;
      },
      onChange: (clock) => {
        // The clock alone redraws no more often than in a game played alone; news shows at once.
        const now = performance.now();
        if (clock && now - lastDraw < Math.max(MIN_REDRAW_MS, lastTook('screens') * REDRAW_COST_FACTOR)) return;
        lastDraw = now;
        if (!clock) ordersRef.current++;
        redraw();
      },
    }, undefined, {
      game: GAME_VERSION,
      rules: RULES_FINGERPRINT,
      password: password || undefined,
      token: room ? readTokens()[room.toUpperCase()] : undefined,
      onToken: (code, token) => {
        // Kept in this browser so a reload or a dropped line gets the same place back.
        try {
          const kept = Object.entries(readTokens()).filter(([c]) => c !== code).slice(-19);
          localStorage.setItem(TOKENS_KEY, JSON.stringify(Object.fromEntries([...kept, [code, token]])));
        } catch {
          // Storage refused: returning works by name instead.
        }
      },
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
    const net = netRef.current;
    if (!net) return;
    // The players' countries get their first-day orders in a copy, before the game goes out to every machine.
    sessionRef.current!.settle();
    const session = new GameSession(loadGame(saveGame(sessionRef.current!.state)), RULES, landRef.current);
    for (const country of [...new Set(net.players.map((p) => p.country))].filter((c) => c !== '').sort()) prepare(session, country);
    net.start(session);
  }, []);

  /** Gives the player's country its first-day orders: production lines, ships and armies (src/sim/starting.ts). */
  const prepareCountry = useCallback((country: string) => { prepare(sessionRef.current!, country); redraw(); }, []);

  /** Watch mode: the computer plays every country, the person's own too. Single player only. */
  const [watching, setWatching] = useState(false);
  /** Counts the games put on screen (new, loaded or opened), so the screens can start afresh for each. */
  const [gameNo, setGameNo] = useState(0);

  /**
   * Saves the game into the save library (and the simple browser storage, as a fallback for
   * Continue). Autosaves and quick saves roll over; named saves stay until deleted. False when nothing was kept.
   */
  const humanRef = useRef('');
  const ironRef = useRef('');
  /** Which game is on screen, so each game keeps its own autosaves (src/ui/saveStore.ts). */
  const gameIdRef = useRef(newGameId());
  const save = useCallback(async (kind: SaveKind = 'manual', name = ''): Promise<boolean> => {
    const session = netRef.current?.session ?? sessionRef.current!;
    // An ironman game has one save, written over every time, whatever kind of save was asked for.
    const iron = session.state.options?.ironman === true && !netRef.current?.session;
    if (iron) {
      kind = 'ironman';
      name = '';
      ironRef.current ||= `i${Date.now()}`;
    }
    session.settle();
    const text = saveGame(session.state, SAVE_STAMP);
    let kept = false;
    try {
      localStorage.setItem(SAVE_KEY, text);
      localStorage.setItem(STATS_KEY, JSON.stringify(session.stats));
      localStorage.setItem(PLAYER_KEY, playerRef.current);
      kept = true;
    } catch {
      // Simple storage holds a few megabytes only; a big game goes to the library alone.
    }
    try {
      // The time of saving is this computer's clock, kept beside the save and never inside the game.
      await putSave({ kind, name, gameId: gameIdRef.current, country: playerRef.current, hour: session.state.hour, savedAt: Date.now(), ...SAVE_STAMP, text, stats: session.stats, replay: session.replay, battles: session.battles }, iron ? ironRef.current : undefined);
      kept = true;
    } catch {
      // No database in this browser (private browsing in some browsers): the simple storage has it.
    }
    if (kept) setNewest(playerRef.current || 'DEU');
    return kept;
  }, []);

  /** The country of the newest save, as last read from the library. */
  const [newest, setNewest] = useState<string | null>(null);
  const problemRef = useRef('');
  const problemWords = (text: string) => (saveProblemKind(text) === 'newer' ? t('saves.newer') : t('start.badFile'));
  /** Puts a saved game on the screen. `stats` is its chart history, if it came with one. */
  const noteRef = useRef('');
  const open = useCallback((text: string, stats: unknown, replay?: unknown, id = '', battles?: unknown, gameId?: string): void => {
    noteRef.current = saveNote(text);
    sessionRef.current = new GameSession(loadGame(text), RULES, landRef.current);
    // The one save of an ironman game is written over under its own ID; any other source starts a new one.
    ironRef.current = id.startsWith('i') ? id : '';
    // A save from before games had identifiers, or a file without one, starts a list of its own.
    gameIdRef.current = gameId ?? newGameId();
    // A loaded game is the person's own to play: watching an earlier game does not carry into it.
    setWatching(false);
    setGameNo((n) => n + 1);
    problemRef.current = '';
    // The replay carries on only if it ends where the save does and was made on this map.
    if (isReplayHistory(replay) && replayEnd(replay) <= sessionRef.current.state.hour && (!landRef.current || replay.first.length === landRef.current.state.length)) sessionRef.current.replay = replay;
    // The battle log comes back with it, unless it runs past the save.
    if (isBattleLog(battles) && battles.records.every((r) => r.startHour <= sessionRef.current!.state.hour && r.endHour <= sessionRef.current!.state.hour)) sessionRef.current.battles = battles;
    // Only history that ends where the save does belongs to it. Anything else is dropped; the charts start again from the loaded date.
    if (isStatsHistory(stats) && stats.hours[stats.hours.length - 1] !== undefined && stats.hours[stats.hours.length - 1]! <= sessionRef.current.state.hour) {
      sessionRef.current.stats = stats;
      sessionRef.current.sampleStats();
    }
    setSpeed(0);
    redraw();
  }, []);

  /** Opens the newest save (from the library, else the simple browser storage). Returns the country it was played as, or null when there is none. */
  const load = useCallback(async (id?: string): Promise<string | null> => {
    problemRef.current = '';
    let entry: Awaited<ReturnType<typeof getSave>>;
    try {
      entry = await getSave(id ?? (await newestSave())?.id ?? '');
    } catch {
      // No library: fall back to the simple storage below.
    }
    if (entry) {
      try {
        open(entry.text, entry.stats, entry.replay, entry.id, entry.battles, entry.gameId);
        return entry.country;
      } catch {
        problemRef.current = problemWords(entry.text);
        return null;
      }
    }
    if (id) return null;
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return null;
    let stats: unknown = null;
    try {
      stats = JSON.parse(localStorage.getItem(STATS_KEY) ?? 'null');
    } catch {
      // A damaged history is dropped.
    }
    try {
      open(text, stats);
    } catch {
      problemRef.current = problemWords(text);
      return null;
    }
    return localStorage.getItem(PLAYER_KEY) ?? '';
  }, [open]);

  /** What to tell the player about the save just opened ('' for nothing). */
  const lastLoadNote = useCallback(() => noteRef.current, []);

  /** Why the last load or opened file failed, in words ('' when it did not). */
  const lastLoadProblem = useCallback(() => problemRef.current, []);

  /** The country of the newest saved game, or '' when there is none. */
  const refreshNewest = useCallback(() => {
    newestSave()
      .then((entry) => setNewest(entry ? entry.country || 'DEU' : null))
      .catch(() => setNewest(null));
  }, []);
  useEffect(refreshNewest, [refreshNewest]);
  const savedPlayer = useCallback((): string => newest ?? (localStorage.getItem(SAVE_KEY) ? localStorage.getItem(PLAYER_KEY) ?? 'DEU' : ''), [newest]);

  /** The game as the text of a save file, to keep or to send to a friend. */
  const exportSave = useCallback((): string => {
    const session = netRef.current?.session ?? sessionRef.current!;
    session.settle();
    return JSON.stringify({ format: FILE_FORMAT, player: playerRef.current, save: saveGame(session.state, SAVE_STAMP), stats: session.stats, replay: session.replay, gameId: gameIdRef.current });
  }, []);

  // What the crash screen saves the game with, should the interface break.
  useEffect(() => setRescue({
    save: (name) => save('manual', name),
    file: exportSave,
    playing: () => (netRef.current?.session ?? sessionRef.current!).state.hour > 0,
  }), [save, exportSave]);

  /** Opens the text of a save file. Returns the country it was played as, or null when it is not a FrontWar save. */
  const importSave = useCallback((text: string): string | null => {
    let save = '';
    try {
      const file = JSON.parse(text) as { format?: unknown; player?: unknown; save?: unknown; stats?: unknown; replay?: unknown; gameId?: unknown };
      if (file.format === FILE_FORMAT && typeof file.save === 'string') {
        save = file.save;
        open(save, file.stats, file.replay, '', undefined, typeof file.gameId === 'string' ? file.gameId : undefined);
        return typeof file.player === 'string' ? file.player : '';
      }
    } catch {
      // Told apart below.
    }
    problemRef.current = problemWords(save);
    return null;
  }, [open]);

  /** The 1939 start's save, fetched once. */
  const text1939Ref = useRef<string | null>(null);
  const text1939 = useCallback(async (): Promise<string | null> => {
    if (text1939Ref.current === null) {
      const file = await fetchFile('scenario/1939.json', readJson<{ format?: string; save?: string }>);
      if (file.format !== 'frontwar-start' || typeof file.save !== 'string') return null;
      text1939Ref.current = file.save;
    }
    return text1939Ref.current;
  }, []);
  /** The 1939 start to look at on the start screen, or null when it cannot be fetched. The game itself is untouched. */
  const start1939 = useCallback(async (): Promise<GameState | null> => {
    try {
      const text = await text1939();
      return text === null ? null : loadGame(text);
    } catch {
      return null;
    }
  }, [text1939]);

  /**
   * Starts a new game in 1936 or on the eve of war in 1939. The 1939 start is a prepared game
   * (public/scenario/1939.json, built by tools/build-1939.ts), fetched when first asked for.
   */
  const restartFrom = useCallback(async (year: number): Promise<boolean> => {
    ironRef.current = '';
    gameIdRef.current = newGameId();
    if (year === 1939) {
      try {
        const text = await text1939();
        if (text === null) return false;
        sessionRef.current = new GameSession(loadGame(text), RULES, landRef.current);
      } catch {
        return false;
      }
    } else {
      sessionRef.current = new GameSession(newState(scenarioRef.current), RULES, landRef.current);
    }
    setSpeed(0);
    setGameNo((n) => n + 1);
    redraw();
    return true;
  }, []);

  const restart = useCallback(() => {
    ironRef.current = '';
    gameIdRef.current = newGameId();
    sessionRef.current = new GameSession(newState(scenarioRef.current), RULES, landRef.current);
    setSpeed(0);
    setGameNo((n) => n + 1);
    redraw();
  }, []);

  /** Tells the game which country the person is playing. The computer moves the armies of all the others. */
  const setPlayer = useCallback((player: string) => {
    playerRef.current = player;
  }, []);

  /** Hands the loaded map to the simulation, so armies know the ground they march over. */
  const setWorld = useCallback((world: WorldMap) => {
    sessionRef.current!.settle();
    landRef.current = buildLand(world, scenarioRef.current);
    sessionRef.current!.land = landRef.current;
    if (netRef.current?.session) netRef.current.session.land = landRef.current;
    // The first sample was taken before the map arrived, so it lacks provinces: take it again.
    const first = sessionRef.current!;
    first.sampleStats();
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
  session.logBattles = true;
  // A redraw may fall between two parts of an hour (GameSession.stepPart). Reading the state then is harmless,
  // but who the computer plays changes only between hours.
  const human = watching ? '' : playerRef.current;
  if (!online && (human !== humanRef.current || !session.midHour)) {
    session.settle();
    humanRef.current = human;
    session.aiCountries = Object.keys(session.state.countries).filter((id) => id !== human);
  }
  const baseNames = [...(scenarioRef.current?.navalBases ?? []), ...(scenarioRef.current?.ports ?? [])];
  const airfieldNames: Record<string, string[]> = {};
  for (const a of scenarioRef.current?.airfields ?? []) if (a.names && a.names.length > 0) airfieldNames[a.state] = a.names;
  const shownSpeed = online ? net!.speed : speed;
  const changeSpeed = online ? (n: number) => net!.setSpeed(n) : setSpeed;
  return { orders: ordersRef.current, replay: session.replay, ironman: session.state.options?.ironman === true && !online, lagging: lagging && !online, watching: watching && !online, setWatching, stats: session.stats, alarmLog: session.alarmLog, cheatsAllowed: session.allowCheats, restartFrom, start1939, battles: session.battles, runFor, running, airfieldNames, baseNames, state: session.state, land: session.land, setWorld, setPlayer, gameNo, refreshNewest, lastLoadProblem, ready, fingerprint, speed: shownSpeed, setSpeed: changeSpeed, issue, issueQuietly, save, load, lastLoadNote, savedPlayer, exportSave, importSave, restart, prepareCountry, net, connect, disconnect, startMultiplayer };
}

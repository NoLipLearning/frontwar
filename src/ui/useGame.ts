import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import rulesJson from '../../data/rules/economy.json';
import {
  GameSession,
  createInitialState,
  loadGame,
  saveGame,
  type Command,
  type CommandResult,
  type EconomyRules,
  type GameState,
  type RegionState,
} from '../sim';

const SAVE_KEY = 'frontwar.save';

/** Game hours simulated per second of real time at each speed. Speed 0 is paused. */
export const SPEED_HOURS_PER_SECOND = [0, 2, 8, 24, 96, 480];

export const RULES = rulesJson as unknown as EconomyRules;

interface Scenario {
  countries: { id: string; name: string; populationThousands: number | null; incomePerPersonUsd: number | null; basis: string }[];
  states: RegionState[];
}

function newState(scenario: Scenario | null): GameState {
  return createInitialState({
    seed: 1936,
    countries: scenario?.countries ?? [],
    states: scenario?.states ?? [],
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
        sessionRef.current = new GameSession(newState(scenario), RULES);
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
    sessionRef.current = new GameSession(loadGame(text), RULES);
    setSpeed(0);
    redraw();
    return true;
  }, []);

  const restart = useCallback(() => {
    sessionRef.current = new GameSession(newState(scenarioRef.current), RULES);
    setSpeed(0);
    redraw();
  }, []);

  const fingerprint = useCallback(() => sessionRef.current!.fingerprint(), []);

  const session = sessionRef.current;
  return { state: session.state, ready, fingerprint, speed, setSpeed, issue, save, load, restart };
}

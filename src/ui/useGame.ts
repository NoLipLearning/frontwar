import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { GameSession, createInitialState, loadGame, saveGame, type Command, type CommandResult } from '../sim';

const SAVE_KEY = 'frontwar.save';

/** Game hours simulated per second of real time at each speed. Speed 0 is paused. */
export const SPEED_HOURS_PER_SECOND = [0, 2, 8, 24, 96, 480];

function newSession(): GameSession {
  return new GameSession(
    createInitialState({
      seed: 1936,
      countries: [
        { id: 'FRA', name: 'France' },
        { id: 'GER', name: 'Germany' },
        { id: 'POL', name: 'Poland' },
        { id: 'SOV', name: 'Soviet Union' },
      ],
    }),
  );
}

/**
 * Connects the interface to a game session. The interface only reads state and
 * sends commands. In milestone 1 the session moves to a background thread.
 */
export function useGame() {
  const sessionRef = useRef<GameSession>(null);
  if (sessionRef.current === null) sessionRef.current = newSession();
  const [speed, setSpeed] = useState(0);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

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
    sessionRef.current = new GameSession(loadGame(text));
    setSpeed(0);
    redraw();
    return true;
  }, []);

  const restart = useCallback(() => {
    sessionRef.current = newSession();
    setSpeed(0);
    redraw();
  }, []);

  const session = sessionRef.current;
  return { state: session.state, fingerprint: session.fingerprint(), speed, setSpeed, issue, save, load, restart };
}

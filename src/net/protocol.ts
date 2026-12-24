/**
 * The multiplayer messages between the game and the relay server (`server/relay.ts`).
 *
 * How a multiplayer game stays in step (deterministic lockstep with a relay):
 * - Every machine runs the whole simulation. Only commands cross the network, never state.
 * - The server is the clock and the referee. It gives each command an hour and a sequence
 *   number, sends it to everyone, and tells everyone how far they may run (`go`). Nobody
 *   simulates past that hour, so every command reaches every machine before its hour.
 * - The server lets the game run at the chosen speed, but never more than a short lead
 *   ahead of the slowest player, so a slow computer slows the game instead of falling behind.
 * - The computer players run on every machine from the same state, so their orders agree
 *   without being sent.
 * - Once a day every machine sends a fingerprint of its state. If one differs from the
 *   host's, the server reports which part of the game differs and the host's game is
 *   sent to that player, who carries on from it.
 *
 * This file is plain TypeScript with no imports at run time, so the server can load it directly.
 */
import type { Command, ScheduledCommand } from '../sim/commands';
import type { AiChange, SessionSnapshot } from '../sim/session';

/** Bumped whenever a message changes shape. A server refuses players on another version. */
export const NET_VERSION = 4;

/**
 * Game hours per second of real time at each speed. Speed 0 is paused.
 *
 * Paced like the grand strategy games of this kind, where a game day takes real seconds and a
 * campaign from 1936 to 1945 takes several evenings: a game day lasts 48, 12, 4.8, 2.4 and
 * 1 second at speeds 1 to 5. A year takes about 73 minutes at speed 2, 15 minutes at speed 4
 * and 6 minutes at speed 5. Testing uses the console's run command and `npm run soak`, which
 * are not tied to this clock.
 */
export const SPEED_HOURS_PER_SECOND = [0, 0.5, 2, 5, 10, 24];

/** Real seconds one game day takes at a speed, for the clock's tooltips. 0 when paused. */
export function secondsPerDay(speed: number): number {
  const hours = SPEED_HOURS_PER_SECOND[speed] ?? 0;
  return hours === 0 ? 0 : 24 / hours;
}

/** How often machines compare fingerprints, in game hours. */
export const CHECK_EVERY_HOURS = 24;

/** The most game hours the server lets the game run ahead of the slowest player. */
export function maxLeadHours(speed: number): number {
  return Math.max(24, SPEED_HOURS_PER_SECOND[speed] ?? 0);
}

export interface PlayerInfo {
  id: number;
  name: string;
  /** Country chosen in the lobby, '' for none (watching). */
  country: string;
  connected: boolean;
}

/** Messages from a player to the server. */
export type ClientMessage =
  /**
   * First message on a new connection. No room code creates a new room. `game` and `rules` are the
   * game version and rules fingerprint: everyone in a room must match the player who opened it, or
   * the games would split. `password` is set by whoever opens the room and asked of everyone else.
   * `token` is the secret the server gave this player before, to take back their place after a drop.
   * `have` is the hour of the game this machine still holds from before the drop: if nobody else has it, the room goes on from theirs.
   */
  | { type: 'hello'; version: number; name: string; room?: string; game?: string; rules?: string; password?: string; token?: string; have?: number }
  | { type: 'pick'; country: string }
  /** Host only: starts the game from this save (a new game or a loaded one) at its hour. */
  | { type: 'start'; save: string; hour: number }
  /**
   * Anyone may pause (speed 0). While running only the host changes the speed. While paused a
   * speed above 0 is a vote to play on: the game resumes when whoever called the pause votes, or
   * once more than half of the players at the table have (the host's vote names the speed). A
   * pause nobody at the table called, as at the start of the game, is the host's to lift.
   */
  | { type: 'speed'; speed: number }
  | { type: 'command'; command: Command }
  /** The hour this machine has reached. */
  | { type: 'at'; hour: number }
  /** Fingerprints of each part of the state at the start of `hour`. */
  | { type: 'check'; hour: number; parts: Record<string, string> }
  /** Host only: the game as it stands, for players who join or must resync. */
  | { type: 'snapshot'; to: number[]; snapshot: SessionSnapshot }
  | { type: 'chat'; text: string }
  /** Leaving on purpose: the place and country are free at once. A dropped line keeps both. */
  | { type: 'leave' };

/** Messages from the server to players. */
export type ServerMessage =
  /** `token` lets this player take back their place if the connection drops. Keep it secret. */
  | { type: 'welcome'; you: number; room: string; token: string; locked: boolean }
  /** The clock is held for these players, who are behind (slow computer or connection). Empty when nobody is. */
  | { type: 'waiting'; players: number[] }
  | { type: 'lobby'; host: number; players: PlayerInfo[]; started: boolean; speed: number }
  /** The game begins (or this player joins it) from this snapshot. */
  | { type: 'begin'; snapshot: SessionSnapshot }
  /** This player's own game is the one the room goes on with (see `have`), from this hour. */
  | { type: 'resume'; until: number }
  | ({ type: 'command' } & ScheduledCommand)
  /** Players may simulate until the start of this hour. */
  | { type: 'go'; until: number }
  | { type: 'speed'; speed: number; by: number }
  /** The game is paused: who called it (0 for nobody at the table), who has voted to play on, and how many votes it takes. */
  | { type: 'pause'; by: number; votes: number[]; needed: number }
  | ({ type: 'control' } & AiChange)
  /** Host only: send a snapshot to these players. */
  | { type: 'snapshotWanted'; to: number[] }
  /** These players' games differed from the host's at `hour`, in these parts. They are being resynced. */
  | { type: 'desync'; hour: number; players: number[]; parts: string[] }
  | { type: 'chat'; from: number; text: string }
  | { type: 'error'; message: string };

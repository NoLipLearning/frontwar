/**
 * What the screens and the background thread that runs the game say to each other.
 *
 * - The game (`GameSession`, and `NetClient` in multiplayer) lives in the background only (host.ts).
 * - The screens hold a copy (client.ts), brought up to date by patches between two game hours. The next patch is
 *   made only when the screens say `ready`, so a slow screen gets fewer, never a queue of them.
 * - An order is numbered and tried on the copy at once, so a click shows immediately, and is then given for real
 *   in the background. Each patch says up to which order it includes; the copy goes back to the true game and
 *   tries the later ones on it again. The copy can therefore never drift away from the game.
 */
import type { AlarmLog } from '../sim/alarmlog';
import type { BattleLog } from '../sim/battlelog';
import type { Command } from '../sim/commands';
import type { EconomyRules } from '../sim/economy';
import type { LandData } from '../sim/land';
import type { ReplayHistory } from '../sim/replay';
import type { SaveStamp } from '../sim/save';
import type { GameState } from '../sim/state';
import type { StatsHistory } from '../sim/stats';
import type { NetClient } from '../net/client';
import type { Patch } from './patch';

/** Everything of a game the screens read: the state and the records kept beside it. */
export interface Tree {
  state: GameState;
  stats: StatsHistory;
  alarmLog: AlarmLog;
  battles: BattleLog;
  replay: ReplayHistory;
}

/** What the screens read of a multiplayer connection. */
export type NetInfo = Pick<NetClient, 'status' | 'locked' | 'waitingFor' | 'you' | 'room' | 'host' | 'players' | 'started' | 'speed' | 'lastSpeed' | 'pause' | 'lastDesync' | 'desyncBundle' | 'chat' | 'error'> & {
  /** The game on screen is the multiplayer game. */
  inGame: boolean;
};

export type ToHost =
  /** The rule books, mods included. First of all. */
  | { type: 'rules'; rules: EconomyRules }
  /** The map, for this game and those after it. */
  | { type: 'land'; land: LandData }
  /** Puts a game on. `kept` when the charts came with a save: they get a sample of the day it is opened. */
  | { type: 'open'; open: number; tree: Tree; kept: boolean }
  /** The country the person plays ('' for none); the computer plays the others. */
  | { type: 'human'; seq: number; human: string }
  /** An order. `army`: the ID the copy gave the army this order raises. */
  | { type: 'command'; seq: number; command: Command; army?: string }
  | { type: 'speed'; speed: number }
  /** Plays this many hours as fast as possible. */
  | { type: 'run'; seq: number; hours: number }
  /** The screens have shown the last patch and can take another. */
  | { type: 'ready'; open: number }
  | { type: 'save'; id: number; stamp: SaveStamp }
  | { type: 'connect'; conn: number; url: string; name: string; room?: string; game: string; rules: string; password?: string; token?: string }
  | { type: 'disconnect' }
  /** Host of a room: starts the multiplayer game from the game on screen. */
  | { type: 'netStart' }
  | { type: 'netPick'; country: string }
  | { type: 'netSpeed'; speed: number }
  | { type: 'netSay'; text: string };

export type FromHost =
  /** The background thread is up. */
  | { type: 'hello' }
  /**
   * The game now: `patch` on the last one sent, or a `whole` new one (multiplayer began, or the host's game was
   * sent again). `acked` is the last order it includes. `busyMs`: time spent calculating since the last one.
   */
  | { type: 'state'; open: number; acked: number; patch?: Patch; whole?: Tree; lagging: boolean; busyMs: number; run: { left: number; total: number } | null }
  /** An order that the copy accepted was refused by the game, which had moved on. */
  | { type: 'refused'; command: Command; reason: string }
  /** An army the copy called `from` is called `to` in the game: another country raised one at the same moment. */
  | { type: 'army'; from: string; to: string }
  /** Always right behind the state it belongs to. */
  | { type: 'saved'; id: number; text: string }
  | { type: 'net'; conn: number; info: NetInfo }
  | { type: 'token'; room: string; token: string }
  /** The simulation failed. Nothing more comes. */
  | { type: 'broken'; message: string; stack: string };

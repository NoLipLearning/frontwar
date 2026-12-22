import { dateFromHour, hourOfYear } from './calendar';
import { DEFAULT_END_YEAR, type CountryId, type GameState } from './state';

/**
 * Game rules chosen when a game is set up: they travel with the game (saves, replays,
 * multiplayer), so every machine plays by the same ones. `GameState.options` is absent in a
 * game played by the standard rules, and each rule is absent while it is at its standard.
 */
export interface GameOptions {
  /** Ironman: cheats are refused for the whole game. The interface also keeps one save only. */
  ironman?: true;
  /** How the computer picks Agenda goals: absent is as in history, 'free' lets its luck decide between open goals. */
  agendas?: 'free';
  /** How the computer plays: absent follows history (dated anchors steer it), 'free' has each country pursue its own interests (src/sim/freeplay.ts). */
  computer?: 'free';
}

export type OptionsCommand = {
  type: 'game.setOptions';
  country: CountryId;
  ironman: boolean;
  agendas: 'historical' | 'free';
  /** How the computer plays. Absent: historical. */
  computer?: 'historical' | 'free';
  /** The year the game names its winner if nobody has won before. */
  endYear: number;
  /** A new seed for the computer's luck (`GameState.aiSeed`), so a game with free Agendas differs from the last. Absent: unchanged. */
  luck?: number;
};

export const isOptionsCommand = (command: { type: string }): command is OptionsCommand => command.type === 'game.setOptions';

/**
 * Says which countries people play (`GameState.players`), so the rules can ask a person where the computer is simply
 * told: a treaty from another country's Agenda goal becomes an offer, and a computer country weighs a person's
 * proposals more strictly. Given by the session itself (never by a screen or the network), and recorded like any
 * command so a replay knows it too. A game the computer plays alone never has one.
 */
export interface PlayersCommand { type: 'game.players'; country: CountryId; players: CountryId[] }

export const isPlayersCommand = (command: { type: string }): command is PlayersCommand => command.type === 'game.players';

/** Whether a person plays this country. */
export const isPlayer = (state: GameState, country: CountryId): boolean => state.players?.includes(country) ?? false;

export function applyPlayersCommand(state: GameState, command: PlayersCommand): void {
  if (command.players.length > 0) state.players = [...command.players].sort();
  else delete state.players;
}

type Result = { ok: true } | { ok: false; reason: string };

export function validateOptionsCommand(state: GameState, command: OptionsCommand): Result {
  if (state.hour !== (state.startHour ?? 0)) return { ok: false, reason: 'Game rules are chosen before the game begins' };
  if (command.agendas !== 'historical' && command.agendas !== 'free') return { ok: false, reason: 'Unknown Agenda rule' };
  if (command.computer !== undefined && command.computer !== 'historical' && command.computer !== 'free') return { ok: false, reason: 'Unknown rule for the computer\'s play' };
  if (typeof command.ironman !== 'boolean') return { ok: false, reason: 'Ironman is on or off' };
  if (!Number.isInteger(command.endYear) || command.endYear <= dateFromHour(state.hour).year || command.endYear > DEFAULT_END_YEAR) {
    return { ok: false, reason: `The last year must be after this one and no later than ${DEFAULT_END_YEAR}` };
  }
  if (command.luck !== undefined && (!Number.isInteger(command.luck) || command.luck < 0 || command.luck > 0xffffffff)) return { ok: false, reason: 'The luck must be a whole number' };
  return { ok: true };
}

export function applyOptionsCommand(state: GameState, command: OptionsCommand): void {
  const options: GameOptions = {};
  if (command.ironman) options.ironman = true;
  if (command.agendas === 'free') options.agendas = 'free';
  if (command.computer === 'free') options.computer = 'free';
  if (Object.keys(options).length > 0) state.options = options;
  else delete state.options;
  state.endHour = hourOfYear(command.endYear);
  if (command.luck !== undefined) state.aiSeed = command.luck >>> 0;
}

/** The rules a game is played by, with the standard filled in, for the interface. */
export function optionsOf(state: GameState): { ironman: boolean; agendas: 'historical' | 'free'; computer: 'historical' | 'free'; endYear: number } {
  return { ironman: state.options?.ironman === true, agendas: state.options?.agendas ?? 'historical', computer: state.options?.computer ?? 'historical', endYear: dateFromHour(state.endHour).year };
}

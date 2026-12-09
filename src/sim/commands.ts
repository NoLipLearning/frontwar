import type { CountryId, GameState } from './state';

/**
 * Commands are the only way anything outside the simulation can change the game
 * (architecture rule 3). A command is plain data, so it can be saved, replayed,
 * and sent over the network for multiplayer.
 */
export type Command =
  | { type: 'country.spendMandate'; country: CountryId; amountMilli: number; reason: string }
  | { type: 'country.rename'; country: CountryId; name: string };

/** A command with the game hour it takes effect and a sequence number that fixes its order. */
export interface ScheduledCommand {
  hour: number;
  seq: number;
  command: Command;
}

export type CommandResult = { ok: true } | { ok: false; reason: string };

/** Checks a command against the current state without changing anything. */
export function validateCommand(state: GameState, command: Command): CommandResult {
  const country = state.countries[command.country];
  if (!country) return { ok: false, reason: `Unknown country ${command.country}` };
  switch (command.type) {
    case 'country.spendMandate':
      if (!Number.isInteger(command.amountMilli) || command.amountMilli <= 0) {
        return { ok: false, reason: 'Amount must be a positive whole number' };
      }
      if (country.mandateMilli < command.amountMilli) {
        return { ok: false, reason: 'Not enough mandate' };
      }
      return { ok: true };
    case 'country.rename':
      if (command.name.length === 0 || command.name.length > 60) {
        return { ok: false, reason: 'Name must be 1 to 60 characters' };
      }
      return { ok: true };
  }
}

/** Applies a command. Invalid commands are ignored, identically on every machine. */
export function applyCommand(state: GameState, command: Command): CommandResult {
  const result = validateCommand(state, command);
  if (!result.ok) return result;
  const country = state.countries[command.country]!;
  switch (command.type) {
    case 'country.spendMandate':
      country.mandateMilli -= command.amountMilli;
      break;
    case 'country.rename':
      country.name = command.name;
      break;
  }
  return { ok: true };
}

/** Stable ordering for commands due in the same hour. */
export function compareScheduled(a: ScheduledCommand, b: ScheduledCommand): number {
  return a.hour - b.hour || a.seq - b.seq;
}

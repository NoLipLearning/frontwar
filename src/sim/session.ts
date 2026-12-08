import { validateCommand, type Command, type CommandResult, type ScheduledCommand } from './commands';
import { fingerprint } from './hash';
import { stepHour } from './tick';
import type { GameState } from './state';

/**
 * Owns a running game: the state, the queue of commands waiting to take effect,
 * and the record of every command issued. Single player and multiplayer both go
 * through this queue, so multiplayer adds a transport and nothing else.
 */
export class GameSession {
  readonly state: GameState;
  private pending: ScheduledCommand[] = [];
  private history: ScheduledCommand[] = [];
  private nextSeq = 0;

  constructor(state: GameState) {
    this.state = state;
  }

  /** Queues a command to take effect at the start of the next simulated hour. */
  issue(command: Command): CommandResult {
    const check = validateCommand(this.state, command);
    if (!check.ok) return check;
    this.schedule({ hour: this.state.hour, seq: this.nextSeq++, command });
    return check;
  }

  /** Queues a command that already has its hour and order, as a replay or the network supplies it. */
  schedule(scheduled: ScheduledCommand): void {
    if (scheduled.hour < this.state.hour) {
      throw new Error(`Command for hour ${scheduled.hour} arrived after hour ${this.state.hour}`);
    }
    this.pending.push(scheduled);
    this.history.push(scheduled);
    if (scheduled.seq >= this.nextSeq) this.nextSeq = scheduled.seq + 1;
  }

  /** Advances the game by a number of hours. */
  advance(hours: number): void {
    for (let i = 0; i < hours; i++) {
      const hour = this.state.hour;
      const due = this.pending.filter((c) => c.hour === hour);
      if (due.length > 0) this.pending = this.pending.filter((c) => c.hour !== hour);
      stepHour(this.state, due);
    }
  }

  /** Every command issued so far. With the starting state, this reproduces the whole game. */
  commandHistory(): ReadonlyArray<ScheduledCommand> {
    return this.history;
  }

  fingerprint(): string {
    return fingerprint(this.state);
  }
}

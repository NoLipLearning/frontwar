import { planArmyOrders, planEconomyOrders, planAirOrders, planFleetOrders, planOperations } from './ai';
import { planTradeOrders } from './trade';
import { arsenalTotals } from './economy';
import { HOURS_PER_DAY } from './calendar';
import { applyCommand, type Command, type CommandResult, type ScheduledCommand } from './commands';
import type { EconomyRules } from './economy';
import { fingerprint } from './hash';
import type { LandData } from './land';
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
  /**
   * Countries the computer plays on this machine. Once a day it gives their armies orders
   * through `issue`, like a player would. In multiplayer only the host sets this. A replay
   * leaves it empty, because the recorded commands already hold what the computer did.
   */
  aiCountries: string[] = [];

  /** `land` is the map as armies see it. It can be supplied once the map has loaded. */
  constructor(state: GameState, readonly rules: EconomyRules, public land?: LandData) {
    this.state = state;
  }

  /**
   * Issues a command from this machine. It is applied at once, between two hours, and
   * recorded against the current hour. A replay applies it at the start of that same
   * hour, which gives the identical result. Multiplayer will use `schedule` with a
   * short delay instead, so every machine applies it at the same hour.
   */
  issue(command: Command): CommandResult {
    const result = applyCommand(this.state, command, this.rules, this.land);
    if (result.ok) this.history.push({ hour: this.state.hour, seq: this.nextSeq++, command });
    return result;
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
      // Once a month the computer looks over its industry.
      if (this.aiCountries.length > 0 && hour % (HOURS_PER_DAY * 30) === 0) {
        const arsenals = arsenalTotals(this.state);
        for (const country of [...this.aiCountries].sort()) {
          for (const command of planEconomyOrders(this.state, country, arsenals)) this.issue(command);
          for (const command of planTradeOrders(this.state, this.rules, country, this.land)) this.issue(command);
          // With no war on, this only calls fleets home; in wartime the daily round below handles them.
          if (this.land && this.state.wars.length === 0) {
            for (const command of planFleetOrders(this.state, this.land, country)) this.issue(command);
            for (const command of planAirOrders(this.state, this.land, country)) this.issue(command);
          }
        }
      }
      if (this.land && this.aiCountries.length > 0 && this.state.wars.length > 0 && hour % HOURS_PER_DAY === 0) {
        for (const country of [...this.aiCountries].sort()) {
          for (const command of planOperations(this.state, this.land, country)) this.issue(command);
          for (const command of planArmyOrders(this.state, this.land, country)) this.issue(command);
          for (const command of planFleetOrders(this.state, this.land, country)) this.issue(command);
          for (const command of planAirOrders(this.state, this.land, country)) this.issue(command);
        }
      }
      // The computer answers events put to it with what happened in history.
      if (this.land?.events && this.aiCountries.length > 0 && hour % HOURS_PER_DAY === 0 && this.state.events?.pending.length) {
        for (const waiting of [...this.state.events.pending]) {
          if (!this.aiCountries.includes(waiting.country)) continue;
          const rule = this.land.events.events.find((e) => e.id === waiting.event);
          if (rule) this.issue({ type: 'event.answer', country: waiting.country, event: waiting.event, option: rule.historical });
        }
      }
      const due = this.pending.filter((c) => c.hour === hour);
      if (due.length > 0) this.pending = this.pending.filter((c) => c.hour !== hour);
      stepHour(this.state, due, this.rules, this.land);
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

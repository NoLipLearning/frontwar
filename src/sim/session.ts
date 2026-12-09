import { planArmyOrders, planConstructionOrders, planEconomyOrders, planAirOrders, planFleetOrders } from './ai';
import { arsenalTotals, workshopTotals } from './economy';
import { HOURS_PER_DAY } from './calendar';
import { measureCountries, newStatsHistory, recordStats, statsDue, type StatsHistory } from './stats';
import { applyCommand, isCheat, type Command, type CommandResult, type ScheduledCommand } from './commands';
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
  /**
   * Whether cheat commands are accepted. On for single player; multiplayer must turn it off
   * on every machine, so a cheat from one player is refused everywhere alike.
   */
  allowCheats = true;
  /** Country statistics over time for the Charts screen. Kept beside the state, not in it. */
  stats: StatsHistory = newStatsHistory();

  /** `land` is the map as armies see it. It can be supplied once the map has loaded. */
  constructor(state: GameState, readonly rules: EconomyRules, public land?: LandData) {
    this.state = state;
    this.sampleStats();
  }

  /**
   * Issues a command from this machine. It is applied at once, between two hours, and
   * recorded against the current hour. A replay applies it at the start of that same
   * hour, which gives the identical result. Multiplayer will use `schedule` with a
   * short delay instead, so every machine applies it at the same hour.
   */
  issue(command: Command): CommandResult {
    if (isCheat(command) && !this.allowCheats) return { ok: false, reason: 'Cheats are off in this game' };
    const result = applyCommand(this.state, command, this.rules, this.land);
    if (result.ok) this.history.push({ hour: this.state.hour, seq: this.nextSeq++, command });
    return result;
  }

  /** Queues a command that already has its hour and order, as a replay or the network supplies it. */
  schedule(scheduled: ScheduledCommand): void {
    if (isCheat(scheduled.command) && !this.allowCheats) return;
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
        const workshops = workshopTotals(this.state);
        for (const country of [...this.aiCountries].sort()) {
          for (const command of planEconomyOrders(this.state, country, arsenals)) this.issue(command);
          for (const command of planConstructionOrders(this.state, this.rules, country, workshops)) this.issue(command);
          // With no war on, this only calls fleets home; in wartime the daily round below handles them.
          if (this.land && this.state.wars.length === 0) {
            for (const command of planFleetOrders(this.state, this.land, country)) this.issue(command);
            for (const command of planAirOrders(this.state, this.land, country)) this.issue(command);
          }
        }
      }
      if (this.land && this.aiCountries.length > 0 && this.state.wars.length > 0 && hour % HOURS_PER_DAY === 0) {
        for (const country of [...this.aiCountries].sort()) {
          for (const command of planArmyOrders(this.state, this.land, country)) this.issue(command);
          for (const command of planFleetOrders(this.state, this.land, country)) this.issue(command);
          for (const command of planAirOrders(this.state, this.land, country)) this.issue(command);
        }
      }
      const due = this.pending.filter((c) => c.hour === hour);
      if (due.length > 0) this.pending = this.pending.filter((c) => c.hour !== hour);
      stepHour(this.state, due, this.rules, this.land);
      this.sampleStats();
    }
  }

  /** Records the country statistics when a sample is due. Cheap: about once a week of game time. */
  sampleStats(): void {
    if (statsDue(this.stats, this.state.hour)) recordStats(this.stats, this.state.hour, measureCountries(this.state, this.land));
  }

  /** Every command issued so far. With the starting state, this reproduces the whole game. */
  commandHistory(): ReadonlyArray<ScheduledCommand> {
    return this.history;
  }

  fingerprint(): string {
    return fingerprint(this.state);
  }
}

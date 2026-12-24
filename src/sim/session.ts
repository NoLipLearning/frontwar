import { planDoctrineBoosts } from './experience';
import { aiRound, type AiRound, planBorderWatchOrders, planHomecoming, frontsLeftOver, planCounterIntelOrders, planRearOrders, planCommandOrders, planArmyOrders, planAtomicOrders, planMissileOrders, planEconomyOrders, planOperations, planAirOrders, planFleetOrders, planGuardOrders, planIntelOrders, planLandingOrders, planDropOrders, planPeaceOrders, planResearchOrders, planTrainingOrders, planConstructionOrders, designFor, buildingUpOn, type CampaignBook } from './ai';
import { alarmDue, newAlarmLog, recordAlarm, type AlarmLog } from './alarmlog';
import { measureCountries, newStatsHistory, recordStats, statsDue, type StatsHistory } from './stats';
import { factoryTotals, researchSlots } from './research';
import { planOccupationOrders, planVolunteerOrders } from './resistance';
import { planOfferAnswers, planPoliticsOrders, savingForConscription, planTreatyAnswers } from './politics-ai';
import { arsenalTotals, workshopTotals } from './economy';
import { formationRule } from './formations';
import { HOURS_PER_DAY, dateFromHour } from './calendar';
import { planTradeRelationsOrders } from './traderelations';
import { applyCommand, compareScheduled, isCheat, validateCommand, type Command, type CommandResult, type ScheduledCommand } from './commands';
import type { EconomyRules } from './economy';
import { fingerprint } from './hash';
import type { LandData } from './land';
import { loadGame, saveGame } from './save';
import { stepHourParts } from './tick';
import { begin, end } from './profile';
import { planPeaceDemands, warsWithGroundHeld } from './peace';
import { planTradeOrders, tradeWorkshops, type TradeRound } from './trade';
import { planAgendaPick } from './agenda';
import { newReplayHistory, recordReplay, replayDue, type ReplayHistory } from './replay';
import { sortedIds, type CountryId, type GameState } from './state';
import { newBattleLog, recordBattles, type BattleLog } from './battlelog';
import { askFirst, eventRuleOf } from './events';
import { planInvasionOrders } from './invasions';
import { judgeEvent, planRelationsOrders, relationsMonthly } from './relations-ai';
import { anchorPressure, backstopAttack } from './anchors';
import { countryNeighbours } from './freeplay';
import { powerByCountry } from './power';
import { decisionOrders, seeksTreaty, formationCounts, planStrategyOrders, postureOf, strategyOf, treatyOfferOrders, withLeadersHold, type Strategy } from './strategy';

/**
 * Sequence numbers for the computer's own commands start here, so within one hour every
 * player command (numbered by this machine or by the multiplayer server, always lower)
 * comes first and the computer's orders follow, in the order the computer gave them.
 */
export const AI_SEQ_BASE = 1_000_000_000_000;

/** A starting point for replays: the saved game at an hour. The command history starts here. */
export interface Checkpoint {
  hour: number;
  save: string;
}

/** A change in who the computer plays, taking effect at the start of an hour. */
export interface AiChange {
  hour: number;
  /** Countries played by people from that hour on. The computer plays every other country. */
  humans: CountryId[];
  /** Its place among the commands of that hour (multiplayer). Without one it comes before them. */
  seq?: number;
}

/** Everything another machine needs to continue this exact game (multiplayer joins and resyncs). */
export interface SessionSnapshot {
  save: string;
  pending: ScheduledCommand[];
  aiCountries: CountryId[];
  aiChanges: AiChange[];
}

/** The command that says who people play once the computer plays `computers`, or null when the game has it so already. */
export function playersCommand(state: GameState, computers: readonly CountryId[]): Command | null {
  if (computers.length === 0) return null;
  const set = new Set(computers);
  const players = sortedIds(state.countries).filter((id) => !set.has(id));
  return players.join() === (state.players ?? []).join() ? null : { type: 'game.players', country: players[0] ?? computers[0]!, players };
}

/** Every country that is in a war now. */
function countriesAtWar(state: GameState): Set<CountryId> {
  const fighting = new Set<CountryId>();
  for (const war of state.wars) for (const side of war.split('|')) fighting.add(side);
  return fighting;
}

/**
 * Owns a running game: the state, the queue of commands waiting to take effect,
 * and the record of commands since the last checkpoint. Single player and multiplayer
 * both go through this queue, so multiplayer adds a transport and nothing else.
 *
 * Order inside one game hour H, the same on every machine:
 *   1. commands scheduled for H, by sequence number (players first, see AI_SEQ_BASE);
 *   2. the computer's orders for H (daily or monthly);
 *   3. the hour itself (`stepHour`).
 */
/** Orders that cannot change any state's workshops, bombing damage, owner or occupation, so the industry totals stay as they were. */
const KEEPS_WORKSHOPS: ReadonlySet<string> = new Set([
  'ai.plan', 'ai.cooldown', 'ai.campaign', 'ai.main', 'politics.hireAdvisor', 'politics.dismissAdvisor', 'politics.setLaw',
  'diplomacy.askToJoin', 'diplomacy.createFaction', 'diplomacy.justify', 'diplomacy.cancelJustify', 'diplomacy.guarantee', 'diplomacy.endGuarantee', 'diplomacy.invite', 'diplomacy.leaveFaction', 'diplomacy.lendLease', 'diplomacy.stopLendLease',
  'intel.budget', 'intel.decrypt', 'intel.focus', 'research.start', 'research.stop', 'treaty.offer', 'template.create', 'training.add', 'training.deploy',
]);

export class GameSession {
  state: GameState;
  private pending: ScheduledCommand[] = [];
  private history: ScheduledCommand[] = [];
  private nextSeq = 0;
  private aiSeq = AI_SEQ_BASE;
  private aiChanges: AiChange[] = [];
  /**
   * Countries whose research the computer found nothing to add to, with the research
   * picture at that moment (finished, active, slots). While it is unchanged there is
   * nothing new to pick, so the daily look is skipped. Derived from the state only.
   */
  private researchIdle = new Map<string, string>();
  /** Countries with nothing left to research, by how many technologies they had finished then. */
  private researchOver = new Map<string, number>();
  /**
   * Countries the computer plays on this machine. Once a day it gives their armies orders
   * through `issue`, like a player would. In multiplayer every machine runs the same
   * computer players, so their orders never cross the network. A replay leaves it empty,
   * because the recorded commands already hold what the computer did.
   */
  get aiCountries(): string[] { return this.computers; }
  set aiCountries(ids: string[]) {
    this.computers = ids;
    // An empty list is a replay or a bare session: who plays what is then already in the record or not known.
    if (ids.length === 0) return;
    const command = playersCommand(this.state, ids);
    if (command) this.record(command, this.nextSeq++);
  }
  private computers: string[] = [];
  /** For test tools that play a country's armies by hand: computer orders it returns true for are not given. */
  withhold?: (command: Command) => boolean;
  /**
   * Every this many game days the session saves a checkpoint and forgets older commands,
   * so the record stays small however long the game runs (architecture rule 9). 0 turns it off.
   */
  checkpointEveryDays = 365;
  /** Where the command history starts. Load `save` and schedule `commandHistory()` to replay. */
  checkpoint: Checkpoint;
  /**
   * Whether cheat commands are accepted. On for single player; multiplayer must turn it off
   * on every machine, so a cheat from one player is refused everywhere alike.
   */
  allowCheats = true;
  /** Country statistics over time for the Charts screen. Kept beside the state, not in it. */
  stats: StatsHistory = newStatsHistory();
  /** Alarm over time for the Alarm history screen. Beside the state like the statistics; not saved, so it starts again after a load. */
  alarmLog: AlarmLog = newAlarmLog();
  /** Land battles as they begin and end, for the interface. Kept beside the state, not in it. Off unless `logBattles` is set. */
  battles: BattleLog = newBattleLog();
  /** Who held every province over time, for the replay viewer. Beside the state like the statistics. */
  replay: ReplayHistory = newReplayHistory();
  logBattles = false;
  /**
   * A test tool may watch every command as it is applied: the command, whether it was accepted, and
   * whether the computer gave it. Only for counting and logging: it must never change the game.
   */
  onCommand?: (command: Command, ok: boolean, byComputer: boolean) => void;
  /**
   * Told when a player's scheduled command (multiplayer) turns out to be refused at its hour, though it was fine
   * when it was sent. Only for telling the player: it must never change the game.
   */
  onRefused?: (command: Command, reason: string) => void;

  /** `land` is the map as armies see it. It can be supplied once the map has loaded. */
  constructor(state: GameState, readonly rules: EconomyRules, public land?: LandData) {
    this.state = state;
    if (land) askFirst(state, land);
    this.checkpoint = { hour: state.hour, save: saveGame(state) };
    this.sampleStats();
  }

  /**
   * Issues a command from this machine. It is applied at once, between two hours, and
   * recorded against the current hour. A replay applies it at the start of that same
   * hour, which gives the identical result. Multiplayer sends commands to the server
   * instead, which gives each one an hour and order, and every machine `schedule`s it.
   */
  issue(command: Command): CommandResult {
    this.settle();
    if (isCheat(command) && !this.allowCheats) return { ok: false, reason: 'Cheats are off in this game' };
    return this.record(command, this.nextSeq++);
  }

  private record(command: Command, seq: number): CommandResult {
    if (seq >= AI_SEQ_BASE && this.withhold?.(command)) return { ok: false, reason: 'Withheld by a test tool' };
    const result = applyCommand(this.state, command, this.rules, this.land);
    this.onCommand?.(command, result.ok, seq >= AI_SEQ_BASE);
    if (result.ok) this.history.push({ hour: this.state.hour, seq, command });
    return result;
  }

  /**
   * Queues a command that already has its hour and order, as a replay or the network supplies it.
   * A command for the current hour is applied at once, so a paused game shows it straight away.
   */
  schedule(scheduled: ScheduledCommand): void {
    this.settle();
    if (isCheat(scheduled.command) && !this.allowCheats) return;
    if (scheduled.hour < this.state.hour) {
      throw new Error(`Command for hour ${scheduled.hour} arrived after hour ${this.state.hour}`);
    }
    this.pending.push(scheduled);
    this.history.push(scheduled);
    if (scheduled.seq >= this.nextSeq && scheduled.seq < AI_SEQ_BASE) this.nextSeq = scheduled.seq + 1;
    if (scheduled.hour === this.state.hour) this.applyDue();
  }

  /** From `hour` on, people play `humans` and the computer plays every other country. */
  scheduleAiChange(change: AiChange): void {
    this.settle();
    if (change.hour < this.state.hour) throw new Error(`Control change for hour ${change.hour} arrived after hour ${this.state.hour}`);
    this.aiChanges.push(change);
    this.aiChanges.sort((a, b) => a.hour - b.hour || (a.seq ?? -1) - (b.seq ?? -1));
    if (change.hour === this.state.hour) this.applyDue();
  }

  /**
   * Applies what is waiting for the hour the game stands at, as the start of the next hour would. Orders and
   * changes of player that arrive when a machine is already at their hour apply at once; a machine that
   * reaches that hour later calls this when it stops there, so paused machines hold the same game.
   */
  applyWaiting(): void {
    this.settle();
    this.applyDue();
  }

  /** Changes of player due now, up to a place in the hour's order. */
  private applyAiChanges(before = Infinity): void {
    while (this.aiChanges.length > 0 && this.aiChanges[0]!.hour <= this.state.hour && (this.aiChanges[0]!.seq ?? -1) < before) {
      const humans = new Set(this.aiChanges.shift()!.humans);
      this.aiCountries = sortedIds(this.state.countries).filter((id) => !humans.has(id));
    }
  }

  /**
   * Applies every queued command and change of player for the current hour, in the server's order, so a machine
   * that hears them early and one that hears them late agree on who was a person when each order was judged.
   */
  private applyDue(): void {
    const hour = this.state.hour;
    if (!this.pending.some((c) => c.hour === hour)) return this.applyAiChanges();
    const due = this.pending.filter((c) => c.hour === hour).sort(compareScheduled);
    this.pending = this.pending.filter((c) => c.hour !== hour);
    for (const scheduled of due) {
      this.applyAiChanges(scheduled.seq);
      const result = applyCommand(this.state, scheduled.command, this.rules, this.land);
      if (!result.ok && scheduled.seq < AI_SEQ_BASE) this.onRefused?.(scheduled.command, result.reason);
    }
    this.applyAiChanges();
  }

  /** A country's campaign plans, in Historical play only (Free play keeps its own scorer). */
  private campaignsOf(country: string): CampaignBook | undefined {
    const book = this.rules.strategy?.campaigns;
    const list = book?.countries[country];
    if (!book || !list || this.state.options?.computer === 'free') return undefined;
    return { ...book, list };
  }

  /** A strategy with today's pressure from the Timeline layer put in, for Historical play (not in Free play, nor without anchors). */
  private steered(strategy: Strategy, country: string): Strategy {
    const book = this.rules.anchors;
    if (!book || this.state.options?.computer === 'free') return strategy;
    const pressure = anchorPressure(this.state, book, this.land, country);
    return Object.keys(pressure).length === 0 ? strategy : { ...strategy, steer: { pressure, levers: book.levers } };
  }

  /** The Timeline layer's last resort for a country: extra attack against an enemy while an anchor is far behind schedule, taken away again when it is done. */
  private campaignOrders(country: string): Command[] {
    const book = this.rules.anchors;
    if (!book || this.state.options?.computer === 'free') return [];
    const pressure = anchorPressure(this.state, book, this.land, country);
    const current = this.state.strategy?.[country]?.campaign ?? {};
    const out: Command[] = [];
    for (const enemy of [...new Set([...Object.keys(pressure), ...Object.keys(current)])].sort()) {
      if (!this.state.countries[enemy]) continue;
      const attackMilli = backstopAttack(book.levers, pressure[enemy] ?? 0);
      if (attackMilli !== (current[enemy] ?? 0)) out.push({ type: 'ai.campaign', country, enemy, attackMilli });
    }
    return out;
  }

  /** Advances the game by a number of hours (after finishing one that was under way in parts). */
  advance(hours: number): void {
    this.settle();
    for (let i = 0; i < hours; i++) while (!this.stepPart());
  }

  /** The hour being played in parts, if one is under way (see `stepPart`). */
  private underWay: Generator<void, void> | null = null;

  /**
   * Plays one part of the current hour and says whether that finished it. The end of a day is a lot of
   * work in a world war (every country's plans, then every daily rule), so the interface spreads its
   * parts over several frames and the map keeps moving in between. `advance` runs the very same parts in
   * the very same order, so the game that comes out is identical. Between parts the state is half-way
   * through an hour, though each part leaves it whole: a screen may be drawn from it, but whoever changes it,
   * saves it or compares it calls `settle` first (commands, snapshots and fingerprints do so themselves).
   */
  stepPart(): boolean {
    this.underWay ??= this.hourParts();
    let done = true;
    try {
      done = this.underWay.next().done === true;
    } finally {
      if (done) this.underWay = null;
    }
    return done;
  }

  /** Whether an hour is half played. */
  get midHour(): boolean {
    return this.underWay !== null;
  }

  /** Finishes the hour under way, if there is one. */
  settle(): void {
    while (this.underWay) this.stepPart();
  }

  /** One game hour in parts, in the order given at the top of this class. Each `yield` is a place to pause. */
  private *hourParts(): Generator<void, void> {
    { // (One hour. The braces keep the indentation, and so the history, of the loop this used to be.)
      const hour = this.state.hour;
      this.applyDue();
      // Rebels in a civil war are always the computer's, on every machine.
      if (this.aiCountries.length > 0 && this.state.civilWars) {
        for (const war of this.state.civilWars) if (!this.aiCountries.includes(war.rebel)) this.aiCountries.push(war.rebel);
      }
      // Once a month the computer looks over its industry.
      if (this.aiCountries.length > 0 && hour % (HOURS_PER_DAY * 30) === 0) {
        const arsenals = arsenalTotals(this.state);
        const tradeRound: TradeRound = {};
        const fighting = countriesAtWar(this.state);
        const workshops = workshopTotals(this.state);
        const build: { traded?: Record<string, number>; statesOf: Map<string, string[]> } = { statesOf: new Map() };
        for (const id of sortedIds(this.state.states)) {
          const owner = this.state.states[id]!.owner;
          const list = build.statesOf.get(owner);
          if (list) list.push(id); else build.statesOf.set(owner, [id]);
        }
        const divisionNeeds = this.land ? formationRule(this.state, this.land, 'infantry')?.equipment : undefined;
        let computer: Set<string> | undefined, groundHeld: Set<string> | undefined, today: string | undefined;
        const armies: Record<string, number> = {};
        for (const id in this.state.units) {
          const owner = this.state.units[id]!.owner;
          armies[owner] = (armies[owner] ?? 0) + 1;
        }
        // First the strategic plan: posture and rival, which the rest of the month's planning follows.
        const book = this.rules.strategy;
        // Fighting power, not head counts (src/sim/power.ts), when the map is known.
        const strength = book ? (this.land ? powerByCountry(this.state, this.land) : formationCounts(this.state)) : {};
        if (book) {
          begin('computer: planStrategy');
          for (const country of [...this.aiCountries].sort()) {
            if (!this.state.countries[country]) continue;
            for (const command of planStrategyOrders(this.state, book, country, strength, this.rules.politics, this.land ? countryNeighbours(this.state, this.land) : undefined)) this.record(command, this.aiSeq++);
          }
          end('computer: planStrategy');
          yield;
        }
        let peaceRound: AiRound | undefined;
        // What each country's industry comes to, shared by the Politics planning while no order has
        // been given that could change it (an order of a kind not listed in `KEEPS_WORKSHOPS` clears it).
        let workshopCache: Record<string, number> | undefined;
        const workshopsNow = () => (workshopCache ??= workshopTotals(this.state));
        const put = (command: Command) => {
          this.record(command, this.aiSeq++);
          if (!KEEPS_WORKSHOPS.has(command.type)) workshopCache = undefined;
        };
        for (const country of [...this.aiCountries].sort()) {
          const strategy = book ? strategyOf(book, country) : undefined;
          const plan = strategy ? { strategy, posture: postureOf(this.state, country) } : undefined;
          begin('computer: planEconomyOrders');
          // The lines follow what the country's own infantry design is made of, which is what it trains.
          const ownNeeds = this.land && strategy?.designs ? formationRule(this.state, this.land, designFor(this.state, this.land, country, 'infantry', strategy.designs))?.equipment : undefined;
          for (const command of planEconomyOrders(this.state, country, arsenals, this.rules, ownNeeds ?? divisionNeeds, plan)) put(command);
          end('computer: planEconomyOrders');
          yield;
          begin('computer: planPoliticsOrders');
          if (this.rules.politics?.ai) for (const command of planPoliticsOrders(this.state, this.rules.politics, country, workshopsNow, this.land)) put(command);
          end('computer: planPoliticsOrders');
          yield;
          begin('computer: planCounterIntelOrders');
          if (this.land?.intel) for (const command of planCounterIntelOrders(this.state, this.land, country, strategy?.habits)) put(command);
          end('computer: planCounterIntelOrders');
          yield;
          if (this.land) {
            begin('computer: planOccupationOrders');
            for (const command of planOccupationOrders(this.state, this.land, country)) put(command);
            for (const command of planVolunteerOrders(this.state, this.land, this.rules.politics, book, country)) put(command);
            end('computer: planOccupationOrders');
            yield;
          }
          begin('computer: planTradeOrders');
          for (const command of planTradeOrders(this.state, this.rules, country, this.land, tradeRound)) {
            put(command);
            // A deal changes what the seller has to spare: take it off the shared table rather than count it all again.
            if (command.type === 'trade.buy') {
              const row = tradeRound.table?.[command.seller];
              if (row) row[command.resource] = Math.max(0, (row[command.resource] ?? 0) - command.tonnesDaily);
            }
            build.traded = undefined;
          }
          end('computer: planTradeOrders');
          yield;
          if (this.rules.trade?.relations) {
            begin('computer: planTradeRelationsOrders');
            for (const command of planTradeRelationsOrders(this.state, this.rules, country, (today ??= isoDay(hour)))) this.record(command, this.aiSeq++);
            end('computer: planTradeRelationsOrders');
            yield;
          }
          begin('computer: planPeaceOrders');
          if (this.land && this.state.wars.length > 0) for (const command of planPeaceOrders(this.state, this.land, country, (computer ??= new Set(this.aiCountries)), (groundHeld ??= warsWithGroundHeld(this.state, this.land)))) put(command);
          end('computer: planPeaceOrders');
          yield;
          begin('computer: planTrainingOrders');
          if (this.land) for (const command of planTrainingOrders(this.state, this.land, country, { factories: (workshops[country] ?? 0) + (arsenals[country] ?? 0), army: armies[country] ?? 0, habits: strategy?.habits, designs: strategy?.designs })) put(command);
          end('computer: planTrainingOrders');
          yield;
          begin('computer: planConstructionOrders');
          for (const command of planConstructionOrders(this.state, this.rules, country, workshops, { traded: (build.traded ??= this.rules.trade ? tradeWorkshops(this.state, this.rules) : {}), statesOf: build.statesOf, land: this.land, plan, campaigns: this.campaignsOf(country)?.list })) put(command);
          end('computer: planConstructionOrders');
          yield;
          if (strategy && this.state.countries[country]) {
            begin('computer: treaties and decisions');
            // Treaties the strategy seeks, and decisions worth their Mandate.
            if (this.rules.politics?.treaty) {
              for (const command of treatyOfferOrders(this.state, strategy, country, strength)) if (validateCommand(this.state, command, this.rules, this.land).ok) put(command);
            }
            if (this.land) for (const command of decisionOrders(this.state, this.land, strategy, country, (this.rules.politics?.ai?.mandateReserveMilli ?? 0) + (this.rules.politics && savingForConscription(this.state, this.rules.politics, country, strategy.habits?.levySavingMilli) ? this.rules.politics.lawChangeCostMilli : 0))) put(command);
            end('computer: treaties and decisions');
            yield;
          }
          // A country at peace only calls its fleets home and rests its aircraft; one at war is handled in the daily round below.
          if (this.land && !fighting.has(country)) {
            // Port guards take their places before a war, not after it starts.
            begin('computer: planGuardOrders');
            // One look at the map serves every country at peace this month.
            for (const command of planGuardOrders(this.state, this.land, country, (peaceRound ??= aiRound(this.state, this.land)))) put(command);
            end('computer: planGuardOrders');
            yield;
            begin('computer: planFleetOrders');
            for (const command of planFleetOrders(this.state, this.land, country, book ? strategyOf(book, country) : undefined)) put(command);
            end('computer: planFleetOrders');
            yield;
            begin('computer: planAirOrders');
            for (const command of planAirOrders(this.state, this.land, country, book ? strategyOf(book, country).habits : undefined)) put(command);
            end('computer: planAirOrders');
            yield;
          }
        }
      }
      // Once a week a country at peace that someone holds a war goal on (or is justifying one on)
      // puts armies on that border.
      if (this.land && this.rules.strategy && this.aiCountries.length > 0 && hour % (HOURS_PER_DAY * 7) === 0) {
        const threatened = new Set<string>();
        for (const id of sortedIds(this.state.politics)) {
          const p = this.state.politics[id]!;
          for (const g of p.warGoals) threatened.add(g.target);
          for (const j of p.justifying) threatened.add(j.target);
        }
        // A country with a strong rival in its strategy file watches that border too (habit `rivalWatchMilli`).
        const watches = (country: string) => {
          if (threatened.has(country)) return true;
          const strategy = strategyOf(this.rules.strategy!, country);
          const bar = strategy.habits?.rivalWatchAttitude ?? -50;
          return (strategy.habits?.rivalWatchMilli ?? 0) > 0 && Object.values(strategy.attitudes ?? {}).some((a) => a <= bar);
        };
        let watchRound: AiRound | undefined;
        begin('computer: planBorderWatchOrders');
        for (const country of [...this.aiCountries].sort()) {
          if (!this.state.countries[country] || !watches(country)) continue;
          watchRound ??= aiRound(this.state, this.land);
          for (const command of planBorderWatchOrders(this.state, this.land, country, watchRound, strategyOf(this.rules.strategy, country), this.campaignsOf(country)?.list)) this.record(command, this.aiSeq++);
        }
        end('computer: planBorderWatchOrders');
        yield;
      }
      // Each day the computer fills any research slot left empty.
      const research = this.rules.research;
      if (research && this.aiCountries.length > 0 && hour % HOURS_PER_DAY === 0) {
        // Worked out only if some country still has something to research: most of the years to 2100 nobody has.
        let totals: ReturnType<typeof factoryTotals> | undefined;
        for (const country of [...this.aiCountries].sort()) {
          const r = this.state.countries[country]?.research;
          if (!r) continue;
          if (r.active.length === 0 && this.researchOver.get(country) === r.done.length) continue;
          totals ??= factoryTotals(this.state);
          const slots = researchSlots(this.state, research, country, totals).total;
          const picture = `${r.done.length}|${r.active.length}|${slots}`;
          if (this.researchIdle.get(country) === picture) continue;
          begin('computer: planResearchOrders');
          const commands = planResearchOrders(this.state, research, country, totals, this.rules.strategy ? strategyOf(this.rules.strategy, country).habits : undefined);
          end('computer: planResearchOrders');
          yield;
          if (commands.length === 0) this.researchIdle.set(country, picture);
          if (commands.length === 0 && r.active.length === 0 && slots > 0) this.researchOver.set(country, r.done.length);
          for (const command of commands) this.record(command, this.aiSeq++);
        }
      }
      // Once a week the computer spends the experience it has gathered on its doctrines.
      if (research && this.land?.rules.experiencePools && this.aiCountries.length > 0 && hour % (7 * HOURS_PER_DAY) === 0) {
        for (const country of [...this.aiCountries].sort()) {
          for (const command of planDoctrineBoosts(this.state, this.land.rules.experiencePools, research, country)) this.record(command, this.aiSeq++);
        }
      }
      // The computer answers events put to it: history unless things have plainly turned out otherwise (relations-ai.ts).
      if (this.land && this.aiCountries.length > 0 && hour % HOURS_PER_DAY === 0 && this.state.events?.pending.length) {
        // One answer can put the next question at once (an aggressor's demand), so look again after each.
        const seen = new Set<string>();
        for (let waiting; (waiting = this.state.events.pending.find((p) => !seen.has(p.event) && this.aiCountries.includes(p.country))); ) {
          seen.add(waiting.event);
          if (eventRuleOf(this.land, waiting)) this.record({ type: 'event.answer', country: waiting.country, event: waiting.event, option: judgeEvent(this.state, this.land, this.rules, waiting) }, this.aiSeq++);
        }
      }
      // Peace offered to the computer is answered daily; once a month it mends friendships and holds its subjects.
      if (this.land && this.rules.politics?.relations && this.aiCountries.length > 0 && hour % HOURS_PER_DAY === 0) {
        const monthly = relationsMonthly(hour);
        if (monthly || this.state.diplomacy.peaceOffers?.length) {
          begin('computer: planRelationsOrders');
          for (const country of [...this.aiCountries].sort()) for (const command of planRelationsOrders(this.state, this.rules.politics, this.land, country, monthly)) this.record(command, this.aiSeq++);
          end('computer: planRelationsOrders');
          yield;
        }
      }
      // Once a week the computer queues the next Agenda goal for its countries, one ahead of the goal under way.
      if (this.rules.agendas && this.aiCountries.length > 0 && hour % (HOURS_PER_DAY * 7) === 0) {
        for (const country of [...this.aiCountries].sort()) {
          begin('computer: planAgendaPick');
          const goal = planAgendaPick(this.state, this.rules.agendas, country);
          end('computer: planAgendaPick');
          yield;
          if (goal) this.record({ type: 'agenda.pick', country, goal }, this.aiSeq++);
        }
      }
      // Faction offers to the computer's countries are answered the day they arrive.
      if (this.rules.politics?.ai && this.state.diplomacy.offers.length > 0 && hour % HOURS_PER_DAY === 0) {
        const ai = new Set(this.aiCountries);
        const to = [...new Set(this.state.diplomacy.offers.map((o) => o.to))].filter((c) => ai.has(c)).sort();
        begin('computer: planOfferAnswers');
        for (const country of to) for (const command of planOfferAnswers(this.state, this.rules.politics, country)) this.record(command, this.aiSeq++);
        end('computer: planOfferAnswers');
        yield;
      }
      if (this.rules.politics?.treaty && this.state.diplomacy.treatyOffers?.length && hour % HOURS_PER_DAY === 0) {
        const ai = new Set(this.aiCountries);
        const to = [...new Set(this.state.diplomacy.treatyOffers.map((o) => o.to))].filter((c) => ai.has(c)).sort();
        for (const country of to) for (const command of planTreatyAnswers(this.state, this.rules.politics, country, (from) => !!this.rules.strategy && seeksTreaty(this.state, strategyOf(this.rules.strategy, country), from), this.land)) this.record(command, this.aiSeq++);
      }
      // The armies of a war that is over: home, or free for another front.
      if (this.land && this.rules.strategy && hour % HOURS_PER_DAY === 0) {
        const book = this.rules.strategy, fighting = countriesAtWar(this.state);
        let round: AiRound | undefined;
        begin('computer: planHomecoming');
        for (const country of [...this.aiCountries].sort()) {
          if (!this.state.countries[country] || !frontsLeftOver(this.state, country, fighting.has(country))) continue;
          round ??= aiRound(this.state, this.land);
          for (const command of planHomecoming(this.state, this.land, country, round, strategyOf(book, country), this.campaignsOf(country)?.list)) this.record(command, this.aiSeq++);
        }
        end('computer: planHomecoming');
        yield;
      }
      if (this.land && this.aiCountries.length > 0 && this.state.wars.length > 0 && hour % HOURS_PER_DAY === 0) {
        // Only countries at war have orders to give: most of the world is at peace most of the time.
        const fighting = countriesAtWar(this.state);
        // Worked out once for the whole round (see AiRound); made again only if an order changes what it holds.
        begin('computer: round');
        let round = aiRound(this.state, this.land);
        const book = this.rules.strategy;
        end('computer: round');
        // At war the posture and rival are looked at daily, not monthly: a new war or a lost
        // battle changes them at once (the Soviet rival is Germany the day Germany attacks).
        if (book) {
          begin('computer: planStrategy');
          let strength: Record<string, number> | undefined;
          const borders = countryNeighbours(this.state, this.land);
          for (const country of [...this.aiCountries].sort()) {
            if (!fighting.has(country)) continue;
            for (const command of planStrategyOrders(this.state, book, country, (strength ??= powerByCountry(this.state, this.land)), this.rules.politics, borders)) this.record(command, this.aiSeq++);
          }
          end('computer: planStrategy');
        }
        const today = Math.floor(hour / HOURS_PER_DAY);
        yield;
        for (const country of [...this.aiCountries].sort()) {
          // A country at peace plans its armies only while a campaign of its builds up on a border
          // (the Red Army gathered on the Finnish border in the autumn of 1939, at peace with everyone).
          const atWar = fighting.has(country);
          if (!atWar && !this.campaignsOf(country)?.list.some((c) => buildingUpOn(c, today))) continue;
          begin('computer: planOperations');
          for (const command of planOperations(this.state, this.land, country, round, book ? this.steered(withLeadersHold(this.state, book, country, strategyOf(book, country)), country) : undefined, book?.theatres, this.campaignsOf(country))) this.record(command, this.aiSeq++);
          end('computer: planOperations');
          if (!atWar) continue;
          begin('computer: planOperations');
          for (const command of this.campaignOrders(country)) this.record(command, this.aiSeq++);
          end('computer: planOperations');
          yield;
          begin('computer: planArmyOrders');
          for (const command of planArmyOrders(this.state, this.land, country, this.rules.population, round)) this.record(command, this.aiSeq++);
          end('computer: planArmyOrders');
          yield;
          begin('computer: planRearOrders');
          for (const command of planRearOrders(this.state, this.land, country, round)) this.record(command, this.aiSeq++);
          end('computer: planRearOrders');
          yield;
          if (hour % (HOURS_PER_DAY * 7) === 0) {
            begin('computer: planGuardOrders');
            for (const command of planGuardOrders(this.state, this.land, country, round)) this.record(command, this.aiSeq++);
            end('computer: planGuardOrders');
            yield;
            begin('computer: planInvasionOrders');
            for (const command of planInvasionOrders(this.state, this.land, country, round, book ? withLeadersHold(this.state, book, country, strategyOf(book, country)) : undefined)) this.record(command, this.aiSeq++);
            end('computer: planInvasionOrders');
            yield;
            begin('computer: planLandingOrders');
            for (const command of planLandingOrders(this.state, this.land, country, round, book ? withLeadersHold(this.state, book, country, strategyOf(book, country)) : undefined)) this.record(command, this.aiSeq++);
            end('computer: planLandingOrders');
            yield;
            begin('computer: planDropOrders');
            for (const command of planDropOrders(this.state, this.land, country, round)) this.record(command, this.aiSeq++);
            end('computer: planDropOrders');
            yield;
            begin('computer: planMissileOrders');
            for (const command of planMissileOrders(this.state, this.land, country)) this.record(command, this.aiSeq++);
            end('computer: planMissileOrders');
            yield;
            begin('computer: planCommandOrders');
            for (const command of planCommandOrders(this.state, this.land, country)) this.record(command, this.aiSeq++);
            end('computer: planCommandOrders');
            // At war training is looked at weekly, not monthly: a division finished early in the
            // month went to the front, and its place in the queue stood empty, until the month was out.
            // (The monthly round already looks on the first day of a month.)
            if (hour % (HOURS_PER_DAY * 30) !== 0) {
              const strategy = book ? strategyOf(book, country) : undefined;
              begin('computer: planTrainingOrders');
              for (const command of planTrainingOrders(this.state, this.land, country, { habits: strategy?.habits, designs: strategy?.designs })) this.record(command, this.aiSeq++);
              end('computer: planTrainingOrders');
            }
            yield;
          }
          begin('computer: planFleetOrders');
          for (const command of planFleetOrders(this.state, this.land, country, book ? strategyOf(book, country) : undefined)) this.record(command, this.aiSeq++);
          end('computer: planFleetOrders');
          yield;
          begin('computer: planAirOrders');
          for (const command of planAirOrders(this.state, this.land, country, book ? strategyOf(book, country).habits : undefined)) this.record(command, this.aiSeq++);
          end('computer: planAirOrders');
          yield;
          begin('computer: planIntelOrders');
          if (this.land.intel) for (const command of planIntelOrders(this.state, country)) this.record(command, this.aiSeq++);
          end('computer: planIntelOrders');
          yield;
          begin('computer: planAtomicOrders');
          for (const command of planAtomicOrders(this.state, this.land, country)) {
            this.record(command, this.aiSeq++);
            round = aiRound(this.state, this.land);
          }
          end('computer: planAtomicOrders');
          yield;
        }
      }
      // The computer states its demands at any peace conference where it has a seat.
      if (this.land?.peace && this.aiCountries.length > 0 && this.state.conferences.length > 0 && hour % HOURS_PER_DAY === 0) {
        for (const conference of [...this.state.conferences]) {
          for (const seat of conference.seats) {
            if (seat.demands !== null || !this.aiCountries.includes(seat.country)) continue;
            this.record({ type: 'peace.submit', country: seat.country, loser: conference.loser, demands: planPeaceDemands(this.state, this.land, this.land.peace, conference, seat.country) }, this.aiSeq++);
          }
        }
      }
      if (hour % HOURS_PER_DAY === 0) yield;
      begin('the hour');
      yield* stepHourParts(this.state, [], this.rules, this.land);
      end('the hour');
      const every = this.checkpointEveryDays * HOURS_PER_DAY;
      if (every > 0 && this.state.hour % every === 0) this.takeCheckpoint();
      begin('statistics');
      this.sampleStats();
      end('statistics');
      if (this.logBattles && this.land && this.state.hour % HOURS_PER_DAY === 12) recordBattles(this.battles, this.state, this.land);
    }
  }

  /** Records the country statistics when a sample is due. Cheap: about once a week of game time. */
  sampleStats(): void {
    if (this.state.diplomacy && alarmDue(this.alarmLog, this.state.hour)) recordAlarm(this.alarmLog, Math.floor(this.state.hour / HOURS_PER_DAY), this.state.diplomacy.alarmMilli);
    if (statsDue(this.stats, this.state.hour)) recordStats(this.stats, this.state.hour, measureCountries(this.state, this.land));
    if (this.land && replayDue(this.replay, this.state.hour)) recordReplay(this.replay, this.state, this.land);
  }

  /** Saves the game as the new starting point for replays and drops the commands before it. */
  takeCheckpoint(): void {
    const hour = this.state.hour;
    this.checkpoint = { hour, save: saveGame(this.state) };
    this.history = this.history.filter((c) => c.hour >= hour);
  }

  /** Every command since the checkpoint. With the checkpoint's save, this reproduces the game. */
  commandHistory(): ReadonlyArray<ScheduledCommand> {
    return this.history;
  }

  /** What another machine needs to carry on this game from exactly here. */
  snapshot(): SessionSnapshot {
    this.settle();
    return {
      save: saveGame(this.state),
      pending: [...this.pending].sort(compareScheduled),
      aiCountries: [...this.aiCountries],
      aiChanges: this.aiChanges.map((c) => ({ hour: c.hour, humans: [...c.humans] })),
    };
  }

  /** Builds a session that carries on from another machine's snapshot. */
  static fromSnapshot(snapshot: SessionSnapshot, rules: EconomyRules, land?: LandData): GameSession {
    const session = new GameSession(loadGame(snapshot.save), rules, land);
    session.aiCountries = [...snapshot.aiCountries];
    for (const change of snapshot.aiChanges) session.scheduleAiChange(change);
    for (const command of snapshot.pending) session.schedule(command);
    return session;
  }

  fingerprint(): string {
    this.settle();
    return fingerprint(this.state);
  }
}

/** A game hour as an ISO calendar day (YYYY-MM-DD), for comparing with dates in the rule files. */
function isoDay(hour: number): string {
  const d = dateFromHour(hour);
  return `${d.year}-${d.month < 10 ? '0' : ''}${d.month}-${d.day < 10 ? '0' : ''}${d.day}`;
}

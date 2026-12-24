/**
 * The side that runs the game. It owns the `GameSession` (and in multiplayer the connection), keeps the clock,
 * takes the player's orders and sends the screens what changed (protocol.ts). It knows nothing of the browser:
 * worker.ts puts it on a background thread, and client.ts can run it on the page where there are none.
 */
import { loadGame, saveGame, type SaveStamp } from '../sim/save';
import { GameSession, type SessionSnapshot } from '../sim/session';
import { startingOrders } from '../sim/starting';
import { newStatsHistory } from '../sim/stats';
import type { Command } from '../sim/commands';
import type { EconomyRules } from '../sim/economy';
import type { LandData } from '../sim/land';
import { armyId } from '../sim/operations';
import { NetClient } from '../net/client';
import { SPEED_HOURS_PER_SECOND } from '../net/protocol';
import { applyPatch, clonePlain, diff } from './patch';
import type { FromHost, NetInfo, ToHost, Tree } from './protocol';

/** While the clock runs the game gets a turn this often (milliseconds). */
const TURN_MS = 16;
/** The longest stretch of real time one turn is asked to make up, and how far the game may fall behind before hours are dropped. */
const MAX_GAP_MS = 250;
const CATCH_UP_MS = 750;
/** Behind the clock for this long, the player is told the machine cannot keep up. */
const LAG_MS = 500;
/** Screens that have not shown the last picture for this long are stuck: the game waits rather than run on unseen. */
const UNSEEN_MS = 1000;

export interface HostOptions {
  /** How long the game may work before it looks at its messages, and the same while it is behind the clock (milliseconds). */
  budgetMs: number;
  busyBudgetMs: number;
}
/** On a thread of its own the game only stops to hear orders; on the page it must leave time for every frame. */
export const BACKGROUND: HostOptions = { budgetMs: 40, busyBudgetMs: 40 };
export const ON_PAGE: HostOptions = { budgetMs: 6, busyBudgetMs: 11 };

const treeOf = (s: GameSession): Tree => ({ state: s.state, stats: s.stats, alarmLog: s.alarmLog, battles: s.battles, replay: s.replay });

/**
 * An order for an army under the ID the player's copy gave it, put on the army it really became. Only an ID that
 * is not an army of the player's own is ever changed.
 */
export function renamed(command: Command, names: ReadonlyMap<string, string>, own: (army: string) => boolean): Command {
  if (names.size === 0) return command;
  const real = (id: string) => (own(id) ? id : names.get(id) ?? id);
  const out = { ...command } as Record<string, unknown>;
  if (typeof out.army === 'string') out.army = real(out.army);
  if (out.type === 'army.swapGeneral') out.from = real(out.from as string);
  if (Array.isArray(out.armies)) out.armies = (out.armies as string[]).map(real);
  return out as unknown as Command;
}

export class EngineHost {
  private rules!: EconomyRules;
  private land: LandData | undefined;
  private solo: GameSession | null = null;
  private net: NetClient | null = null;
  private conn = 0;
  private netSent = '';
  private open = 0;
  /** What the screens hold, and the session it is a copy of. */
  private shown: Tree | null = null;
  private shownOf: GameSession | null = null;
  private ready = true;
  private sentAt = 0;
  private sentHour = -1;
  private sentLagging = false;
  /** Something besides the hour changed since the last patch. */
  private stale = false;
  private acked = 0;
  private human = '';
  private speed = 0;
  private run: { left: number; total: number } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private owed = 0;
  private last = 0;
  private behindMs = 0;
  private busyMs = 0;
  private names = new Map<string, string>();
  private dead = false;

  constructor(private post: (message: FromHost) => void, private options: HostOptions = BACKGROUND) {}

  /** Stops everything. */
  close(): void {
    this.dead = true;
    this.keepTime();
    this.net?.close();
  }

  receive(message: ToHost): void {
    this.guard(() => this.take(message));
  }

  /** An error in the simulation stops the game and is told to the screens, which offer to save it. */
  private guard(work: () => void): void {
    if (this.dead) return;
    try {
      work();
    } catch (error) {
      const e = error instanceof Error ? error : new Error(String(error));
      this.post({ type: 'broken', message: e.message, stack: e.stack ?? '' });
      this.close();
    }
  }

  /** The game on screen. */
  private get session(): GameSession | null {
    return this.net?.session ?? this.solo;
  }

  private take(m: ToHost): void {
    switch (m.type) {
      case 'rules':
        this.rules = m.rules;
        break;
      case 'land':
        this.setLand(m.land);
        break;
      case 'open': {
        this.open = m.open;
        this.shown = m.tree;
        const live = clonePlain(m.tree);
        const session = new GameSession(live.state, this.rules, this.land);
        session.logBattles = true;
        if (m.kept) {
          session.stats = live.stats;
          session.sampleStats();
        }
        session.battles = live.battles;
        if (live.replay.firstHour >= 0) session.replay = live.replay;
        this.solo = session;
        this.shownOf = session;
        this.speed = 0;
        this.run = null;
        this.names.clear();
        this.ready = true;
        this.keepTime();
        this.flush(true);
        break;
      }
      case 'human':
        this.acked = m.seq;
        this.human = m.human;
        if (this.solo && !this.net?.session) {
          this.solo.settle();
          this.computers();
        }
        this.changed();
        break;
      case 'command':
        this.acked = m.seq;
        this.order(m.command, m.army);
        this.changed();
        break;
      case 'speed':
        this.speed = m.speed;
        this.owed = 0;
        this.behindMs = 0;
        this.last = performance.now();
        this.keepTime();
        // Paused: the hour under way is finished, and shown.
        if (m.speed === 0 && this.solo && !this.net?.session) {
          this.solo.settle();
          this.changed();
        }
        break;
      case 'run':
        this.acked = m.seq;
        this.run = { left: m.hours, total: m.hours };
        this.keepTime();
        break;
      case 'ready':
        if (m.open !== this.open) break;
        this.ready = true;
        this.flush();
        break;
      case 'save':
        this.save(m.id, m.stamp);
        break;
      case 'connect':
        this.connect(m);
        break;
      case 'disconnect':
        // This machine keeps the game as it stood, to carry on alone or save.
        if (this.net?.session) {
          this.solo = this.net.session;
          this.solo.settle();
        }
        this.net?.close();
        this.net = null;
        this.changed();
        break;
      case 'netStart':
        this.startNet();
        break;
      case 'netPick':
        this.net?.pick(m.country);
        break;
      case 'netSpeed':
        this.net?.setSpeed(m.speed);
        break;
      case 'netSay':
        this.net?.say(m.text);
        break;
    }
  }

  private setLand(land: LandData): void {
    this.land = land;
    if (this.net?.session) this.net.session.land = land;
    const s = this.solo;
    if (!s) return;
    s.settle();
    s.land = land;
    // The first sample was taken before the map arrived, so it lacks provinces: take it again.
    s.sampleStats();
    if (s.stats.hours.length === 1 && s.stats.hours[0] === s.state.hour) {
      s.stats = newStatsHistory();
      s.sampleStats();
    }
    this.changed();
  }

  private order(command: Command, army?: string): void {
    if (this.net?.session) {
      const sent = this.net.submit(command);
      if (!sent.ok) this.post({ type: 'refused', command, reason: sent.reason });
      return;
    }
    const s = this.solo;
    if (!s) return;
    s.settle();
    command = renamed(command, this.names, (id) => s.state.armies[id]?.owner === command.country);
    const result = s.issue(command);
    if (!result.ok) return this.post({ type: 'refused', command, reason: result.reason });
    if (army === undefined) return;
    const real = armyId(s.state.nextArmyId);
    if (real === army) return;
    this.names.set(army, real);
    this.post({ type: 'army', from: army, to: real });
  }

  /** The computer plays every country but the player's: new ones (a civil war, a liberation) too. */
  private computers(): void {
    const s = this.solo;
    if (s) s.aiCountries = Object.keys(s.state.countries).filter((id) => id !== this.human);
  }

  private save(id: number, stamp: SaveStamp): void {
    // The screens get the same moment first, so the charts and the replay they keep with the save belong to it.
    this.session?.settle();
    this.flush(true);
    if (this.session) this.post({ type: 'saved', id, text: saveGame(this.session.state, stamp) });
  }

  // --- The clock ---

  private keepTime(): void {
    const wanted = !this.dead && (this.speed > 0 || this.run !== null);
    if (wanted && this.timer === null) {
      this.last = performance.now();
      this.timer = setInterval(() => this.guard(() => this.turn()), TURN_MS);
    } else if (!wanted && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private turn(): void {
    const s = this.solo;
    // A multiplayer game keeps its own time (NetClient).
    if (!s || this.net?.session) return;
    const started = performance.now();
    const gap = Math.min(MAX_GAP_MS, started - this.last);
    this.last = started;
    if (!this.ready && started - this.sentAt > UNSEEN_MS) return;
    if (this.run) return this.runOn(s, started);
    const hoursPerSecond = SPEED_HOURS_PER_SECOND[this.speed] ?? 0;
    this.owed += (hoursPerSecond * gap) / 1000;
    // Hours there was no time for are let go rather than piled up, so the clock never races to catch up.
    const most = Math.max(1, (hoursPerSecond * CATCH_UP_MS) / 1000);
    this.behindMs = this.owed > most ? Math.min(LAG_MS * 2, this.behindMs + gap) : Math.max(0, this.behindMs - gap);
    this.owed = Math.min(this.owed, most);
    const budget = this.behindMs > 0 ? this.options.busyBudgetMs : this.options.budgetMs;
    while ((this.owed >= 1 || s.midHour) && performance.now() - started < budget) {
      if (!s.midHour) this.computers();
      if (!s.stepPart()) continue;
      this.owed -= 1;
      this.flush();
    }
    this.busyMs += performance.now() - started;
    this.flush();
  }

  /** Plays on as fast as the machine allows. */
  private runOn(s: GameSession, started: number): void {
    const run = this.run!;
    while (run.left > 0 && performance.now() - started < this.options.budgetMs) {
      if (!s.midHour) this.computers();
      if (s.stepPart()) run.left -= 1;
    }
    this.busyMs += performance.now() - started;
    if (run.left > 0) return this.flush();
    this.run = null;
    this.keepTime();
    this.flush(true);
  }

  // --- What the screens get ---

  private changed(): void {
    this.stale = true;
    this.flush();
  }

  /**
   * Sends what changed since the last time, if the game stands between two hours and the screens are ready for
   * it. `now` sends in any case.
   */
  private flush(now = false): void {
    const s = this.session;
    if (!s || s.midHour || !this.shown) return;
    const lagging = this.behindMs >= LAG_MS;
    const other = s !== this.shownOf;
    if (!now && !other && (!this.ready || (!this.stale && s.state.hour === this.sentHour && lagging === this.sentLagging))) return;
    const base = { type: 'state' as const, open: this.open, acked: this.acked, lagging, busyMs: this.busyMs, run: this.run && { ...this.run } };
    if (other) {
      const whole = clonePlain(treeOf(s));
      this.shown = whole;
      this.shownOf = s;
      this.post({ ...base, whole });
    } else {
      const patch = diff(this.shown, treeOf(s));
      if (patch) applyPatch(this.shown, patch);
      this.post({ ...base, patch });
    }
    this.ready = false;
    this.stale = false;
    this.sentAt = performance.now();
    this.sentHour = s.state.hour;
    this.sentLagging = lagging;
    this.busyMs = 0;
  }

  // --- Multiplayer ---

  private connect(m: Extract<ToHost, { type: 'connect' }>): void {
    this.net?.close();
    this.speed = 0;
    this.run = null;
    this.keepTime();
    this.solo?.settle();
    this.conn = m.conn;
    this.netSent = '';
    // The connection of a room that was left may still have a word to say: it is not heard.
    const mine = () => this.conn === m.conn && this.net !== null;
    this.net = new NetClient(m.url, m.name, m.room, {
      makeSession: (snapshot: SessionSnapshot) => {
        const session = GameSession.fromSnapshot(snapshot, this.rules, this.land);
        session.checkpointEveryDays = 365;
        session.logBattles = true;
        // Cheats would be refused by the other machines and split the game: off for everyone.
        session.allowCheats = false;
        // An order can be overtaken by events between being sent and its hour: the player who gave it is told.
        session.onRefused = (command, reason) => {
          if (command.country === this.net?.country) this.post({ type: 'refused', command, reason });
        };
        return session;
      },
      onHour: () => { if (mine()) this.guard(() => this.flush()); },
      onChange: (clock) => {
        if (!mine()) return;
        this.guard(() => {
          if (!clock) this.stale = true;
          this.flush();
          this.tellNet();
        });
      },
    }, undefined, {
      game: m.game,
      rules: m.rules,
      password: m.password,
      token: m.token,
      budgetMs: this.options === ON_PAGE ? undefined : this.options.budgetMs,
      onToken: (room, token) => this.post({ type: 'token', room, token }),
    });
    this.tellNet();
  }

  private tellNet(): void {
    const n = this.net;
    if (!n) return;
    const info: NetInfo = {
      status: n.status, locked: n.locked, waitingFor: n.waitingFor, you: n.you, room: n.room, host: n.host, players: n.players, started: n.started,
      speed: n.speed, lastSpeed: n.lastSpeed, pause: n.pause, lastDesync: n.lastDesync, desyncBundle: n.desyncBundle, chat: n.chat, error: n.error,
      inGame: n.session !== null,
    };
    // The report of an out-of-step game is long and changes only with the report itself.
    const text = JSON.stringify({ ...info, desyncBundle: n.desyncBundle?.length ?? 0 });
    if (text === this.netSent) return;
    this.netSent = text;
    this.post({ type: 'net', conn: this.conn, info: clonePlain(info) });
  }

  private startNet(): void {
    if (!this.net || !this.solo) return;
    this.solo.settle();
    // The players' countries get their first-day orders in a copy, before the game goes out to every machine.
    const session = new GameSession(loadGame(saveGame(this.solo.state)), this.rules, this.land);
    for (const country of [...new Set(this.net.players.map((p) => p.country))].filter((c) => c !== '').sort()) {
      for (const command of startingOrders(session.state, this.rules, session.land, country)) session.issue(command);
    }
    this.net.start(session);
  }
}

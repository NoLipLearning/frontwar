/**
 * The side the screens use: a copy of the running game, always between two hours, and the ways to act on it.
 * The game itself runs in host.ts, on a background thread; protocol.ts tells how the two keep in step.
 */
import { newAlarmLog } from '../sim/alarmlog';
import { newBattleLog } from '../sim/battlelog';
import { applyCommand, isCheat, validateCommand, type Command, type CommandResult } from '../sim/commands';
import type { EconomyRules } from '../sim/economy';
import type { LandData } from '../sim/land';
import { armyId } from '../sim/operations';
import { newReplayHistory } from '../sim/replay';
import { saveGame, type SaveStamp } from '../sim/save';
import { playersCommand } from '../sim/session';
import type { GameState } from '../sim/state';
import { newStatsHistory } from '../sim/stats';
import { EngineHost, ON_PAGE } from './host';
import { applyPatch, clonePlain, diff } from './patch';
import type { FromHost, NetInfo, ToHost, Tree } from './protocol';

/** The way to the other side. */
export interface Link {
  post(message: ToHost): void;
  close(): void;
}
/** Opens a way to a host; `lost` is called when it could not be started, so another can be tried. */
export type Opener = (receive: (message: FromHost) => void, lost: () => void) => Link;

/** The host on the page itself, for a browser without background threads: the map then shares its time with the game. */
export const onPage: Opener = (receive) => {
  let open = true;
  // Messages arrive later and as copies, exactly as they would from a thread.
  const later = <T>(give: (message: T) => void) => (message: T) => {
    const copy = structuredClone(message);
    queueMicrotask(() => { if (open) give(copy); });
  };
  const host = new EngineHost(later(receive), ON_PAGE);
  return { post: later((message: ToHost) => host.receive(message)), close: () => { open = false; host.close(); } };
};

/** The host on a thread of its own. */
export const onThread = (make: () => Worker): Opener => (receive, lost) => {
  let up = false;
  const worker = make();
  worker.onmessage = (event: MessageEvent<FromHost>) => { up = true; receive(event.data); };
  worker.onerror = (event) => {
    event.preventDefault();
    if (up) receive({ type: 'broken', message: event.message || 'The game stopped', stack: '' });
    else { worker.terminate(); lost(); }
  };
  return { post: (message) => worker.postMessage(message), close: () => worker.terminate() };
};

export interface ClientHooks {
  /** The copy changed. Draw it, then say `seen`. */
  onState(): void;
  /** The connection to the multiplayer room changed. */
  onNet(): void;
  /** A multiplayer game came on screen. */
  onBegin(): void;
  /** An order that looked fine when it was given was refused after all. The reason is the simulation's own. */
  onRefused(command: Command, reason: string): void;
  /** An army just raised has another ID than the copy gave it. */
  onArmyRenamed(from: string, to: string): void;
  onToken(room: string, token: string): void;
  onBroken(error: Error): void;
}

/** A game as the screens read it, with new records beside it unless a save brought some. */
export function treeFor(state: GameState, kept: Partial<Tree> = {}): Tree {
  return { state, stats: kept.stats ?? newStatsHistory(), alarmLog: kept.alarmLog ?? newAlarmLog(), battles: kept.battles ?? newBattleLog(), replay: kept.replay ?? newReplayHistory() };
}

/** The player's connection to a multiplayer room, as the screens see it. */
export class NetView {
  constructor(public info: NetInfo, private post: (message: ToHost) => void) {}
  get status() { return this.info.status; }
  get locked() { return this.info.locked; }
  get waitingFor() { return this.info.waitingFor; }
  get you() { return this.info.you; }
  get room() { return this.info.room; }
  get host() { return this.info.host; }
  get players() { return this.info.players; }
  get started() { return this.info.started; }
  get speed() { return this.info.speed; }
  get lastSpeed() { return this.info.lastSpeed; }
  get pause() { return this.info.pause; }
  get lastDesync() { return this.info.lastDesync; }
  get desyncBundle() { return this.info.desyncBundle; }
  get chat() { return this.info.chat; }
  get error() { return this.info.error; }
  /** The game on screen is the multiplayer game. */
  get inGame(): boolean { return this.info.inGame; }
  get isHost(): boolean { return this.you === this.host; }
  /** The country this player plays, or '' while watching. */
  get country(): string { return this.players.find((p) => p.id === this.you)?.country ?? ''; }
  playerName(id: number): string { return this.players.find((p) => p.id === id)?.name ?? `Player ${id}`; }
  pick(country: string): void {
    this.info.error = '';
    this.post({ type: 'netPick', country });
  }
  setSpeed(speed: number): void { this.post({ type: 'netSpeed', speed }); }
  say(text: string): void { this.post({ type: 'netSay', text }); }
}

const OFFLINE: NetInfo = { status: 'connecting', locked: false, waitingFor: [], you: -1, room: '', host: -1, players: [], started: false, speed: 0, lastSpeed: 3, pause: null, lastDesync: null, desyncBundle: null, chat: [], error: '', inGame: false };

export interface Door {
  url: string;
  name: string;
  room?: string;
  game: string;
  rules: string;
  password?: string;
  token?: string;
}

export class EngineClient {
  /** What the screens read. The state in it stays the same object for as long as the same game is on. */
  view: Tree;
  land: LandData | undefined;
  net: NetView | null = null;
  lagging = false;
  run: { left: number; total: number } | null = null;
  /** Off for good once this game has been played with others. */
  allowCheats = true;
  /** The game's own milliseconds of work since last asked, for the stopwatch (src/ui/perf.ts). */
  busyMs = 0;
  /** The game as last sent, untouched by orders still on their way. */
  private base: Tree;
  /** Orders given since, oldest first, each with what it does to the copy. */
  private pending: { seq: number; apply: () => void }[] = [];
  /** Orders have been tried on the copy, so it may differ from `base`. */
  private touched = false;
  private seq = 0;
  private open = 0;
  private conn = 0;
  private human: string | null = null;
  private speed = 0;
  private saves = new Map<number, (text: string | null) => void>();
  private saveNo = 0;
  private link: Link;
  /** The game stopped with an error: the copy is all there is. */
  private broken = false;
  private runDone: (() => void) | null = null;
  private runSeq = 0;

  constructor(state: GameState, readonly rules: EconomyRules, private openers: Opener[], private hooks: ClientHooks) {
    this.view = treeFor(state);
    this.base = clonePlain(this.view);
    this.link = this.start();
  }

  private start(): Link {
    const [first, ...others] = this.openers;
    const make = first ?? onPage;
    let link: Link | null = null;
    try {
      link = make((message) => { if (this.link === link || link === null) this.receive(message); }, () => this.startOver(others));
    } catch {
      // No threads in this browser at all.
      this.openers = others;
      return this.start();
    }
    link.post({ type: 'rules', rules: this.rules });
    if (this.land) link.post({ type: 'land', land: this.land });
    link.post({ type: 'open', open: ++this.open, tree: this.view, kept: this.view.stats.hours.length > 0 });
    return link;
  }

  /** The thread never came up: the same game again with the next way. */
  private startOver(others: Opener[]): void {
    this.openers = others;
    this.pending = [];
    this.base = clonePlain(this.view);
    this.touched = false;
    this.link = this.start();
    if (this.human !== null) {
      const human = this.human;
      this.human = null;
      this.setHuman(human);
    }
    if (this.speed > 0) this.link.post({ type: 'speed', speed: this.speed });
    this.dropSaves();
  }

  /** Puts another game on. `kept` are the records that came with its save. */
  openGame(state: GameState, kept: Partial<Tree> = {}): void {
    this.view = treeFor(state, kept);
    this.base = clonePlain(this.view);
    this.pending = [];
    this.touched = false;
    this.human = null;
    this.allowCheats = true;
    this.speed = 0;
    this.run = null;
    this.lagging = false;
    this.link.post({ type: 'open', open: ++this.open, tree: this.view, kept: kept.stats !== undefined });
  }

  setLand(land: LandData): void {
    this.land = land;
    this.link.post({ type: 'land', land });
  }

  /** The country the person plays; the computer plays all others. '' to watch. */
  setHuman(human: string): void {
    if (human === this.human || this.online) return;
    this.human = human;
    const apply = () => {
      const command = playersCommand(this.view.state, Object.keys(this.view.state.countries).filter((id) => id !== human));
      if (command) applyCommand(this.view.state, command, this.rules, this.land);
    };
    apply();
    this.sent((seq) => ({ type: 'human', seq, human }), apply);
  }

  setSpeed(speed: number): void {
    if (speed === this.speed) return;
    this.speed = speed;
    this.link.post({ type: 'speed', speed });
  }

  /** Plays on as fast as possible for some hours. */
  runFor(hours: number, done?: () => void): void {
    this.run = { left: hours, total: hours };
    this.runDone = done ?? null;
    this.runSeq = ++this.seq;
    this.link.post({ type: 'run', seq: this.runSeq, hours });
  }

  private get online(): boolean {
    return this.net?.inGame === true;
  }

  /**
   * Gives one of the player's orders. The answer comes from the copy, at once, and shows there; the game gets the
   * order in the background. In multiplayer the server gives it an hour on every machine, and it shows then.
   */
  issue(command: Command): CommandResult {
    if (this.online) return this.submit(command);
    if (isCheat(command) && !this.allowCheats) return { ok: false, reason: 'Cheats are off in this game' };
    const apply = () => applyCommand(this.view.state, command, this.rules, this.land);
    // A refused order changes nothing, so there is nothing to send.
    const result = apply();
    if (result.ok) this.sent((seq) => ({ type: 'command', seq, command, ...(command.type === 'army.create' ? { army: armyId(this.view.state.nextArmyId) } : {}) }), apply);
    return result;
  }

  /** Sends what was just tried on the copy, and keeps it until the game has done it too. */
  private sent(message: (seq: number) => ToHost, apply: () => void): void {
    const seq = ++this.seq;
    this.touched = true;
    this.pending.push({ seq, apply });
    this.link.post(message(seq));
  }

  private submit(command: Command): CommandResult {
    const net = this.net!;
    if (command.country !== net.country) return { ok: false, reason: 'You can only give orders to your own country' };
    const check = validateCommand(this.view.state, command, this.rules, this.land);
    if (!check.ok) return check;
    if (net.status !== 'playing') return { ok: false, reason: 'The connection is down' };
    this.link.post({ type: 'command', seq: ++this.seq, command });
    return check;
  }

  /** The screens have drawn the copy; the next patch may come. */
  seen(): void {
    this.link.post({ type: 'ready', open: this.open });
  }

  /**
   * The game as a save, written in the background. When it comes, the copy stands at that very moment. After an
   * error the copy itself is written: a whole game of a moment before.
   */
  save(stamp: SaveStamp): Promise<string> {
    if (this.broken) return Promise.resolve(this.saveNow(stamp));
    const id = ++this.saveNo;
    return new Promise((resolve) => {
      this.saves.set(id, (text) => resolve(text ?? this.saveNow(stamp)));
      this.link.post({ type: 'save', id, stamp });
    });
  }

  /** The game on screen as a save, at once. */
  saveNow(stamp: SaveStamp): string {
    return saveGame(this.view.state, stamp);
  }

  private dropSaves(): void {
    const waiting = [...this.saves.values()];
    this.saves.clear();
    for (const done of waiting) done(null);
  }

  connect(door: Door): void {
    this.setSpeed(0);
    this.run = null;
    this.net = new NetView({ ...OFFLINE, room: door.room ?? '' }, (message) => this.link.post(message));
    this.link.post({ type: 'connect', conn: ++this.conn, ...door });
  }

  /** Leaves the multiplayer game. This machine keeps the game as it stood, to carry on alone or save. */
  disconnect(): void {
    if (this.net?.inGame) this.human = null;
    this.net = null;
    this.conn++;
    this.link.post({ type: 'disconnect' });
  }

  startNet(): void {
    this.link.post({ type: 'netStart' });
  }

  close(): void {
    this.link.close();
  }

  private receive(m: FromHost): void {
    switch (m.type) {
      case 'hello':
        break;
      case 'state':
        if (m.open === this.open) this.update(m);
        break;
      case 'refused':
        this.hooks.onRefused(m.command, m.reason);
        break;
      case 'army':
        this.hooks.onArmyRenamed(m.from, m.to);
        break;
      case 'saved':
        this.saves.get(m.id)?.(m.text);
        this.saves.delete(m.id);
        break;
      case 'net':
        if (!this.net || m.conn !== this.conn) break;
        this.net.info = m.info;
        this.hooks.onNet();
        break;
      case 'token':
        this.hooks.onToken(m.room, m.token);
        break;
      case 'broken': {
        this.broken = true;
        this.dropSaves();
        const error = new Error(m.message);
        if (m.stack) error.stack = m.stack;
        this.hooks.onBroken(error);
        break;
      }
    }
  }

  private update(m: Extract<FromHost, { type: 'state' }>): void {
    this.pending = this.pending.filter((p) => p.seq > m.acked);
    if (m.whole) {
      this.view = m.whole;
      this.base = clonePlain(m.whole);
      this.touched = false;
      // Another session comes whole only when a multiplayer game begins or the host's copy is sent again.
      this.allowCheats = false;
      this.hooks.onBegin();
    } else {
      if (m.patch) this.base = applyPatch(this.base, m.patch);
      if (this.touched) {
        // Back to the true game, whatever the orders did to the copy...
        const back = diff(this.view, this.base);
        if (back) applyPatch(this.view, back);
        this.touched = this.pending.length > 0;
      } else if (m.patch) {
        applyPatch(this.view, m.patch);
      }
      // ...and the orders it does not include yet again on top.
      for (const p of this.pending) p.apply();
    }
    this.lagging = m.lagging;
    this.busyMs += m.busyMs;
    // A picture made before the game heard that it should run says nothing about the run.
    const heard = m.acked >= this.runSeq;
    const ran = heard && this.run !== null && m.run === null;
    if (heard) this.run = m.run;
    this.hooks.onState();
    if (ran) {
      const done = this.runDone;
      this.runDone = null;
      done?.();
    }
  }
}

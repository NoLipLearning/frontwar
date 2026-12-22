import { validateCommand, type Command, type CommandResult } from '../sim/commands';
import { isPlayersCommand } from '../sim/options';
import { fingerprintParts } from '../sim/hash';
import type { GameSession, SessionSnapshot } from '../sim/session';
import { saveGame } from '../sim/save';
import { CHECK_EVERY_HOURS, NET_VERSION, type ClientMessage, type PlayerInfo, type ServerMessage } from './protocol';

/** The most game hours simulated in one frame while catching up, so the screen keeps drawing. */
const MAX_HOURS_PER_PUMP = 240;
const PUMP_MS = 50;
const CHAT_LINES = 50;

export interface NetHooks {
  /** Builds a session from the host's game (start, join or resync). */
  makeSession(snapshot: SessionSnapshot): GameSession;
  /** Something changed that the screen should show. */
  onChange(): void;
}

/** What a player brings to the door besides a name and room code. */
export interface NetDoor {
  /** Game version and rules fingerprint: a room only takes players with the same as its opener. */
  game?: string;
  rules?: string;
  /** The room's password: set it when opening a room, give it when joining one. */
  password?: string;
  /** The secret from an earlier connection to this room, to take back that place. */
  token?: string;
  /** Called with the secret the server gives, to keep for a later return. */
  onToken?: (room: string, token: string) => void;
}

/** Tries after a dropped connection, and the wait before each, in milliseconds. */
const RECONNECT_WAITS = [1000, 2000, 4000, 8000, 15000];
/** Fingerprints kept for an out-of-sync report. */
const CHECKS_KEPT = 8;

export interface DesyncReport {
  hour: number;
  players: number[];
  parts: string[];
}

type SocketLike = {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
};
type SocketConstructor = new (url: string) => SocketLike;

/**
 * One player's connection to a multiplayer game. It joins the lobby, follows the server's
 * clock, sends this player's commands to the server and schedules everyone's commands in
 * the local session at the hour the server gave them. Works in the browser and in Node.
 */
export class NetClient {
  status: 'connecting' | 'lobby' | 'playing' | 'reconnecting' | 'closed' = 'connecting';
  /** The room has a password. */
  locked = false;
  /** Players the clock is waiting for. */
  waitingFor: number[] = [];
  /** When this machine fell out of step: a file to send with a bug report. */
  desyncBundle: string | null = null;
  you = -1;
  room = '';
  host = -1;
  players: PlayerInfo[] = [];
  started = false;
  speed = 0;
  /** While paused: who called the pause (0 for nobody at the table), who has voted to play on, and the votes it takes. */
  pause: { by: number; votes: number[]; needed: number } | null = null;
  /** Players may simulate until the start of this hour. */
  until = 0;
  session: GameSession | null = null;
  lastDesync: DesyncReport | null = null;
  chat: { from: number; text: string }[] = [];
  error = '';
  private socket!: SocketLike;
  private timer: ReturnType<typeof setInterval> | null = null;
  private reportedHour = -1;
  private Ctor: SocketConstructor;
  private token: string;
  private leaving = false;
  private tries = 0;
  private sentChecks = new Map<number, Record<string, string>>();

  constructor(private url: string, readonly name: string, room: string | undefined, private hooks: NetHooks, Socket?: SocketConstructor, private door: NetDoor = {}) {
    this.Ctor = Socket ?? (globalThis as unknown as { WebSocket: SocketConstructor }).WebSocket;
    this.room = room ?? '';
    this.token = door.token ?? '';
    this.open();
  }

  private open(): void {
    const socket = new this.Ctor(this.url);
    this.socket = socket;
    // An error before the welcome is a refusal at the door (wrong password, other version): final.
    let refused = false, welcomed = false;
    socket.onopen = () => {
      const { game, rules, password } = this.door;
      this.send({ type: 'hello', version: NET_VERSION, name: this.name, room: this.room || undefined, game, rules, password, token: this.token || undefined });
    };
    socket.onmessage = (ev) => {
      const message = JSON.parse(String(ev.data)) as ServerMessage;
      if (message.type === 'welcome') welcomed = true;
      if (message.type === 'error' && !welcomed) refused = true;
      this.receive(message);
    };
    socket.onclose = () => {
      if (socket !== this.socket) return;
      this.stopLoop();
      // A connection that drops is tried again a few times with this player's secret.
      if (!this.leaving && !refused && this.token !== '' && this.room !== '' && this.tries < RECONNECT_WAITS.length) {
        this.status = 'reconnecting';
        setTimeout(() => { if (!this.leaving) this.open(); }, RECONNECT_WAITS[this.tries++]);
      } else {
        this.status = 'closed';
      }
      this.hooks.onChange();
    };
    socket.onerror = () => {
      if (!this.error && this.status !== 'reconnecting') this.error = 'Could not reach the multiplayer server';
    };
  }

  get isHost(): boolean {
    return this.you === this.host;
  }

  /** The country this player plays, or '' while watching. */
  get country(): string {
    return this.players.find((p) => p.id === this.you)?.country ?? '';
  }

  playerName(id: number): string {
    return this.players.find((p) => p.id === id)?.name ?? `Player ${id}`;
  }

  pick(country: string): void {
    this.send({ type: 'pick', country });
  }

  /** Host: starts the game from this session's state (a new game or a loaded save). */
  start(session: GameSession): void {
    this.send({ type: 'start', save: saveGame(session.state), hour: session.state.hour });
  }

  setSpeed(speed: number): void {
    this.send({ type: 'speed', speed });
  }

  say(text: string): void {
    this.send({ type: 'chat', text });
  }

  /**
   * Sends an order. It is checked here first, so a mistake shows at once, then the server
   * gives it an hour and it takes effect on every machine at that hour. While the game is
   * paused, that is straight away.
   */
  submit(command: Command): CommandResult {
    const session = this.session;
    if (!session) return { ok: false, reason: 'The game has not started' };
    if (command.country !== this.country) return { ok: false, reason: 'You can only give orders to your own country' };
    const check = validateCommand(session.state, command, session.rules, session.land);
    if (!check.ok) return check;
    // An order given while the line is down would be lost without a word.
    if (this.socket.readyState !== 1) return { ok: false, reason: 'The connection is down' };
    this.send({ type: 'command', command });
    return check;
  }

  close(): void {
    this.leaving = true;
    this.stopLoop();
    this.socket.close();
  }

  /** Test only: drops the connection as a bad network would, without leaving the game. */
  dropConnection(): void {
    this.socket.close();
  }

  /**
   * Runs the game forward as far as the server allows, hour by hour, sending a fingerprint
   * at each check hour and the hour reached at the end. Called by the client's own timer.
   */
  pump(maxHours = MAX_HOURS_PER_PUMP): number {
    const session = this.session;
    if (!session) return 0;
    let ran = 0;
    while (session.state.hour < this.until && ran < maxHours) {
      session.advance(1);
      ran += 1;
      const hour = session.state.hour;
      if (hour % CHECK_EVERY_HOURS === 0) {
        const parts = fingerprintParts(session.state);
        this.sentChecks.set(hour, parts);
        for (const old of this.sentChecks.keys()) if (this.sentChecks.size > CHECKS_KEPT) this.sentChecks.delete(old);
        this.send({ type: 'check', hour, parts });
      }
    }
    // Caught up with the clock: what the others applied on arrival, standing here already, applies here too.
    if (ran > 0 && session.state.hour === this.until) session.applyWaiting();
    if (session.state.hour !== this.reportedHour) {
      this.reportedHour = session.state.hour;
      this.send({ type: 'at', hour: session.state.hour });
    }
    if (ran > 0) this.hooks.onChange();
    return ran;
  }

  private send(message: ClientMessage): void {
    if (this.socket.readyState === 1) this.socket.send(JSON.stringify(message));
  }

  private startLoop(): void {
    if (this.timer === null) this.timer = setInterval(() => this.pump(), PUMP_MS);
  }

  private stopLoop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        this.you = message.you;
        this.room = message.room;
        this.token = message.token;
        this.locked = message.locked;
        this.tries = 0;
        this.error = '';
        this.status = this.started ? 'reconnecting' : 'lobby';
        this.door.onToken?.(message.room, message.token);
        break;
      case 'waiting':
        this.waitingFor = message.players;
        break;
      case 'lobby':
        this.host = message.host;
        this.players = message.players;
        this.started = message.started;
        this.speed = message.speed;
        if (message.speed > 0) this.pause = null;
        break;
      case 'begin':
        this.session = this.hooks.makeSession(message.snapshot);
        // A cheat from one player would be refused elsewhere and split the game: off on every machine.
        this.session.allowCheats = false;
        this.until = this.session.state.hour;
        this.reportedHour = -1;
        this.started = true;
        this.status = 'playing';
        this.startLoop();
        this.pump(0);
        break;
      case 'command':
        // Who plays what is for the server to say (`ai` messages), never for a player's order.
        if (!isPlayersCommand(message.command)) this.session?.schedule({ hour: message.hour, seq: message.seq, command: message.command });
        break;
      case 'control':
        this.session?.scheduleAiChange({ hour: message.hour, humans: message.humans });
        break;
      case 'go':
        this.until = message.until;
        break;
      case 'speed':
        this.speed = message.speed;
        if (message.speed > 0) this.pause = null;
        break;
      case 'pause':
        this.pause = { by: message.by, votes: message.votes, needed: message.needed };
        break;
      case 'snapshotWanted':
        if (this.session) this.send({ type: 'snapshot', to: message.to, snapshot: this.session.snapshot() });
        break;
      case 'desync':
        this.lastDesync = { hour: message.hour, players: message.players, parts: message.parts };
        if (message.players.includes(this.you) && this.session) {
          // Kept before the host's game replaces this one: what this machine had, for a bug report.
          this.desyncBundle = JSON.stringify({
            what: 'FrontWar out-of-step report',
            room: this.room,
            game: this.door.game ?? '',
            rules: this.door.rules ?? '',
            hour: message.hour,
            partsThatDiffer: message.parts,
            myFingerprints: this.sentChecks.get(message.hour) ?? null,
            save: saveGame(this.session.state),
          });
        }
        break;
      case 'chat':
        this.chat = [...this.chat, { from: message.from, text: message.text }].slice(-CHAT_LINES);
        break;
      case 'error':
        this.error = message.message;
        break;
    }
    this.hooks.onChange();
  }
}

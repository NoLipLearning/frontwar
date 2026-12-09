import { validateCommand, type Command, type CommandResult } from '../sim/commands';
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
  status: 'connecting' | 'lobby' | 'playing' | 'closed' = 'connecting';
  you = -1;
  room = '';
  host = -1;
  players: PlayerInfo[] = [];
  started = false;
  speed = 0;
  /** Players may simulate until the start of this hour. */
  until = 0;
  session: GameSession | null = null;
  lastDesync: DesyncReport | null = null;
  chat: { from: number; text: string }[] = [];
  error = '';
  private socket: SocketLike;
  private timer: ReturnType<typeof setInterval> | null = null;
  private reportedHour = -1;

  constructor(url: string, readonly name: string, room: string | undefined, private hooks: NetHooks, Socket?: SocketConstructor) {
    const Ctor = Socket ?? (globalThis as unknown as { WebSocket: SocketConstructor }).WebSocket;
    this.socket = new Ctor(url);
    this.socket.onopen = () => this.send({ type: 'hello', version: NET_VERSION, name, room: room || undefined });
    this.socket.onmessage = (ev) => this.receive(JSON.parse(String(ev.data)) as ServerMessage);
    this.socket.onclose = () => {
      this.status = 'closed';
      this.stopLoop();
      this.hooks.onChange();
    };
    this.socket.onerror = () => {
      if (!this.error) this.error = 'Could not reach the multiplayer server';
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
    if (check.ok) this.send({ type: 'command', command });
    return check;
  }

  close(): void {
    this.stopLoop();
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
      if (hour % CHECK_EVERY_HOURS === 0) this.send({ type: 'check', hour, parts: fingerprintParts(session.state) });
    }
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
        this.status = 'lobby';
        break;
      case 'lobby':
        this.host = message.host;
        this.players = message.players;
        this.started = message.started;
        this.speed = message.speed;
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
        this.session?.schedule({ hour: message.hour, seq: message.seq, command: message.command });
        break;
      case 'control':
        this.session?.scheduleAiChange({ hour: message.hour, humans: message.humans });
        break;
      case 'go':
        this.until = message.until;
        break;
      case 'speed':
        this.speed = message.speed;
        break;
      case 'snapshotWanted':
        if (this.session) this.send({ type: 'snapshot', to: message.to, snapshot: this.session.snapshot() });
        break;
      case 'desync':
        this.lastDesync = { hour: message.hour, players: message.players, parts: message.parts };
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

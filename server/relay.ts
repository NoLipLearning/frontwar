/**
 * FrontWar multiplayer relay server.
 *
 * Run it with `npm run server` (or `npm run host`, which builds the game first and serves it too).
 * It keeps rooms of friends, the lobby, the game clock and the order of commands. It never runs
 * the simulation: every player's machine does that. See `src/net/protocol.ts` for how it works.
 *
 * Settings (environment variables): PORT (default 8080).
 */
import { createReadStream, existsSync, readFile, statSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzip } from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import { CHECK_EVERY_HOURS, NET_VERSION, SPEED_HOURS_PER_SECOND, maxLeadHours, type ClientMessage, type PlayerInfo, type ServerMessage } from '../src/net/protocol.ts';

const TICKS_PER_SECOND = 20;
/** Biggest message accepted from a player: a whole saved game fits with room to spare. */
const MAX_MESSAGE_BYTES = 32 * 1024 * 1024;
/** Every line is asked for a sign of life this often; one that stays silent for a whole turn is dead (a sleeping laptop, a lost network). */
const HEARTBEAT_MS = 10_000;
/** A room everybody has dropped out of waits this long for them to come back. */
const EMPTY_ROOM_MS = 30 * 60_000;

interface Player extends PlayerInfo {
  socket: WebSocket | null;
  /** Hour this player has reached. */
  at: number;
  /** Waiting for a snapshot: receives nothing else until it arrives. */
  loading: boolean;
  /** Secret that lets this player take back their place after a dropped connection. */
  token: string;
}

interface Room {
  code: string;
  players: Map<number, Player>;
  host: number;
  started: boolean;
  speed: number;
  /** Speed to resume at after a pause. */
  lastSpeed: number;
  /** Who paused the game (0: nobody in particular, as at the start or once that player has left). */
  pausedBy: number;
  /** Players who have asked to play on since the pause. */
  resumeVotes: Set<number>;
  /** Players may simulate until the start of this hour. */
  until: number;
  carry: number;
  seq: number;
  /** Players waiting for a snapshot from the host. While set, the clock stops and commands wait. */
  syncing: Set<number> | null;
  /** Commands that arrived during a snapshot, given their hour once it is done. */
  held: { from: number; message: ClientMessage }[];
  /** Fingerprints by hour: the host's, and other players' waiting for the host's. */
  checks: Map<number, Map<number, Record<string, string>>>;
  /** Game version and rules fingerprint of whoever opened the room ('' when not given). */
  game: string;
  rules: string;
  /** '' for an open room. */
  password: string;
  /** Players the clock is being held for, as last told to everyone. */
  waiting: number[];
  /** When the last player dropped out (milliseconds), 0 while someone is here. */
  emptySince: number;
}

export interface RelayOptions {
  port: number;
  /** Folder with the built game to serve. Nothing is served if it does not exist. */
  staticDir?: string;
  log?: (line: string) => void;
  /** Game hours per second at each speed, in place of the game's own clock. For tests only. */
  hoursPerSecond?: number[];
  /** How often lines are checked for life, in place of `HEARTBEAT_MS`. For tests only. */
  heartbeatMs?: number;
}

export interface Relay {
  port: number;
  close(): Promise<void>;
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
};
/** Files worth packing: the game's code and data travel over the host's own upload, which is often slow. */
const PACKED = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);
/** Packed files, kept by their mark (path, size and time), so each is packed once. */
const packed = new Map<string, Buffer>();

function serveStatic(dir: string | undefined, req: IncomingMessage, res: ServerResponse): void {
  if (!dir || !existsSync(dir)) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('FrontWar relay server is running. Build the game (npm run build) to serve it here too.');
    return;
  }
  let path: string;
  try {
    path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = normalize(join(dir, path));
  if (!file.startsWith(normalize(dir)) || path.includes('\0')) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    // A missing file is missing; only a page address falls back to the game itself.
    if (extname(file) !== '') {
      res.writeHead(404).end();
      return;
    }
    file = join(dir, 'index.html');
  }
  const type = extname(file), { size, mtimeMs } = statSync(file);
  // Kept by the browser and asked about again, so a reload costs next to nothing and a new build is seen at once.
  const etag = `"${size.toString(36)}-${Math.floor(mtimeMs).toString(36)}"`;
  const headers: Record<string, string | number> = { 'content-type': CONTENT_TYPES[type] ?? 'application/octet-stream', 'cache-control': 'no-cache', etag, vary: 'accept-encoding' };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end();
    return;
  }
  if (PACKED.has(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    const send = (body: Buffer) => res.writeHead(200, { ...headers, 'content-encoding': 'gzip', 'content-length': body.length }).end(body);
    const key = `${file}|${etag}`, ready = packed.get(key);
    if (ready) return void send(ready);
    readFile(file, (error, plain) => {
      if (error) return void res.writeHead(500).end();
      gzip(plain, (failed, body) => {
        if (failed) return void res.writeHead(500).end();
        packed.set(key, body);
        send(body);
      });
    });
    return;
  }
  res.writeHead(200, { ...headers, 'content-length': size });
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

/** Compares secrets without giving away how much of a guess was right. */
function same(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function roomCode(rooms: Map<string, Room>): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let code = '';
    for (let i = 0; i < 4; i++) code += letters[Math.floor(Math.random() * letters.length)];
    if (!rooms.has(code)) return code;
  }
}

export function startRelay(options: RelayOptions): Promise<Relay> {
  const log = options.log ?? (() => {});
  const rooms = new Map<string, Room>();
  let nextPlayerId = 1;

  const http = createServer((req, res) => serveStatic(options.staticDir, req, res));
  const wss = new WebSocketServer({ server: http, path: '/net', maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: true });

  const send = (player: Player, message: ServerMessage) => {
    if (player.socket && player.socket.readyState === player.socket.OPEN) player.socket.send(JSON.stringify(message));
  };
  /** To every connected player who has the game (not those waiting for a snapshot). */
  const broadcast = (room: Room, message: ServerMessage) => {
    for (const p of room.players.values()) if (!p.loading) send(p, message);
  };
  const active = (room: Room) => [...room.players.values()].filter((p) => p.socket && !p.loading);
  const lobby = (room: Room) => {
    const players = [...room.players.values()].map(({ id, name, country, socket }) => ({ id, name, country, connected: socket !== null }));
    broadcast(room, { type: 'lobby', host: room.host, players, started: room.started, speed: room.speed });
  };
  /** Votes needed to play on after a pause: more than half of the players at the table. */
  const votesNeeded = (room: Room) => Math.floor(active(room).length / 2) + 1;
  const pauseNews = (room: Room) => {
    if (room.started && room.speed === 0) broadcast(room, { type: 'pause', by: room.pausedBy, votes: [...room.resumeVotes].sort((a, b) => a - b), needed: votesNeeded(room) });
  };
  /**
   * Plays on after a pause when whoever called it asks, or when more than half of the players at
   * the table do. A pause nobody at the table called (the start of the game, or the caller has
   * left) is the host's to lift.
   */
  const tryResume = (room: Room, by: number): boolean => {
    if (!room.started || room.speed > 0) return false;
    const here = new Set(active(room).map((p) => p.id));
    for (const id of [...room.resumeVotes]) if (!here.has(id)) room.resumeVotes.delete(id);
    const lifted = here.has(room.pausedBy) ? room.resumeVotes.has(room.pausedBy) : room.resumeVotes.has(room.host);
    if (room.resumeVotes.size < votesNeeded(room) && !lifted) return false;
    room.speed = room.lastSpeed;
    room.pausedBy = 0;
    room.resumeVotes.clear();
    room.carry = 0;
    broadcast(room, { type: 'speed', speed: room.speed, by });
    return true;
  };
  const humans = (room: Room) => [...new Set(active(room).map((p) => p.country).filter((c) => c !== ''))].sort();
  /** Tells everyone who the computer plays from the current hour. */
  const control = (room: Room) => {
    if (room.started) broadcast(room, { type: 'control', hour: room.until, seq: room.seq++, humans: humans(room) });
  };

  /** Everyone has the game again: what was held back meanwhile goes out, and the clock may run. */
  const finishSync = (room: Room) => {
    room.syncing = null;
    // Players who joined now count for who the computer plays.
    control(room);
    const held = room.held;
    room.held = [];
    for (const h of held) {
      const from = room.players.get(h.from);
      if (!from?.socket) continue;
      if (h.message.type === 'command') stampCommand(room, from, h.message);
      else if (h.message.type === 'pick') pick(room, from, h.message.country);
    }
    lobby(room);
  };

  const requestSnapshot = (room: Room, targets: number[]) => {
    if (!room.syncing) room.syncing = new Set();
    for (const id of targets) {
      if (id === room.host) continue;
      room.syncing.add(id);
      const p = room.players.get(id);
      if (p) p.loading = true;
    }
    if (room.syncing.size === 0) return finishSync(room);
    // With nobody at the table who has the game, they wait for someone who does (see `hello`).
    const host = room.players.get(room.host);
    if (host?.socket && !host.loading) send(host, { type: 'snapshotWanted', to: [...room.syncing] });
  };

  const stampCommand = (room: Room, from: Player, message: Extract<ClientMessage, { type: 'command' }>) => {
    if (from.country === '' || message.command.country !== from.country) {
      send(from, { type: 'error', message: 'You can only give orders to your own country' });
      return;
    }
    broadcast(room, { type: 'command', hour: room.until, seq: room.seq++, command: message.command });
  };

  const pick = (room: Room, player: Player, wanted: unknown) => {
    const country = String(wanted ?? '');
    const holder = country === '' ? undefined : [...room.players.values()].find((p) => p.id !== player.id && p.country === country);
    if (holder?.socket) {
      send(player, { type: 'error', message: 'Another player already has that country' });
      return;
    }
    // The country of someone who is away is free to take; they pick another when they return.
    if (holder) holder.country = '';
    player.country = country;
    lobby(room);
    control(room);
  };

  /** The host is always someone at the table who has the game. */
  const chooseHost = (room: Room) => {
    const current = room.players.get(room.host);
    if (current?.socket && !current.loading) return;
    const next = [...room.players.values()].filter((p) => p.socket && !p.loading).sort((a, b) => a.id - b.id)[0];
    if (next) room.host = next.id;
  };

  const compareChecks = (room: Room, hour: number) => {
    const reports = room.checks.get(hour);
    const hostParts = reports?.get(room.host);
    if (!reports || !hostParts) return;
    const wrong: number[] = [];
    const parts = new Set<string>();
    for (const [id, theirs] of reports) {
      if (id === room.host) continue;
      const differ = Object.keys({ ...hostParts, ...theirs }).filter((k) => hostParts[k] !== theirs[k]);
      if (differ.length > 0) {
        wrong.push(id);
        for (const k of differ) parts.add(k);
      }
      reports.delete(id);
    }
    if (wrong.length > 0) {
      log(`room ${room.code}: out of sync at hour ${hour}: players ${wrong.join(', ')} differ in ${[...parts].join(', ')}`);
      broadcast(room, { type: 'desync', hour, players: wrong, parts: [...parts].sort() });
      requestSnapshot(room, wrong);
    }
  };

  const setWaiting = (room: Room, ids: number[]) => {
    if (ids.join() === room.waiting.join()) return;
    room.waiting = ids;
    broadcast(room, { type: 'waiting', players: ids });
  };

  const tick = () => {
    for (const room of rooms.values()) {
      if (!room.started || room.syncing || room.speed === 0) continue;
      const players = active(room);
      if (players.length === 0) continue;
      room.carry += (options.hoursPerSecond ?? SPEED_HOURS_PER_SECOND)[room.speed]! / TICKS_PER_SECOND;
      const whole = Math.floor(room.carry);
      if (whole === 0) continue;
      room.carry -= whole;
      const slowest = Math.min(...players.map((p) => p.at));
      const until = Math.min(room.until + whole, slowest + maxLeadHours(room.speed));
      if (until > room.until) {
        room.until = until;
        broadcast(room, { type: 'go', until });
        setWaiting(room, []);
      } else {
        // Waiting for a slow player: do not bank time while waiting.
        room.carry = 0;
        setWaiting(room, players.filter((p) => p.at === slowest).map((p) => p.id).sort((a, b) => a - b));
      }
      // Forget fingerprints nobody will match any more.
      for (const hour of room.checks.keys()) if (hour < slowest - CHECK_EVERY_HOURS * 4) room.checks.delete(hour);
    }
  };
  const timer = setInterval(tick, 1000 / TICKS_PER_SECOND);

  const handle = (socket: WebSocket, state: { player?: Player; room?: Room }, message: ClientMessage) => {
    if (message.type === 'hello') {
      if (state.player) return;
      const refuse = (text: string) => {
        socket.send(JSON.stringify({ type: 'error', message: text } satisfies ServerMessage));
        socket.close();
      };
      if (message.version !== NET_VERSION) return refuse('Your game is a different version from the server. Reload the page.');
      const name = String(message.name ?? '').trim().slice(0, 24) || 'Player';
      const game = String(message.game ?? '').slice(0, 40);
      const rules = String(message.rules ?? '').slice(0, 40);
      const password = String(message.password ?? '').slice(0, 60);
      const token = String(message.token ?? '').slice(0, 64);
      let room: Room | undefined;
      if (message.room) {
        room = rooms.get(String(message.room).toUpperCase());
        if (!room) return refuse(`No game with the code ${message.room}`);
        const returning = token !== '' && [...room.players.values()].some((p) => same(p.token, token));
        if (room.password && !returning && !same(room.password, password)) return refuse(password ? 'Wrong password for this game' : 'This game needs a password: ask the host for it');
        if (room.game && game !== room.game) return refuse(`The host plays version ${room.game} and you have ${game || 'an unknown version'}. Everyone needs the same version: reload the page, or ask the host which to use.`);
        if (room.rules && rules !== room.rules) return refuse('Your game has different rules from the host\'s (another version or a mod). Everyone needs the same game, or it would fall out of step.');
      } else {
        const code = roomCode(rooms);
        room = { code, players: new Map(), host: 0, started: false, speed: 0, lastSpeed: 3, pausedBy: 0, resumeVotes: new Set(), until: 0, carry: 0, seq: 0, syncing: null, held: [], checks: new Map(), game, rules, password, waiting: [], emptySince: 0 };
        rooms.set(code, room);
      }
      // Someone coming back takes their old place and country: by their secret, or else by name.
      // With the secret they take it back even while the old line still looks alive: networks notice a drop late.
      let player = (token ? [...room.players.values()].find((p) => same(p.token, token)) : undefined)
        ?? [...room.players.values()].find((p) => p.socket === null && p.name === name);
      if (player) {
        const old = player.socket;
        player.socket = socket;
        old?.terminate();
      }
      else {
        if ([...room.players.values()].some((p) => p.name === name)) return refuse(`Someone called ${name} is already in this game`);
        player = { id: nextPlayerId++, name, country: '', connected: true, socket, at: room.until, loading: false, token: randomBytes(18).toString('base64url') };
        room.players.set(player.id, player);
      }
      if (room.host === 0) room.host = player.id;
      room.emptySince = 0;
      const others = active(room).filter((p) => p.id !== player.id);
      state.player = player;
      state.room = room;
      log(`room ${room.code}: ${name} joined`);
      send(player, { type: 'welcome', you: player.id, room: room.code, token: player.token, locked: room.password !== '' });
      if (room.started && others.length === 0 && Number.isInteger(message.have)) {
        // Nobody at the table has the game but this player, who still holds it: it goes on from theirs, paused.
        player.loading = false;
        player.at = message.have!;
        room.host = player.id;
        room.until = message.have!;
        if (room.speed > 0) room.lastSpeed = room.speed;
        room.speed = 0;
        room.pausedBy = 0;
        room.resumeVotes.clear();
        room.checks.clear();
        room.held = [];
        const waiting = [...room.players.values()].filter((p) => p.socket && p.id !== player.id).map((p) => p.id);
        send(player, { type: 'resume', until: room.until });
        pauseNews(room);
        room.syncing = null;
        if (waiting.length > 0) requestSnapshot(room, waiting);
        else control(room);
      } else if (room.started) {
        player.loading = true;
        player.at = room.until;
        chooseHost(room);
        requestSnapshot(room, [player.id]);
        if (others.length === 0) send(player, { type: 'error', message: 'Waiting for a player who still has the game to come back' });
      } else chooseHost(room);
      lobby(room);
      if (player.loading) send(player, { type: 'lobby', host: room.host, players: [...room.players.values()].map(({ id, name, country, socket }) => ({ id, name, country, connected: socket !== null })), started: true, speed: room.speed });
      return;
    }

    const { player, room } = state;
    if (!player || !room) return;
    switch (message.type) {
      case 'pick': {
        // While someone is being sent the game, choices wait like orders do.
        if (room.syncing) room.held.push({ from: player.id, message });
        else pick(room, player, message.country);
        return;
      }
      case 'start': {
        if (player.id !== room.host || room.started || !Number.isInteger(message.hour)) return;
        room.started = true;
        room.speed = 0;
        room.until = message.hour;
        for (const p of room.players.values()) {
          p.loading = false;
          p.at = message.hour;
        }
        // Every machine begins from the host's game, so they all start identical.
        broadcast(room, { type: 'begin', snapshot: { save: message.save, pending: [], aiCountries: [], aiChanges: [] } });
        control(room);
        broadcast(room, { type: 'go', until: room.until });
        lobby(room);
        return;
      }
      case 'at': {
        if (Number.isInteger(message.hour)) player.at = message.hour;
        return;
      }
      case 'speed': {
        if (!room.started) return;
        const speed = Math.trunc(message.speed);
        if (speed < 0 || speed >= SPEED_HOURS_PER_SECOND.length) return;
        if (speed === 0) {
          if (room.speed === 0) return;
          room.lastSpeed = room.speed;
          room.speed = 0;
          room.pausedBy = player.id;
          room.resumeVotes.clear();
          room.carry = 0;
          broadcast(room, { type: 'speed', speed: 0, by: player.id });
          pauseNews(room);
          return;
        }
        if (room.speed > 0) {
          // Running: only the host picks the speed.
          if (player.id !== room.host) return;
          room.speed = speed;
          room.lastSpeed = speed;
          room.carry = 0;
          broadcast(room, { type: 'speed', speed: room.speed, by: player.id });
          return;
        }
        // Paused: this is a vote to play on. The host's vote also names the speed.
        if (player.id === room.host) room.lastSpeed = speed;
        room.resumeVotes.add(player.id);
        if (!tryResume(room, player.id)) pauseNews(room);
        return;
      }
      case 'command': {
        if (!room.started) return;
        if (room.syncing) room.held.push({ from: player.id, message });
        else stampCommand(room, player, message);
        return;
      }
      case 'check': {
        if (!Number.isInteger(message.hour) || player.loading) return;
        let reports = room.checks.get(message.hour);
        if (!reports) room.checks.set(message.hour, (reports = new Map()));
        reports.set(player.id, message.parts);
        compareChecks(room, message.hour);
        return;
      }
      case 'snapshot': {
        if (player.id !== room.host || !room.syncing) return;
        for (const id of message.to) {
          const target = room.players.get(id);
          room.syncing.delete(id);
          if (!target) continue;
          target.loading = false;
          for (const reports of room.checks.values()) reports.delete(id);
          send(target, { type: 'begin', snapshot: message.snapshot });
          send(target, { type: 'go', until: room.until });
          send(target, { type: 'speed', speed: room.speed, by: room.host });
          if (room.speed === 0) send(target, { type: 'pause', by: room.pausedBy, votes: [...room.resumeVotes].sort((a, b) => a - b), needed: votesNeeded(room) });
        }
        if (room.syncing.size > 0) {
          send(player, { type: 'snapshotWanted', to: [...room.syncing] });
          return;
        }
        finishSync(room);
        return;
      }
      case 'leave': {
        leave(room, player, true);
        state.player = undefined;
        state.room = undefined;
        return;
      }
      case 'chat': {
        const text = String(message.text ?? '').slice(0, 300);
        if (text) broadcast(room, { type: 'chat', from: player.id, text });
        return;
      }
    }
  };

  /** A player goes: for good (their place and country are free again), or because their line dropped (both are kept). */
  const leave = (room: Room, player: Player, forGood: boolean) => {
    player.socket = null;
    player.loading = false;
    if (forGood) room.players.delete(player.id);
    log(`room ${room.code}: ${player.name} ${forGood ? 'left' : 'dropped out'}`);
    if (![...room.players.values()].some((p) => p.socket)) {
      if (!room.started || room.players.size === 0) {
        rooms.delete(room.code);
        return;
      }
      // Everyone dropped at once (the host's network, say): the game waits for them.
      room.emptySince = Date.now();
      room.syncing = null;
      room.held = [];
      return;
    }
    const wasHost = room.host === player.id;
    chooseHost(room);
    // One fewer at the table can settle a vote to play on.
    if (room.started && room.speed === 0 && room.resumeVotes.size > 0 && !tryResume(room, room.host)) pauseNews(room);
    if (room.syncing) {
      room.syncing.delete(player.id);
      // The snapshot they waited for may have been the host's to send: the new host sends it.
      if (room.syncing.size === 0 || wasHost) requestSnapshot(room, []);
    } else {
      // A player who leaves hands their country to the computer until they come back.
      // During a snapshot this waits until the snapshot is delivered, so nobody misses it.
      control(room);
    }
    lobby(room);
  };

  wss.on('connection', (socket) => {
    const state: { player?: Player; room?: Room } = {};
    socket.on('message', (data) => {
      let message: ClientMessage;
      try {
        message = JSON.parse(String(data)) as ClientMessage;
      } catch {
        return;
      }
      if (!message || typeof message !== 'object') return;
      // One player's bad message must not end everyone's game.
      try {
        handle(socket, state, message);
      } catch (error) {
        log(`a message was dropped: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    // Without a listener a broken frame or an oversized message would bring the whole server down.
    socket.on('error', (error) => {
      log(`a connection failed: ${error.message}`);
      socket.terminate();
    });
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    socket.on('close', () => {
      const { player, room } = state;
      // A player who came back on a new line has already given this one up.
      if (player && room && player.socket === socket) leave(room, player, false);
    });
  });

  /** Lines heard from since the last heartbeat. */
  const alive = new Set<WebSocket>();
  const heart = setInterval(() => {
    for (const socket of wss.clients) {
      if (alive.delete(socket)) socket.ping();
      else socket.terminate();
    }
    for (const room of rooms.values()) if (room.emptySince > 0 && Date.now() - room.emptySince > EMPTY_ROOM_MS) rooms.delete(room.code);
  }, options.heartbeatMs ?? HEARTBEAT_MS);

  return new Promise((resolve, reject) => {
    http.once('error', reject);
    // The web socket server hears the same error; it is reported once, above.
    wss.on('error', () => {});
    http.listen(options.port, () => {
      const address = http.address();
      const port = typeof address === 'object' && address ? address.port : options.port;
      log(`FrontWar relay listening on port ${port}`);
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(timer);
            clearInterval(heart);
            for (const client of wss.clients) client.terminate();
            wss.close();
            http.close(() => done());
          }),
      });
    });
  });
}

// Started directly (`node server/relay.ts`): listen and serve the built game from dist/.
if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const port = Number(process.env.PORT ?? 8080);
  startRelay({ port, staticDir: fileURLToPath(new URL('../dist/', import.meta.url)), log: (line) => console.log(line) }).then((relay) => {
    const near = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => `http://${a!.address}:${relay.port}`);
    console.log(`Open http://localhost:${relay.port} on this computer to play. Leave this window open while you play.`);
    if (near.length > 0) console.log(`Friends on the same network open: ${near.join('  or  ')}`);
    console.log('Friends elsewhere need a tunnel to this computer: see "Playing with friends" in README.md.');
  }, (error: NodeJS.ErrnoException) => {
    console.error(error.code === 'EADDRINUSE'
      ? `Something on this computer already uses port ${port}: most likely FrontWar is already running in another window. Close it, or choose another port, for example PORT=8090 npm run host.`
      : `The server could not start: ${error.message}`);
    process.exit(1);
  });
}

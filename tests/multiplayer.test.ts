import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startRelay, type Relay } from '../server/relay';
import { NetClient, type NetDoor } from '../src/net/client';
import { GameSession, buildLandData, createInitialState, loadGame, type EconomyRules, type LandRules, type TerrainRules, type WorldMap } from '../src/sim';

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const start = () => createInitialState({ seed: 1936, countries: scenario.countries, states: scenario.states, units: scenario.units });

let relay: Relay;
const clients: NetClient[] = [];

beforeAll(async () => {
  // A fast clock for the test only; the real speeds would make it wait minutes.
  relay = await startRelay({ port: 0, hoursPerSecond: [0, 2, 8, 24, 96, 480] });
});
afterAll(async () => {
  for (const c of clients) c.close();
  await relay.close();
});

function join(name: string, room?: string, door: NetDoor = {}): NetClient {
  const client = new NetClient(`ws://localhost:${relay.port}/net`, name, room, {
    makeSession: (snapshot) => GameSession.fromSnapshot(snapshot, rules, land),
    onChange: () => {},
  }, WebSocket as never, door);
  clients.push(client);
  return client;
}

/** The same on a server of the test's own. */
function join2(own: Relay, name: string): NetClient {
  const client = new NetClient(`ws://localhost:${own.port}/net`, name, undefined, { makeSession: (snapshot) => GameSession.fromSnapshot(snapshot, rules, land), onChange: () => {} }, WebSocket as never);
  clients.push(client);
  return client;
}

async function waitFor(what: string, condition: () => boolean, ms = 20000): Promise<void> {
  const until = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > until) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** Pauses and waits until every player has stopped at the same hour. */
async function settle(host: NetClient, players: NetClient[]): Promise<number> {
  host.setSpeed(0);
  await waitFor('pause', () => players.every((p) => p.speed === 0));
  await waitFor('everyone at the same hour', () => players.every((p) => p.session !== null && p.session.state.hour === host.until && p.until === host.until));
  return host.until;
}

describe('multiplayer with friends', () => {
  let host: NetClient;
  let friend: NetClient;

  it('opens a room, lets a friend join with the code, and lets each pick a country', async () => {
    host = join('Eric');
    await waitFor('room code', () => host.room !== '');
    expect(host.room).toMatch(/^[A-Z]{4}$/);
    friend = join('Sam', host.room);
    await waitFor('both in the lobby', () => host.players.length === 2 && friend.players.length === 2);
    expect(host.isHost).toBe(true);
    expect(friend.isHost).toBe(false);
    host.pick('DEU');
    await waitFor('host picked', () => friend.players.some((p) => p.name === 'Eric' && p.country === 'DEU'));
    friend.pick('DEU');
    await waitFor('refused', () => friend.error !== '');
    expect(friend.error).toMatch(/already has that country/);
    friend.pick('POL');
    await waitFor('friend picked', () => host.players.some((p) => p.name === 'Sam' && p.country === 'POL'));
  });

  it('runs one game on both machines in step, with orders from both players', async () => {
    host.start(new GameSession(start(), rules, land));
    await waitFor('game begins', () => host.session !== null && friend.session !== null && friend.session.aiCountries.length > 0 && host.until === friend.until);
    // The computer plays every country except the two people's.
    expect(friend.session!.aiCountries).not.toContain('POL');
    expect(friend.session!.aiCountries).not.toContain('DEU');
    expect(friend.session!.aiCountries).toContain('FRA');

    // Orders given while paused take effect at once on both machines.
    expect(host.submit({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' }).ok).toBe(true);
    await waitFor('war on both machines', () => host.session!.state.wars.length === 1 && friend.session!.state.wars.length === 1);
    // Nobody can give orders for another country.
    expect(friend.submit({ type: 'country.rename', country: 'DEU', name: 'Nope' }).ok).toBe(false);

    friend.setSpeed(5); // a non-host resumes at the host's last speed
    host.setSpeed(5);
    await waitFor('ten days pass', () => (friend.session?.state.hour ?? 0) >= 24 * 10);
    expect(friend.submit({ type: 'country.rename', country: 'POL', name: 'Second Polish Republic' }).ok).toBe(true);
    await waitFor('twenty days pass', () => (host.session?.state.hour ?? 0) >= 24 * 20);
    const hour = await settle(host, [host, friend]);
    expect(hour).toBeGreaterThanOrEqual(24 * 20);
    expect(host.session!.state.countries.POL!.name).toBe('Second Polish Republic');
    expect(friend.session!.fingerprint()).toBe(host.session!.fingerprint());
    expect(host.lastDesync).toBeNull();
  }, 60000);

  it('spots a machine that falls out of sync, says what differs, and repairs it from the host', async () => {
    // Simulate a bug on the friend's machine only.
    friend.session!.state.countries.FRA!.mandateMilli += 1;
    host.setSpeed(4);
    await waitFor('out-of-sync report', () => host.lastDesync !== null && friend.lastDesync !== null);
    expect(host.lastDesync!.parts).toEqual(['countries']);
    expect(host.lastDesync!.players).toEqual([friend.you]);
    // The machine that fell out of step keeps a report of its own game for a bug report; the host has nothing to report.
    expect(JSON.parse(friend.desyncBundle!).partsThatDiffer).toEqual(['countries']);
    expect(host.desyncBundle).toBeNull();
    await settle(host, [host, friend]);
    expect(friend.session!.fingerprint()).toBe(host.session!.fingerprint());
  }, 60000);

  it('lets a friend join a game already running and catch up', async () => {
    const late = join('Alex', host.room);
    await waitFor('late player has the game', () => late.session !== null);
    late.pick('FRA');
    await waitFor('France is a person now', () => host.players.some((p) => p.name === 'Alex' && p.country === 'FRA'));
    host.setSpeed(5);
    const from = host.session!.state.hour;
    await waitFor('five more days', () => (late.session?.state.hour ?? 0) >= from + 24 * 5);
    await settle(host, [host, friend, late]);
    expect(late.session!.fingerprint()).toBe(host.session!.fingerprint());
    expect(friend.session!.fingerprint()).toBe(host.session!.fingerprint());
    expect(host.session!.aiCountries).not.toContain('FRA');

    // When a player leaves, the computer takes their country over.
    late.close();
    await waitFor('France back to the computer', () => host.session!.aiCountries.includes('FRA'));
  }, 60000);

  it('hands the host role on when the host leaves, and the game goes on', async () => {
    host.close();
    await waitFor('friend is host', () => friend.isHost);
    friend.setSpeed(5);
    const from = friend.session!.state.hour;
    await waitFor('the game goes on', () => friend.session!.state.hour >= from + 24);
  }, 30000);
});

describe('the door of a room', () => {
  it('asks for the password, turns away another version, and takes a dropped player back', async () => {
    const door = { game: '1.0.0', rules: 'abc', password: 'tea' };
    const host = join('Ada', undefined, door);
    await waitFor('room', () => host.room !== '');
    expect(host.locked).toBe(true);

    const noPassword = join('Bo', host.room, { game: '1.0.0', rules: 'abc' });
    await waitFor('refused', () => noPassword.status === 'closed');
    expect(noPassword.error).toMatch(/password/);

    const otherVersion = join('Cy', host.room, { ...door, game: '0.9.0' });
    await waitFor('refused', () => otherVersion.status === 'closed');
    expect(otherVersion.error).toMatch(/version/);

    const otherRules = join('Di', host.room, { ...door, rules: 'xyz' });
    await waitFor('refused', () => otherRules.status === 'closed');
    expect(otherRules.error).toMatch(/rules/);

    const friend = join('Ed', host.room, door);
    await waitFor('friend in', () => friend.you > 0 && host.players.length === 2);
    friend.pick('POL');
    host.pick('DEU');
    await waitFor('picked', () => host.players.every((p) => p.country !== ''));
    const session = new GameSession(start(), rules, land);
    host.start(session);
    await waitFor('started', () => friend.session !== null && host.session !== null);

    // The line drops: the friend comes back by themselves, to the same place and country.
    const me = friend.you;
    friend.dropConnection();
    await waitFor('back in', () => friend.status === 'playing' && host.players.find((p) => p.id === me)?.connected === true, 30000);
    expect(friend.you).toBe(me);
    expect(friend.country).toBe('POL');
    host.setSpeed(5);
    await waitFor('runs on', () => friend.session!.state.hour >= 48);
    const hour = await settle(host, [host, friend]);
    expect(hour).toBeGreaterThan(0);
    expect(friend.session!.fingerprint()).toBe(host.session!.fingerprint());
  }, 60000);
});

describe('a server on a real network', () => {
  it('shrugs off broken addresses and messages, and lets the browser keep files', async () => {
    const dir = mkdtempSync(path(tmpdir(), 'frontwar-'));
    writeFileSync(path(dir, 'index.html'), '<p>game</p>');
    const own = await startRelay({ port: 0, staticDir: `${dir}/` });
    try {
      const at = `http://localhost:${own.port}`;
      expect((await fetch(`${at}/%zz`)).status).toBe(400);
      expect((await fetch(`${at}/missing.json`)).status).toBe(404);
      const page = await fetch(at);
      expect(page.status).toBe(200);
      expect(await page.text()).toBe('<p>game</p>');
      expect((await fetch(at, { headers: { 'if-none-match': page.headers.get('etag')! } })).status).toBe(304);

      const host = join2(own, 'Ada');
      await waitFor('room', () => host.room !== '');
      const rough = new WebSocket(`ws://localhost:${own.port}/net`);
      await new Promise((r) => rough.on('open', r));
      rough.on('error', () => {});
      rough.send('not json');
      rough.send(JSON.stringify({ type: 'hello', version: 4, name: 'Bo', room: host.room }));
      rough.send(JSON.stringify({ type: 'start', save: 5, hour: 0 }));
      rough.send(JSON.stringify({ type: 'command' }));
      rough.send(JSON.stringify({ type: 'snapshot' }));
      await waitFor('in', () => host.players.length === 2);
      // A frame no browser would send: the line is cut, the server lives.
      (rough as unknown as { _socket: { write(b: Buffer): void } })._socket.write(Buffer.from([0xff, 0xff, 0xff, 0xff]));
      await waitFor('the rough one cut off', () => host.players.some((p) => p.name === 'Bo' && !p.connected));
      host.pick('DEU');
      await waitFor('still served', () => host.country === 'DEU');
    } finally {
      await own.close();
      rmSync(dir, { recursive: true });
    }
  }, 30000);

  it('cuts off a line that has gone silent', async () => {
    const own = await startRelay({ port: 0, heartbeatMs: 50 });
    try {
      const host = join2(own, 'Ada');
      await waitFor('room', () => host.room !== '');
      const mute = new WebSocket(`ws://localhost:${own.port}/net`, { autoPong: false });
      mute.on('error', () => {});
      await new Promise((r) => mute.on('open', r));
      mute.send(JSON.stringify({ type: 'hello', version: 4, name: 'Bo', room: host.room }));
      await waitFor('in', () => host.players.length === 2);
      await waitFor('noticed', () => host.players.some((p) => p.name === 'Bo' && !p.connected));
      expect(host.status).toBe('lobby');
    } finally {
      await own.close();
    }
  }, 30000);

  it('keeps the game when everyone drops out at once, and frees the country of whoever leaves', async () => {
    const host = join('Uma');
    await waitFor('room', () => host.room !== '');
    const friend = join('Vic', host.room);
    await waitFor('in', () => friend.you > 0 && host.players.length === 2);
    host.pick('DEU');
    friend.pick('POL');
    await waitFor('picked', () => host.players.every((p) => p.country !== ''));
    host.start(new GameSession(start(), rules, land));
    await waitFor('started', () => host.session !== null && friend.session !== null);
    host.setSpeed(4);
    await waitFor('two days', () => friend.session!.state.hour >= 48);
    host.dropConnection();
    friend.dropConnection();
    await waitFor('both out', () => [host, friend].every((p) => p.status === 'reconnecting'));
    await waitFor('both back', () => [host, friend].every((p) => p.status === 'playing' && p.players.every((q) => q.connected)) && host.players.length === 2);
    const who = [host, friend].find((p) => p.isHost)!;
    expect(who.speed).toBe(0);
    who.setSpeed(4);
    const from = who.session!.state.hour;
    expect(from).toBeGreaterThanOrEqual(48);
    await waitFor('it goes on', () => [host, friend].every((p) => p.session!.state.hour >= from + 24));
    await settle(who, [host, friend]);
    expect(friend.session!.fingerprint()).toBe(host.session!.fingerprint());
    expect(host.session!.aiCountries).not.toContain('POL');

    friend.close();
    await waitFor('gone', () => host.players.length === 1);
    expect(host.session!.aiCountries).toContain('POL');
    const third = join('Wes', host.room);
    await waitFor('third has the game', () => third.session !== null);
    third.pick('POL');
    await waitFor('takes Poland', () => third.country === 'POL');
  }, 60000);

  it('gives a place back to its owner while the old line still looks alive', async () => {
    const host = join('Xan');
    await waitFor('room', () => host.room !== '');
    let token = '';
    const first = join('Yao', host.room, { onToken: (_, t) => { token = t; } });
    await waitFor('in', () => first.you > 0 && token !== '');
    first.pick('POL');
    await waitFor('picked', () => first.country === 'POL');
    const again = join('Yao', host.room, { token });
    await waitFor('same place', () => again.you === first.you && again.country === 'POL');
    expect(host.players.filter((p) => p.name === 'Yao')).toHaveLength(1);
    expect(host.players.every((p) => p.connected)).toBe(true);
    first.close();
  }, 30000);
});

describe('the session record for long games', () => {
  it('keeps only the commands since the last checkpoint, and still replays exactly', () => {
    const session = new GameSession(start(), rules, land);
    session.checkpointEveryDays = 10;
    session.issue({ type: 'country.rename', country: 'POL', name: 'A' });
    session.advance(24 * 15);
    session.issue({ type: 'country.rename', country: 'POL', name: 'B' });
    session.advance(24 * 3);
    expect(session.checkpoint.hour).toBe(24 * 10);
    expect(session.commandHistory().map((c) => c.hour)).toEqual([24 * 15]);
    const replay = new GameSession(loadGame(session.checkpoint.save), rules, land);
    for (const c of session.commandHistory()) replay.schedule(c);
    replay.advance(session.state.hour - replay.state.hour);
    expect(replay.fingerprint()).toBe(session.fingerprint());
  });

  it('carries a game to another machine with commands still waiting', () => {
    const a = new GameSession(start(), rules, land);
    a.aiCountries = ['FRA'];
    a.advance(5);
    a.schedule({ hour: 9, seq: 0, command: { type: 'country.rename', country: 'POL', name: 'Later' } });
    a.scheduleAiChange({ hour: 7, humans: ['FRA'] });
    const b = GameSession.fromSnapshot(a.snapshot(), rules, land);
    a.advance(20);
    b.advance(20);
    expect(b.state.countries.POL!.name).toBe('Later');
    expect(b.aiCountries).not.toContain('FRA');
    expect(b.fingerprint()).toBe(a.fingerprint());
  });
});

describe('a machine that reaches a pause late', () => {
  it('holds the same game as one that was already there when the news came', () => {
    /** A client whose server says only what the test says. */
    const machine = () => {
      const client = new NetClient('ws://nowhere', 'Ada', undefined, { makeSession: (snapshot) => GameSession.fromSnapshot(snapshot, rules, land), onChange: () => {} },
        class { readyState = 0; onopen = null; onmessage = null; onclose = null; onerror = null; send() {} close() {} } as never);
      clients.push(client);
      const hear = (message: unknown) => (client as unknown as { receive: (m: unknown) => void }).receive(message);
      const game = new GameSession(start(), rules, land);
      game.aiCountries = ['DEU', 'FRA', 'POL'];
      hear({ type: 'begin', snapshot: game.snapshot() });
      return { client, hear };
    };
    const news = [{ type: 'control', hour: 3, humans: ['DEU', 'POL'] }, { type: 'command', hour: 3, seq: 0, command: { type: 'country.rename', country: 'POL', name: 'Renamed' } }];
    const early = machine(), late = machine();
    early.hear({ type: 'go', until: 3 });
    early.client.pump();
    for (const m of news) early.hear(m);
    for (const m of news) late.hear(m);
    late.hear({ type: 'go', until: 3 });
    late.client.pump();
    expect(late.client.session!.state.countries.POL!.name).toBe('Renamed');
    expect(late.client.session!.aiCountries).toEqual(early.client.session!.aiCountries);
    expect(late.client.session!.fingerprint()).toBe(early.client.session!.fingerprint());
  });
});

describe('the pause vote', () => {
  it('keeps a pause until whoever called it, or most of the table, plays on', async () => {
    const host = join('Ann');
    await waitFor('room', () => host.room !== '');
    const ben = join('Ben', host.room);
    const cat = join('Cat', host.room);
    await waitFor('all in', () => host.players.length === 3 && ben.you > 0 && cat.you > 0);
    host.pick('DEU');
    ben.pick('POL');
    cat.pick('FRA');
    await waitFor('picked', () => host.players.every((p) => p.country !== ''));
    host.start(new GameSession(start(), rules, land));
    await waitFor('started', () => [host, ben, cat].every((p) => p.session !== null));

    // The pause at the start is nobody's: a guest's vote alone does not lift it, the host's does.
    ben.setSpeed(3);
    await waitFor('one vote counted', () => host.pause?.votes.length === 1);
    expect(host.speed).toBe(0);
    expect(host.pause).toMatchObject({ by: 0, needed: 2 });
    host.setSpeed(4);
    await waitFor('running', () => [host, ben, cat].every((p) => p.speed === 4));
    expect(host.pause).toBe(null);

    // Ben calls a pause. The host alone cannot lift it; a second vote makes a majority of three.
    ben.setSpeed(0);
    await waitFor('paused by Ben', () => [host, ben, cat].every((p) => p.speed === 0 && p.pause?.by === ben.you));
    host.setSpeed(5);
    await waitFor('host voted', () => cat.pause?.votes.includes(host.you) === true);
    expect(cat.speed).toBe(0);
    cat.setSpeed(1);
    await waitFor('majority plays on at the speed the host named', () => [host, ben, cat].every((p) => p.speed === 5));

    // Whoever called a pause lifts it alone.
    cat.setSpeed(0);
    await waitFor('paused by Cat', () => host.pause?.by === cat.you);
    cat.setSpeed(2);
    await waitFor('Cat plays on', () => [host, ben, cat].every((p) => p.speed === 5));

    // A guest cannot change the speed of a running game.
    ben.setSpeed(1);
    await new Promise((r) => setTimeout(r, 100));
    expect(host.speed).toBe(5);
    host.setSpeed(0);
    await waitFor('stopped', () => [host, ben, cat].every((p) => p.speed === 0));
  }, 30000);
});

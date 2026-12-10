import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startRelay, type Relay } from '../server/relay';
import { NetClient } from '../src/net/client';
import { GameSession, buildLandData, createInitialState, loadGame, type EconomyRules, type LandRules, type TerrainRules, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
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

function join(name: string, room?: string): NetClient {
  const client = new NetClient(`ws://localhost:${relay.port}/net`, name, room, {
    makeSession: (snapshot) => GameSession.fromSnapshot(snapshot, rules, land),
    onChange: () => {},
  }, WebSocket as never);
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

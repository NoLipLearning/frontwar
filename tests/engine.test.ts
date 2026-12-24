import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startRelay } from '../server/relay';
import { EngineClient, onPage, treeFor, type ClientHooks, type Opener } from '../src/engine/client';
import { EngineHost, renamed } from '../src/engine/host';
import { applyPatch, clonePlain, diff } from '../src/engine/patch';
import type { FromHost, ToHost } from '../src/engine/protocol';
import { RULES, buildLand, newGameState } from '../src/game/setup';
import { GameSession, fingerprint, loadGame, saveGame, startingOrders, type Command, type GameState } from '../src/sim';

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const scenario = read('public/scenario/1936.json');
const land = buildLand(read('public/map/world.json'), scenario);
const war = read('public/scenario/1939.json').save as string;

const hooks = (more: Partial<ClientHooks> = {}): ClientHooks => ({ onState() {}, onNet() {}, onBegin() {}, onRefused() {}, onArmyRenamed() {}, onToken() {}, onBroken(e) { throw e; }, ...more });

/** A host whose messages wait until the test passes them on, so orders and patches can cross on the way. */
function rig(state: GameState, human = 'DEU', more: Partial<ClientHooks> = {}) {
  const up: ToHost[] = [], down: FromHost[] = [];
  let receive: (m: FromHost) => void = () => {};
  const host = new EngineHost((m) => down.push(structuredClone(m)));
  const opener: Opener = (r) => { receive = r; return { post: (m) => { up.push(structuredClone(m)); }, close: () => host.close() }; };
  const client = new EngineClient(state, RULES, [opener], hooks(more));
  const toHost = () => { while (up.length) host.receive(up.shift()!); };
  const toClient = () => { while (down.length) { const m = down.shift()!; receive(m); if (m.type === 'state') client.seen(); } };
  const settle = () => { while (up.length || down.length) { toHost(); toClient(); } };
  client.setLand(land);
  client.openGame(state);
  client.setHuman(human);
  settle();
  /** The game itself, which only the host has. */
  const real = () => (host as unknown as { solo: GameSession }).solo;
  return { host, client, toHost, toClient, settle, real, up, down };
}

afterEach(() => { vi.useRealTimers(); });

describe('patches between two copies of a game', () => {
  const cases: [unknown, unknown][] = [
    [{ a: 1, b: { c: [1, 2, 3] } }, { a: 1, b: { c: [1, 2, 3, 4] } }],
    [{ a: [1, 2, 3] }, { a: [3] }],
    [{ a: [{ x: 1 }, { x: 2 }] }, { a: [{ x: 2 }] }],
    [{ a: { x: 1 } }, { a: [1] }],
    [{ a: null, b: {} }, { a: {}, b: null }],
    [{ a: 1, b: 2 }, { b: 2, c: undefined }],
    [{ templates: { t: { n: 1, parts: [1] } } }, { templates: { t: { n: 1, parts: [2] } } }],
    [{ a: [[1], [2, 3]] }, { a: [[1], [2, 4], []] }],
  ];
  it('turns the one into the other and shares nothing with it', () => {
    for (const [a, b] of cases) {
      const from = clonePlain(a) as object, patch = structuredClone(diff(from, b as object)!);
      expect(from).toStrictEqual(a);
      const got = applyPatch(from, patch);
      expect(got).toStrictEqual(b);
      expect(diff(got, b as object)).toBeUndefined();
    }
  });

  it('gives a changed list and a changed formation design a new identity, and keeps every other object', () => {
    const now = { wars: ['A|B'], templates: { t: { n: 1 } }, units: { u: { hp: 5 } } };
    const { wars, templates: { t }, units: { u } } = now;
    applyPatch(now, diff(now, { wars: ['A|C'], templates: { t: { n: 2 } }, units: { u: { hp: 4 } } })!);
    expect(now.wars).not.toBe(wars);
    expect(now.templates.t).not.toBe(t);
    expect(now.units.u).toBe(u);
  });
});

describe('the game in the background', () => {
  it('is the same game as one played on the page, orders included, and the copy on screen equals it', () => {
    const r = rig(loadGame(war));
    const alone = new GameSession(loadGame(war), RULES, land);
    const others = () => Object.keys(alone.state.countries).filter((id) => id !== 'DEU');
    alone.aiCountries = others();
    const home = Object.values(alone.state.states).filter((s) => s.owner === 'DEU').map((s) => s.id).sort();
    const army = Object.values(alone.state.armies).find((a) => a.owner === 'DEU')!.id;
    const orders: Command[] = [
      { type: 'country.spendMandate', country: 'DEU', amountMilli: 1000, reason: 'test' },
      ...home.slice(0, 5).map((state): Command => ({ type: 'construction.add', country: 'DEU', state, building: 'infrastructure' })),
      { type: 'army.aggression', country: 'DEU', army, aggression: 'bold' },
      ...startingOrders(alone.state, RULES, land, 'DEU'),
    ];
    let taken = 0;
    for (const o of orders) {
      const said = alone.issue(o);
      if (said.ok) taken++;
      expect(r.client.issue(o)).toEqual(said);
    }
    expect(taken).toBeGreaterThan(1);
    // Shown at once, before the game has even heard of them.
    expect(fingerprint(r.client.view.state)).toBe(alone.fingerprint());
    let done = false;
    r.client.runFor(24 * 4, () => { done = true; });
    r.toHost();
    const turn = () => (r.host as unknown as { turn(): void }).turn();
    while (!done) { turn(); r.settle(); }
    for (let h = 0; h < 24 * 4; h++) { alone.aiCountries = others(); alone.advance(1); }
    r.host.close();
    expect(r.real().fingerprint()).toBe(alone.fingerprint());
    expect(fingerprint(r.client.view.state)).toBe(alone.fingerprint());
    expect(r.client.view.replay).toStrictEqual(r.real().replay);
    expect(r.client.view.stats).toStrictEqual(r.real().stats);
    expect(r.client.view.battles).toStrictEqual(r.real().battles);
  }, 60_000);

  it('keeps an order on screen while older pictures arrive, and ends on the true game', () => {
    const r = rig(loadGame(war));
    const { state } = r.client.view;
    const before = state.countries.DEU!.mandateMilli;
    const spend: Command = { type: 'country.spendMandate', country: 'DEU', amountMilli: 1000, reason: 'test' };
    // The game moves on an hour and sends a picture; the order is given before that picture arrives.
    r.real().advance(1);
    (r.host as unknown as { flush(now: boolean): void }).flush(true);
    expect(r.client.issue(spend).ok).toBe(true);
    r.toClient();
    expect(r.client.view.state).toBe(state);
    expect(state.hour).toBe(r.real().state.hour);
    expect(state.countries.DEU!.mandateMilli).toBe(before - 1000);
    r.settle();
    expect(state.countries.DEU!.mandateMilli).toBe(before - 1000);
    expect(fingerprint(state)).toBe(r.real().fingerprint());
    r.host.close();
  });

  it('takes back and tells of an order the game refuses after all', () => {
    const refused: string[] = [];
    const r = rig(loadGame(war), 'DEU', { onRefused: (_, reason) => refused.push(reason) });
    const all = r.client.view.state.countries.DEU!.mandateMilli;
    const spend = (amountMilli: number): Command => ({ type: 'country.spendMandate', country: 'DEU', amountMilli, reason: 'test' });
    // The game has spent it already; the copy does not know yet.
    expect(r.real().issue(spend(all)).ok).toBe(true);
    expect(r.client.issue(spend(all)).ok).toBe(true);
    r.settle();
    expect(refused.length).toBe(1);
    expect(fingerprint(r.client.view.state)).toBe(r.real().fingerprint());
    // An order the copy refuses is never sent.
    expect(r.client.issue(spend(10 ** 9)).ok).toBe(false);
    expect(r.up.length).toBe(0);
    r.host.close();
  });

  it('finds the army the player raised when another country raised one at the same moment', () => {
    const names: string[][] = [];
    const r = rig(newGameState(scenario), 'DEU', { onArmyRenamed: (from, to) => names.push([from, to]) });
    const units = (who: string) => Object.values(r.real().state.units).filter((u) => u.owner === who).map((u) => u.id).slice(0, 4);
    const inArmy = (s: GameState) => new Set(Object.values(s.armies).flatMap((a) => a.units));
    const free = units('DEU').filter((u) => !inArmy(r.real().state).has(u));
    const theirs = units('FRA');
    expect(r.real().issue({ type: 'army.create', country: 'FRA', units: theirs }).ok).toBe(true);
    expect(r.client.issue({ type: 'army.create', country: 'DEU', units: free.slice(0, 2) }).ok).toBe(true);
    const shown = Object.values(r.client.view.state.armies).find((a) => a.units.includes(free[0]!))!.id;
    expect(r.client.issue({ type: 'army.assign', country: 'DEU', army: shown, units: free.slice(2, 4) }).ok).toBe(true);
    r.settle();
    const real = Object.values(r.real().state.armies).find((a) => a.units.includes(free[0]!))!;
    expect(names).toEqual([[shown, real.id]]);
    expect(real.owner).toBe('DEU');
    expect(real.units).toEqual(expect.arrayContaining(free));
    expect(fingerprint(r.client.view.state)).toBe(r.real().fingerprint());
    expect(renamed({ type: 'army.pincer', country: 'DEU', armies: [shown, 'A9'], target: 1 }, new Map([[shown, 'A7']]), () => false)).toMatchObject({ armies: ['A7', 'A9'] });
    r.host.close();
  });

  it('writes a save of the very moment on screen', async () => {
    const r = rig(newGameState(scenario));
    r.real().advance(30);
    const saving = r.client.save({ game: 't', rules: 't' });
    r.settle();
    const text = await saving;
    expect(text).toBe(saveGame(r.client.view.state, { game: 't', rules: 't' }));
    expect(loadGame(text).hour).toBe(30);
    r.host.close();
  });

  it('stops on an error in the simulation, and the game can still be saved', async () => {
    const errors: string[] = [];
    const r = rig(newGameState(scenario), 'DEU', { onBroken: (e) => errors.push(e.message) });
    r.real().stepPart = () => { throw new Error('a bad day'); };
    r.client.setSpeed(5);
    r.toHost();
    await vi.waitFor(() => { r.toClient(); expect(errors).toEqual(['a bad day']); });
    expect(loadGame(await r.client.save({ game: 't', rules: 't' })).hour).toBe(0);
  });

  it('waits when the screens stop taking pictures, and forgets pictures of a game that was left', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    const r = rig(newGameState(null));
    r.client.setSpeed(5);
    r.toHost();
    vi.advanceTimersByTime(20_000);
    // Nothing was taken: about a second and no more was played.
    expect(r.real().state.hour).toBeGreaterThan(10);
    expect(r.real().state.hour).toBeLessThan(40);
    const other = newGameState(null, 7);
    r.client.openGame(other);
    r.toClient();
    expect(r.client.view.state.hour).toBe(0);
    r.settle();
    expect(fingerprint(r.client.view.state)).toBe(r.real().fingerprint());
    r.host.close();
  });

  it('goes on with the page itself when the thread cannot start', async () => {
    let lost = () => {};
    const dead: Opener = (_, l) => { lost = l; return { post() {}, close() {} }; };
    let states = 0;
    const client = new EngineClient(newGameState(scenario), RULES, [dead, onPage], hooks({ onState: () => { states++; client.seen(); } }));
    client.setLand(land);
    client.setHuman('DEU');
    client.setSpeed(5);
    lost();
    await vi.waitFor(() => expect(client.view.state.hour).toBeGreaterThan(5), 10_000);
    expect(states).toBeGreaterThan(1);
    client.close();
  });

  it('plays multiplayer: two players on their own hosts stay in the same game', async () => {
    const relay = await startRelay({ port: 0, hoursPerSecond: [0, 2, 8, 24, 96, 480] });
    vi.stubGlobal('WebSocket', WebSocket);
    const make = () => {
      const c: EngineClient = new EngineClient(loadGame(war), RULES, [onPage], hooks({ onState: () => { setTimeout(() => c.seen(), 5); } }));
      c.setLand(land);
      return c;
    };
    const [ada, bob] = [make(), make()];
    const door = { url: `ws://localhost:${relay.port}/net`, game: 'g', rules: 'r' };
    const until = (what: () => boolean) => vi.waitFor(() => expect(what()).toBe(true), { timeout: 30_000, interval: 20 });
    try {
      ada.connect({ ...door, name: 'Ada' });
      await until(() => ada.net!.status === 'lobby');
      bob.connect({ ...door, name: 'Bob', room: ada.net!.room });
      await until(() => bob.net!.status === 'lobby');
      ada.net!.pick('DEU');
      bob.net!.pick('FRA');
      await until(() => ada.net!.players.filter((p) => p.country !== '').length === 2);
      ada.startNet();
      await until(() => ada.net!.inGame && bob.net!.inGame);
      expect(ada.issue({ type: 'country.spendMandate', country: 'FRA', amountMilli: 1000, reason: 'x' }).ok).toBe(false);
      const had = bob.view.state.countries.DEU!.mandateMilli;
      expect(ada.issue({ type: 'country.spendMandate', country: 'DEU', amountMilli: 1000, reason: 'x' }).ok).toBe(true);
      await until(() => ada.view.state.countries.DEU!.mandateMilli === had - 1000 && bob.view.state.countries.DEU!.mandateMilli === had - 1000);
      ada.net!.setSpeed(4);
      await until(() => ada.view.state.hour >= loadGame(war).hour + 30);
      ada.net!.setSpeed(0);
      await until(() => ada.net!.speed === 0 && bob.net!.speed === 0 && ada.view.state.hour === bob.view.state.hour);
      await new Promise((r) => setTimeout(r, 1000));
      expect(fingerprint(ada.view.state)).toBe(fingerprint(bob.view.state));
      expect(ada.net!.lastDesync).toBeNull();
      // Leaving keeps the game on this screen, to be played on alone.
      const hour = ada.view.state.hour;
      ada.disconnect();
      ada.setHuman('DEU');
      ada.setSpeed(5);
      await until(() => ada.view.state.hour > hour);
    } finally {
      ada.close();
      bob.close();
      await relay.close();
      vi.unstubAllGlobals();
    }
  }, 90_000);
});

it('a tree has records of its own', () => {
  expect(treeFor(newGameState(null)).stats.hours).toEqual([]);
});

// Plays a multiplayer game for real: the relay, and several players each in a process of their own, all
// giving orders over the network while lines drop, players leave, come back and join late. It proves that
// every machine holds the same game. Usage: npm run net-soak -- --start 1939 --days 120 --players 3 --seed 1
import { spawn, type ChildProcess } from 'node:child_process';
import WebSocket from 'ws';
import { startRelay } from '../server/relay';
import { NetClient } from '../src/net/client';
import { RULES } from '../src/game/setup';
import { GameSession, checkInvariants, loadGame, saveGame, type Command } from '../src/sim';
import { Args, computerGame, loadWorld, type StartName } from './lib/world';

const COUNTRIES = ['DEU', 'GBR', 'FRA', 'SUN', 'USA', 'ITA', 'JPN', 'POL'];

/** The orders the computer would give for one country today: a stand-in for a busy person. Worked out on a copy of the game. */
function ordersFor(session: GameSession, country: string): Command[] {
  const copy = new GameSession(loadGame(saveGame(session.state)), session.rules, session.land);
  const orders: Command[] = [];
  copy.onCommand = (command, ok) => { if (ok && command.country === country && command.type !== 'game.players') orders.push(command); };
  copy.aiCountries = [country];
  do copy.advance(1); while (copy.state.hour % 24 !== 1);
  return orders;
}

/** One player: joins, picks a country, plays it, and tells the parent (as lines of JSON) what it sees. */
async function player(args: Args): Promise<number> {
  const world = loadWorld();
  const name = args.text('name', 'Player'), country = args.text('country', ''), room = args.text('room', '');
  const days = args.whole('days', 60);
  const tell = (what: object) => { if (process.connected) process.send!({ name, ...what }); else process.exit(0); };
  let planned = -1, sent = 0, refused = 0, late = 0, begun = 0, goal = Infinity, done = false;
  const act = () => {
    const s = client.session;
    if (!s || done) return;
    const day = Math.floor(s.state.hour / 24);
    if (client.isHost && goal === Infinity) goal = day + days;
    // Everyone stops at the same hour once the host calls the end with a pause.
    if (client.isHost && day >= goal && client.speed > 0) client.setSpeed(0);
    if (day >= planned + 3 && client.country === country && client.status === 'playing') {
      planned = day;
      for (const order of ordersFor(s, country)) { if (client.submit(order).ok) sent++; else refused++; }
    }
  };
  const client = new NetClient(args.text('url', ''), name, room || undefined, {
    makeSession: (snapshot) => {
      begun++;
      const s = GameSession.fromSnapshot(snapshot, RULES, world.land);
      s.onRefused = (command) => { if (command.country === country) late++; };
      return s;
    },
    onChange: () => {},
  }, WebSocket as never, { game: 'soak', rules: 'soak' });
  process.on('message', (order: { do: string; speed?: number }) => {
    if (order.do === 'start') client.start(computerGame(world, args.whole('seed', 1), args.text('start', '1939') as StartName));
    if (order.do === 'speed') client.setSpeed(order.speed!);
    if (order.do === 'drop') client.dropConnection();
    if (order.do === 'leave') { client.close(); setTimeout(() => process.exit(0), 300); }
    if (order.do === 'finish') {
      done = true;
      const s = client.session!;
      tell({ final: s.fingerprint(), hour: s.state.hour, sent, refused, late, begun, alarms: checkInvariants(s.state, RULES, world.land).slice(0, 5) });
    }
  });
  let picked = false, lastDesync: unknown = null, lastStatus = '';
  for (;;) {
    await new Promise((r) => setTimeout(r, 25));
    if (client.you > 0 && !picked && (client.status === 'lobby' || client.session)) { picked = true; client.pick(country); }
    if (client.lastDesync !== lastDesync) { lastDesync = client.lastDesync; tell({ desync: lastDesync }); }
    const status = [client.status, client.room, client.country, client.isHost, client.error].join('|');
    if (status !== lastStatus) { lastStatus = status; tell({ status: client.status, room: client.room, country: client.country, host: client.isHost, error: client.error }); }
    act();
    tell({ at: client.session?.state.hour ?? -1, until: client.until, speed: client.speed });
  }
}

interface Seen { status?: string; room?: string; country?: string; host?: boolean; at?: number; until?: number; speed?: number; error?: string; final?: string; hour?: number; sent?: number; refused?: number; late?: number; begun?: number; alarms?: unknown[] }

export async function main(list: string[]): Promise<number> {
  const args = new Args(list);
  if (args.flag('player')) return player(args);
  const count = args.whole('players', 3), days = args.whole('days', 60), seed = args.whole('seed', 1), start = args.text('start', '1939');
  const relay = await startRelay({ port: 0, hoursPerSecond: [0, 2, 24, 120, 480, 2400], log: (line) => { if (args.flag('verbose')) console.log(`  relay: ${line}`); } });
  const seen = new Map<string, Seen>(), kids = new Map<string, ChildProcess>();
  let desyncs = 0;
  const join = (i: number, room = '') => {
    const name = `P${i + 1}`;
    seen.set(name, {});
    const kid = spawn(process.execPath, ['tools/run-ts.mjs', 'tools/net-soak.ts', '--player', '--name', name, '--country', COUNTRIES[i]!, '--url', `ws://localhost:${relay.port}/net`, ...(room ? ['--room', room] : []), '--days', String(days), '--seed', String(seed), '--start', start], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    kid.on('message', (m: Seen & { name: string; desync?: unknown }) => {
      const known = seen.get(m.name);
      if (!known) return; // left on purpose, with a last word on the way
      Object.assign(known, m);
      if (m.desync) { desyncs++; console.log(`OUT OF STEP seen by ${m.name}: ${JSON.stringify(m.desync)}`); }
      if (m.error) console.log(`${m.name}: ${m.error}`);
    });
    kid.on('exit', (code) => { if (code) console.log(`${name} crashed (${code})`); });
    kids.set(name, kid);
    return name;
  };
  const until = async (what: string, test: () => boolean, ms = 60000) => {
    const end = Date.now() + ms;
    while (!test()) {
      if (Date.now() > end) throw new Error(`Timed out waiting for ${what}: ${JSON.stringify([...seen])}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const tell = (name: string, what: object) => kids.get(name)!.send(what);
  const began = Date.now();
  try {
    const host = join(0);
    await until('the room', () => !!seen.get(host)!.room);
    const room = seen.get(host)!.room!;
    for (let i = 1; i < count; i++) join(i, room);
    await until('everyone in the lobby', () => [...seen.values()].every((s) => s.country));
    tell(host, { do: 'start' });
    await until('the game', () => [...seen.values()].every((s) => (s.at ?? -1) >= 0));
    const first = seen.get(host)!.at!;
    const reach = (part: number) => until(`${Math.round(part * 100)}% of the game`, () => (seen.get(host)!.at ?? 0) >= first + days * 24 * part, 20 * 60000);
    tell(host, { do: 'speed', speed: 5 });
    await reach(0.2);
    console.log('A line drops and comes back');
    tell('P2', { do: 'drop' });
    await until('P2 back', () => seen.get('P2')!.status === 'reconnecting');
    await until('P2 playing', () => seen.get('P2')!.status === 'playing', 90000);
    await reach(0.4);
    console.log('Someone pauses and plays on');
    tell('P2', { do: 'speed', speed: 0 });
    await until('the pause', () => seen.get(host)!.speed === 0);
    tell('P2', { do: 'speed', speed: 5 });
    await reach(0.6);
    console.log('A friend joins late');
    const late = join(count, room);
    await until('the late friend playing', () => (seen.get(late)!.at ?? -1) >= 0 && seen.get(late)!.country !== '');
    await reach(0.8);
    console.log('Someone leaves for good');
    tell(late, { do: 'leave' });
    kids.delete(late); seen.delete(late);
    await until('the end', () => seen.get(host)!.speed === 0 && (seen.get(host)!.at ?? 0) >= first + days * 24, 20 * 60000);
    await until('everyone at the same hour', () => [...seen.values()].every((s) => s.at === seen.get(host)!.until && s.until === s.at));
    // Orders on their way at the pause land in a moment.
    await new Promise((r) => setTimeout(r, 1000));
    for (const name of kids.keys()) tell(name, { do: 'finish' });
    await until('the fingerprints', () => [...seen.values()].every((s) => s.final));
    for (const [name, s] of seen) console.log(`${name} ${s.country}: ${s.final} at hour ${s.hour}; ${s.sent} orders sent, ${s.refused} refused at once, ${s.late} refused at their hour; game received ${s.begun} times${s.alarms!.length ? `; ALARMS ${JSON.stringify(s.alarms)}` : ''}`);
    const same = new Set([...seen.values()].map((s) => s.final)).size === 1;
    console.log(`${same && desyncs === 0 ? 'PASS' : 'FAIL'}: ${days} days in ${Math.round((Date.now() - began) / 1000)} s, ${desyncs} out-of-step reports, games ${same ? 'identical' : 'DIFFERENT'} at the end`);
    return same && desyncs === 0 ? 0 : 1;
  } finally {
    for (const kid of kids.values()) kid.kill();
    await relay.close();
  }
}

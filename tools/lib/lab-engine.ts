// The offline lab's engine: one function, `simulate`, that plays a chosen scenario (a battle, the
// war in the West, the war in the East, a whole campaign...) from a saved world with a few
// balance settings changed, and reports what happened. `npm run lab:pack` bundles this file with the
// whole game into the lab's `engine.mjs`, so it always matches the current rules.
//
// Settings ("knobs") change a rule number for one game only; every call puts them all back first,
// so one process can play many games with different settings.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { LAND_RULES, PEACE_RULES, RULES, buildLand, newGameState, type Scenario } from '../../src/game/setup';
import {
  GameSession, aiRound, atWar, checkInvariants, dayFromText, loadGame, onRearDuty, ownArmyOf, portGuards, sortedIds,
  offensiveOf, supplyOf, supplyTable, warSupportOf, type GameState, type WorldMap,
} from '../../src/sim';
import scenarioJson from '../../public/scenario/1936.json';
import worldJson from '../../public/map/world.json';
import leagueBook from '../../data/ai/league.json';
import { fightMany } from './battle-lab';
import { milestoneContext, milestoneHolds, passed, type Milestone } from '../league';

const scenario = scenarioJson as unknown as Scenario;
const map = worldJson as unknown as WorldMap;
const milestones = (leagueBook as { milestones: Milestone[] }).milestones;

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const off = (RULES.strategy as Obj).countries.DEU.offensive as Obj;

/** Every setting: where it lives and which key. The plan's value replaces the game's own number. */
const knobs: Record<string, [Obj, string]> = {
  attack: [(LAND_RULES as Obj).battalions.light_armour, 'attack'],
  breakthrough: [(LAND_RULES as Obj).combat.breakthrough, 'perPointMilli'],
  forts: [(LAND_RULES as Obj).combat, 'fortDefencePerLevelMilli'],
  org: [(LAND_RULES as Obj).combat, 'orgRecoveryDailyMilli'],
  refill: [(LAND_RULES as Obj).manpower, 'growthYearlyMilli'],
  odds: [off, 'oddsMilli'],
  reserve: [off, 'minManpowerMilli'],
  border: [(PEACE_RULES as Obj).borderWar, 'settleAtLineShareMilli'],
  spainDays: [(PEACE_RULES as Obj).civilWar, 'surrenderAfterDays'],
  japanOdds: [((RULES.strategy as Obj).countries.JPN.offensive ??= {}) as Obj, 'oddsMilli'],
};
/** What each setting is in the game as it stands (written into the lab so its menus show real defaults). */
export function currentDefaults(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, [o, key]] of Object.entries(knobs)) if (typeof o[key] === 'number') out[k] = o[key];
  // The computer's attack odds are only set per country when a country differs; otherwise the default applies.
  out.odds ??= offensiveOf(RULES.strategy!.default).oddsMilli;
  out.japanOdds ??= out.odds;
  out.reserve ??= offensiveOf(RULES.strategy!.default).minManpowerMilli;
  out.france = 530;
  out.soviet = 100;
  return out;
}
const original = Object.fromEntries(Object.entries(knobs).map(([k, [o, key]]) => [k, o[key]]));

export const STARTS: Record<string, string> = {
  campaign: '1936-01-01', china: '1936-01-01', west: '1940-03-01', east: '1941-06-01', winter: '1939-09-01', continuation: '1940-03-01',
};
export const ENDS: Record<string, string> = {
  campaign: '1942-01-01', china: '1938-08-01', west: '1940-12-01', east: '1942-03-01', winter: '1940-06-01', continuation: '1942-01-01',
};

const now = () => performance.now() / 1e3;
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e6; };

export interface Task {
  mode: string;
  seed: number;
  values?: Record<string, number>;
  battle?: Obj;
  dry?: boolean;
}

/** Days (since 1936) each milestone was first seen before the saved world was made, per world seed. Written by the packer. */
let prehistory: Record<string, Record<string, number | null>> = {};
try { prehistory = JSON.parse(readFileSync(new URL('./worlds/prehistory.json', import.meta.url), 'utf8')); } catch { /* the packer writes it */ }

function batchBattle(b: Obj, seed: number): Obj {
  const side = (country: string, kind: string, n: number) => ({ country, formations: { [kind]: n } });
  const result = fightMany(
    { scenario, map, land: buildLand(map, scenario), names: {} },
    { id: 'lab', name: 'lab', terrain: b.terrain, river: b.river, forts: b.forts, attacker: side('DEU', b.attacker, b.attackers), defender: side('FRA', b.defender, b.defenders) },
    b.runs, seed,
  );
  const runs = b.runs as number;
  return { runs, wins: result.attackerWins, draws: result.draws, losses: result.defenderWins, winPct: (100 * result.attackerWins) / runs, marginPct: result.margin * 100 };
}

export function simulate({ mode, seed, values = {}, battle, dry = false }: Task): Obj {
  const began = now(), cb = cpu();
  for (const [k, [obj, key]] of Object.entries(knobs)) {
    if (k in values) obj[key] = values[k];
    else if (original[k] === undefined) delete obj[key];
    else obj[key] = original[k];
  }
  if (mode === 'battle') return { mode, seed, ...batchBattle(battle ?? {}, seed), values, seconds: now() - began };

  const land = buildLand(map, scenario);
  const start = STARTS[mode]!;
  const worldSeed = start === '1936-01-01' ? seed : 1 + ((seed - 1) % 9);
  const s: GameState = start === '1936-01-01'
    ? newGameState(structuredClone(scenario), seed)
    : loadGame(gunzipSync(readFileSync(new URL(`./worlds/${worldSeed}-${start}.gz`, import.meta.url))).toString());
  if (worldSeed !== seed) {
    // Seeds past nine replay the same history with other dice.
    s.rngState = (s.rngState ^ Math.imul(seed, 0x9e3779b1)) >>> 0;
    s.aiSeed = seed >>> 0;
  }
  if ('france' in values) s.politics!.FRA!.warSupportBaseMilli = values.france!;
  if ('soviet' in values) {
    const c = (s.agendas as Obj).SUN.conditions.find((x: Obj) => x.id === 'sun_fortified_districts');
    if (!c) throw Error('Soviet district modifier is absent');
    c.modifiers.defenceMilli = values.soviet;
  }
  const session = new GameSession(s, RULES, land);
  session.aiCountries = sortedIds(s.countries);
  const ctx = milestoneContext(s, land);
  for (const c of scenario.countries) ctx.capitals[c.id] = (c as unknown as { capital: number }).capital;
  const owner = (p: number) => s.control[p] ?? s.states[land.state[p]!]?.owner;
  const date = () => new Date(Date.UTC(1936, 0, 1) + s.hour * 36e5).toISOString().slice(0, 10);
  /** Distance in map km from a province to every other (for "how close is Germany to Moscow"). */
  const km = (target: number) => {
    const q = [target], d: Record<number, number> = { [target]: 0 };
    const m = new Map(map.provinces.map((p) => [p.id, p]));
    for (let i = 0; i < q.length; i++) {
      const id = q[i]!, p = m.get(id)!;
      p.neighbours.forEach((x: number, j: number) => {
        const v = d[id]! + (p as Obj).km[j];
        if ((d[x] ?? Infinity) > v) { d[x] = v; q.push(x); }
      });
    }
    return d;
  };
  const dist = km(ctx.capitals.SUN!), par = km(ctx.capitals.FRA!);
  const near = (t: Record<number, number>) => {
    let n = Infinity;
    for (const id in s.units) { const u = s.units[id]!; if (u.owner === 'DEU' && !u.volunteerOf) n = Math.min(n, t[u.province] ?? Infinity); }
    return n === Infinity ? null : n;
  };
  const seen: Record<string, number> = {}, events: Obj = {}, log: Obj[] = [], alarms = new Set<string>(), de = s.countries.DEU!;
  if (date() !== start) throw Error('wrong save');
  const limit = dry ? s.hour / 24 : dayFromText(ends(mode));
  const save = (k: string, v: Obj) => { if (!(k in events)) events[k] = { date: date(), ...v }; };
  const inspect = () => {
    const day = s.hour / 24;
    if (mode === 'campaign' || mode === 'china') {
      if (owner(840) === 'JPN') save('beijing', {});
      if (owner(740) === 'JPN') save('nanking', {});
      if (!events.spain) {
        const e = s.diplomacy.events.find((x: Obj) => x.kind === 'civilWarEnded' && x.a === 'ESP');
        if (e) events.spain = { date: new Date(Date.UTC(1936, 0, 1) + (e as Obj).day * 864e5).toISOString().slice(0, 10) };
      }
    }
    for (const c of ['FRA', 'SUN', 'FIN', 'POL', 'CHN', 'DEU']) {
      const who = owner(ctx.capitals[c]!);
      if (who !== c) save(c, { by: who, men: de.manpower });
    }
    if (atWar(s, 'DEU', 'FRA')) events.franceWar = true;
    else if (events.franceWar) save('franceExit', { men: de.manpower, paris: owner(ctx.capitals.FRA!) });
    if (events.FRA && day === dayFromText(events.FRA.date) + 30) save('after30', { men: de.manpower });
    if (atWar(s, 'DEU', 'SUN')) save('eastWar', {});
    if (atWar(s, 'SUN', 'FIN')) save('winterWar', {});
    if (day > 0 && (day % 30 === 0 || day === dayFromText('1942-01-01'))) {
      for (const m of milestones) if (!seen[m.id] && milestoneHolds(s, m.test, ctx)) seen[m.id] = day;
      for (const a of checkInvariants(s, RULES, land)) alarms.add(a.code);
    }
  };
  function sample() {
    const u = Object.values(s.units).filter((x) => x.owner === 'DEU'), a = Object.values(s.armies).filter((x) => x.owner === 'DEU'), st = de.stockpile as Obj;
    const supply = supplyTable(s, land, new Set(['DEU']));
    const mean = (f: (x: (typeof u)[number]) => number) => Math.round(u.reduce((t, x) => t + f(x), 0) / (u.length || 1));
    const line: Obj = {
      date: date(), men: de.manpower, recruit: de.recruitable, law: s.politics!.DEU!.laws.conscription, posture: s.strategy?.DEU?.posture,
      short: de.manpower * 1e3 < de.recruitable * off.minManpowerMilli,
      units: u.length, armies: a.length, exec: a.filter((x) => (x as Obj).executing).length,
      moving: u.filter((x) => x.path.length).length, recent: u.filter((x) => x.lastCombatHour >= s.hour - 168).length,
      supply: mean((x) => supplyOf(supply, land, x)), strength: mean((x) => x.strengthMilli), org: mean((x) => x.organisationMilli),
      rifles: st.infantry_kit, support: st.support_kit, light: st.light_tank, medium: st.medium_tank, truck: st.motor_transport, artillery: st.artillery,
      training: de.training.length, parisKm: near(par), moscowKm: near(dist),
      frSupport: warSupportOf(s, RULES.politics!, 'FRA').totalMilli,
      paris: owner(1257), moscow: owner(2465), helsinki: owner(1227), warsaw: owner(2033), wars: s.wars.length,
    };
    const ar = aiRound(s, land), assigned = ownArmyOf(s, 'DEU'), guards = new Set(portGuards(s, land, 'DEU', assigned, ar).values());
    line.capRear = u.filter((x) => x.province === 1039 && !x.path.length && !assigned.has(x.id) && !guards.has(x.id) && onRearDuty(s, land, x, ar)).length;
    line.capNeed = ar.rear.get('DEU')?.need.get(1039) ?? 0;
    line.inArmy = assigned.size;
    line.atBerlin = u.filter((x) => x.province === 1039).length;
    line.beijing = owner(840);
    line.nanking = owner(740);
    log.push(line);
  }
  let late: { km: number; date: string } | null = null, turn: number | null = null, westSec: number | null = null, westCPU: number | null = null, dec: number | null = null;
  const june = dayFromText('1941-06-01'), oct = dayFromText('1941-10-01'), jan = dayFromText('1942-01-01');
  const warm = now();
  for (;;) {
    const d = s.hour / 24;
    inspect();
    if (d % 30 === 0 || d === limit || date() === start || d === june || d === jan || events.FRA?.date === date()) sample();
    if (westSec === null && (events.FRA || d >= dayFromText('1940-12-01'))) { westSec = now() - began; westCPU = cpu() - cb; }
    if (d === june) turn = near(dist);
    if (d >= oct && d <= jan) {
      const n = near(dist);
      if (n !== null && (!late || n < late.km)) late = { km: n, date: date() };
    }
    if (d === jan) dec = near(dist);
    if (d >= limit || (mode === 'west' && events.FRA) || (mode === 'east' && events.SUN)) break;
    session.advance(24);
  }
  const seconds = now() - began, cpuSeconds = cpu() - cb;
  const row = {
    seed, mode, start, end: date(), worldSeed, values, events, turn, late, dec, men: de.manpower, seen, log, alarms: [...alarms],
    seconds, cpuSeconds, init: warm - began, westSec, westCPU, fingerprint: session.fingerprint(),
  };
  const eligible = milestones.filter((m) => dayFromText(m.by) <= limit);
  if (mode === 'continuation') for (const [id, v] of Object.entries(prehistory[worldSeed] ?? {})) if (v != null && v <= dayFromText(start)) seen[id] = v;
  const history = (mode === 'campaign' || mode === 'continuation') && !dry ? (100 * eligible.filter((m) => passed(m, seen[m.id] ?? null)).length) / eligible.length : null;
  const endKm = near(dist);
  return {
    ...row, history,
    paris: events.FRA?.date ?? null, men: events.FRA?.men ?? null, helsinki: events.FIN?.date ?? null,
    moscowKm: late?.km ?? null, endKm, finalMen: de.manpower,
    moscow: events.SUN?.date ?? null, berlin: events.DEU?.date ?? null, alarms: [...alarms],
  };
}

function ends(mode: string): string { return ENDS[mode]!; }

// The quick war test: play only one war, from a saved world just before it, with many seeds at once.
// The save (1939 start played on by the computer to the cut date) is kept per seed in reports/quick/,
// so a number setting can be tried in a minute instead of replaying 1936 to 1941.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../../src/game/setup';
import { GameSession, HOURS_PER_DAY, atWar, dateFromHour, dayFromText, loadGame, saveGame, sortedIds, type GameState } from '../../src/sim';
import { computerGame, type World } from './world';

export type QuickWar = 'france' | 'soviet';

interface WarSpec {
  /** The save is made at this date (before any tuned setting applies). */
  cut: string;
  /** Give up on this date. */
  until: string;
  attacker: string;
  defender: string;
  /** The yardstick window for the report: the capital should fall between these dates. */
  from: string;
  to: string;
}

export const WARS: Record<QuickWar, WarSpec> = {
  france: { cut: '1940-03-01', until: '1940-10-01', attacker: 'DEU', defender: 'FRA', from: '1940-04-01', to: '1940-10-01' },
  soviet: { cut: '1941-06-01', until: '1942-03-01', attacker: 'DEU', defender: 'SUN', from: '1941-09-01', to: '1942-03-01' },
};

export interface QuickParams { war: QuickWar; seed: number; sets: string[]; fresh?: boolean; until?: string }
export interface QuickResult {
  seed: number;
  /** The date the defender's capital was held by the attacker, or '' if it never was. */
  fell: string;
  inWindow: boolean;
  endDate: string;
  /** Provinces of the defender held by the attacker three and six months after the cut. */
  held3: number;
  held6: number;
  /** Provinces of the attacker held by the defender at the end. */
  lost: number;
  attackerFormations: number;
  defenderFormations: number;
  seconds: number;
}

const text = (hour: number) => {
  const d = dateFromHour(hour);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};

/** Sets `a.b.c=value` on the rules: `rules.` is the economy rule book, `land.` the map and its land rules. */
/**
 * `rules.strategy.scale.<path>`: not a rule of its own but every country's own value of the strategy
 * number at <path> (the default file's and each country file that sets it) times this many thousandths,
 * so 1200 makes every country 20% bolder while keeping what sets them apart. A number in thousandths
 * that is a share (its value at most 1000 to begin with, and named a share or an Alarm level) stays at
 * most 1000.
 */
export const SCALE_PREFIX = 'rules.strategy.scale.';

/** The strategy files that set their own value of a default strategy number (`offensive.x` and `habits.x` are merged one level deep). */
export function ownValueIn(rest: string[]): string[] {
  const book = (RULES as unknown as { strategy?: { countries?: Record<string, Record<string, unknown>> } }).strategy;
  const out: string[] = [];
  for (const [c, own] of Object.entries(book?.countries ?? {}).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const top = own[rest[0]!];
    if (top === undefined) continue;
    if ((rest[0] === 'offensive' || rest[0] === 'habits') && rest.length > 1) { if ((top as Record<string, unknown>)[rest[1]!] !== undefined) out.push(c); }
    else out.push(c);
  }
  return out;
}

function scaleStrategy(rest: string[], milli: number): void {
  const book = (RULES as unknown as { strategy: { default: Record<string, unknown>; countries: Record<string, Record<string, unknown>> } }).strategy;
  const capped = /share|alarm/i.test(rest.join('.'));
  const scaleAt = (root: Record<string, unknown>, parts: string[]) => {
    let at: Record<string, unknown> | undefined = root;
    for (const k of parts.slice(0, -1)) { const next = at?.[k]; if (next === null || typeof next !== 'object') return; at = next as Record<string, unknown>; }
    const leaf = parts[parts.length - 1]!;
    const v = at?.[leaf];
    if (typeof v !== 'number' || !at) return;
    let scaled = Math.round((v * milli) / 1000);
    if (capped && v <= 1000) scaled = Math.min(1000, scaled);
    at[leaf] = scaled;
  };
  scaleAt(book.default, rest);
  for (const c of ownValueIn(rest)) {
    // A country file holds its own copy of a whole object (arsenalShareMilli), or, for offensive and habits, only the keys it changes.
    const own = book.countries[c]!;
    if (rest[0] !== 'offensive' && rest[0] !== 'habits' && rest.length > 1) own[rest[0]!] = structuredClone(own[rest[0]!]);
    else if (rest.length > 1) own[rest[0]!] = { ...(own[rest[0]!] as object) };
    scaleAt(own, rest);
  }
}

export function applySets(world: World, sets: string[]): void {
  const roots: Record<string, unknown> = { rules: RULES, land: world.land };
  for (const s of sets) {
    const eq = s.indexOf('=');
    if (eq < 0) throw new Error(`--set needs path=value, got "${s}"`);
    if (s.startsWith(SCALE_PREFIX)) { scaleStrategy(s.slice(SCALE_PREFIX.length, eq).split('.'), Number(JSON.parse(s.slice(eq + 1)))); continue; }
    const path = s.slice(0, eq).split('.');
    const value = JSON.parse(s.slice(eq + 1));
    let at = roots[path[0]!] as Record<string, unknown> | undefined;
    if (!at) throw new Error(`--set path must start with rules. or land., got "${s}"`);
    for (const key of path.slice(1, -1)) {
      if (typeof at[key] !== 'object' || at[key] === null) at[key] = {};
      at = at[key] as Record<string, unknown>;
    }
    at[path[path.length - 1]!] = value;
  }
}

function held(state: GameState, world: World, owner: string, by: string): number {
  let n = 0;
  for (const p in state.control) if (state.control[Number(p)] === by && state.states[world.land.state[Number(p)] ?? '']?.owner === owner) n++;
  return n;
}

/** The world just before the war, from the kept save or made now (the 1939 start played on by the computer). */
export function savedWorld(world: World, spec: WarSpec, war: QuickWar, seed: number, fresh: boolean): string {
  const dir = join(process.cwd(), 'reports', 'quick');
  const file = join(dir, `${war}-seed${seed}.save`);
  if (!fresh && existsSync(file)) return readFileSync(file, 'utf8');
  const session = computerGame(world, seed, '1939');
  const target = dayFromText(spec.cut) * HOURS_PER_DAY;
  while (session.state.hour < target) session.advance(HOURS_PER_DAY * 5);
  const save = saveGame(session.state);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, save);
  return save;
}

export function playQuick(world: World, p: QuickParams): QuickResult {
  const t0 = Date.now();
  const spec = WARS[p.war];
  const save = savedWorld(world, spec, p.war, p.seed, p.fresh === true);
  applySets(world, p.sets);
  const session = new GameSession(loadGame(save), RULES, world.land);
  session.aiCountries = sortedIds(session.state.countries);
  const start = session.state.hour;
  const end = dayFromText(p.until ?? spec.until) * HOURS_PER_DAY;
  let fell = '', held3 = 0, held6 = 0;
  while (session.state.hour < end) {
    session.advance(HOURS_PER_DAY);
    const s = session.state;
    const cap = s.countries[spec.defender]?.capital ?? 0;
    const holder = cap > 0 ? s.control[cap] : undefined;
    if (!s.countries[spec.defender] || (holder !== undefined && holder !== spec.defender && atWar(s, spec.defender, holder))) { fell = text(s.hour); break; }
    const days = (s.hour - start) / HOURS_PER_DAY;
    if (held3 === 0 && days >= 90) held3 = held(s, world, spec.defender, spec.attacker);
    if (held6 === 0 && days >= 180) held6 = held(s, world, spec.defender, spec.attacker);
  }
  const s = session.state;
  const count = (c: string) => Object.values(s.units).filter((u) => u.owner === c).length;
  return {
    seed: p.seed, fell,
    inWindow: fell !== '' && fell >= spec.from && fell <= spec.to,
    endDate: text(s.hour), held3, held6,
    lost: held(s, world, spec.attacker, spec.defender),
    attackerFormations: count(spec.attacker), defenderFormations: count(spec.defender),
    seconds: Math.round((Date.now() - t0) / 100) / 10,
  };
}

// Tuning knobs for the test tools: `--set path=value` done loudly. A setting that names a number the
// rules do not have, changes its type, or is hidden by a country's own strategy file is an error or a
// printed warning, never a silent no-op. Tools only: the simulation never reads this file.
//
//   rules.<path>=v               the economy rule book (data/rules/*.json and the strategy book)
//   land.<path>=v                the map and its land rules (data/rules/land.json, terrain.json)
//   rules.strategy.*.<path>=v    the strategy default AND every country file that sets <path>
//   <path>?=v                    allow a number the rules do not have yet (an optional rule left out of data)
import { RULES } from '../../src/game/setup';
import { sortedIds } from '../../src/sim';
import type { World } from './world';

export interface SetChange { path: string; before: unknown; after: unknown }

/** What one `--set` did: every value it changed, and warnings about values it could not reach. */
export interface SetReport { changes: SetChange[]; warnings: string[] }

const kind = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

function roots(world: World): Record<string, unknown> {
  return { rules: RULES, land: world.land };
}

/** The value at a dotted path, or undefined. */
export function valueAt(root: unknown, path: string[]): unknown {
  let at: unknown = root;
  for (const k of path) {
    if (typeof at !== 'object' || at === null) return undefined;
    at = (at as Record<string, unknown>)[k];
  }
  return at;
}

function setOne(root: Record<string, unknown>, label: string, path: string[], value: unknown, allowNew: boolean, report: SetReport): void {
  let at = root;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]!;
    const next = at[key];
    if (typeof next !== 'object' || next === null) {
      if (!allowNew) throw new Error(`--set ${label}: "${path.slice(0, i + 1).join('.')}" does not exist in the rules (${hint(at, key)}). Use ?= to create an optional rule on purpose.`);
      at[key] = {};
    }
    at = at[key] as Record<string, unknown>;
  }
  const last = path[path.length - 1]!;
  const before = at[last];
  if (before === undefined && !allowNew) throw new Error(`--set ${label}: no such number (${hint(at, last)}). Use ?= to create an optional rule on purpose.`);
  if (before !== undefined && kind(before) !== kind(value)) throw new Error(`--set ${label}: was a ${kind(before)} (${JSON.stringify(before)}), refusing a ${kind(value)}`);
  at[last] = value;
  report.changes.push({ path: label, before, after: value });
}

function hint(at: Record<string, unknown>, key: string): string {
  const keys = Object.keys(at);
  const near = keys.filter((k) => k.toLowerCase().includes(key.toLowerCase().slice(0, 4)));
  return near.length > 0 ? `did you mean ${near.slice(0, 5).join(', ')}?` : `keys here: ${keys.slice(0, 12).join(', ')}${keys.length > 12 ? ', …' : ''}`;
}

/** Countries whose own strategy file sets `sub` (a path below a strategy), hiding the default's value. */
export function strategyShadows(sub: string[]): string[] {
  const book = RULES.strategy;
  if (!book) return [];
  return sortedIds(book.countries).filter((c) => valueAt(book.countries[c], sub) !== undefined);
}

/**
 * Applies `--set` lines to the rules. Throws on a path the rules do not have (unless `?=`), on a change
 * of type, and on bad JSON. Returns what changed and warnings (a default strategy value hidden by
 * country files). Call it once per process, after the world is loaded.
 */
export function applySets(world: World, sets: string[]): SetReport {
  const report: SetReport = { changes: [], warnings: [] };
  const all = roots(world);
  for (const s of sets) {
    const eq = s.indexOf('=');
    if (eq < 0) throw new Error(`--set needs path=value, got "${s}"`);
    const allowNew = s[eq - 1] === '?';
    const label = s.slice(0, allowNew ? eq - 1 : eq);
    const path = label.split('.');
    let value: unknown;
    try {
      value = JSON.parse(s.slice(eq + 1));
    } catch {
      throw new Error(`--set ${label}: "${s.slice(eq + 1)}" is not a number or JSON value`);
    }
    const root = all[path[0]!] as Record<string, unknown> | undefined;
    if (!root) throw new Error(`--set path must start with rules. or land., got "${s}"`);
    // rules.strategy.*.x: the default and every country file that sets x.
    if (path[0] === 'rules' && path[1] === 'strategy' && path[2] === '*') {
      const sub = path.slice(3);
      const book = RULES.strategy;
      if (!book) throw new Error(`--set ${label}: no strategy book`);
      setOne(book.default as unknown as Record<string, unknown>, `rules.strategy.default.${sub.join('.')}`, sub, value, allowNew, report);
      for (const c of strategyShadows(sub)) setOne(book.countries[c] as unknown as Record<string, unknown>, `rules.strategy.countries.${c}.${sub.join('.')}`, sub, value, false, report);
      continue;
    }
    setOne(root, label, path.slice(1), value, allowNew, report);
    if (path[0] === 'rules' && path[1] === 'strategy' && path[2] === 'default') {
      const hidden = strategyShadows(path.slice(3));
      if (hidden.length > 0) report.warnings.push(`${label} does nothing for ${hidden.join(' ')}: their own strategy files set it. Use rules.strategy.*.${path.slice(3).join('.')} to set them all.`);
    }
  }
  return report;
}

/** The lines a tool prints after applying settings, so a reader sees what each setting really did. */
export function describeSets(report: SetReport): string[] {
  const lines = report.changes.map((c) => `  set ${c.path}: ${JSON.stringify(c.before) ?? '(absent)'} -> ${JSON.stringify(c.after)}`);
  for (const w of report.warnings) lines.push(`  WARNING ${w}`);
  return lines;
}

/** For a path below a strategy: the value each country actually uses, and where it comes from. */
export function effectiveStrategy(sub: string[]): { country: string; value: unknown; from: 'own' | 'default' }[] {
  const book = RULES.strategy;
  if (!book) return [];
  const base = valueAt(book.default, sub);
  const out: { country: string; value: unknown; from: 'own' | 'default' }[] = [{ country: 'default', value: base, from: 'default' }];
  for (const c of sortedIds(book.countries)) {
    const own = valueAt(book.countries[c], sub);
    out.push({ country: c, value: own ?? base, from: own === undefined ? 'default' : 'own' });
  }
  return out;
}

/**
 * Checks `--set` lines in the tool's main process before any game is played, and prints what each one
 * will change. A bad setting stops the run here instead of in every worker.
 */
export function checkSets(world: World, sets: string[]): void {
  if (sets.length === 0) return;
  const report = applySets(world, sets);
  console.log('Settings:');
  for (const line of describeSets(report)) console.log(line);
}

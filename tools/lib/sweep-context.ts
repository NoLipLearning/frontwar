// The context pack of a tuning sweep: what a reader of the results needs that the games themselves
// do not carry. The rule catalog (every number the owner can vary, where it lives in the data files,
// what it means and where the code reads it), the history yardsticks the test is measured against,
// how noisy each outcome is, whether the game itself changed since an earlier run, and which version
// of the game and its rules played. Written as CONTEXT.md (for people and Claude) and context.json.
//
// The catalog's "where the code reads it" and the doc comments come from the simulation's source,
// which a bundled engine cannot read: `buildRuleNotes` makes them once, at build time, into
// tools/lab/rule-notes.json (`node tools/run-ts.mjs tools/lib/sweep-context.ts` rewrites it).
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import leagueJson from '../../data/ai/league.json';
import anchorsJson from '../../data/ai/anchors.json';
import ruleNotesJson from '../lab/rule-notes.json';
import { AIR_RULES, INTEL_RULES, LAND_RULES, NAVY_RULES, PEACE_RULES, RULES, TERRAIN_RULES } from '../../src/game/setup';
import { GAME_VERSION, RULES_FINGERPRINT } from '../../src/game/version';
import { valueFingerprint, type LandData } from '../../src/sim';
import { WARS } from './quick';
import { outcomeInfo } from './sweep';
import { isRange, type OutcomeInfo, type SweepPlan, type SweepRecord } from './sweep-types';

// ---- The rule catalog ----------------------------------------------------------------------------

/** One number (or switch) the owner can vary in a sweep. */
export interface RuleEntry {
  /** As in plans: `rules.…` (the economy rule book and what rides on it) or `land.…` (the map's rule books). */
  path: string;
  /** The game's normal value. */
  value: number | boolean;
  /** The data file it comes from. */
  file: string;
  /** A readable section, such as "Land › combat › breakthrough". */
  group: string;
  /** Plain-language name made from the key. */
  label: string;
  /** thousandths, days, hours, per day, on/off, number... */
  unit: string;
  /** What it does: the doc comment in the simulation's source, or the data file's own note. */
  note?: string;
  /** A sensible range for random sweeps (half to double, shares kept within 0 to 1000). */
  min?: number;
  max?: number;
  /** Where the simulation reads it ("src/sim/land.ts:1514"), at most 3. */
  usedIn?: string[];
  /** A country's strategy value not written in its own file: it inherits data/ai/default.json's. */
  inherited?: boolean;
}

/** What the source says about the rules, made at build time (tools/lab/rule-notes.json). */
export interface RuleNotes {
  built?: string;
  /** Normalised path (see `noteKey`) to where the simulation reads it. */
  usage: Record<string, string[]>;
  /** Normalised path to the doc comment above the field in src/sim. */
  docs: Record<string, string>;
}

const BUNDLED_NOTES = ruleNotesJson as unknown as RuleNotes;

/** The great powers whose strategy keys are listed even where their own file inherits them. */
export const GREAT_POWERS = ['DEU', 'FRA', 'GBR', 'ITA', 'JPN', 'SUN', 'USA'];

interface Book { path: string; obj: unknown; file: string; group: string; skip?: string[] }

/** The rule books under `rules.` and `land.`, with their data files. */
function books(land?: Pick<LandData, 'rules' | 'terrainRules' | 'navy' | 'air' | 'intel' | 'peace'>): Book[] {
  const r = RULES as unknown as Record<string, unknown>;
  const politics = r.politics as Record<string, unknown> | undefined;
  const strategy = r.strategy as { default: unknown; countries: Record<string, unknown> } | undefined;
  const out: Book[] = [
    { path: 'rules', obj: r, file: 'data/rules/economy.json', group: 'Economy', skip: ['research', 'politics', 'agendas', 'strategy', 'anchors', 'population', 'difficulty'] },
    { path: 'rules.research', obj: r.research, file: 'data/rules/research.json', group: 'Research', skip: ['techs', 'start', 'branches'] },
    { path: 'rules.politics', obj: politics, file: 'data/rules/politics.json', group: 'Politics', skip: ['ai', 'leaders'] },
    { path: 'rules.politics.ai', obj: politics?.ai, file: 'data/rules/diplomacy-ai.json', group: 'Computer diplomacy' },
    { path: 'rules.population', obj: r.population, file: 'data/rules/population.json', group: 'Population' },
    { path: 'rules.difficulty', obj: r.difficulty, file: 'data/rules/difficulty.json', group: 'Difficulty' },
    { path: 'rules.anchors', obj: r.anchors, file: 'data/ai/anchors.json', group: 'Timeline anchors' },
    { path: 'rules.strategy.default', obj: strategy?.default, file: 'data/ai/default.json', group: 'Computer strategy (everyone)' },
  ];
  for (const id of Object.keys(strategy?.countries ?? {}).sort()) {
    out.push({ path: `rules.strategy.countries.${id}`, obj: strategy!.countries[id], file: `data/ai/${id}.json`, group: `Computer strategy ${id}` });
  }
  out.push(
    { path: 'land.rules', obj: land?.rules ?? LAND_RULES, file: 'data/rules/land.json', group: 'Land', skip: ['formations'] },
    { path: 'land.terrainRules', obj: land?.terrainRules ?? TERRAIN_RULES, file: 'data/rules/terrain.json', group: 'Terrain' },
    { path: 'land.navy', obj: land?.navy ?? NAVY_RULES, file: 'data/rules/navy.json', group: 'Navy' },
    { path: 'land.air', obj: land?.air ?? AIR_RULES, file: 'data/rules/air.json', group: 'Air' },
    { path: 'land.intel', obj: land?.intel ?? INTEL_RULES, file: 'data/rules/intel.json', group: 'Intelligence' },
    { path: 'land.peace', obj: land?.peace ?? PEACE_RULES, file: 'data/rules/peace.json', group: 'Peace and occupation' },
  );
  return out;
}

const isNoteKey = (k: string) => k === 'note' || k === 'about' || /Note$/.test(k);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** "maxCutMilli" → "max cut"; "infantry_kit" → "infantry kit". */
export function words(key: string): string {
  return key.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().trim();
}
const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

const SUFFIXES: [RegExp, string][] = [
  [/DailyMilli$/, 'thousandths per day'],
  [/WeeklyMilli$/, 'thousandths per week'],
  [/MonthlyMilli$/, 'thousandths per month'],
  [/YearlyMilli$/, 'thousandths per year'],
  [/PerYearMilli$/, 'thousandths per year'],
  [/PerDayMilli$/, 'thousandths per day'],
  [/HoursMilli$/, 'thousandths of an hour'],
  [/Milli$/, 'thousandths'],
  [/PerDay$|Daily$/, 'per day'],
  [/Weekly$/, 'per week'],
  [/Monthly$/, 'per month'],
  [/Yearly$|PerYear$/, 'per year'],
  [/Days$/, 'days'],
  [/Hours$/, 'hours'],
  [/Weeks$/, 'weeks'],
  [/Months$/, 'months'],
  [/Years$/, 'years'],
  [/Km$/, 'km'],
  [/Percent$/, '%'],
];

/** Plain label and unit from a key (and its parent, for tables such as arsenalShareMilli.war). */
export function labelAndUnit(key: string, parent: string | undefined, value: number | boolean): { label: string; unit: string; milli: boolean } {
  if (typeof value === 'boolean') return { label: capital(words(key)), unit: 'on/off', milli: false };
  for (const [re, unit] of SUFFIXES) {
    if (re.test(key) && key.replace(re, '') !== '') return { label: capital(words(key.replace(re, ''))), unit, milli: unit.startsWith('thousandths') };
  }
  if (key === 'days' || key === 'hours' || key === 'km') return { label: capital(parent ? words(parent) : key), unit: key, milli: false };
  // A table under a key with a unit: arsenalShareMilli.war → "Arsenal share: war", thousandths.
  if (parent) {
    for (const [re, unit] of SUFFIXES) {
      if (re.test(parent) && parent.replace(re, '') !== '') return { label: `${capital(words(parent.replace(re, '')))}: ${words(key)}`, unit, milli: unit.startsWith('thousandths') };
    }
  }
  const idLike = /_|\d/.test(key) || !/[A-Z]/.test(key);
  const label = idLike && parent && !/^\d+$/.test(parent) ? `${capital(words(parent))}: ${words(key)}` : capital(words(key));
  return { label, unit: /^(max|min)[A-Z]/.test(key) || /Count$|^count$/.test(key) ? 'count' : 'number', milli: false };
}

/** A suggested range for random sweeps: half to double, shares (thousandths up to 1000) kept within 0 to 1000. */
export function suggestRange(value: number, unit: string, milli: boolean): { min: number; max: number } {
  const whole = Number.isInteger(value);
  const fix = (x: number) => (whole ? Math.round(x) : Math.round(x * 1000) / 1000);
  if (value === 0) return { min: 0, max: milli ? 200 : unit === 'days' ? 30 : unit === 'hours' ? 24 : 5 };
  if (value < 0) return { min: fix(value * 2), max: fix(value / 2) };
  let min = whole ? Math.floor(value / 2) : value / 2;
  let max = whole ? Math.ceil(value * 2) : value * 2;
  if (milli && value <= 1000) max = Math.min(1000, max);
  if (max <= min) max = min + 1;
  return { min: fix(min), max: fix(max) };
}

/** The key the build-time notes are filed under: country strategies read as the default's, list positions as #. */
export function noteKey(path: string): string {
  return path.replace(/^rules\.strategy\.countries\.[A-Z_]+\./, 'rules.strategy.default.').split('.').map((p) => (/^\d+$/.test(p) ? '#' : p)).join('.');
}

const NOTE_CAP = 400;
const clip = (text: string, cap = NOTE_CAP) => (text.length > cap ? `${text.slice(0, cap - 1).trimEnd()}…` : text);

/**
 * Every number and switch the owner can vary, under `rules.` and `land.`. Skips content (events,
 * Agenda trees, the research tree's items, names, text) and the map. Country strategy files list only
 * what differs from default.json; for the great powers the offensive and habits keys they inherit are
 * listed too (marked `inherited`), since `rules.strategy.countries.DEU.offensive.oddsMilli` is a real
 * setting even when DEU.json does not write it.
 */
export function buildCatalog(land?: Pick<LandData, 'rules' | 'terrainRules' | 'navy' | 'air' | 'intel' | 'peace'>, notes: RuleNotes | null = BUNDLED_NOTES): RuleEntry[] {
  const out: RuleEntry[] = [];
  const add = (entry: RuleEntry) => {
    const key = noteKey(entry.path);
    const doc = notes?.docs[key];
    if (doc) entry.note = entry.note ? clip(`${doc} ${entry.note}`) : clip(doc);
    const used = notes?.usage[key];
    if (used && used.length > 0) entry.usedIn = used.slice(0, 3);
    out.push(entry);
  };
  const walk = (book: Book, obj: unknown, parts: string[], groupParts: string[], parentNote: string | undefined) => {
    if (!isObject(obj)) return;
    // A book's own top note is about the whole file: too general for each number in it.
    const ownNote = parts.length > 0 && typeof obj.note === 'string' ? obj.note : undefined;
    for (const key of Object.keys(obj)) {
      if (isNoteKey(key)) continue;
      if (parts.length === 0 && book.skip?.includes(key)) continue;
      const v = obj[key];
      const path = [...parts, key];
      if (typeof v === 'number' || typeof v === 'boolean') {
        if (typeof v === 'number' && !Number.isFinite(v)) continue;
        const parent = parts[parts.length - 1];
        const named = labelAndUnit(key, parent, v);
        const { label, milli } = named;
        const unit = book.path.startsWith('rules.strategy') && named.unit === 'number'
          ? (path.includes('production') || path.includes('ships') ? 'weight (share of the mix)' : path.includes('attitudes') ? 'attitude (-100 to 100)' : named.unit)
          : named.unit;
        const sibling = typeof obj[`${key}Note`] === 'string' ? (obj[`${key}Note`] as string) : undefined;
        const note = sibling ?? (ownNote ? `About this group: ${ownNote}` : parentNote ? `About this group: ${parentNote}` : undefined);
        const entry: RuleEntry = { path: `${book.path}.${path.join('.')}`, value: v, file: book.file, group: [book.group, ...groupParts].join(' › '), label, unit, ...(note ? { note: clip(note) } : {}) };
        if (typeof v === 'number') Object.assign(entry, suggestRange(v, unit, milli));
        add(entry);
      } else if (isObject(v)) {
        const childNote = typeof obj[`${key}Note`] === 'string' ? (obj[`${key}Note`] as string) : undefined;
        walk(book, v, path, [...groupParts, words(key)], childNote ?? ownNote ?? parentNote);
      } else if (Array.isArray(v) && v.length > 0 && v.every((x) => isObject(x) && typeof x.id === 'string')) {
        // A list of named things (laws, advisors, anchors): by position, named by id.
        v.forEach((item, i) => walk(book, item, [...path, String(i)], [...groupParts, words(key), String((item as { id: string }).id)], ownNote ?? parentNote));
      }
    }
  };
  const all = books(land);
  for (const book of all) walk(book, book.obj, [], [], undefined);

  // Strategy: who overrides the default, and the great powers' inherited offensive and habits keys.
  const strategy = (RULES as unknown as { strategy?: { default: Record<string, unknown>; countries: Record<string, Record<string, unknown>> } }).strategy;
  if (strategy) {
    const own = (id: string, section: string, key: string) => isObject(strategy.countries[id]?.[section]) && key in (strategy.countries[id]![section] as object);
    for (const entry of out) {
      const m = /^rules\.strategy\.default\.(offensive|habits)\.(\w+)$/.exec(entry.path);
      if (!m) continue;
      const overriders = Object.keys(strategy.countries).sort().filter((id) => own(id, m[1]!, m[2]!));
      if (overriders.length > 0) entry.note = clip(`Countries with their own value ignore this one: ${overriders.join(', ')}. ${entry.note ?? ''}`.trim());
    }
    const byPath = new Set(out.map((e) => e.path));
    const defaults = out.filter((e) => /^rules\.strategy\.default\.(offensive|habits)\.\w+$/.test(e.path));
    for (const id of GREAT_POWERS) {
      for (const d of defaults) {
        const rest = d.path.slice('rules.strategy.default.'.length);
        const path = `rules.strategy.countries.${id}.${rest}`;
        if (byPath.has(path)) continue;
        const entry: RuleEntry = {
          ...d, path, file: `data/ai/${id}.json`, group: `Computer strategy ${id} › ${rest.split('.')[0]}`, inherited: true,
          note: clip(`Not written in data/ai/${id}.json: ${id} uses data/ai/default.json's value. Setting it gives ${id} alone its own value.${d.note ? ` ${d.note.replace(/^Countries with their own value ignore this one: [^.]*\. /, '')}` : ''}`),
        };
        out.push(entry);
      }
    }
  }
  return out;
}

/** The catalog with build-time usage notes (an index from `buildUsageIndex`, or the bundled one). */
export function catalogWithUsage(index: Record<string, string[]>, docs: Record<string, string> = BUNDLED_NOTES.docs): RuleEntry[] {
  return buildCatalog(undefined, { usage: index, docs });
}

/** Reads a path the way applySets and checkPaths do, with the country strategy inheritance. */
export function lookupRule(path: string, land?: LandData): unknown {
  const roots: Record<string, unknown> = { rules: RULES, land: land ?? { rules: LAND_RULES, terrainRules: TERRAIN_RULES, navy: NAVY_RULES, air: AIR_RULES, intel: INTEL_RULES, peace: PEACE_RULES } };
  const read = (parts: string[]): { found: boolean; value: unknown } => {
    let at: unknown = roots[parts[0]!];
    for (const key of parts.slice(1)) {
      if (at === null || typeof at !== 'object' || !(key in (at as object))) return { found: false, value: undefined };
      at = (at as Record<string, unknown>)[key];
    }
    return { found: true, value: at };
  };
  const parts = path.split('.');
  const direct = read(parts);
  if (direct.found) return direct.value;
  if (parts[1] === 'strategy' && parts[2] === 'countries' && parts.length > 4) return read(['rules', 'strategy', 'default', ...parts.slice(4)]).value;
  return undefined;
}

// ---- Build-time notes from the simulation's source -------------------------------------------------

function simFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.ts')) out.push(full);
    }
  };
  walk(join(root, 'src', 'sim'));
  return out;
}

interface Hit { file: string; line: number; text: string }

/** Every identifier of the simulation's source, where it is written. */
function identifierIndex(root: string): Map<string, Hit[]> {
  const index = new Map<string, Hit[]>();
  for (const full of simFiles(root)) {
    const file = relative(root, full).replace(/\\/g, '/');
    const lines = readFileSync(full, 'utf8').split('\n');
    lines.forEach((text, i) => {
      const t = text.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
      const seen = new Set<string>();
      for (const m of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
        if (seen.has(m[0])) continue;
        seen.add(m[0]);
        let list = index.get(m[0]);
        if (!list) index.set(m[0], (list = []));
        list.push({ file, line: i + 1, text });
      }
    });
  }
  return index;
}

/** The key a path is searched by: its own name, or for an ID in a table (infantry_kit, DEU) the table's. */
function searchKeys(path: string): { key: string; context: string[] } {
  const parts = path.split('.').filter((p) => !/^\d+$/.test(p)).slice(1);
  let at = parts.length - 1;
  while (at > 0 && (/_|\d/.test(parts[at]!) || /^[A-Z]+$/.test(parts[at]!))) at--;
  return { key: parts[at]!, context: parts.slice(0, at).filter((p) => p !== 'rules' && p !== 'strategy' && p !== 'default' && p !== 'countries') };
}

/**
 * Where the simulation reads each catalog number: the first three lines of src/sim that read the key as
 * a property (`.maxCutMilli`), those that also name its section first. Keyed by `noteKey(path)`.
 */
export function buildUsageIndex(root: string, catalog: RuleEntry[] = buildCatalog(undefined, null)): Record<string, string[]> {
  const ids = identifierIndex(root);
  const out: Record<string, string[]> = {};
  for (const entry of catalog) {
    const k = noteKey(entry.path);
    if (out[k]) continue;
    const { key, context } = searchKeys(entry.path);
    const hits = ids.get(key) ?? [];
    const esc = key.replace(/\$/g, '\\$');
    const reads = hits.filter((h) => new RegExp(`(\\?\\.|\\.)${esc}\\b|\\['${esc}'\\]`).test(h.text) && !new RegExp(`^\\s*(readonly\\s+)?${esc}\\??\\s*:`).test(h.text));
    const score = (h: Hit) => context.reduce((n, c, i) => n + (h.text.includes(c) ? 1 + i : 0), 0);
    const ranked = reads.map((h, i) => ({ h, s: score(h), i })).sort((a, b) => b.s - a.s || a.i - b.i);
    out[k] = ranked.slice(0, 3).map(({ h }) => `${h.file}:${h.line}`);
  }
  return out;
}

interface DocHit { iface: string; file: string; text: string }

/** Doc comments (`/** ... *\/`) written above fields in src/sim, by field name. */
function docComments(root: string): Map<string, DocHit[]> {
  const out = new Map<string, DocHit[]>();
  for (const full of simFiles(root)) {
    const file = relative(root, full).replace(/\\/g, '/');
    const src = readFileSync(full, 'utf8');
    const owners = [...src.matchAll(/(?:interface|type)\s+([A-Z]\w*)/g)].map((m) => ({ at: m.index ?? 0, name: m[1]! }));
    for (const m of src.matchAll(/\/\*\*([\s\S]*?)\*\/\s*(?:readonly\s+)?([A-Za-z_]\w*)\??\s*:/g)) {
      const text = m[1]!.split('\n').map((l) => l.replace(/^\s*\*\s?/, '').trim()).join(' ').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const at = m.index ?? 0;
      let iface = '';
      for (const o of owners) if (o.at < at) iface = o.name;
      let list = out.get(m[2]!);
      if (!list) out.set(m[2]!, (list = []));
      list.push({ iface, file, text });
    }
  }
  return out;
}

/** The book a path is in, as a word the source files are named after. */
const BOOK_WORDS: [RegExp, string[]][] = [
  [/^land\.navy\./, ['navy', 'missions']],
  [/^land\.air\./, ['air']],
  [/^land\.intel\./, ['intel']],
  [/^land\.peace\./, ['peace', 'resistance', 'civilwar']],
  [/^land\.terrainRules\./, ['terrain', 'land']],
  [/^land\.rules\./, ['land', 'operations', 'formations', 'wartime', 'experience', 'landings']],
  [/^rules\.politics\.ai\./, ['politics-ai', 'relations-ai', 'freeplay']],
  [/^rules\.politics\./, ['politics', 'relations', 'treaties']],
  [/^rules\.strategy\./, ['strategy', 'ai']],
  [/^rules\.research\./, ['research']],
  [/^rules\.population\./, ['population']],
  [/^rules\.difficulty\./, ['wartime']],
  [/^rules\.anchors\./, ['anchors']],
  [/^rules\./, ['economy', 'trade', 'traderelations', 'equipment', 'shipping']],
];

/** The doc comment of each catalog field, chosen by its section's interface name and file. Keyed by `noteKey(path)`. */
export function buildDocIndex(root: string, catalog: RuleEntry[] = buildCatalog(undefined, null)): Record<string, string> {
  const docs = docComments(root);
  const out: Record<string, string> = {};
  for (const entry of catalog) {
    const k = noteKey(entry.path);
    if (k in out) continue;
    const parts = entry.path.split('.').filter((p) => !/^\d+$/.test(p));
    const leaf = parts[parts.length - 1]!;
    const found = docs.get(leaf);
    if (!found || found.length === 0) continue;
    const parent = (parts[parts.length - 2] ?? '').toLowerCase().replace(/milli$/, '');
    const grand = (parts[parts.length - 3] ?? '').toLowerCase();
    const fileWords = BOOK_WORDS.find(([re]) => re.test(entry.path))?.[1] ?? [];
    const scored = found.map((d) => {
      const iface = d.iface.toLowerCase();
      const base = d.file.split('/').pop()!.replace(/\.ts$/, '');
      return { d, s: (parent && iface.includes(parent) ? 3 : 0) + (grand && iface.includes(grand) ? 1 : 0) + (fileWords.includes(base) ? 1 : 0) };
    }).sort((a, b) => b.s - a.s);
    const texts = new Set(found.map((d) => d.text));
    if (texts.size === 1 || scored[0]!.s > 0) out[k] = clip(scored[0]!.d.text);
  }
  return out;
}

/** Both indexes, for tools/lab/rule-notes.json. */
export function buildRuleNotes(root: string): RuleNotes {
  const catalog = buildCatalog(undefined, null);
  return { built: new Date().toISOString().slice(0, 10), usage: buildUsageIndex(root, catalog), docs: buildDocIndex(root, catalog) };
}

export const RULE_NOTES_FILE = 'tools/lab/rule-notes.json';

/** Rewrites tools/lab/rule-notes.json from the source (run before bundling the lab). */
export function writeRuleNotes(root: string = process.cwd()): string {
  const file = join(root, RULE_NOTES_FILE);
  writeFileSync(file, `${JSON.stringify(buildRuleNotes(root), null, 1)}\n`);
  return file;
}

/** `node tools/run-ts.mjs tools/lib/sweep-context.ts` rewrites the notes. */
export function main(): number {
  const file = writeRuleNotes();
  const notes = JSON.parse(readFileSync(file, 'utf8')) as RuleNotes;
  console.log(`${file}: ${Object.keys(notes.usage).length} usage keys, ${Object.keys(notes.docs).length} doc comments; catalog ${buildCatalog(undefined, notes).length} entries`);
  return 0;
}

// ---- History yardsticks -----------------------------------------------------------------------------

/** What really happened, for the war tests (standard history). */
export const HISTORY: Record<'france' | 'soviet', { date: string; text: string }[]> = {
  france: [
    { date: '1940-05-10', text: 'Germany attacks France, Belgium, the Netherlands and Luxembourg' },
    { date: '1940-06-14', text: 'German troops enter Paris (the capital falls)' },
    { date: '1940-06-22', text: 'France signs the armistice at Compiègne (in force 25 June)' },
  ],
  soviet: [
    { date: '1941-06-22', text: 'Germany invades the Soviet Union (Operation Barbarossa)' },
    { date: '1941-09-08', text: 'Leningrad is cut off (the siege begins)' },
    { date: '1941-09-19', text: 'Kyiv falls' },
    { date: '1941-12-05', text: 'The Soviet counter-attack before Moscow begins; the Germans are stopped short of the city' },
    { date: '—', text: 'Moscow never fell' },
  ],
};

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

interface Milestone { id: string; text: string; by: string; from?: string; never?: boolean }

// ---- Noise ------------------------------------------------------------------------------------------

export interface Noise {
  outcome: string;
  label: string;
  unit: string;
  games: number;
  /** Games where it happened (a number, not empty). */
  happened: number;
  missingShare: number;
  mean: number | null;
  sd: number | null;
  /** Half-width of the 90% range of the average with this many repeats. */
  margin90: number | null;
  /** The change the repeats estimate is for. */
  change: number;
  changeText: string;
  /** Repeats per combination to see that change (90% sure, 4 times in 5), counting games independent. */
  repeatsNeeded: number | null;
  explain: string;
}

const Z90 = 1.645, Z80 = 0.842;

function stats(values: number[]): { mean: number; sd: number } {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = n < 2 ? 0 : Math.sqrt(values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1));
  return { mean, sd };
}

const round = (x: number, digits = 2) => Math.round(x * 10 ** digits) / 10 ** digits;

export function noiseOf(outcome: string, info: OutcomeInfo | undefined, records: SweepRecord[]): Noise {
  const label = info?.label ?? outcome;
  const unit = info?.unit ?? '';
  const games = records.length;
  const values = records.map((r) => r.outcomes[outcome]).filter((v): v is number => typeof v === 'number');
  const happened = values.length;
  const yesNo = unit === 'yes=1' || outcome.startsWith('ms.') || outcome === 'inWindow';
  const s = happened > 0 ? stats(values) : null;
  const change = unit === 'days' ? 10 : yesNo ? 0.2 : Math.max(1, round(Math.abs(s?.mean ?? 0) * 0.1, 1));
  const changeText = unit === 'days' ? '10 days' : yesNo ? '20 points of share' : `${change} ${unit || ''} (10% of the average)`.replace(/\s+\(/, ' (');
  const margin = s && happened >= 2 ? (Z90 * s.sd) / Math.sqrt(happened) : null;
  const needed = s ? (s.sd === 0 ? 1 : Math.ceil((2 * (Z90 + Z80) ** 2 * s.sd * s.sd) / (change * change))) : null;
  const shown = (x: number) => (yesNo ? `${Math.round(x * 100)}%` : `${round(x, 1)}${unit === 'days' ? ' days' : ''}`);
  let explain: string;
  if (!s) explain = `Never happened in ${games} baseline games, so its noise is unknown.`;
  else if (s.sd === 0) explain = `Always ${shown(s.mean)} in ${happened} baseline games: no luck seen, so any change shows (check with more repeats).`;
  else explain = `Average ${shown(s.mean)}, give or take ${shown(margin ?? s.sd)} (90%) with ${happened} games; to see a change of ${changeText} play about ${plural(needed ?? 0, 'repeat')} per combination${(needed ?? 0) > 2 ? ' (fewer often do, since every combination uses the same dice)' : ''}.`;
  if (s && happened < games) explain += ` Empty (did not happen) in ${games - happened} of ${games}.`;
  return {
    outcome, label, unit, games, happened, missingShare: games === 0 ? 0 : round(1 - happened / games, 3),
    mean: s ? round(s.mean, 3) : null, sd: s ? round(s.sd, 3) : null, margin90: margin === null ? null : round(margin, 3),
    change, changeText, repeatsNeeded: needed, explain,
  };
}

/** The games the noise is read from: the baseline (combination 0 with no settings), else the first combination. */
export function baselineRecords(records: SweepRecord[]): { records: SweepRecord[]; which: string } {
  const ok = records.filter((r) => !r.error);
  const base = ok.filter((r) => r.combo === 0 && Object.keys(r.values ?? {}).length === 0);
  if (base.length > 0) return { records: base, which: 'the baseline (the rules as they are)' };
  const first = ok.length > 0 ? Math.min(...ok.map((r) => r.combo)) : 0;
  return { records: ok.filter((r) => r.combo === first), which: `combination ${first} (this run had no baseline)` };
}

const MAIN_OUTCOMES: Record<'war' | 'game', string[]> = {
  war: ['fellDays', 'inWindow', 'held3', 'held6', 'lost', 'attackerFormations', 'defenderFormations'],
  game: ['score', 'majorsAlive', 'alarms'],
};

// ---- Comparison with an earlier run -------------------------------------------------------------------

export interface Drift {
  outcome: string;
  before: number | null;
  after: number | null;
  difference: number | null;
  /** How many noise widths apart (standard errors); above 2 is outside noise. */
  z: number | null;
  missingBefore: number;
  missingAfter: number;
  flagged: boolean;
  text: string;
}

function compareBaselines(prev: SweepRecord[], now: SweepRecord[], names: string[]): { drift: Drift[]; sameDice: { compared: number; differing: number } } {
  const drift: Drift[] = [];
  for (const name of names) {
    const a = prev.map((r) => r.outcomes[name]).filter((v): v is number => typeof v === 'number');
    const b = now.map((r) => r.outcomes[name]).filter((v): v is number => typeof v === 'number');
    const ma = a.length ? stats(a) : null, mb = b.length ? stats(b) : null;
    const missA = prev.length ? 1 - a.length / prev.length : 0, missB = now.length ? 1 - b.length / now.length : 0;
    let z: number | null = null;
    if (ma && mb) {
      const se = Math.sqrt((a.length > 1 ? ma.sd ** 2 / a.length : 0) + (b.length > 1 ? mb.sd ** 2 / b.length : 0));
      const d = mb.mean - ma.mean;
      z = se > 0 ? d / se : d === 0 ? 0 : Infinity;
    }
    // A change in how often it happens at all (two shares).
    const pooled = (prev.length + now.length) > 0 ? (prev.length * missA + now.length * missB) / (prev.length + now.length) : 0;
    const seMiss = prev.length && now.length ? Math.sqrt(pooled * (1 - pooled) * (1 / prev.length + 1 / now.length)) : 0;
    const zMiss = seMiss > 0 ? Math.abs(missB - missA) / seMiss : missA === missB ? 0 : Infinity;
    const flagged = (z !== null && Math.abs(z) > 2) || zMiss > 2;
    const text = !ma && !mb ? 'never happened in either run'
      : !ma || !mb ? `happened in ${!ma ? 'this run only' : 'the earlier run only'}`
      : `${round(ma.mean, 2)} → ${round(mb.mean, 2)}${z !== null && Number.isFinite(z) ? ` (${round(Math.abs(z), 1)} noise widths)` : z === Infinity ? ' (no spread: any difference is real)' : ''}`;
    drift.push({ outcome: name, before: ma ? round(ma.mean, 3) : null, after: mb ? round(mb.mean, 3) : null, difference: ma && mb ? round(mb.mean - ma.mean, 3) : null, z: z === null ? null : Number.isFinite(z) ? round(z, 2) : null, missingBefore: round(missA, 3), missingAfter: round(missB, 3), flagged, text: `${text}${Math.abs(missB - missA) > 0.001 ? `; empty ${Math.round(missA * 100)}% → ${Math.round(missB * 100)}%` : ''}` });
  }
  // Same dice: a repeat with the same seed should give the same game if nothing changed.
  const bySeed = new Map(prev.map((r) => [`${r.rep}:${r.seed}`, r]));
  let compared = 0, differing = 0;
  for (const r of now) {
    const p = bySeed.get(`${r.rep}:${r.seed}`);
    if (!p) continue;
    compared++;
    if (names.some((n) => (p.outcomes[n] ?? null) !== (r.outcomes[n] ?? null))) differing++;
  }
  return { drift, sameDice: { compared, differing } };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const specText = (spec: unknown) => (isRange(spec) ? `${spec.min} to ${spec.max}${spec.whole === false ? '' : ' (whole numbers)'}` : Array.isArray(spec) ? spec.map((v) => JSON.stringify(v)).join(', ') : JSON.stringify(spec));

// ---- The context --------------------------------------------------------------------------------------

export interface ContextOptions {
  previous?: { plan: SweepPlan; records: SweepRecord[]; id?: string; rulesFingerprint?: string };
  version?: { game: string; commit: string; built?: string };
  catalog?: RuleEntry[];
  outcomes?: Record<string, OutcomeInfo>;
  /** How many saved worlds a war test's repeats cycle through (the lab: 9 histories; the command-line sweep: `saves`, 4). */
  worlds?: number;
}

/** CONTEXT.md and context.json for a run: everything needed to read its results that the games do not carry. */
export function runContext(plan: SweepPlan, records: SweepRecord[], opts: ContextOptions = {}): { json: Record<string, unknown>; markdown: string } {
  const catalog = opts.catalog ?? buildCatalog();
  const byPath = new Map(catalog.map((e) => [e.path, e]));
  const names = new Set<string>();
  for (const r of records) for (const k of Object.keys(r.outcomes ?? {})) names.add(k);
  let infos = opts.outcomes;
  if (!infos) { try { infos = outcomeInfo(plan, names); } catch { infos = {}; } }
  const md: string[] = [];
  const test = plan.test;
  const warSpec = test.kind === 'war' ? WARS[test.war] : null;

  // What was tested.
  const failed = records.filter((r) => r.error).length;
  const combos = new Set(records.map((r) => r.combo)).size;
  const worlds = opts.worlds ?? (test.kind === 'war' ? test.saves : undefined);
  const how: string[] = [];
  if (test.kind === 'war' && warSpec) {
    how.push(`One war, ${warSpec.attacker} against ${warSpec.defender}, from a saved world on ${warSpec.cut}; each game stops when ${warSpec.defender}'s capital falls or on ${test.until ?? warSpec.until}.`);
    how.push(`The saved worlds were played up to ${warSpec.cut} with the game's normal rules. Settings act only from that day: anything decided before it (armies and factories built, research, alliances, who is at war) is as normal, and rules that only matter earlier do nothing here.`);
    how.push(`Repeat r of every combination starts from the same saved world${worlds ? ` (one of ${worlds}, r mod ${worlds})` : ''} with the same dice, so differences between combinations come from the settings, not luck. Different repeats have different dice and worlds: their spread is the luck.`);
  } else if (test.kind === 'game') {
    const start = test.start ?? '1936';
    how.push(`Whole computer-only games from the ${start} start, ${test.years} years each (${test.mode === 'free' ? 'Free play: no dated history steering' : 'Historical mode: the Timeline anchors steer the computer'}), scored against the history yardsticks.`);
    if (start === '1939') how.push('The 1939 start was made by playing 1936 to 31 August 1939 with the normal rules, so settings act only from 1 September 1939; yardsticks before that are already decided.');
    else how.push('Settings act from the first day.');
    how.push('Repeat r of every combination uses the same dice, so differences between combinations come from the settings, not luck; the spread over repeats is the luck.');
  }
  how.push('Every country plays by the same rule books, so a setting changes both sides of a war, except a country\'s own strategy (rules.strategy.countries.<ID>.…). A value in rules.strategy.default.… reaches only countries whose own file does not set it.');
  md.push(`# Context for "${plan.name}"`, '', plan.description ? `${plan.description}\n` : '', '## What was tested and how', '');
  md.push(`- Test: ${test.kind === 'war' ? `${test.war} war` : `whole game from ${test.start ?? '1936'}`}. ${plural(combos, 'combination')} so far with ${plural(plan.repeats, 'repeat')} each; ${plural(records.length, 'game')} recorded${failed ? ` (${failed} crashed)` : ''}; first seed ${plan.seed ?? 1}; design ${typeof plan.design === 'object' ? `random ${plan.design.random} (seed ${plan.design.seed ?? 1})` : 'grid'}; baseline ${plan.baseline === false ? 'not played' : 'played (combination 0)'}.`);
  for (const h of how) md.push(`- ${h}`);
  md.push('');

  // Yardsticks.
  md.push('## Yardsticks (what history says)', '');
  let yardsticks: Record<string, unknown> = {};
  if (test.kind === 'war' && warSpec) {
    const facts = HISTORY[test.war].map((f) => ({ ...f, dayFromCut: f.date === '—' ? null : daysBetween(warSpec.cut, f.date) }));
    yardsticks = { window: { from: warSpec.from, to: warSpec.to, meaning: 'the capital should fall between these dates (inWindow = 1)' }, history: facts, source: 'standard history' };
    md.push(`The test's window: ${warSpec.defender}'s capital should fall between ${warSpec.from} and ${warSpec.to} (day ${daysBetween(warSpec.cut, warSpec.from)} to ${daysBetween(warSpec.cut, warSpec.to)} from the cut; outcome inWindow).`, '');
    md.push('| Date | Day from cut | What happened |', '|---|---|---|');
    for (const f of facts) md.push(`| ${f.date} | ${f.dayFromCut ?? '—'} | ${f.text} |`);
    md.push('', 'Source: standard history.');
    if (test.war === 'soviet') md.push('', 'Careful: Moscow never fell. A fall inside the window means the Germans did better than they really did; the whole-game yardstick "moscow_holds" counts a fall before June 1942 as a miss. An empty fellDays with deep German gains (held3, held6) is closest to history.');
    else md.push('', 'Paris fell on day 105 after the cut; fellDays near 105 is history, much less is too fast, empty is France holding.');
  } else {
    const ms = (leagueJson as { milestones: Milestone[] }).milestones;
    const start = test.kind === 'game' ? test.start ?? '1936' : '1936';
    const startDate = start === '1939' ? '1939-09-01' : '1936-01-01';
    const lastDate = `${Number(start) + (test.kind === 'game' ? test.years : 0)}-${start === '1939' ? '09-01' : '01-01'}`;
    const rows = ms.map((m) => ({ id: m.id, text: m.text, from: m.from ?? null, by: m.by, never: !!m.never, judged: m.by <= lastDate ? 'yes' : 'no (the game ends first)', decidedBeforeStart: m.by < startDate }));
    const anchors = (anchorsJson as { anchors: { id: string; text: string; country: string; enemy?: string; ideal: string; by: string }[] }).anchors;
    yardsticks = { milestones: rows, anchors: anchors.map((a) => ({ id: a.id, text: a.text, country: a.country, steered: !!a.enemy, ideal: a.ideal, by: a.by })), source: 'data/ai/league.json, data/ai/anchors.json' };
    md.push('Milestones (data/ai/league.json): outcome ms.<id> is 1 when met. Kind "must" happens by its date (and not before "from" when there is one); kind "never" is met when what its test checks does NOT happen before the date (the text says what history did).', '');
    md.push('| id | Yardstick | Kind | Window | Judged |', '|---|---|---|---|---|');
    for (const r of rows) md.push(`| ${r.id} | ${r.text} | ${r.never ? 'never' : 'must'} | ${r.from ? `${r.from} to ` : 'by '}${r.by} | ${r.decidedBeforeStart ? 'before this start' : r.judged} |`);
    md.push('', `Timeline anchors (data/ai/anchors.json) that steer the computer in Historical mode: ${anchors.filter((a) => a.enemy).map((a) => `${a.id} (${a.country}, ideal ${a.ideal})`).join(', ')}.`);
  }
  md.push('');

  // Settings.
  const settings = Object.entries(plan.settings ?? {}).map(([path, spec]) => {
    const entry = byPath.get(path);
    const value = entry?.value ?? lookupRule(path);
    const siblings = catalog.filter((e) => e.path !== path && e.group === entry?.group).slice(0, 8).map((e) => ({ path: e.path, value: e.value, label: e.label }));
    return { path, tried: spec, triedText: specText(spec), normal: value ?? null, known: value !== undefined, file: entry?.file ?? null, label: entry?.label ?? words(path.split('.').pop() ?? path), unit: entry?.unit ?? null, note: entry?.note ?? null, usedIn: entry?.usedIn ?? [], inherited: entry?.inherited ?? false, group: entry?.group ?? null, neighbours: siblings };
  });
  md.push('## Settings tried', '');
  if (settings.length === 0) md.push('None: every game played the rules as they are.');
  for (const s of settings.slice(0, 20)) {
    md.push(`- **${s.label}** \`${s.path}\` — normal ${s.known ? JSON.stringify(s.normal) : 'not set (a new rule nobody reads?)'}${s.unit ? ` (${s.unit === 'thousandths' ? 'thousandths: 1000 = 100%' : s.unit})` : ''}; tried ${s.triedText}. File: ${s.file ?? 'unknown'}${s.inherited ? ' (inherited from data/ai/default.json)' : ''}.${s.usedIn.length ? ` Read in ${s.usedIn.join(', ')}.` : ''}`);
    if (s.note) md.push(`  ${clip(s.note, 240)}`);
  }
  if (settings.length > 20) md.push(`- …and ${settings.length - 20} more in context.json.`);
  md.push('', 'Units: "thousandths" means 1000 = 100% (350 = 35%, or ×0.35, or +35%, as the rule reads it).', '');

  // Noise.
  const base = baselineRecords(records);
  const allNames = [...names].sort();
  const noise = allNames.map((n) => noiseOf(n, infos?.[n], base.records));
  const mainNames = [...new Set([...MAIN_OUTCOMES[test.kind], ...Object.keys(plan.goals ?? {})])].filter((n) => names.has(n));
  md.push('## Noise (luck) in the outcomes', '');
  md.push(`Read from ${base.which}: ${base.records.length} games. The 90% margin is how far the average could be off by luck; "repeats needed" is per combination to see the stated change 4 times in 5 (counting games as independent; the shared dice usually make fewer enough).`, '');
  if (base.records.length === 0) md.push('No finished games yet.');
  else {
    md.push('| Outcome | Average | Spread (sd) | Empty | 90% margin | Change | Repeats needed |', '|---|---|---|---|---|---|---|');
    for (const n of noise.filter((x) => mainNames.includes(x.outcome))) md.push(`| ${n.label} (${n.outcome}) | ${n.mean ?? '—'} | ${n.sd ?? '—'} | ${Math.round(n.missingShare * 100)}% | ${n.margin90 ?? '—'} | ${n.changeText} | ${n.repeatsNeeded ?? '—'} |`);
    md.push('');
    for (const n of noise.filter((x) => mainNames.includes(x.outcome))) md.push(`- ${n.outcome}: ${n.explain}`);
    if (noise.length > mainNames.length) md.push(`- ${noise.length - mainNames.length} more outcomes have their noise in context.json.`);
  }
  md.push('');

  // Drift and comparison.
  let comparison: Record<string, unknown> | null = null;
  if (opts.previous) {
    const prev = opts.previous;
    const sameTest = JSON.stringify(prev.plan.test) === JSON.stringify(plan.test);
    const prevBase = baselineRecords(prev.records);
    const shared = allNames.filter((n) => prev.records.some((r) => n in (r.outcomes ?? {})));
    const { drift, sameDice } = compareBaselines(prevBase.records, base.records, shared);
    const flagged = drift.filter((d) => d.flagged);
    const prevPaths = Object.keys(prev.plan.settings ?? {}), nowPaths = Object.keys(plan.settings ?? {});
    const overlap = nowPaths.filter((p) => prevPaths.includes(p)).map((p) => ({ path: p, before: specText(prev.plan.settings[p]), now: specText(plan.settings[p]) }));
    const rulesChanged = prev.rulesFingerprint ? prev.rulesFingerprint !== RULES_FINGERPRINT : null;
    comparison = { previous: prev.id ?? null, sameTest, rulesChanged, baselineDrift: drift, sameDice, settingsOverlap: overlap, onlyBefore: prevPaths.filter((p) => !nowPaths.includes(p)), onlyNow: nowPaths.filter((p) => !prevPaths.includes(p)) };
    md.push(`## Compared with the earlier run${prev.id ? ` ${prev.id}` : ''}`, '');
    if (!sameTest) md.push('- The earlier run played a different test, so its baseline is not comparable.');
    if (rulesChanged !== null) md.push(`- Rule books: ${rulesChanged ? 'CHANGED since the earlier run (different rules fingerprint).' : 'the same as the earlier run.'}`);
    if (sameDice.compared > 0) md.push(`- Same dice: ${sameDice.compared} baseline games had the same repeat and seed in both runs; ${sameDice.differing} came out differently.${sameDice.differing > 0 ? ' If the rules and saved worlds were the same, that means the game itself (its code) changed.' : ' Nothing changed in the game for these.'}`);
    md.push(flagged.length > 0 ? `- **The baseline moved beyond noise** in ${flagged.length} outcome(s): the game itself changed between the runs, so compare the two runs' combinations with care.` : '- The baseline stayed within noise: the game behaves the same as in the earlier run.');
    for (const d of drift.filter((x) => mainNames.includes(x.outcome) || x.flagged).slice(0, 12)) md.push(`  - ${d.flagged ? '⚠ ' : ''}${d.outcome}: ${d.text}`);
    if (overlap.length) md.push(`- Settings in both runs: ${overlap.map((o) => `\`${o.path}\` (before ${o.before}; now ${o.now})`).join('; ')}.`);
    else md.push('- No setting was tried in both runs.');
    md.push('');
  }

  // Version.
  const fingerprint = valueFingerprint(catalog.filter((e) => !e.inherited).map((e) => [e.path, e.value]));
  const version = { game: opts.version?.game ?? GAME_VERSION, commit: opts.version?.commit ?? 'unknown', built: opts.version?.built ?? null, rulesFingerprint: RULES_FINGERPRINT, catalogFingerprint: fingerprint, catalogSize: catalog.length };
  md.push('## Version', '', `Game ${version.game}, commit ${version.commit}${version.built ? `, built ${version.built}` : ''}. Rule books fingerprint ${version.rulesFingerprint}; catalog values fingerprint ${fingerprint} (${catalog.length} numbers). Two runs with the same fingerprints played the same rules.`, '');

  // How to read.
  md.push('## How to read this export', '');
  md.push('- `summary.md`: read first; the ranking of combinations and what each setting did.');
  md.push('- `dashboard.html`: the charts (open in a browser).');
  md.push('- `results.csv` / `results.jsonl`: one line per game (settings, repeat, seed, every outcome; empty = did not happen).');
  md.push('- `stories/`: the black box of the first repeats of each combination (what each great power did, battles, alarms).');
  md.push('- `plan.json`, `meta.json`: what was asked and how the run went. `CONTEXT.md` / `context.json`: this file, plus the full rule catalog in context.json.');
  md.push('', '## What to ask Claude', '');
  md.push('- "Which settings moved the outcomes beyond the noise, and which did nothing?"');
  md.push('- "Which combination comes closest to history, and is it clearly better than the baseline?"');
  md.push('- "Which numbers in the catalog should the next sweep try, and with how many repeats?"');
  md.push('- "Read the stories of the best and worst combination: why did they differ?"');
  md.push('- "Propose the data file change (file, key, new value) and what to check after it."');

  const markdown = `${md.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').trim()}\n`;
  const json: Record<string, unknown> = {
    plan: { name: plan.name, description: plan.description ?? null, test: plan.test, repeats: plan.repeats, seed: plan.seed ?? 1, design: plan.design ?? 'grid', baseline: plan.baseline !== false, goals: plan.goals ?? {} },
    how, games: records.length, failed, combinations: combos, worlds: worlds ?? null,
    yardsticks, settings, outcomes: infos ?? {}, noise: { from: base.which, games: base.records.length, outcomes: noise },
    comparison, version, catalog,
  };
  return { json, markdown };
}

/** Whether a rule-notes file exists next to the source (the repository) — for tools that want to regenerate it. */
export const ruleNotesPresent = (root: string = process.cwd()) => existsSync(join(root, RULE_NOTES_FILE));

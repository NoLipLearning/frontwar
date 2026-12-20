// The report of a tuning sweep (tools/sweep.ts): a Markdown summary written to be read by Claude
// when refining the rules, a CSV with one row per game, and one self-contained HTML dashboard for a
// person to open by double-clicking. A pure function of the plan and the records: no files, no clock,
// no Math.random (the bootstrap uses its own fixed-seed generator), so the same records always give
// the same report. Floats and square roots are fine here: this is a tool, not the simulation.

import { isRange, type OutcomeInfo, type SweepGoal, type SweepPlan, type SweepRecord } from './sweep-types';

/** A numeric setting with more distinct values than this (a range, or a random design) is grouped into bins. */
const MAX_LEVELS = 8;
const BINS = 5;

export interface SweepReportExtra {
  links?: { label: string; path: string }[];
  notes?: string[];
  /** Settings that do not reach every country they seem to (shown near the top). */
  warnings?: string[];
}

// ---------------------------------------------------------------------------------------------
// Small statistics

const Z90 = 1.645;

function mean(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return xs.length ? s / xs.length : NaN;
}

function sampleVar(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) * (x - m);
  return s / (xs.length - 1);
}

function ci90(xs: number[]): number {
  return xs.length < 2 ? 0 : (Z90 * Math.sqrt(sampleVar(xs))) / Math.sqrt(xs.length);
}

function percentileOf(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[i]!;
}

/** Fixed-seed generator for the bootstrap, so the report is the same every time. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** t statistic for "b differs from a": paired by repeat (same dice) when there are enough pairs, else Welch. */
function tStat(a: Map<number, number>, b: Map<number, number>): { t: number; method: 'paired' | 'welch' } | null {
  const diffs: number[] = [];
  for (const [rep, va] of a) {
    const vb = b.get(rep);
    if (vb !== undefined) diffs.push(vb - va);
  }
  if (diffs.length >= 3) {
    const sd = Math.sqrt(sampleVar(diffs));
    const m = mean(diffs);
    if (sd === 0) return { t: m === 0 ? 0 : Math.sign(m) * Infinity, method: 'paired' };
    return { t: m / (sd / Math.sqrt(diffs.length)), method: 'paired' };
  }
  const xa = [...a.values()];
  const xb = [...b.values()];
  if (xa.length < 2 || xb.length < 2) return null;
  const se = Math.sqrt(sampleVar(xa) / xa.length + sampleVar(xb) / xb.length);
  const d = mean(xb) - mean(xa);
  if (se === 0) return { t: d === 0 ? 0 : Math.sign(d) * Infinity, method: 'welch' };
  return { t: d / se, method: 'welch' };
}

// ---------------------------------------------------------------------------------------------
// Formatting

function fmt(x: number | null | undefined): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '–';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '-∞';
  const a = Math.abs(x);
  if (a >= 1000) return x.toFixed(0);
  if (a >= 100) return x.toFixed(0);
  if (a >= 10) return x.toFixed(1);
  if (a === 0) return '0';
  return x.toFixed(2);
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

function valueKey(v: unknown): string {
  return v === undefined ? '' : JSON.stringify(v);
}

function valueLabel(v: unknown): string {
  if (v === undefined) return 'as is';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && !Number.isInteger(v)) return String(Number(v.toPrecision(4)));
  return JSON.stringify(v);
}

function shortPath(path: string): string {
  const parts = path.split('.');
  return parts.length > 2 ? parts.slice(-2).join('.') : path;
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const sa = valueKey(a);
  const sb = valueKey(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function mdCell(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

// ---------------------------------------------------------------------------------------------
// The analysis, shared by the summary and the dashboard

interface Level {
  key: string;
  value: unknown;
  label: string;
}

interface SettingInfo {
  path: string;
  short: string;
  levels: Level[];
  numeric: boolean;
  /** The level a value belongs to (its own value, or its bin for a range). */
  keyOf: (v: unknown) => string;
  /** True when levels are bins of a range rather than exact values. */
  binned: boolean;
}

interface ComboStats {
  id: number;
  values: Record<string, unknown>;
  baseline: boolean;
  label: string;
  games: number;
  failed: number;
  /** Per outcome: rep -> value, for games where it happened. */
  byRep: Record<string, Map<number, number>>;
  vals: Record<string, number[]>;
  nulls: Record<string, number>;
  mean: Record<string, number | null>;
  ci: Record<string, number>;
  score: number | null;
  lo: number | null;
  hi: number | null;
  /** Clearly better (1) / worse (-1) than the baseline by goal score, or 0. */
  vsBase: number;
  /** Per goal outcome: t against the baseline. */
  t: Record<string, number | null>;
}

interface Analysis {
  outcomeNames: string[];
  /** Goal outcomes and the test's own outcomes (no dot in the name): always shown. */
  mainOutcomes: string[];
  settings: SettingInfo[];
  combos: ComboStats[];
  baseline: ComboStats | null;
  goals: [string, SweepGoal][];
  ranked: ComboStats[];
  eta: Record<string, Record<string, number>>;
  luck: Record<string, number>;
  testMethod: string;
  okGames: number;
  failedGames: number;
  cpu: number;
  repeats: number;
}

function goalWeight(g: SweepGoal): number {
  return g.weight ?? 1;
}

/** Goal score (0-100) of every combination from per-combination means and on-target shares. */
function scoreAll(
  goals: [string, SweepGoal][],
  means: (number | null)[][],
  hits: (number | null)[][],
): (number | null)[] {
  const n = means.length;
  if (!goals.length) return new Array(n).fill(null);
  const totalW = goals.reduce((s, [, g]) => s + goalWeight(g), 0) || 1;
  const out = new Array<number>(n).fill(0);
  goals.forEach(([, g], gi) => {
    const w = goalWeight(g) / totalW;
    if (g.target !== undefined) {
      for (let c = 0; c < n; c++) out[c]! += w * (hits[c]![gi] ?? 0);
      return;
    }
    const present: { c: number; m: number }[] = [];
    for (let c = 0; c < n; c++) {
      const m = means[c]![gi];
      if (m !== null && m !== undefined && !Number.isNaN(m)) present.push({ c, m });
    }
    const sign = g.better === 'lower' ? -1 : 1;
    present.sort((a, b) => sign * (a.m - b.m) || a.c - b.c);
    // Average ranks for ties, then 0 (worst) .. 1 (best).
    let i = 0;
    while (i < present.length) {
      let j = i;
      while (j + 1 < present.length && present[j + 1]!.m === present[i]!.m) j++;
      const r = (i + j) / 2;
      const s = present.length === 1 ? 1 : r / (present.length - 1);
      for (let k = i; k <= j; k++) out[present[k]!.c]! += w * s;
      i = j + 1;
    }
  });
  return out.map((x) => x * 100);
}

function analyse(plan: SweepPlan, outcomes: Record<string, OutcomeInfo>, records: SweepRecord[]): Analysis {
  const outcomeNames = Object.keys(outcomes);
  // Outcomes seen in records but not described still get analysed.
  for (const r of records) for (const k of Object.keys(r.outcomes ?? {})) if (!outcomeNames.includes(k)) outcomeNames.push(k);
  // Goal outcomes first, then the test's own (no dot), then ms.*, then the black-box telemetry.
  const goalNames = new Set(Object.keys(plan.goals ?? {}));
  const rankOf = (o: string) => (goalNames.has(o) ? 0 : !o.includes('.') ? 1 : o.startsWith('ms.') ? 2 : 3);
  const firstSeen = new Map(outcomeNames.map((o, i) => [o, i]));
  outcomeNames.sort((x, y) => rankOf(x) - rankOf(y) || firstSeen.get(x)! - firstSeen.get(y)!);
  const mainOutcomes = outcomeNames.filter((o) => rankOf(o) <= 1);

  const settingPaths = new Set(Object.keys(plan.settings ?? {}));
  for (const r of records) for (const k of Object.keys(r.values ?? {})) settingPaths.add(k);
  const settings: SettingInfo[] = [...settingPaths].sort().map((path) => {
    const spec = plan.settings?.[path];
    const seen = new Map<string, unknown>();
    if (Array.isArray(spec)) for (const v of spec) seen.set(valueKey(v), v);
    for (const r of records) if (r.values && path in r.values) seen.set(valueKey(r.values[path]), r.values[path]);
    const exact = [...seen.values()];
    const allNumbers = exact.length > 0 && exact.every((v) => typeof v === 'number');
    if (allNumbers && exact.length > MAX_LEVELS) {
      // Equal-count (quantile) bins over the values played; each labelled by its span.
      const xs = (exact as number[]).sort((a, b) => a - b);
      const edges: number[] = [];
      for (let b = 1; b < BINS; b++) {
        const e = xs[Math.floor((b * xs.length) / BINS)]!;
        if (!edges.length || e > edges[edges.length - 1]!) edges.push(e);
      }
      const binOf = (v: number) => {
        let i = 0;
        while (i < edges.length && v >= edges[i]!) i++;
        return i;
      };
      const lows: number[] = [];
      const highs: number[] = [];
      for (const v of xs) {
        const i = binOf(v);
        if (lows[i] === undefined) lows[i] = v;
        highs[i] = v;
      }
      const levels = lows.map((lo, i) => ({ key: `bin${i}`, value: (lo + highs[i]!) / 2, label: `${fmt(lo)}–${fmt(highs[i]!)}` }));
      return { path, short: shortPath(path), levels, numeric: true, binned: true, keyOf: (v: unknown) => (typeof v === 'number' ? `bin${binOf(v)}` : valueKey(v)) };
    }
    const levels = [...seen.entries()]
      .map(([key, value]) => ({ key, value, label: valueLabel(value) }))
      .sort((a, b) => compareValues(a.value, b.value) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return { path, short: shortPath(path), levels, numeric: allNumbers, binned: false, keyOf: valueKey };
  });

  const goals = Object.entries(plan.goals ?? {})
    .filter(([name]) => outcomeNames.includes(name))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  // Combinations.
  const comboMap = new Map<number, ComboStats>();
  for (const r of [...records].sort((a, b) => a.combo - b.combo || a.rep - b.rep)) {
    let c = comboMap.get(r.combo);
    if (!c) {
      const values = r.values ?? {};
      const keys = Object.keys(values).sort();
      c = {
        id: r.combo,
        values,
        baseline: keys.length === 0,
        label: keys.length ? keys.map((k) => `${shortPath(k)}=${valueLabel(values[k])}`).join(', ') : 'rules as they are',
        games: 0,
        failed: 0,
        byRep: {},
        vals: {},
        nulls: {},
        mean: {},
        ci: {},
        score: null,
        lo: null,
        hi: null,
        vsBase: 0,
        t: {},
      };
      for (const o of outcomeNames) {
        c.byRep[o] = new Map();
        c.vals[o] = [];
        c.nulls[o] = 0;
      }
      comboMap.set(r.combo, c);
    }
    if (r.error) {
      c.failed++;
      continue;
    }
    c.games++;
    for (const o of outcomeNames) {
      const v = r.outcomes?.[o];
      if (typeof v === 'number' && Number.isFinite(v)) {
        c.vals[o]!.push(v);
        c.byRep[o]!.set(r.rep, v);
      } else c.nulls[o]!++;
    }
  }
  const combos = [...comboMap.values()].sort((a, b) => a.id - b.id);
  for (const c of combos) {
    for (const o of outcomeNames) {
      c.mean[o] = c.vals[o]!.length ? mean(c.vals[o]!) : null;
      c.ci[o] = ci90(c.vals[o]!);
    }
  }
  const baseline = combos.find((c) => c.baseline) ?? null;

  // Goal scores with a bootstrap 90% interval (games resampled within each combination).
  const onTarget = (g: SweepGoal, v: number | null | undefined) =>
    typeof v === 'number' && Math.abs(v - g.target!) <= (g.tolerance ?? 0) ? 1 : 0;
  const gameRows = combos.map((c) => {
    const rows: (number | null)[][] = [];
    for (const r of records) {
      if (r.combo !== c.id || r.error) continue;
      rows.push(goals.map(([o]) => (typeof r.outcomes?.[o] === 'number' ? (r.outcomes[o] as number) : null)));
    }
    return rows;
  });
  const summarise = (rows: (number | null)[][]) => {
    const m: (number | null)[] = [];
    const h: (number | null)[] = [];
    goals.forEach(([, g], gi) => {
      let s = 0;
      let n = 0;
      let hit = 0;
      for (const row of rows) {
        const v = row[gi];
        if (v !== null && v !== undefined) {
          s += v;
          n++;
        }
        if (g.target !== undefined) hit += onTarget(g, v);
      }
      m.push(n ? s / n : null);
      h.push(rows.length ? hit / rows.length : null);
    });
    return { m, h };
  };
  if (goals.length && combos.length) {
    const base = gameRows.map(summarise);
    const scores = scoreAll(goals, base.map((b) => b.m), base.map((b) => b.h));
    const totalGames = gameRows.reduce((s, r) => s + r.length, 0);
    const B = Math.max(50, Math.min(400, Math.floor(4e6 / Math.max(1, totalGames * goals.length))));
    const rand = lcg(20240613);
    const boots: number[][] = combos.map(() => []);
    for (let b = 0; b < B; b++) {
      const sm = gameRows.map((rows) => {
        if (!rows.length) return { m: goals.map(() => null), h: goals.map(() => null) };
        const pick: (number | null)[][] = [];
        for (let i = 0; i < rows.length; i++) pick.push(rows[Math.floor(rand() * rows.length)]!);
        return summarise(pick);
      });
      const s = scoreAll(goals, sm.map((x) => x.m), sm.map((x) => x.h));
      s.forEach((v, ci) => {
        if (v !== null && gameRows[ci]!.length) boots[ci]!.push(v);
      });
    }
    combos.forEach((c, ci) => {
      if (!gameRows[ci]!.length) return;
      c.score = scores[ci] ?? null;
      const sorted = boots[ci]!.sort((a, b) => a - b);
      c.lo = percentileOf(sorted, 0.05);
      c.hi = percentileOf(sorted, 0.95);
    });
  }

  // Against the baseline.
  let paired = 0;
  let welch = 0;
  if (baseline) {
    for (const c of combos) {
      if (c === baseline) continue;
      if (c.lo !== null && c.hi !== null && baseline.lo !== null && baseline.hi !== null) {
        if (c.lo > baseline.hi) c.vsBase = 1;
        else if (c.hi < baseline.lo) c.vsBase = -1;
      }
      for (const [o] of goals.length ? goals : outcomeNames.map((o) => [o])) {
        const t = tStat(baseline.byRep[o as string]!, c.byRep[o as string]!);
        c.t[o as string] = t ? t.t : null;
        if (t?.method === 'paired') paired++;
        else if (t) welch++;
      }
    }
  }
  const testMethod =
    paired >= welch
      ? 'a combination differs from the baseline when their 90% goal-score intervals (bootstrap) do not overlap (▲/▼); an outcome mean is marked * when a paired t-test over the same dice (repeat by repeat) gives |t|>2'
      : 'a combination differs from the baseline when their 90% goal-score intervals (bootstrap) do not overlap (▲/▼); an outcome mean is marked * when a Welch t-test gives |t|>2';

  const ranked = [...combos]
    .filter((c) => c.games > 0)
    .sort((a, b) => (goals.length ? (b.score ?? -1) - (a.score ?? -1) : 0) || a.id - b.id);

  // Main effects (baseline games excluded: they have no value for any setting).
  const eta: Record<string, Record<string, number>> = {};
  const luck: Record<string, number> = {};
  for (const o of outcomeNames) {
    eta[o] = {};
    let sum = 0;
    for (const s of settings) {
      const e = etaSquared(records, s, o);
      eta[o]![s.path] = e;
      sum += e;
    }
    // Luck: the spread between games with identical settings, as a share of the whole spread
    // (baseline left out, as for the main effects). Unlike 1 - sum of eta², this stays right when
    // a random design makes the settings overlap. With nothing varied, everything is luck.
    const within = withinShare(combos.filter((c) => !c.baseline), o);
    luck[o] = settings.length ? (within ?? Math.max(0, 1 - sum)) : 1;
  }

  const ok = records.filter((r) => !r.error);
  return {
    outcomeNames,
    mainOutcomes,
    settings,
    combos,
    baseline,
    goals,
    ranked,
    eta,
    luck,
    testMethod,
    okGames: ok.length,
    failedGames: records.length - ok.length,
    cpu: records.reduce((s, r) => s + (Number.isFinite(r.seconds) ? r.seconds : 0), 0),
    repeats: plan.repeats,
  };
}

/** Within-combination sum of squares over total sum of squares for one outcome, or null if undefined. */
function withinShare(combos: ComboStats[], o: string): number | null {
  const all: number[] = [];
  for (const c of combos) all.push(...c.vals[o]!);
  if (all.length < 2) return null;
  const m = mean(all);
  let total = 0;
  for (const x of all) total += (x - m) * (x - m);
  if (total === 0) return null;
  let within = 0;
  let withReps = 0;
  for (const c of combos) {
    const xs = c.vals[o]!;
    if (xs.length < 2) continue;
    withReps++;
    const cm = mean(xs);
    for (const x of xs) within += (x - cm) * (x - cm);
  }
  if (!withReps) return null;
  return Math.min(1, within / total);
}

function groups(records: SweepRecord[], s: SettingInfo, o: string): Map<string, number[]> {
  const g = new Map<string, number[]>();
  for (const r of records) {
    if (r.error || !r.values || !(s.path in r.values)) continue;
    const v = r.outcomes?.[o];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const k = s.keyOf(r.values[s.path]);
    if (!g.has(k)) g.set(k, []);
    g.get(k)!.push(v);
  }
  return g;
}

/** Finished games at one value of a setting where the outcome never happened. */
function neverCount(records: SweepRecord[], s: SettingInfo, key: string, o: string): number {
  let n = 0;
  for (const r of records) {
    if (r.error || !r.values || !(s.path in r.values) || s.keyOf(r.values[s.path]) !== key) continue;
    const v = r.outcomes?.[o];
    if (typeof v !== 'number' || !Number.isFinite(v)) n++;
  }
  return n;
}

function etaSquared(records: SweepRecord[], s: SettingInfo, o: string): number {
  const g = groups(records, s, o);
  const all: number[] = [];
  for (const xs of g.values()) all.push(...xs);
  if (all.length < 2 || g.size < 2) return 0;
  const m = mean(all);
  let total = 0;
  for (const x of all) total += (x - m) * (x - m);
  if (total === 0) return 0;
  let between = 0;
  for (const xs of g.values()) between += xs.length * (mean(xs) - m) * (mean(xs) - m);
  return between / total;
}

function outcomeLabel(outcomes: Record<string, OutcomeInfo>, o: string): string {
  const info = outcomes[o];
  return info ? `${info.label} (${o}${info.unit ? `, ${info.unit}` : ''})` : o;
}

function goalText(g: SweepGoal): string {
  if (g.target !== undefined) return `target ${g.target}${g.tolerance ? ` ±${g.tolerance}` : ''}`;
  return g.better === 'lower' ? 'lower is better' : 'higher is better';
}

/** The outcome the ranking leans on most: the heaviest goal, else the one settings move most. */
function topOutcome(a: Analysis): string | null {
  if (a.goals.length) {
    return [...a.goals].sort((x, y) => goalWeight(y[1]) - goalWeight(x[1]) || (x[0] < y[0] ? -1 : 1))[0]![0];
  }
  let best: string | null = null;
  let bestLuck = 2;
  for (const o of a.mainOutcomes.length ? a.mainOutcomes : a.outcomeNames) {
    if (a.luck[o]! < bestLuck) {
      bestLuck = a.luck[o]!;
      best = o;
    }
  }
  return best;
}

/** The level (or bin) of a setting whose combinations have the best mean goal score. */
function bestLevelByScore(a: Analysis, s: SettingInfo): { level: Level; score: number } | null {
  if (!a.goals.length) return null;
  let best: { level: Level; score: number } | null = null;
  for (const l of s.levels) {
    const cs = a.combos.filter((c) => c.score !== null && s.path in c.values && s.keyOf(c.values[s.path]) === l.key);
    if (!cs.length) continue;
    const m = mean(cs.map((c) => c.score!));
    if (!best || m > best.score) best = { level: l, score: m };
  }
  return best;
}

/** How much a setting moves the main results (all results when there are no main ones). */
function settingStrength(a: Analysis, path: string): number {
  let m = 0;
  for (const o of a.mainOutcomes.length ? a.mainOutcomes : a.outcomeNames) m = Math.max(m, a.eta[o]?.[path] ?? 0);
  return m;
}

// ---------------------------------------------------------------------------------------------
// CSV

function buildCsv(a: Analysis, records: SweepRecord[]): string {
  const head = ['run', 'combo', 'rep', 'seed', ...a.settings.map((s) => s.path), ...a.outcomeNames, 'seconds', 'error'];
  const lines = [head.map(csvCell).join(',')];
  const sorted = [...records].sort((x, y) => x.combo - y.combo || x.rep - y.rep || (x.run < y.run ? -1 : 1));
  for (const r of sorted) {
    lines.push(
      [
        r.run,
        r.combo,
        r.rep,
        r.seed,
        ...a.settings.map((s) => (r.values && s.path in r.values ? r.values[s.path] : '')),
        ...a.outcomeNames.map((o) => r.outcomes?.[o] ?? null),
        r.seconds,
        r.error ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------
// Markdown summary

function testText(plan: SweepPlan): string {
  const t = plan.test;
  if (!t) return 'unknown';
  if (t.kind === 'war') return `one war (${t.war}${t.until ? ` until ${t.until}` : ''}) from a saved world just before it`;
  return `whole games of ${t.years} year${t.years === 1 ? "" : "s"} from ${t.start ?? '1936'} (${t.mode ?? 'historical'})`;
}

function buildSummary(plan: SweepPlan, outcomes: Record<string, OutcomeInfo>, a: Analysis, records: SweepRecord[], extra?: SweepReportExtra): string {
  const L: string[] = [];
  L.push(`# Sweep: ${plan.name}`);
  L.push('');
  if (plan.description) L.push(plan.description, '');
  L.push(`- Test: ${testText(plan)}`);
  L.push(`- Games: ${a.okGames} played, ${a.failedGames} failed; ${a.combos.length} combinations × ${plan.repeats} repeats (same dice for repeat r in every combination)`);
  L.push(
    `- Settings tried: ${
      a.settings.length
        ? a.settings
            .map((s) =>
              s.binned
                ? `${s.path} (range ${s.levels[0]!.label.split('–')[0]}–${s.levels[s.levels.length - 1]!.label.split('–').pop()}, grouped into ${s.levels.length} bins of equal game count)`
                : `${s.path} (${s.levels.map((l) => l.label).join(', ')})`,
            )
            .join('; ')
        : 'none'
    }`,
  );
  L.push(`- Total processor time: ${fmt(a.cpu / 60)} minutes`);
  if (a.goals.length) L.push(`- Goals: ${a.goals.map(([o, g]) => `${o} ${goalText(g)} (weight ${goalWeight(g)})`).join('; ')}`);
  if (a.settings.some((s) => s.path.startsWith('rules.strategy.scale.'))) L.push('- A setting named rules.strategy.scale.<number> multiplies every country\'s own value of that strategy number (in thousandths: 1000 = as is, 1200 = 20% more), the default file and each country file that sets its own.');
  L.push('');
  if (extra?.warnings?.length) {
    L.push('## Settings that missed the great powers', '', 'Their effects below come from the small countries alone: read them with care.', '');
    for (const w of extra.warnings) L.push(`- ${w}`);
    L.push('');
  }

  if (a.failedGames) {
    const errs = new Map<string, number>();
    for (const r of records) if (r.error) errs.set(r.error.split('\n')[0]!.slice(0, 120), (errs.get(r.error.split('\n')[0]!.slice(0, 120)) ?? 0) + 1);
    L.push('## Failed games', '');
    for (const [e, n] of [...errs.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 5)) L.push(`- ${n}× ${e}`);
    L.push('');
  }

  // Ranking.
  const goalOutcomes = (a.mainOutcomes.length ? a.mainOutcomes : a.outcomeNames).slice(0, 6);
  L.push(a.goals.length ? '## Combination ranking (goal score 0-100, 90% interval)' : '## Combinations (no goals in the plan, so not ranked)');
  L.push('');
  if (a.goals.length) L.push(`Method: ${a.testMethod}.`, '');
  if (!a.ranked.length) L.push('No combination finished a game.', '');
  else {
    const head = ['#', 'combo', ...a.settings.map((s) => s.short), ...(a.goals.length ? ['score'] : []), 'games', ...goalOutcomes];
    L.push(`| ${head.map(mdCell).join(' | ')} |`);
    L.push(`|${head.map(() => '---').join('|')}|`);
    const top = a.ranked.slice(0, 10);
    if (a.baseline && a.baseline.games > 0 && !top.includes(a.baseline)) top.push(a.baseline);
    for (const c of top) {
      const rank = a.ranked.indexOf(c) + 1;
      const mark = c.baseline ? ' (baseline)' : c.vsBase > 0 ? ' ▲' : c.vsBase < 0 ? ' ▼' : '';
      const cells = [
        String(rank),
        String(c.id) + mark,
        ...a.settings.map((s) => (s.path in c.values ? valueLabel(c.values[s.path]) : 'as is')),
        ...(a.goals.length ? [`${fmt(c.score)} [${fmt(c.lo)}–${fmt(c.hi)}]`] : []),
        `${c.games}${c.failed ? ` (+${c.failed} failed)` : ''}`,
        ...goalOutcomes.map((o) => {
          const t = c.t[o];
          const star = t !== null && t !== undefined && Math.abs(t) > 2 ? '*' : '';
          return `${fmt(c.mean[o])}${star}${c.nulls[o] ? ` (${c.nulls[o]} never)` : ''}`;
        }),
      ];
      L.push(`| ${cells.map(mdCell).join(' | ')} |`);
    }
    L.push('');
    if (a.ranked.length > 10) L.push(`(${a.ranked.length - 10} more combinations in the CSV and the dashboard.)`, '');
  }

  // Main effects.
  const orderedSettings = [...a.settings].sort((x, y) => settingStrength(a, y.path) - settingStrength(a, x.path) || (x.path < y.path ? -1 : 1));
  L.push('## Effect of each setting (mean (games) at each value, averaged over the other settings)', '');
  if (!a.settings.length) L.push('No settings were varied.', '');
  else {
    L.push('Strongest first. "Share" is eta², the share of the game-to-game spread that this setting explains. Baseline games are left out here.', '');
    const line = (s: SettingInfo, o: string) => {
      const g = groups(records, s, o);
      const parts = s.levels.map((l) => {
        const xs = g.get(l.key) ?? [];
        const never = neverCount(records, s, l.key, o);
        return `${l.label}: ${fmt(xs.length ? mean(xs) : null)} (${xs.length}${never ? `, never ${never}` : ''})`;
      });
      return `- ${o}: ${parts.join(' · ')} — share ${pct(a.eta[o]![s.path] ?? 0)}`;
    };
    for (const s of orderedSettings) {
      L.push(`### ${s.path} (strongest share ${pct(settingStrength(a, s.path))})`);
      if (s.binned) {
        const best = bestLevelByScore(a, s);
        if (best) L.push(`Best region: ${best.level.label} (mean goal score ${fmt(best.score)} of the combinations there). Narrow the range to around it in the next sweep.`);
      }
      for (const o of a.mainOutcomes) L.push(line(s, o));
      const others = a.outcomeNames
        .filter((o) => !a.mainOutcomes.includes(o))
        .sort((x, y) => (a.eta[y]![s.path] ?? 0) - (a.eta[x]![s.path] ?? 0) || (x < y ? -1 : 1));
      const movers = others.filter((o) => (a.eta[o]![s.path] ?? 0) >= 0.1).slice(0, 8);
      for (const o of movers) L.push(line(s, o));
      if (others.length > movers.length) L.push(`- ${others.length - movers.length} other results moved less than 10%${movers.length < others.filter((o) => (a.eta[o]![s.path] ?? 0) >= 0.1).length ? ' or were left out' : ''}.`);
      L.push('');
    }
  }
  L.push('### Luck (what the settings do not explain)', '');
  L.push('Measured as the spread between games with exactly the same settings (only the dice differ), as a share of all the spread.', '');
  for (const o of a.mainOutcomes.length ? a.mainOutcomes : a.outcomeNames) {
    const happened = a.combos.reduce((s, c) => s + c.vals[o]!.length, 0);
    if (!happened) {
      L.push(`- ${outcomeLabel(outcomes, o)}: never happened in any game.`);
      continue;
    }
    L.push(`- ${pct(a.luck[o]!)} of the spread in ${o} is luck/dice, not settings${a.settings.length ? '' : ' (nothing was varied)'}.`);
  }
  L.push('');

  // Biggest movers among the black-box (telemetry) results.
  const pairs: { s: string; o: string; e: number }[] = [];
  for (const o of a.outcomeNames) {
    if (a.mainOutcomes.includes(o)) continue;
    for (const st of a.settings) pairs.push({ s: st.path, o, e: a.eta[o]![st.path] ?? 0 });
  }
  pairs.sort((x, y) => y.e - x.e || (x.s < y.s ? -1 : x.s > y.s ? 1 : x.o < y.o ? -1 : 1));
  if (pairs.length && pairs[0]!.e > 0) {
    L.push('## Biggest movers among the black-box results', '');
    L.push('The settings that change the background figures most (share of their game-to-game spread), whatever the goals say.', '');
    for (const p of pairs.slice(0, 10)) {
      if (p.e <= 0) break;
      const st = a.settings.find((x) => x.path === p.s)!;
      const g = groups(records, st, p.o);
      const ends = [st.levels[0]!, st.levels[st.levels.length - 1]!].map((l) => `${l.label}: ${fmt(g.get(l.key)?.length ? mean(g.get(l.key)!) : null)}`);
      L.push(`- ${p.s} → ${outcomeLabel(outcomes, p.o)}: share ${pct(p.e)} (${ends.join(' → ')})`);
    }
    L.push('');
  }

  // Interactions.
  const top = topOutcome(a);
  const strong = top
    ? [...a.settings]
        .filter((s) => s.levels.length >= 2)
        .sort((x, y) => (a.eta[top]![y.path] ?? 0) - (a.eta[top]![x.path] ?? 0) || (x.path < y.path ? -1 : 1))
        .slice(0, 3)
    : [];
  if (top && strong.length >= 2) {
    L.push(`## Do settings work together? (cell means of ${o_(outcomes, top)})`, '');
    for (let i = 0; i < strong.length; i++) {
      for (let j = i + 1; j < strong.length; j++) {
        const A = strong[i]!;
        const B = strong[j]!;
        const cell = (la: Level, lb: Level) => {
          const xs: number[] = [];
          for (const r of records) {
            if (r.error || !r.values) continue;
            if (A.keyOf(r.values[A.path]) !== la.key || B.keyOf(r.values[B.path]) !== lb.key) continue;
            const v = r.outcomes?.[top];
            if (typeof v === 'number') xs.push(v);
          }
          return xs.length ? { m: mean(xs), se2: xs.length > 1 ? sampleVar(xs) / xs.length : NaN } : null;
        };
        L.push(`**${A.short} (rows) × ${B.short} (columns)**`, '');
        L.push(`| ${A.short} \\ ${B.short} | ${B.levels.map((l) => mdCell(l.label)).join(' | ')} |`);
        L.push(`|---|${B.levels.map(() => '---').join('|')}|`);
        for (const la of A.levels) L.push(`| ${mdCell(la.label)} | ${B.levels.map((lb) => fmt(cell(la, lb)?.m)).join(' | ')} |`);
        // Effect of A (highest value with data minus lowest value with data) at each level of B,
        // using the same two values of A in every column.
        const usable = A.levels.filter((la) => B.levels.every((lb) => cell(la, lb) !== null));
        const effects: { e: number; se2: number }[] = [];
        if (usable.length >= 2) {
          for (const lb of B.levels) {
            const first = cell(usable[0]!, lb)!;
            const last = cell(usable[usable.length - 1]!, lb)!;
            effects.push({ e: last.m - first.m, se2: first.se2 + last.se2 });
          }
        }
        let verdict = 'not enough cells to judge.';
        if (effects.length >= 2) {
          const span = `${A.short} ${usable[0]!.label}→${usable[usable.length - 1]!.label}: ${effects.map((x) => fmt(x.e)).join(', ')}`;
          // Only a difference between two effects bigger than twice its standard error counts.
          let real = false;
          for (let p = 0; p < effects.length; p++)
            for (let q = p + 1; q < effects.length; q++) {
              const se = Math.sqrt(effects[p]!.se2 + effects[q]!.se2);
              if (Number.isFinite(se) && Math.abs(effects[p]!.e - effects[q]!.e) > 2 * se) real = true;
            }
          const pos = effects.some((x) => x.e > 0);
          const neg = effects.some((x) => x.e < 0);
          const abs = effects.map((x) => Math.abs(x.e));
          const mx = Math.max(...abs);
          const mn = Math.min(...abs);
          if (real && pos && neg) verdict = `INTERACTION: the effect of ${A.short} changes sign across ${B.short} (${span}).`;
          else if (real && mx > 2 * mn) verdict = `INTERACTION: the effect of ${A.short} changes size more than 2× across ${B.short} (${span}).`;
          else if (real) verdict = `Mild interaction: the effect of ${A.short} differs across ${B.short} beyond luck, but by less than 2× (${span}).`;
          else verdict = `No interaction beyond luck: the effect of ${A.short} is about the same at every ${B.short} (${span}).`;
        }
        L.push('', verdict, '');
      }
    }
  }

  // Outcomes that often never happen.
  const nullish = (a.mainOutcomes.length ? a.mainOutcomes : a.outcomeNames).filter((o) => {
    let n = 0;
    let nulls = 0;
    for (const c of a.combos) {
      n += c.games;
      nulls += c.nulls[o]!;
    }
    return n > 0 && nulls / n >= 0.1;
  });
  if (nullish.length) {
    L.push('## Outcomes that often never happened (share of games, top combinations)', '');
    const show = a.ranked.slice(0, 5);
    if (a.baseline && a.baseline.games && !show.includes(a.baseline)) show.push(a.baseline);
    L.push(`| outcome | ${show.map((c) => `combo ${c.id}${c.baseline ? ' (baseline)' : ''}`).join(' | ')} |`);
    L.push(`|---|${show.map(() => '---').join('|')}|`);
    for (const o of nullish) L.push(`| ${o} | ${show.map((c) => (c.games ? pct(c.nulls[o]! / c.games) : '–')).join(' | ')} |`);
    L.push('');
  }

  // Why: each game's verdict from the computer's diary (the first broken link from armies to objective).
  const whys = records.filter((r) => !r.error && r.why);
  if (whys.length) {
    const kind = (w: string) => /first broken link "([^"]+)"/.exec(w)?.[1] ?? (/ fell /.test(w) ? 'objective fell' : /every link looks sound/.test(w) ? 'held, every link sound' : 'other');
    const count = new Map<string, { all: number; base: number }>();
    for (const r of whys) { const k = kind(r.why!); const c = count.get(k) ?? { all: 0, base: 0 }; c.all++; if (r.combo === 0) c.base++; count.set(k, c); }
    const baseGames = whys.filter((r) => r.combo === 0).length;
    L.push('## Why it went the way it did', '', `From the computer's diary of each game (stories/<game>.why.md): the objective fell, or the first link that broke on the way from armies to objective. Read a few of the why reports behind the biggest group before changing a number: a broken link is usually the computer's logic, which no number fixes.`, '');
    L.push(`| Verdict | Games | Share | Rules as they are |`, `|---|---|---|---|`);
    for (const [k, c] of [...count].sort((a, b) => b[1].all - a[1].all || (a[0] < b[0] ? -1 : 1))) L.push(`| ${k} | ${c.all} | ${pct(c.all / whys.length)} | ${baseGames ? `${c.base} of ${baseGames}` : '–'} |`);
    L.push('');
    // Whole games follow several wars: one table per war.
    const WAR_NAMES: Record<string, string> = { 'DEU-FRA': 'Germany against France (Paris)', 'DEU-SUN': 'Barbarossa (Moscow)', 'JPN-CHN': 'Japan in China (Nanking)', 'GBR-DEU': 'Britain and its allies back to Germany (Berlin)' };
    const wars = [...new Set(whys.flatMap((r) => Object.keys(r.whys ?? {})))].sort();
    for (const war of wars.filter((w) => w !== 'DEU-FRA')) {
      const these = whys.filter((r) => r.whys?.[war]);
      const by = new Map<string, { all: number; base: number }>();
      for (const r of these) { const k = kind(r.whys![war]!); const c = by.get(k) ?? { all: 0, base: 0 }; c.all++; if (r.combo === 0) c.base++; by.set(k, c); }
      const base = these.filter((r) => r.combo === 0).length;
      L.push(`### ${WAR_NAMES[war] ?? war}`, '', `| Verdict | Games | Share | Rules as they are |`, `|---|---|---|---|`);
      for (const [k, c] of [...by].sort((a, b) => b[1].all - a[1].all || (a[0] < b[0] ? -1 : 1))) L.push(`| ${k} | ${c.all} | ${pct(c.all / these.length)} | ${base ? `${c.base} of ${base}` : '–'} |`);
      L.push('');
    }
    if (wars.length) L.push(`The first table is Germany against France; each game's why report (stories/<game>.why.md) has a section per war.`, '');
  }

  // Did the computer decide the right things? The decision scorecard (data/ai/decisions.json) over every game.
  const ok = records.filter((r) => !r.error);
  const checks = a.outcomeNames.filter((o) => o.startsWith('dec.') && !o.endsWith('.value') && !o.endsWith('.threshold'));
  if (checks.length) {
    const base = ok.filter((r) => r.combo === 0);
    const rate = (o: string, rs: SweepRecord[]) => {
      const xs = rs.map((r) => r.outcomes?.[o]).filter((v): v is number => typeof v === 'number');
      return xs.length ? { pct: (100 * xs.filter((v) => v === 1).length) / xs.length, n: xs.length } : null;
    };
    const rows = checks.map((o) => ({ o, all: rate(o, ok), base: rate(o, base) })).filter((x) => x.all);
    rows.sort((x, y) => x.all!.pct - y.all!.pct || (x.o < y.o ? -1 : 1));
    L.push('## Decisions the computer made', '', `How often each of the computer's decisions passed its check (data/ai/decisions.json), worst first. These are the reasons behind the yardsticks: a missed capital usually traces to a failed decision here (no main effort against that enemy, no army at the border on day one, an army that would not attack). A check passed in few games whatever the settings is the computer's logic to fix, not a number to tune. Each game's story (stories/<game>.md) has its full scorecard and what the computer saw on five dates.`, '');
    L.push('| Check | Passed (all games) | Games judged | Rules as they are |', '|---|---|---|---|');
    for (const { o, all, base: b } of rows) L.push(`| ${mdCell(outcomes[o]?.label ?? o)} | ${fmt(all!.pct)}% | ${all!.n} | ${b ? `${fmt(b.pct)}%` : '–'} |`);
    L.push('');
  }

  // What the computer did: the diary as numbers, refused orders and alarms, over every game.
  const diaryNames = a.outcomeNames.filter((o) => o.startsWith('diary.'));
  const behaving = ok.filter((r) => r.behaviour);
  if (diaryNames.length || behaving.length) {
    L.push('## What the computer did, across all games', '', `Behaviour, not results: where the computer's armies spent their war days, what happened to their attack orders, which of its orders the rules refused and which design alarms rang. A habit that shows up in most games, whatever the settings, is the computer's logic to fix; one that moves with a setting is listed under "Settings that change behaviour".`, '');
    const avg = (o: string, rs: SweepRecord[]) => { const xs = rs.map((r) => r.outcomes?.[o]).filter((v): v is number => typeof v === 'number'); return xs.length ? mean(xs) : null; };
    const base = ok.filter((r) => r.combo === 0);
    const sides = [...new Set(diaryNames.map((o) => o.split('.')[1]!))].sort();
    for (const c of sides) {
      for (const [part, title] of [['days', `${c}: where its armies' war days went (mean share)`], ['orders', `${c}: what happened to its attack orders (mean share)`]] as const) {
        const names = diaryNames.filter((o) => o.startsWith(`diary.${c}.${part}.`)).map((o) => ({ o, m: avg(o, ok) ?? 0 })).filter((x) => x.m >= 1).sort((x, y) => y.m - x.m || (x.o < y.o ? -1 : 1));
        if (!names.length) continue;
        L.push(`**${title}**`, '', '| | All games | Rules as they are |', '|---|---|---|');
        for (const { o, m } of names) L.push(`| ${mdCell(outcomeLabel(outcomes, o).replace(/^[A-Z_]{3,5}: /, ''))} | ${fmt(m)}% | ${base.length ? `${fmt(avg(o, base))}%` : '–'} |`);
        L.push('');
      }
      const counts = diaryNames.filter((o) => o.startsWith(`diary.${c}.`) && !/\.(days|orders)\./.test(o));
      if (counts.length) L.push(`${c}: ${counts.map((o) => `${outcomeLabel(outcomes, o).replace(/^[A-Z_]{3,5}: /, '')} ${fmt(avg(o, ok))} a game`).join('; ')}.`, '');
    }
    for (const [field, title, unit] of [['refused', 'Orders the rules refused (the computer asked for something it may not do)', 'times'], ['alarms', 'Design alarms', 'days']] as const) {
      const tally = new Map<string, { games: number; total: number }>();
      for (const r of behaving) for (const [k, n] of Object.entries(r.behaviour![field])) { const t = tally.get(k) ?? { games: 0, total: 0 }; t.games++; t.total += n; tally.set(k, t); }
      if (!tally.size) continue;
      L.push(`**${title}**`, '', `| | Games | Share of games | Mean ${unit} in those games |`, '|---|---|---|---|');
      for (const [k, t] of [...tally].sort((x, y) => y[1].games - x[1].games || y[1].total - x[1].total || (x[0] < y[0] ? -1 : 1)).slice(0, 15)) L.push(`| ${mdCell(k)} | ${t.games} | ${pct(t.games / behaving.length)} | ${fmt(t.total / t.games)} |`);
      L.push('');
    }
    const bpairs: { s: string; o: string; e: number }[] = [];
    for (const o of diaryNames) for (const st of a.settings) bpairs.push({ s: st.path, o, e: a.eta[o]?.[st.path] ?? 0 });
    bpairs.sort((x, y) => y.e - x.e || (x.s < y.s ? -1 : x.s > y.s ? 1 : x.o < y.o ? -1 : 1));
    const strongB = bpairs.filter((p) => p.e >= 0.1).slice(0, 10);
    if (strongB.length) {
      L.push('**Settings that change behaviour** (share of the game-to-game spread the setting explains)', '');
      for (const p of strongB) {
        const st = a.settings.find((x) => x.path === p.s)!;
        const g = groups(records, st, p.o);
        const ends = [st.levels[0]!, st.levels[st.levels.length - 1]!].map((l) => `${l.label}: ${fmt(g.get(l.key)?.length ? mean(g.get(l.key)!) : null)}`);
        L.push(`- ${p.s} → ${outcomeLabel(outcomes, p.o)}: share ${pct(p.e)} (${ends.join(' → ')})`);
      }
      L.push('');
    }
  }

  // Next steps.
  L.push('## Next steps', '');
  for (const s of nextSteps(a, outcomes, records)) L.push(`- ${s}`);
  L.push('');

  if (extra?.notes?.length || extra?.links?.length) {
    L.push('## Look closer', '');
    for (const n of extra.notes ?? []) L.push(`- ${n}`);
    for (const l of extra.links ?? []) L.push(`- [${l.label}](${l.path})`);
    L.push('');
  }
  return L.join('\n');
}

function o_(outcomes: Record<string, OutcomeInfo>, o: string): string {
  return outcomeLabel(outcomes, o);
}

function nextSteps(a: Analysis, outcomes: Record<string, OutcomeInfo>, records: SweepRecord[]): string[] {
  const out: string[] = [];
  if (a.failedGames) out.push(`${a.failedGames} game${a.failedGames === 1 ? '' : 's'} crashed: read the errors above before trusting the numbers.`);

  // Best value at the edge of a numeric range.
  for (const s of a.settings) {
    if (!s.numeric || s.levels.length < 3 || out.length >= 5) continue;
    const bestLevel = bestLevelByScore(a, s)?.level ?? null;
    if (!bestLevel) continue;
    const i = s.levels.indexOf(bestLevel);
    if (settingStrength(a, s.path) < 0.02) continue;
    if (s.binned) {
      const edge = i === s.levels.length - 1 ? ' (at the top end: also try beyond it)' : i === 0 ? ' (at the bottom end: also try below it)' : '';
      out.push(`${s.path}: the best region is ${bestLevel.label}${edge}; narrow the range to around it next sweep.`);
    } else if (i === s.levels.length - 1) out.push(`${s.path}: the best value is at the top of the range tried (${bestLevel.label}); try higher.`);
    else if (i === 0) out.push(`${s.path}: the best value is at the bottom of the range tried (${bestLevel.label}); try lower.`);
    else out.push(`${s.path}: the best value is inside the range (${bestLevel.label}); try finer steps around it.`);
  }

  // Settings that do nothing.
  for (const s of a.settings) {
    if (out.length >= 5) break;
    if (a.okGames && settingStrength(a, s.path) < 0.02) out.push(`${s.path} explains under 2% of every main result: drop it from the sweep (or try a much wider range).`);
  }

  // Luck-dominated outcomes.
  const focus = a.goals.length ? a.goals.map(([o]) => o) : a.mainOutcomes;
  for (const o of focus) {
    if (out.length >= 5) break;
    if ((a.luck[o] ?? 0) < 0.5) continue;
    const sds = a.combos.filter((c) => c.vals[o]!.length >= 2).map((c) => Math.sqrt(sampleVar(c.vals[o]!)));
    const ns = a.combos.filter((c) => c.vals[o]!.length >= 1).map((c) => c.vals[o]!.length);
    if (!sds.length || !ns.length) continue;
    const sd = mean(sds);
    const n = Math.round(mean(ns));
    const h = (Z90 * sd) / Math.sqrt(n);
    if (h === 0) continue;
    const unit = outcomes[o]?.unit ? ` ${outcomes[o]!.unit}` : '';
    out.push(
      `Luck dominates ${o} (${pct(a.luck[o]!)} of its spread): with ${n} games per combination its means are ±${fmt(h)}${unit}; about ${4 * n} repeats would give ±${fmt(h / 2)}${unit}.`,
    );
  }

  // Nothing beat the baseline.
  if (out.length < 5 && a.baseline && a.goals.length && a.ranked.length > 1) {
    const better = a.combos.filter((c) => c.vsBase > 0);
    if (!better.length) out.push('No combination is clearly better than the baseline: widen the ranges, try other settings, or add repeats.');
    else {
      const best = a.ranked[0]!;
      if (best !== a.baseline && out.length < 5) out.push(`Combination ${best.id} (${best.label}) beats the baseline beyond luck: confirm it with \`npm run balance -- --quick\` before changing the rule books.`);
    }
  }
  if (!out.length) out.push('Nothing stands out; the settings tried behave as expected.');
  return out.slice(0, 5);
}

// ---------------------------------------------------------------------------------------------
// HTML dashboard

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildHtml(plan: SweepPlan, outcomes: Record<string, OutcomeInfo>, a: Analysis, extra?: SweepReportExtra): string {
  const best = a.ranked.find((c) => !c.baseline) ?? a.ranked[0] ?? null;
  const data = {
    name: plan.name,
    description: plan.description ?? '',
    test: testText(plan),
    repeats: plan.repeats,
    okGames: a.okGames,
    failedGames: a.failedGames,
    cpuMinutes: a.cpu / 60,
    hasGoals: a.goals.length > 0,
    method: a.testMethod,
    settings: a.settings.map((s) => ({ path: s.path, short: s.short, binned: s.binned, levels: s.levels.map((l) => ({ key: l.key, label: l.label })) })),
    outcomes: a.outcomeNames.map((o) => {
      const g = a.goals.find(([n]) => n === o)?.[1];
      return { name: o, label: outcomes[o]?.label ?? o, unit: outcomes[o]?.unit ?? '', note: outcomes[o]?.note ?? '', goal: g ? goalText(g) : '' };
    }),
    combos: a.combos.map((c) => ({
      id: c.id,
      label: c.label,
      baseline: c.baseline,
      keys: Object.fromEntries(a.settings.map((s) => [s.path, s.path in c.values ? s.keyOf(c.values[s.path]) : ''])),
      raw: Object.fromEntries(a.settings.filter((s) => s.binned && typeof c.values[s.path] === 'number').map((s) => [s.path, c.values[s.path]])),
      shown: Object.fromEntries(a.settings.map((s) => [s.path, s.path in c.values ? valueLabel(c.values[s.path]) : 'as is'])),
      games: c.games,
      failed: c.failed,
      score: c.score,
      lo: c.lo,
      hi: c.hi,
      rank: a.ranked.indexOf(c) + 1 || null,
      vsBase: c.vsBase,
      mean: c.mean,
      ci: c.ci,
      nulls: c.nulls,
      t: c.t,
    })),
    games: a.combos.flatMap((c) =>
      a.outcomeNames.length
        ? [...new Set(a.outcomeNames.flatMap((o) => [...c.byRep[o]!.keys()]))].sort((x, y) => x - y).map((rep) => ({
            c: c.id,
            r: rep,
            v: Object.fromEntries(a.outcomeNames.map((o) => [o, c.byRep[o]!.get(rep) ?? null])),
          }))
        : [],
    ),
    eta: a.eta,
    luck: a.luck,
    best: best?.id ?? null,
    main: a.mainOutcomes,
    baseline: a.baseline?.id ?? null,
    links: extra?.links ?? [],
    notes: extra?.notes ?? [],
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sweep: ${escapeHtml(plan.name)}</title>
<style>${CSS}</style>
</head>
<body>
<header>
  <h1>Sweep: <span id="title"></span></h1>
  <p id="desc" class="muted"></p>
  <div id="counts" class="counts"></div>
</header>
<main>
  <section class="card wide">
    <h2>Which combination did best?</h2>
    <p class="muted small" id="rankNote"></p>
    <div class="tablewrap"><table id="rank"></table></div>
  </section>
  <section class="card controls wide">
    <label>Result to look at <select id="pickOutcome"></select></label>
    <label>Setting <select id="pickSetting"></select></label>
    <label>Heatmap across <select id="pickX"></select></label>
    <label>and down <select id="pickY"></select></label>
    <p class="muted small" id="outcomeNote"></p>
  </section>
  <section class="card">
    <h2>What one setting does</h2>
    <p class="muted small">Each dot is one game. The bar is the average with its 90% range: if two ranges do not overlap, the difference is probably not luck.</p>
    <div id="mainChart" class="chart"></div>
  </section>
  <section class="card">
    <h2>Two settings together</h2>
    <p class="muted small">Average result for each pair of values; n = games.</p>
    <div id="heatmap" class="chart"></div>
  </section>
  <section class="card">
    <h2>Rules as they are vs the best combination</h2>
    <p class="muted small">How often each result came up, game by game.</p>
    <div id="hist" class="chart"></div>
  </section>
  <section class="card">
    <h2>What drives each result</h2>
    <p class="muted small">The share of the game-to-game spread that each setting explains; the grey rest is luck (dice).</p>
    <div id="shares" class="chart"></div>
    <button id="sharesAll" type="button" hidden></button>
  </section>
  <section class="card wide" id="closer" hidden>
    <h2>Look closer</h2>
    <ul id="notes"></ul>
  </section>
</main>
<div id="tip" role="tooltip"></div>
<script id="sweep-data" type="application/json">${json}</script>
<script>${CLIENT_JS}</script>
</body>
</html>
`;
}

const CSS = String.raw`
:root { --bg:#1b1d21; --card:#24272d; --line:#3a3e46; --text:#e6e6e6; --muted:#a3a8b2; --accent:#56b4e9; --base:#56b4e9; --best:#e69f00; --good:#5fc79a; --bad:#e0796b; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
header { padding:18px 24px 6px; }
h1 { margin:0 0 4px; font-size:22px; font-weight:600; }
h2 { margin:0 0 6px; font-size:16px; font-weight:600; }
.muted { color:var(--muted); }
.small { font-size:12.5px; margin:0 0 8px; }
.counts { display:flex; flex-wrap:wrap; gap:8px; margin:8px 0 4px; }
.counts span { background:var(--card); border:1px solid var(--line); border-radius:6px; padding:4px 10px; }
.counts b { color:#fff; }
main { display:grid; grid-template-columns:repeat(auto-fit, minmax(520px, 1fr)); gap:14px; padding:10px 24px 30px; }
.card { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:14px 16px; min-width:0; }
.wide { grid-column:1 / -1; }
.controls { display:flex; flex-wrap:wrap; gap:18px; align-items:center; }
.controls label { display:flex; gap:8px; align-items:center; color:var(--muted); }
.controls p { flex-basis:100%; margin:0; }
select { background:#2e3239; color:var(--text); border:1px solid var(--line); border-radius:5px; padding:4px 6px; font:inherit; max-width:340px; }
.tablewrap { overflow:auto; max-height:420px; }
table { border-collapse:collapse; width:100%; font-variant-numeric:tabular-nums; }
th, td { padding:5px 9px; border-bottom:1px solid var(--line); text-align:right; white-space:nowrap; }
th { position:sticky; top:0; background:#2b2f36; cursor:pointer; user-select:none; color:var(--muted); font-weight:600; }
th:hover { color:#fff; }
th.sorted::after { content:" ▾"; } th.sorted.asc::after { content:" ▴"; }
td.l, th.l { text-align:left; }
tr.base td { background:rgba(86,180,233,0.10); }
tr.best td { background:rgba(230,159,0,0.12); }
.up { color:var(--good); } .down { color:var(--bad); }
.chart svg { display:block; width:100%; height:auto; }
.chart .empty { color:var(--muted); padding:30px 0; text-align:center; }
svg text { fill:var(--text); font:12px system-ui, sans-serif; }
svg .axis { stroke:var(--line); }
svg .grid { stroke:#30343b; }
svg .lbl { fill:var(--muted); }
#tip { position:fixed; pointer-events:none; background:#0f1114; color:#fff; border:1px solid var(--line); border-radius:6px; padding:6px 9px; font-size:12.5px; max-width:340px; white-space:pre-line; display:none; z-index:10; }
a { color:var(--accent); }
button { background:#2e3239; color:var(--text); border:1px solid var(--line); border-radius:5px; padding:5px 12px; font:inherit; cursor:pointer; margin-top:8px; }
button:hover { border-color:var(--accent); }
th { white-space:normal; max-width:160px; vertical-align:bottom; }
`;

// The dashboard's own script. Plain ES5-ish JavaScript with no template literals, so it can sit in
// this file as a raw string.
const CLIENT_JS = String.raw`
(function () {
  var D = JSON.parse(document.getElementById('sweep-data').textContent);
  var NS = 'http://www.w3.org/2000/svg';
  var BASE = '#56b4e9', BEST = '#e69f00', DOT = '#8fa3bf';
  var byId = {}; D.combos.forEach(function (c) { byId[c.id] = c; });
  var tip = document.getElementById('tip');

  function fmt(x) {
    if (x === null || x === undefined || isNaN(x)) return '–';
    if (!isFinite(x)) return x > 0 ? '∞' : '-∞';
    var a = Math.abs(x);
    if (a >= 100) return x.toFixed(0);
    if (a >= 10) return x.toFixed(1);
    if (a === 0) return '0';
    return x.toFixed(2);
  }
  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function txt(parent, x, y, s, attrs) {
    var a = attrs || {}; a.x = x; a.y = y;
    var t = el('text', a, parent); t.textContent = s; return t;
  }
  function svg(host, w, h) {
    host.innerHTML = '';
    return el('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, style: 'width:' + w + 'px;max-width:100%' }, host);
  }
  function empty(host, msg) { host.innerHTML = ''; var d = document.createElement('div'); d.className = 'empty'; d.textContent = msg; host.appendChild(d); }
  function tipOn(node, text) { node.setAttribute('data-tip', text); }
  document.addEventListener('mousemove', function (ev) {
    var n = ev.target, t = null;
    while (n && n !== document) { if (n.getAttribute && n.getAttribute('data-tip')) { t = n.getAttribute('data-tip'); break; } n = n.parentNode; }
    if (!t) { tip.style.display = 'none'; return; }
    tip.textContent = t; tip.style.display = 'block';
    var x = ev.clientX + 14, y = ev.clientY + 14;
    if (x + tip.offsetWidth > window.innerWidth - 8) x = ev.clientX - tip.offsetWidth - 10;
    if (y + tip.offsetHeight > window.innerHeight - 8) y = ev.clientY - tip.offsetHeight - 10;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });
  function hash(a, b) { var h = (a * 2654435761 + b * 40503 + 7) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; }
  function stats(xs) {
    var n = xs.length; if (!n) return null;
    var m = 0; xs.forEach(function (x) { m += x; }); m /= n;
    var v = 0; xs.forEach(function (x) { v += (x - m) * (x - m); }); v = n > 1 ? v / (n - 1) : 0;
    return { n: n, mean: m, ci: n > 1 ? 1.645 * Math.sqrt(v) / Math.sqrt(n) : 0 };
  }
  function niceTicks(lo, hi, count) {
    if (!(hi > lo)) { var p = Math.abs(lo) || 1; lo -= p * 0.5; hi += p * 0.5; }
    var step = Math.pow(10, Math.floor(Math.log10((hi - lo) / count)));
    var err = (hi - lo) / count / step;
    if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2;
    var a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, out = [];
    for (var v = a; v <= b + step / 2; v += step) out.push(+v.toFixed(10));
    return { lo: a, hi: b, ticks: out };
  }
  function outcome(name) { for (var i = 0; i < D.outcomes.length; i++) if (D.outcomes[i].name === name) return D.outcomes[i]; return { name: name, label: name, unit: '' }; }
  function unitOf(o) { return o.unit ? ' ' + o.unit : ''; }
  function withUnit(o) { return o.label + (o.unit ? ' (' + o.unit + ')' : ''); }

  // Header
  document.getElementById('title').textContent = D.name;
  document.getElementById('desc').textContent = D.description + (D.description ? ' ' : '') + 'Test: ' + D.test + '.';
  var counts = document.getElementById('counts');
  [['Games played', D.okGames], ['Failed', D.failedGames], ['Combinations', D.combos.length], ['Repeats each', D.repeats], ['Processor time', fmt(D.cpuMinutes) + ' min']].forEach(function (p) {
    var s = document.createElement('span'); s.innerHTML = ''; s.appendChild(document.createTextNode(p[0] + ': '));
    var b = document.createElement('b'); b.textContent = String(p[1]); s.appendChild(b); counts.appendChild(s);
  });

  // Ranking table
  var rankCols = [];
  if (D.hasGoals) rankCols.push({ key: 'rank', label: 'Rank', get: function (c) { return c.rank; } });
  rankCols.push({ key: 'id', label: 'Combination', get: function (c) { return c.id; }, show: function (c) { return c.id + (c.baseline ? ' (as is)' : ''); } });
  D.settings.forEach(function (s) {
    var lab = {}; s.levels.forEach(function (l) { lab[l.key] = l.label; });
    rankCols.push({ key: 's:' + s.path, label: s.short, title: s.path, left: true, get: function (c) { return c.raw && c.raw[s.path] !== undefined ? c.raw[s.path] : c.shown[s.path]; }, show: function (c) { return c.shown[s.path]; } });
  });
  if (D.hasGoals) rankCols.push({ key: 'score', label: 'Goal score', title: 'How well this combination meets the goals, 0 to 100, with its 90% range', get: function (c) { return c.score; },
    show: function (c) { return c.score === null ? '–' : fmt(c.score) + '  [' + fmt(c.lo) + '–' + fmt(c.hi) + ']' + (c.vsBase > 0 ? ' ▲' : c.vsBase < 0 ? ' ▼' : ''); },
    cls: function (c) { return c.vsBase > 0 ? 'up' : c.vsBase < 0 ? 'down' : ''; } });
  rankCols.push({ key: 'games', label: 'Games', get: function (c) { return c.games; }, show: function (c) { return c.games + (c.failed ? ' (+' + c.failed + ' failed)' : ''); } });
  var mainNames = (D.main.length ? D.main : D.outcomes.map(function (o) { return o.name; })).slice(0, 6);
  D.outcomes.filter(function (o) { return mainNames.indexOf(o.name) >= 0; }).forEach(function (o) {
    rankCols.push({ key: 'o:' + o.name, label: o.label, title: o.label + unitOf(o) + (o.goal ? ' — goal: ' + o.goal : '') + (o.note ? '\n' + o.note : ''),
      get: function (c) { return c.mean[o.name]; },
      show: function (c) { var t = c.t[o.name]; return fmt(c.mean[o.name]) + (t !== null && t !== undefined && Math.abs(t) > 2 ? '*' : ''); },
      tip: function (c) { return o.label + ': average ' + fmt(c.mean[o.name]) + unitOf(o) + ' ±' + fmt(c.ci[o.name]) + ' (90%)\nNever happened in ' + c.nulls[o.name] + ' of ' + c.games + ' games' + (c.t[o.name] !== null && c.t[o.name] !== undefined ? '\nDifference from rules as they are: t = ' + fmt(c.t[o.name]) : ''); } });
  });
  var sortKey = D.hasGoals ? 'rank' : 'id', sortAsc = true;
  function drawRank() {
    var t = document.getElementById('rank'); t.innerHTML = '';
    var tr = document.createElement('tr');
    rankCols.forEach(function (col) {
      var th = document.createElement('th'); th.textContent = col.label; if (col.left) th.className = 'l';
      if (col.title) tipOn(th, col.title + '\n(click to sort)'); else tipOn(th, 'Click to sort');
      if (col.key === sortKey) th.className += ' sorted' + (sortAsc ? ' asc' : '');
      th.addEventListener('click', function () { if (sortKey === col.key) sortAsc = !sortAsc; else { sortKey = col.key; sortAsc = col.key === 'rank' || col.key === 'id'; } drawRank(); });
      tr.appendChild(th);
    });
    var thead = document.createElement('thead'); thead.appendChild(tr); t.appendChild(thead);
    var col = rankCols.filter(function (c) { return c.key === sortKey; })[0] || rankCols[0];
    var rows = D.combos.slice().sort(function (a, b) {
      var x = col.get(a), y = col.get(b);
      if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1;
      var r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
      return (sortAsc ? r : -r) || a.id - b.id;
    });
    var tb = document.createElement('tbody');
    rows.forEach(function (c) {
      var r = document.createElement('tr'); if (c.baseline) r.className = 'base'; else if (c.id === D.best) r.className = 'best';
      rankCols.forEach(function (k) {
        var td = document.createElement('td'); var v = k.show ? k.show(c) : k.get(c);
        td.textContent = v === null || v === undefined ? '–' : String(v);
        if (k.left) td.className = 'l'; if (k.cls) td.className += ' ' + k.cls(c);
        if (k.tip) tipOn(td, k.tip(c));
        r.appendChild(td);
      });
      tb.appendChild(r);
    });
    t.appendChild(tb);
  }
  document.getElementById('rankNote').textContent = (D.hasGoals ? 'Goal score: 0 to 100 against the goals of the plan, with its 90% range. ▲ / ▼: clearly better / worse than the rules as they are. * beside an average: different from the rules as they are by more than luck. ' : 'This sweep has no goals, so combinations are not ranked. ') + 'Blue row: the rules as they are. Orange row: the best combination. Click a heading to sort.';
  drawRank();

  // Pickers
  function fill(sel, items, val) {
    sel.innerHTML = '';
    items.forEach(function (it) { var o = document.createElement('option'); o.value = it[0]; o.textContent = it[1]; sel.appendChild(o); });
    if (val !== undefined) sel.value = val;
    sel.disabled = !items.length;
  }
  var pO = document.getElementById('pickOutcome'), pS = document.getElementById('pickSetting'), pX = document.getElementById('pickX'), pY = document.getElementById('pickY');
  var setItems = D.settings.map(function (s) { return [s.path, s.short]; });
  fill(pO, D.outcomes.map(function (o) { return [o.name, o.label + (o.unit ? ' (' + o.unit + ')' : '')]; }));
  // Start on the strongest setting for the first outcome.
  function strongest(o) {
    var best = null, bv = -1;
    D.settings.forEach(function (s) { var e = (D.eta[o] || {})[s.path] || 0; if (e > bv) { bv = e; best = s.path; } });
    return best;
  }
  var firstO = D.outcomes.length ? D.outcomes[0].name : null;
  fill(pS, setItems, firstO ? strongest(firstO) || undefined : undefined);
  var bySt = D.settings.map(function (s) { var m = 0; D.outcomes.forEach(function (o) { m = Math.max(m, (D.eta[o.name] || {})[s.path] || 0); }); return { p: s.path, m: m }; })
    .sort(function (a, b) { return b.m - a.m || (a.p < b.p ? -1 : 1); });
  fill(pX, setItems, bySt.length ? bySt[0].p : undefined);
  fill(pY, setItems, bySt.length > 1 ? bySt[1].p : undefined);

  function gamesOf(pred) { return D.games.filter(pred); }

  // Main effect chart
  function drawMain() {
    var host = document.getElementById('mainChart');
    var o = outcome(pO.value), sp = pS.value;
    if (!D.outcomes.length) return empty(host, 'This sweep recorded no results.');
    var setting = null; D.settings.forEach(function (s) { if (s.path === sp) setting = s; });
    if (setting && setting.binned) return drawScatter(host, o, setting);
    var levels = [];
    if (D.baseline !== null) levels.push({ key: null, label: 'rules as they are', base: true });
    if (setting) setting.levels.forEach(function (l) { levels.push({ key: l.key, label: l.label }); });
    var groups = levels.map(function (l) {
      var xs = gamesOf(function (g) {
        var c = byId[g.c]; if (!c) return false;
        if (l.base) return c.baseline; if (c.baseline) return false;
        return setting && c.keys[setting.path] === l.key;
      }).map(function (g) { return { v: g.v[o.name], g: g }; });
      var vals = xs.filter(function (x) { return x.v !== null && x.v !== undefined; });
      return { l: l, pts: vals, nulls: xs.length - vals.length, st: stats(vals.map(function (x) { return x.v; })) };
    });
    var all = []; groups.forEach(function (g) { g.pts.forEach(function (p) { all.push(p.v); }); });
    if (!all.length) return empty(host, 'No game produced "' + o.label + '" here (it never happened).');
    var W = 560, H = 330, L = 74, R = 14, T = 14, B = 66;
    var s = svg(host, W, H);
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    groups.forEach(function (g) { if (g.st) { lo = Math.min(lo, g.st.mean - g.st.ci); hi = Math.max(hi, g.st.mean + g.st.ci); } });
    var tk = niceTicks(lo, hi, 5);
    function y(v) { return T + (H - T - B) * (1 - (v - tk.lo) / (tk.hi - tk.lo)); }
    tk.ticks.forEach(function (v) { el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }, s); txt(s, L - 6, y(v) + 4, fmt(v), { 'text-anchor': 'end', class: 'lbl' }); });
    yTitle(s, o, T, H - B);
    var plot = clipTo(s, L, T, W - R, H - B);
    var bw = (W - L - R) / groups.length;
    groups.forEach(function (g, i) {
      var cx = L + bw * (i + 0.5);
      var col = g.l.base ? BASE : DOT;
      g.pts.forEach(function (p) {
        var jx = cx + (hash(p.g.c, p.g.r) - 0.5) * Math.min(bw * 0.55, 60);
        var c = el('circle', { cx: jx, cy: y(p.v), r: 2.6, fill: col, 'fill-opacity': 0.35 }, plot);
        tipOn(c, 'Combination ' + p.g.c + ', repeat ' + p.g.r + '\n' + o.label + ': ' + fmt(p.v) + unitOf(o) + '\n' + byId[p.g.c].label);
      });
      if (g.st) {
        var m = g.st.mean, ci = g.st.ci;
        el('line', { x1: cx, x2: cx, y1: y(m - ci), y2: y(m + ci), stroke: '#fff', 'stroke-width': 2 }, plot);
        el('line', { x1: cx - 9, x2: cx + 9, y1: y(m - ci), y2: y(m - ci), stroke: '#fff', 'stroke-width': 2 }, plot);
        el('line', { x1: cx - 9, x2: cx + 9, y1: y(m + ci), y2: y(m + ci), stroke: '#fff', 'stroke-width': 2 }, plot);
        var mk = el('rect', { x: cx - 6, y: y(m) - 6, width: 12, height: 12, fill: g.l.base ? BASE : BEST, stroke: '#111', 'stroke-width': 1 }, plot);
        tipOn(mk, g.l.label + '\nAverage ' + fmt(m) + unitOf(o) + ' ±' + fmt(ci) + ' (90%)\n' + g.st.n + ' games' + (g.nulls ? ', never happened in ' + g.nulls : ''));
      }
      txt(s, cx, H - B + 18, g.l.label.length > 18 ? g.l.label.slice(0, 17) + '…' : g.l.label, { 'text-anchor': 'middle' });
      txt(s, cx, H - B + 36, 'n=' + (g.st ? g.st.n : 0) + (g.nulls ? ', never ' + g.nulls : ''), { 'text-anchor': 'middle', class: 'lbl' });
    });
    el('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'axis' }, s);
    txt(s, L + (W - L - R) / 2, H - 4, setting ? setting.path : 'no settings were varied', { 'text-anchor': 'middle', class: 'lbl' });
  }

  // Scatter for a range setting: every game at its actual value, the binned averages with their
  // 90% ranges, a smoothed trend (local linear fit) and the rules as they are as a dashed line.
  function drawScatter(host, o, setting) {
    var pts = [], base = [];
    D.games.forEach(function (g) {
      var c = byId[g.c], v = g.v[o.name]; if (!c || v === null || v === undefined) return;
      if (c.baseline) { base.push(v); return; }
      if (c.raw && c.raw[setting.path] !== undefined) pts.push({ x: c.raw[setting.path], y: v, g: g, k: c.keys[setting.path] });
    });
    if (!pts.length) return empty(host, 'No game produced "' + o.label + '" here (it never happened).');
    var W = 560, H = 320, L = 74, R = 14, T = 14, B = 58;
    var s = svg(host, W, H);
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; }).concat(base);
    var tx = niceTicks(Math.min.apply(null, xs), Math.max.apply(null, xs), 6), ty = niceTicks(Math.min.apply(null, ys), Math.max.apply(null, ys), 5);
    function X(v) { return L + (W - L - R) * (v - tx.lo) / (tx.hi - tx.lo); }
    function Y(v) { return T + (H - T - B) * (1 - (v - ty.lo) / (ty.hi - ty.lo)); }
    ty.ticks.forEach(function (v) { el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'grid' }, s); txt(s, L - 6, Y(v) + 4, fmt(v), { 'text-anchor': 'end', class: 'lbl' }); });
    tx.ticks.forEach(function (v) { txt(s, X(v), H - B + 16, fmt(v), { 'text-anchor': 'middle', class: 'lbl' }); });
    yTitle(s, o, T, H - B);
    var plot = clipTo(s, L, T, W - R, H - B);
    var bst = stats(base);
    if (bst) {
      var bl = el('line', { x1: L, x2: W - R, y1: Y(bst.mean), y2: Y(bst.mean), stroke: BASE, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, s);
      tipOn(bl, 'Rules as they are: average ' + fmt(bst.mean) + unitOf(o) + ' ±' + fmt(bst.ci) + ' (' + bst.n + ' games)');
      txt(s, W - R - 4, Y(bst.mean) - 5, 'rules as they are', { 'text-anchor': 'end', style: 'fill:' + BASE + ';font-size:11px' });
    }
    pts.forEach(function (p) {
      var c = el('circle', { cx: X(p.x), cy: Y(p.y), r: 2.6, fill: DOT, 'fill-opacity': 0.4 }, plot);
      tipOn(c, 'Combination ' + p.g.c + ', repeat ' + p.g.r + '\n' + setting.short + ' = ' + fmt(p.x) + '\n' + o.label + ': ' + fmt(p.y) + unitOf(o) + '\n' + byId[p.g.c].label);
    });
    // Smoothed trend: local linear fit with tricube weights over the nearest 40% of games.
    var sorted = pts.slice().sort(function (a, b) { return a.x - b.x; });
    var k = Math.max(5, Math.ceil(sorted.length * 0.4)), path = '';
    if (sorted.length >= 5) {
      for (var i = 0; i <= 40; i++) {
        var x0 = tx.lo + (tx.hi - tx.lo) * i / 40;
        if (x0 < sorted[0].x || x0 > sorted[sorted.length - 1].x) continue;
        var d = sorted.map(function (p) { return Math.abs(p.x - x0); }).sort(function (a, b) { return a - b; });
        var h = d[Math.min(k, d.length) - 1] || 1e-9, sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
        sorted.forEach(function (p) { var u = Math.abs(p.x - x0) / h; if (u >= 1) return; var w = Math.pow(1 - u * u * u, 3); sw += w; sx += w * p.x; sy += w * p.y; sxx += w * p.x * p.x; sxy += w * p.x * p.y; });
        if (!sw) continue;
        var den = sw * sxx - sx * sx, yv = den > 1e-12 ? (sy * sxx - sx * sxy + (sw * sxy - sx * sy) * x0) / den : sy / sw;
        path += (path ? 'L' : 'M') + X(x0).toFixed(1) + ' ' + Y(Math.max(ty.lo, Math.min(ty.hi, yv))).toFixed(1);
      }
      if (path) tipOn(el('path', { d: path, fill: 'none', stroke: '#fff', 'stroke-width': 2, 'stroke-opacity': 0.75 }, plot), 'Trend: a smoothed line through the games');
    }
    setting.levels.forEach(function (l) {
      var inBin = pts.filter(function (p) { return p.k === l.key; });
      var st = stats(inBin.map(function (p) { return p.y; })); if (!st) return;
      var cx = X(stats(inBin.map(function (p) { return p.x; })).mean);
      el('line', { x1: cx, x2: cx, y1: Y(st.mean - st.ci), y2: Y(st.mean + st.ci), stroke: BEST, 'stroke-width': 2.5 }, plot);
      var mk = el('rect', { x: cx - 6, y: Y(st.mean) - 6, width: 12, height: 12, fill: BEST, stroke: '#111' }, plot);
      tipOn(mk, setting.short + ' ' + l.label + '\nAverage ' + fmt(st.mean) + unitOf(o) + ' ±' + fmt(st.ci) + ' (90%)\n' + st.n + ' games');
    });
    el('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'axis' }, s);
    txt(s, L + (W - L - R) / 2, H - 22, setting.path, { 'text-anchor': 'middle', class: 'lbl' });
    txt(s, L + (W - L - R) / 2, H - 6, 'orange: average of each fifth of the range, with its 90% range', { 'text-anchor': 'middle', class: 'lbl', style: 'font-size:11px' });
  }

  // A y-axis title that fits beside the plot (full name in its tooltip).
  function yTitle(s, o, top, bottom) {
    var mid = (top + bottom) / 2, room = Math.floor((bottom - top) / 6.6), t = withUnit(o);
    var n = txt(s, 13, mid, t.length > room ? t.slice(0, room - 1) + '…' : t, { transform: 'rotate(-90 13 ' + mid + ')', 'text-anchor': 'middle', class: 'lbl' });
    tipOn(n, withUnit(o));
  }
  var clipN = 0;
  // A group whose drawing is cut off at the plot area, so nothing spills onto the labels.
  function clipTo(s, x1, y1, x2, y2) {
    var id = 'clip' + (++clipN);
    var cp = el('clipPath', { id: id }, el('defs', {}, s));
    el('rect', { x: x1 - 8, y: y1 - 8, width: x2 - x1 + 16, height: y2 - y1 + 8 }, cp);
    return el('g', { 'clip-path': 'url(#' + id + ')' }, s);
  }

  // Heatmap
  function lerp(a, b, t) { return Math.round(a + (b - a) * t); }
  function seq(t) { // dark blue -> teal -> yellow (viridis-like, colour-blind safe)
    var stops = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
    t = Math.max(0, Math.min(1, t)); var i = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1))); var u = t * (stops.length - 1) - i;
    var a = stops[i], b = stops[i + 1];
    return { css: 'rgb(' + lerp(a[0], b[0], u) + ',' + lerp(a[1], b[1], u) + ',' + lerp(a[2], b[2], u) + ')', light: t > 0.55 };
  }
  function drawHeat() {
    var host = document.getElementById('heatmap');
    if (!D.outcomes.length) return empty(host, 'This sweep recorded no results.');
    if (D.settings.length < 1) return empty(host, 'No settings were varied, so there is nothing to compare.');
    var o = outcome(pO.value);
    var sx = null, sy = null;
    D.settings.forEach(function (s) { if (s.path === pX.value) sx = s; if (s.path === pY.value) sy = s; });
    if (!sx) sx = D.settings[0];
    var ylev = sy && sy !== sx ? sy.levels : [{ key: '*', label: 'all' }];
    var cells = [], vals = [];
    ylev.forEach(function (ly, j) {
      sx.levels.forEach(function (lx, i) {
        var xs = gamesOf(function (g) { var c = byId[g.c]; return c && !c.baseline && c.keys[sx.path] === lx.key && (ly.key === '*' || c.keys[sy.path] === ly.key); });
        var v = xs.map(function (g) { return g.v[o.name]; }).filter(function (x) { return x !== null && x !== undefined; });
        var st = stats(v); cells.push({ i: i, j: j, st: st, games: xs.length, lx: lx, ly: ly }); if (st) vals.push(st.mean);
      });
    });
    if (!vals.length) return empty(host, 'No game produced "' + o.label + '" for these settings.');
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var L = 120, T = 10, B = 48, R = 10;
    var cw = Math.max(46, Math.min(110, 450 / sx.levels.length)), ch = Math.max(30, Math.min(56, 250 / ylev.length));
    var W = L + cw * sx.levels.length + R, H = T + ch * ylev.length + B;
    var s = svg(host, Math.max(W, 300), H);
    cells.forEach(function (c) {
      var x = L + c.i * cw, yy = T + c.j * ch;
      var col = c.st ? seq(hi > lo ? (c.st.mean - lo) / (hi - lo) : 0.5) : { css: '#2e3239', light: false };
      var r = el('rect', { x: x + 1, y: yy + 1, width: cw - 2, height: ch - 2, fill: col.css, rx: 3 }, s);
      var tipText = sx.short + ' = ' + c.lx.label + (c.ly.key === '*' ? '' : '\n' + sy.short + ' = ' + c.ly.label) + '\n' + o.label + ': ' + (c.st ? fmt(c.st.mean) + unitOf(o) + ' ±' + fmt(c.st.ci) + ' (90%)' : 'never happened') + '\n' + c.games + ' games';
      tipOn(r, tipText);
      var t1 = txt(s, x + cw / 2, yy + ch / 2 - (ch > 36 ? 2 : -4), c.st ? fmt(c.st.mean) : '–', { 'text-anchor': 'middle', style: 'fill:' + (col.light ? '#111' : '#fff') + ';font-weight:600' });
      tipOn(t1, tipText);
      if (ch > 36) { var t2 = txt(s, x + cw / 2, yy + ch / 2 + 13, 'n=' + (c.st ? c.st.n : 0), { 'text-anchor': 'middle', style: 'fill:' + (col.light ? '#222' : '#ccc') + ';font-size:10.5px' }); tipOn(t2, tipText); }
    });
    sx.levels.forEach(function (l, i) { txt(s, L + i * cw + cw / 2, T + ch * ylev.length + 16, l.label.length > 12 ? l.label.slice(0, 11) + '…' : l.label, { 'text-anchor': 'middle' }); });
    ylev.forEach(function (l, j) { txt(s, L - 8, T + j * ch + ch / 2 + 4, l.label.length > 14 ? l.label.slice(0, 13) + '…' : l.label, { 'text-anchor': 'end' }); });
    tipOn(txt(s, L + (cw * sx.levels.length) / 2, H - 8, sx.short, { 'text-anchor': 'middle', class: 'lbl' }), sx.path);
    if (sy && sy !== sx) { var my = T + (ch * ylev.length) / 2; txt(s, 14, my, sy.short, { transform: 'rotate(-90 14 ' + my + ')', 'text-anchor': 'middle', class: 'lbl' }); }
  }

  // Histogram: baseline vs best
  function drawHist() {
    var host = document.getElementById('hist');
    if (!D.outcomes.length) return empty(host, 'This sweep recorded no results.');
    var o = outcome(pO.value);
    var sets = [];
    if (D.baseline !== null) sets.push({ id: D.baseline, name: 'Rules as they are', col: BASE });
    if (D.best !== null && D.best !== D.baseline) sets.push({ id: D.best, name: 'Best: combination ' + D.best, col: BEST });
    if (!sets.length) return empty(host, 'No finished games to show.');
    sets.forEach(function (st) {
      var gs = gamesOf(function (g) { return g.c === st.id; });
      st.vals = gs.map(function (g) { return g.v[o.name]; }).filter(function (v) { return v !== null && v !== undefined; });
      st.nulls = gs.length - st.vals.length;
    });
    var all = []; sets.forEach(function (st) { all = all.concat(st.vals); });
    if (!all.length) return empty(host, '"' + o.label + '" never happened in these games.');
    var tk = niceTicks(Math.min.apply(null, all), Math.max.apply(null, all), 6);
    var nb = Math.max(5, Math.min(24, Math.ceil(Math.sqrt(all.length) * 1.5)));
    var bwv = (tk.hi - tk.lo) / nb;
    var maxC = 1;
    sets.forEach(function (st) { st.bins = []; for (var i = 0; i < nb; i++) st.bins.push(0); st.vals.forEach(function (v) { var i = Math.min(nb - 1, Math.max(0, Math.floor((v - tk.lo) / bwv))); st.bins[i]++; }); st.bins.forEach(function (c) { if (c > maxC) maxC = c; }); });
    var W = 560, H = 300, L = 46, R = 14, T = 30, B = 44;
    var s = svg(host, W, H);
    function x(v) { return L + (W - L - R) * (v - tk.lo) / (tk.hi - tk.lo); }
    function y(c) { return T + (H - T - B) * (1 - c / maxC); }
    var yt = niceTicks(0, maxC, 4);
    yt.ticks.forEach(function (c) { if (c > maxC) return; el('line', { x1: L, x2: W - R, y1: y(c), y2: y(c), class: 'grid' }, s); txt(s, L - 6, y(c) + 4, String(c), { 'text-anchor': 'end', class: 'lbl' }); });
    sets.forEach(function (st, k) {
      st.bins.forEach(function (c, i) {
        if (!c) return;
        var a = tk.lo + i * bwv, b = a + bwv;
        var r = el('rect', { x: x(a) + 1, y: y(c), width: Math.max(1, x(b) - x(a) - 2), height: H - B - y(c), fill: st.col, 'fill-opacity': 0.55, stroke: st.col, 'stroke-width': 1.2 }, s);
        tipOn(r, st.name + '\n' + fmt(a) + ' to ' + fmt(b) + unitOf(o) + ': ' + c + ' games');
      });
      var ss = stats(st.vals);
      if (ss) { var ml = el('line', { x1: x(ss.mean), x2: x(ss.mean), y1: T - 4, y2: H - B, stroke: st.col, 'stroke-width': 2, 'stroke-dasharray': k ? '6 3' : '' }, s); tipOn(ml, st.name + ' average: ' + fmt(ss.mean) + unitOf(o) + ' ±' + fmt(ss.ci)); }
      var lx = L + k * 250;
      el('rect', { x: lx, y: 6, width: 12, height: 12, fill: st.col, 'fill-opacity': 0.7 }, s);
      txt(s, lx + 18, 16, st.name + ' (' + st.vals.length + ' games' + (st.nulls ? ', never ' + st.nulls : '') + ')');
    });
    el('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'axis' }, s);
    tk.ticks.forEach(function (v) { txt(s, x(v), H - B + 16, fmt(v), { 'text-anchor': 'middle', class: 'lbl' }); });
    txt(s, L + (W - L - R) / 2, H - 6, withUnit(o), { 'text-anchor': 'middle', class: 'lbl' });
  }

  // Share explained
  var PAL = ['#0072b2', '#e69f00', '#009e73', '#cc79a7', '#56b4e9', '#d55e00', '#f0e442'];
  var showAllShares = false;
  var sharesToggle = document.getElementById('sharesAll');
  sharesToggle.addEventListener('click', function () { showAllShares = !showAllShares; drawShares(); });
  function drawShares() {
    var others = D.outcomes.length - D.main.length;
    sharesToggle.hidden = others <= 15;
    sharesToggle.textContent = showAllShares ? 'Show fewer' : 'Show all ' + D.outcomes.length + ' results';
    var host = document.getElementById('shares');
    if (!D.outcomes.length) return empty(host, 'This sweep recorded no results.');
    var rowH = 26, L = 230, R = 46, T = D.settings.length ? 34 : 10, W = 560;
    function explained(o) { var luck = D.luck[o.name]; return 1 - (luck === undefined ? 1 : luck); }
    function byExplained(a, b) { return explained(b) - explained(a) || (a.name < b.name ? -1 : 1); }
    var mains = D.outcomes.filter(function (o) { return D.main.indexOf(o.name) >= 0; }).sort(byExplained);
    var rest = D.outcomes.filter(function (o) { return D.main.indexOf(o.name) < 0; }).sort(byExplained);
    var rows = mains.concat(showAllShares ? rest : rest.slice(0, 15));
    var H = T + rowH * rows.length + 10;
    var s = svg(host, W, H);
    D.settings.forEach(function (st, i) {
      var lx = 10 + (i % 4) * 135, ly = 6 + Math.floor(i / 4) * 0;
      if (i >= 4) return;
      el('rect', { x: lx, y: ly, width: 11, height: 11, fill: PAL[i % PAL.length] }, s);
      txt(s, lx + 16, ly + 10, st.short.length > 18 ? st.short.slice(0, 17) + '…' : st.short, { style: 'font-size:11.5px' });
    });
    if (D.settings.length > 4) txt(s, W - 10, 16, '+' + (D.settings.length - 4) + ' more', { 'text-anchor': 'end', class: 'lbl' });
    var bw = W - L - R;
    rows.forEach(function (o, j) {
      var y = T + j * rowH;
      if (j === mains.length && mains.length && rest.length) el('line', { x1: 10, x2: W - 10, y1: y + 1, y2: y + 1, stroke: '#4a4f58', 'stroke-dasharray': '3 3' }, s);
      tipOn(txt(s, L - 8, y + 16, o.label.length > 34 ? o.label.slice(0, 33) + '…' : o.label, { 'text-anchor': 'end', style: 'font-size:11.5px' }), withUnit(o) + ' — ' + o.name);
      var x = L, sum = 0;
      D.settings.forEach(function (st, i) {
        var e = (D.eta[o.name] || {})[st.path] || 0; sum += e;
        var w = Math.max(0, Math.min(bw - (x - L), e * bw));
        if (w <= 0) return;
        var r = el('rect', { x: x, y: y + 3, width: w, height: rowH - 8, fill: PAL[i % PAL.length] }, s);
        tipOn(r, o.label + '\n' + st.path + ' explains ' + Math.round(e * 100) + '% of the spread');
        x += w;
      });
      var luck = D.luck[o.name];
      var lw = Math.max(0, L + bw - x);
      var r2 = el('rect', { x: x, y: y + 3, width: lw, height: rowH - 8, fill: '#4a4f58' }, s);
      tipOn(r2, o.label + '\nLuck (dice) and everything not varied: ' + Math.round((luck || 0) * 100) + '%');
      txt(s, L + bw + 6, y + 16, Math.round((1 - (luck || 0)) * 100) + '%', { class: 'lbl' });
    });
  }

  function drawAll() {
    var o = outcome(pO.value);
    document.getElementById('outcomeNote').textContent = o.name ? (withUnit(o) + (o.goal ? ' — goal: ' + o.goal : '') + (o.note ? '. ' + o.note : '')) : '';
    drawMain(); drawHeat(); drawHist(); drawShares();
  }
  [pO, pS, pX, pY].forEach(function (p) { p.addEventListener('change', drawAll); });
  drawAll();

  // Notes and links
  if (D.notes.length || D.links.length) {
    var box = document.getElementById('closer'); box.hidden = false;
    var ul = document.getElementById('notes');
    D.notes.forEach(function (n) { var li = document.createElement('li'); li.textContent = n; ul.appendChild(li); });
    D.links.forEach(function (l) { var li = document.createElement('li'); var a = document.createElement('a'); a.href = l.path; a.textContent = l.label; li.appendChild(a); ul.appendChild(li); });
  }
})();
`;

// ---------------------------------------------------------------------------------------------

/** The sweep's report: a Markdown summary for Claude, a CSV of every game and a self-contained dashboard. */
export function sweepReport(
  plan: SweepPlan,
  outcomes: Record<string, OutcomeInfo>,
  records: SweepRecord[],
  extra?: SweepReportExtra,
): { summary: string; html: string; csv: string } {
  // Same records in any order give the same report (sums of floats depend on order).
  records = [...records].sort((x, y) => x.combo - y.combo || x.rep - y.rep || (x.run < y.run ? -1 : x.run > y.run ? 1 : 0));
  const a = analyse(plan, outcomes, records);
  return {
    summary: buildSummary(plan, outcomes, a, records, extra),
    html: buildHtml(plan, outcomes, a, extra),
    csv: buildCsv(a, records),
  };
}

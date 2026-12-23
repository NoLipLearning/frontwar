// The decision scorecard: did the computer decide the right things, not only did the right things
// happen. It listens to the computer's diary (src/sim/diary.ts), watches its orders and looks at the
// map once a day, and at the end scores the checks in data/ai/decisions.json, each a pass or a fail
// with the figure behind it. Read only, like the diary: the game plays out exactly as it would
// without it.
//
// Use: make one `DecisionWatch` per game, hand it to the simulation as a diary (or forward notes to
// it), pass orders to `command` (from GameSession.onCommand), call `day(session)` after every game
// day, then `finish(session.state)`. `values` are plain numbers for the lab: `dec.<C>.<check>` is 1
// or 0, `dec.<C>.<check>.value` the figure, `dec.<check>.threshold` the bar; a check that did not
// apply in this game (the war never came) has no keys at all.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  HOURS_PER_DAY,
  atWar,
  dateFromHour,
  dayFromText,
  holdersOf,
  setDiary,
  sortedIds,
  type Command,
  type DiaryData,
  type GameSession,
  type GameState,
  type LandData,
} from '../../src/sim';
import { computerGame, type World } from './world';

interface Window { country: string; enemy: string; from: string; to: string }
interface PlannedWar { attacker: string; defender: string; from: string; to: string; border?: boolean }
interface Chain { country: string; enemy: string; states: string[]; by: string }

export interface DecisionRules {
  majors: string[];
  mainEffort: { minMilli: number; windows: Window[] };
  wars: { hops: number; minMilli: number; list: PlannedWar[] };
  objectives: { list: Chain[] };
  stability: { mainChangesPerMonth: number; redrawsPerMonth: number; releasesPerMonth: number };
  idle: { hops: number; maxMilli: number; from: Record<string, string> };
  crossings: { list: { country: string; by: string; min: number }[] };
  peace: { until: string };
  execution: { minMilli: number };
  later: Record<string, string>;
}

export function loadDecisionRules(root = process.cwd()): DecisionRules {
  return JSON.parse(readFileSync(join(root, 'data/ai/decisions.json'), 'utf8')) as DecisionRules;
}

/** One line of the scorecard. `pass` is null for a figure that did not apply in this game. */
export interface DecisionRow {
  check: string;
  country: string;
  subject: string;
  pass: boolean | null;
  value: number;
  detail: string;
}

export interface DecisionResult {
  rows: DecisionRow[];
  values: Record<string, number>;
  /** Outcomes beside the decisions: country to the date its capital was first held by an enemy. */
  capitalLost: Record<string, string>;
}

const dateOf = (hour: number) => {
  const d = dateFromHour(hour);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};

export class DecisionWatch {
  private readonly majors: Set<string>;
  private day0 = -1;
  // Main effort: the latest plan of theatres per country, and the day it was noted.
  private main = new Map<string, { enemies: string[]; day: number }>();
  private mainChanges = new Map<string, number>();
  private windowDays = new Map<number, { at: number; hit: number }>();
  // Fronts redrawn and formations released from armies, per country.
  private redraws = new Map<string, number>();
  private releases = new Map<string, number>();
  private warDays = new Map<string, number>();
  // Planned wars: the day each started and its border share.
  private started = new Map<number, { day: number; near: number; of: number }>();
  // Objectives: the days each state was an army's target, per country (runs of days kept by their first).
  private aimed = new Map<string, Map<string, number[]>>();
  // The days each pair of great powers went to war ("A|B", sorted), to judge aims within a war.
  private warStarts = new Map<string, number[]>();
  // Idle formations at war: weekly samples per country.
  private idle = new Map<string, { far: number; all: number; samples: number }>();
  private landings = new Map<string, number[]>();
  private peaces: { day: number; a: string; b: string }[] = [];
  private exec = new Map<string, { units: number; going: number }>();
  // Outcomes beside the decisions: the first day each great power's capital was held by an enemy.
  private capitalLost = new Map<string, number>();

  constructor(private readonly land: LandData, readonly rules: DecisionRules = loadDecisionRules()) {
    this.majors = new Set(rules.majors);
  }

  /** The diary's side: called with every note the computer writes. */
  note(hour: number, country: string, subject: string, code: string, data: DiaryData): void {
    if (!this.majors.has(country)) return;
    const day = Math.floor(hour / HOURS_PER_DAY);
    switch (code) {
      case 'plan.theatres': {
        const enemies = String(data.main).split('+').filter(Boolean).sort();
        const was = this.main.get(country);
        if (was && was.enemies.join('+') !== enemies.join('+')) this.mainChanges.set(country, (this.mainChanges.get(country) ?? 0) + 1);
        this.main.set(country, { enemies, day });
        return;
      }
      case 'army.redraw':
        this.redraws.set(country, (this.redraws.get(country) ?? 0) + 1);
        return;
      case 'off.target': {
        const target = Number(data.target);
        const st = this.land.state[target];
        if (!st) return;
        let m = this.aimed.get(country);
        if (!m) this.aimed.set(country, (m = new Map()));
        // Each run of days aimed at it is kept as [first, last].
        const runs = m.get(st) ?? [];
        if (runs.length === 0 || runs[runs.length - 1]! < day - 1) runs.push(day, day);
        else runs[runs.length - 1] = day;
        m.set(st, runs);
        return;
      }
      case 'plan.landing':
      case 'plan.invasion': {
        const l = this.landings.get(country) ?? [];
        l.push(day);
        this.landings.set(country, l);
        return;
      }
      case 'plan.peace':
        if (this.majors.has(String(data.target))) this.peaces.push({ day, a: country, b: String(data.target) });
        return;
      case 'exec.round': {
        const e = this.exec.get(country) ?? { units: 0, going: 0 };
        e.units += Number(data.units) || 0;
        e.going += (Number(data.attacked) || 0) + (Number(data.fighting) || 0);
        this.exec.set(country, e);
        return;
      }
    }
  }

  /** The orders' side: pass GameSession.onCommand's arguments. */
  command(command: Command, ok: boolean, byComputer: boolean): void {
    if (!ok || !byComputer || command.type !== 'army.release') return;
    const c = (command as { country: string }).country;
    if (this.majors.has(c)) this.releases.set(c, (this.releases.get(c) ?? 0) + 1);
  }

  /**
   * Before the first game day: wars already under way are left out of the war checks (their first
   * day was never seen). Without it, the first `day` does the same for the wars of that day.
   */
  begin(session: GameSession): void {
    const s = session.state;
    this.day0 = Math.floor(s.hour / HOURS_PER_DAY);
    this.rules.wars.list.forEach((w, i) => {
      if (s.countries[w.attacker] && s.countries[w.defender] && atWar(s, w.attacker, w.defender)) this.started.set(i, { day: this.day0 - 1, near: 0, of: 0 });
    });
  }

  /** Once at the end of every game day. */
  day(session: GameSession): void {
    const s = session.state;
    const day = Math.floor(s.hour / HOURS_PER_DAY) - 1;
    if (this.day0 < 0) this.day0 = day;
    const r = this.rules;
    const at = (a: string, b: string) => !!s.countries[a] && !!s.countries[b] && atWar(s, a, b);
    const atAll = (c: string) => s.wars.some((w) => w.startsWith(`${c}|`) || w.endsWith(`|${c}`));
    for (const c of this.majors) if (s.countries[c] && atAll(c)) this.warDays.set(c, (this.warDays.get(c) ?? 0) + 1);
    for (const w of s.wars) {
      const runs = this.warStarts.get(w) ?? [];
      if (runs.length === 0 || runs[runs.length - 1]! < day - 1) runs.push(day, day);
      else runs[runs.length - 1] = day;
      this.warStarts.set(w, runs);
    }

    r.mainEffort.windows.forEach((w, i) => {
      if (day < dayFromText(w.from) || day > dayFromText(w.to) || !at(w.country, w.enemy)) return;
      const d = this.windowDays.get(i) ?? { at: 0, hit: 0 };
      d.at++;
      const m = this.main.get(w.country);
      if (m && day - m.day <= 1 && m.enemies.includes(w.enemy)) d.hit++;
      this.windowDays.set(i, d);
    });

    let holders: string[] | undefined;
    const H = () => (holders ??= holdersOf(s, this.land));
    for (const c of [...this.majors, 'POL']) {
      const cap = s.countries[c]?.capital ?? 0;
      if (this.capitalLost.has(c) || !s.countries[c] || cap === 0) continue;
      const h = H()[cap] ?? c;
      if (h !== c && h !== '' && atWar(s, c, h)) this.capitalLost.set(c, day);
    }
    r.wars.list.forEach((w, i) => {
      if (this.started.has(i) || !at(w.attacker, w.defender)) return;
      // The defender's colonies and subjects count as its ground: Britain's in Asia were Malaya, Hong Kong and Burma.
      const { near, of } = this.nearCount(s, H(), w.attacker, (h) => h === w.defender || (h !== '' && s.countries[h]?.overlord === w.defender), () => false, r.wars.hops);
      this.started.set(i, { day, near, of });
    });

    // Idle formations, weekly: far from any enemy's ground and enemy formations.
    if ((day - this.day0) % 7 === 0) {
      for (const c of sortedIds(s.countries)) {
        if (!this.majors.has(c) || !atAll(c)) continue;
        const from = r.idle.from[c];
        if (from && day < dayFromText(from)) continue;
        const foe = (x: string) => x !== '' && x !== c && atWar(s, c, x);
        const { near, of } = this.nearCount(s, H(), c, foe, foe, r.idle.hops);
        const v = this.idle.get(c) ?? { far: 0, all: 0, samples: 0 };
        v.far += of - near;
        v.all += of;
        v.samples++;
        this.idle.set(c, v);
      }
    }
  }

  /** How many of the country's formations stand within `hops` provinces of ground (or formations) of the enemy. */
  private nearCount(s: GameState, H: string[], country: string, enemyGround: (holder: string) => boolean, enemyUnit: (owner: string) => boolean, hops: number): { near: number; of: number } {
    const land = this.land;
    const dist = new Int8Array(land.neighbours.length).fill(-1);
    let ring: number[] = [];
    for (let q = 1; q < H.length; q++) if (enemyGround(H[q]!)) { dist[q] = 0; ring.push(q); }
    for (const u of Object.values(s.units)) if (enemyUnit(u.owner) && dist[u.province] === -1) { dist[u.province] = 0; ring.push(u.province); }
    for (let d = 1; d <= hops && ring.length > 0; d++) {
      const next: number[] = [];
      for (const q of ring) for (const n of land.neighbours[q]!) if (dist[n] === -1) { dist[n] = d; next.push(n); }
      ring = next;
    }
    let near = 0, of = 0;
    for (const u of Object.values(s.units)) {
      if (u.owner !== country) continue;
      of++;
      if (dist[u.province]! >= 0) near++;
    }
    return { near, of };
  }

  /** The scorecard for the game so far. */
  finish(state: GameState): DecisionResult {
    const r = this.rules;
    const rows: DecisionRow[] = [];
    const lastDay = Math.floor(state.hour / HOURS_PER_DAY) - 1;
    const milli = (n: number, of: number) => (of > 0 ? Math.round((n * 1000) / of) : 0);
    const add = (check: string, country: string, subject: string, pass: boolean | null, value: number, detail: string) => rows.push({ check, country, subject, pass, value, detail });

    // Main effort where history put it.
    r.mainEffort.windows.forEach((w, i) => {
      if (lastDay < dayFromText(w.from)) return;
      const d = this.windowDays.get(i);
      if (!d || d.at === 0) return add('mainEffort', w.country, `${w.enemy}.${w.from.slice(0, 4)}`, null, 0, `not at war with ${w.enemy} between ${w.from} and ${w.to}`);
      const v = milli(d.hit, d.at);
      add('mainEffort', w.country, `${w.enemy}.${w.from.slice(0, 4)}`, v >= r.mainEffort.minMilli, v, `main effort on ${w.enemy} ${d.hit} of ${d.at} days at war, ${w.from} to ${w.to}`);
    });

    // Wars on time, and the army at the border on day one.
    r.wars.list.forEach((w, i) => {
      if (lastDay < dayFromText(w.from)) return;
      const st = this.started.get(i);
      const subject = w.defender;
      if (!st) {
        if (lastDay > dayFromText(w.to)) add('warOnTime', w.attacker, subject, false, -1, `no war with ${w.defender} by ${w.to}`);
        return;
      }
      const late = st.day < dayFromText(w.from) ? st.day - dayFromText(w.from) : st.day > dayFromText(w.to) ? st.day - dayFromText(w.to) : 0;
      const before = st.day < this.day0;
      if (!before) add('warOnTime', w.attacker, subject, late === 0, late, `war with ${w.defender} began ${dateOf(st.day * HOURS_PER_DAY)} (window ${w.from} to ${w.to})`);
      if (w.border !== false && !before) {
        const v = milli(st.near, st.of);
        add('borderDayOne', w.attacker, subject, v >= r.wars.minMilli, v, `${st.near} of ${st.of} formations within ${r.wars.hops} provinces of ${w.defender} on ${dateOf(st.day * HOURS_PER_DAY)}`);
      }
    });

    // Objective chains.
    for (const ch of r.objectives.list) {
      if (lastDay < dayFromText(ch.by) || dayFromText(ch.by) < this.day0) continue;
      const m = this.aimed.get(ch.country) ?? new Map<string, number[]>();
      // The first day it was aimed at while the two were at war.
      const key = ch.country < ch.enemy ? `${ch.country}|${ch.enemy}` : `${ch.enemy}|${ch.country}`;
      const wars = this.warStarts.get(key) ?? [];
      const inWar = (d: number) => { for (let k = 0; k < wars.length; k += 2) if (d >= wars[k]! && d <= wars[k + 1]!) return true; return false; };
      const days = ch.states.map((id) => {
        const runs = m.get(id) ?? [];
        for (let k = 0; k < runs.length; k += 2) for (let d = runs[k]!; d <= runs[k + 1]!; d++) if (inWar(d)) return d;
        return undefined;
      });
      const hit = days.filter((d) => d !== undefined && d <= dayFromText(ch.by)).length;
      const ordered = days.every((d, k) => k === 0 || d === undefined || days[k - 1] === undefined || d >= days[k - 1]!);
      add('objectives', ch.country, ch.enemy, hit === ch.states.length, hit, `${ch.states.map((id, k) => `${id} ${days[k] !== undefined ? dateOf(days[k]! * HOURS_PER_DAY) : 'never'}`).join(', ')}${ordered ? '' : ' (out of order)'}`);
    }

    // Plans stay put, and idle armies, per great power at war.
    for (const c of [...this.majors].sort()) {
      const days = this.warDays.get(c) ?? 0;
      if (days < 30) continue;
      const months = days / 30;
      const per = (n: number) => Math.round(n / months);
      const ch = per(this.mainChanges.get(c) ?? 0), rd = per(this.redraws.get(c) ?? 0), rl = per(this.releases.get(c) ?? 0);
      const st = r.stability;
      add('planStays', c, '', ch <= st.mainChangesPerMonth && rd <= st.redrawsPerMonth && rl <= st.releasesPerMonth, ch, `per month at war: ${ch} main-effort changes (cap ${st.mainChangesPerMonth}), ${rd} fronts redrawn (cap ${st.redrawsPerMonth}), ${rl} releases from armies (cap ${st.releasesPerMonth}); ${days} days at war`);
      const idle = this.idle.get(c);
      if (idle && idle.all > 0) {
        const v = milli(idle.far, idle.all);
        add('idle', c, '', v <= r.idle.maxMilli, v, `${(v / 10).toFixed(0)}% of formation-weeks further than ${r.idle.hops} provinces from any enemy (${idle.samples} weekly looks)`);
      }
      const e = this.exec.get(c);
      if (e && e.units > 0) {
        const v = milli(e.going, e.units);
        add('execution', c, '', v >= r.execution.minMilli, v, `${(v / 10).toFixed(1)}% of formation-rounds attacked when their army was told to go`);
      }
    }

    // Crossings.
    for (const x of r.crossings.list) {
      if (lastDay < dayFromText(x.by)) continue;
      const n = (this.landings.get(x.country) ?? []).filter((d) => d <= dayFromText(x.by)).length;
      add('crossings', x.country, '', n >= x.min, n, `${n} landings ordered by ${x.by} (needs ${x.min})`);
    }

    // No stalemate peace between great powers in the world war.
    const until = dayFromText(r.peace.until);
    const bad = this.peaces.filter((p) => p.day < until);
    add('timerPeace', 'ALL', '', bad.length === 0, bad.length, bad.length ? bad.map((p) => `${p.a}-${p.b} ${dateOf(p.day * HOURS_PER_DAY)}`).join(', ') : 'none');

    const values: Record<string, number> = {};
    for (const row of rows) {
      if (row.pass === null) continue;
      const key = `dec.${row.country}.${row.check}${row.subject ? `.${row.subject}` : ''}`;
      values[key] = row.pass ? 1 : 0;
      values[`${key}.value`] = row.value;
    }
    values['dec.mainEffort.threshold'] = r.mainEffort.minMilli;
    values['dec.borderDayOne.threshold'] = r.wars.minMilli;
    values['dec.idle.threshold'] = r.idle.maxMilli;
    values['dec.execution.threshold'] = r.execution.minMilli;
    values['dec.planStays.threshold'] = r.stability.mainChangesPerMonth;
    const capitalLost: Record<string, string> = {};
    for (const [c, d] of [...this.capitalLost].sort()) {
      capitalLost[c] = dateOf(d * HOURS_PER_DAY);
      values[`dec.${c}.capitalLost.year`] = Math.round((dateFromHour(d * HOURS_PER_DAY).year + (dateFromHour(d * HOURS_PER_DAY).month - 1) / 12) * 100) / 100;
    }
    return { rows, values, capitalLost };
  }
}

const CHECK_NAMES: Record<string, string> = {
  mainEffort: 'Main effort where history put it',
  warOnTime: 'Planned war started in its window',
  borderDayOne: 'Army at the border on day one',
  objectives: 'Objective chain aimed at',
  planStays: 'Plans stay put',
  idle: 'Nobody idle at war',
  execution: 'Armies attack when told to',
  crossings: 'Crossings happen',
  timerPeace: 'No stalemate peace between great powers',
};

/** The scorecard as a Markdown table. */
export function scorecardMarkdown(result: DecisionResult, rules: DecisionRules): string {
  const lines = ['| Check | Country | Against | Result | Figure |', '|---|---|---|---|---|'];
  for (const r of result.rows) lines.push(`| ${CHECK_NAMES[r.check] ?? r.check} | ${r.country} | ${r.subject} | ${r.pass === null ? 'n/a' : r.pass ? 'pass' : '**fail**'} | ${r.detail} |`);
  lines.push('');
  const lost = Object.entries(result.capitalLost);
  lines.push(`Capitals first held by an enemy: ${lost.length ? lost.map(([c, d]) => `${c} ${d}`).join(', ') : 'none'}.`);
  lines.push('');
  lines.push(`Not measured yet: ${Object.entries(rules.later).filter(([k]) => k !== 'note').map(([k, v]) => `${k} (${v})`).join(', ')}.`);
  return lines.join('\n');
}

/** Pass rates of each check across games, for a study summary. */
export function passRates(results: DecisionResult[]): { key: string; passed: number; of: number }[] {
  const m = new Map<string, { passed: number; of: number }>();
  for (const res of results) for (const r of res.rows) {
    if (r.pass === null) continue;
    const key = `${r.check} ${r.country}${r.subject ? ` ${r.subject}` : ''}`;
    const v = m.get(key) ?? { passed: 0, of: 0 };
    v.of++;
    if (r.pass) v.passed++;
    m.set(key, v);
  }
  return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, v]) => ({ key, ...v }));
}

export interface DecisionGameParams { seed: number; start: '1936' | '1939'; until: string }
export interface DecisionGame { seed: number; until: string; result: DecisionResult; markdown: string }

/** One computer-only game played with the decision watch on, for `npm run decisions`. */
export function playDecisionGame(world: World, p: DecisionGameParams, log: (line: string) => void = () => {}): DecisionGame {
  const session = computerGame(world, p.seed, p.start);
  const watch = new DecisionWatch(world.land);
  session.onCommand = (c, ok, byComputer) => watch.command(c, ok, byComputer);
  const end = dayFromText(p.until) * HOURS_PER_DAY;
  watch.begin(session);
  setDiary(watch);
  try {
    let month = -1;
    while (session.state.hour < end) {
      session.advance(HOURS_PER_DAY);
      watch.day(session);
      const d = dateFromHour(session.state.hour);
      if (d.month !== month && d.month % 6 === 1) { month = d.month; log(`${d.year}-${String(d.month).padStart(2, '0')}`); }
    }
  } finally {
    setDiary(null);
  }
  const result = watch.finish(session.state);
  return { seed: p.seed, until: p.until, result, markdown: scorecardMarkdown(result, watch.rules) };
}

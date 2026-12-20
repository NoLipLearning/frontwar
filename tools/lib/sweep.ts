// The tuning sweep's runner: turns a plan into games (every combination of settings × repeats),
// plays one game in this process, and keeps the results. tools/sweep.ts runs many of these at once.
//
// Same dice for every combination: game number r of every combination starts from the same saved
// world and the same dice, so a difference between two combinations is the settings, not luck
// ("common random numbers"). Repeats differ in their dice, so the spread over repeats shows luck.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { RULES } from '../../src/game/setup';
import { GameSession, HOURS_PER_DAY, atWar, dateFromHour, dayFromText, loadGame, sortedIds, type GameState } from '../../src/sim';
import { playLeagueGame, passed, type LeagueBook } from '../league';
import { WARS, applySets, savedWorld, type QuickWar } from './quick';
import { Telemetry, describeTelemetryOutcome, storyDigest, type GameStory } from './telemetry';
import { isRange, type OutcomeInfo, type SweepCombo, type SweepPlan, type SweepRecord } from './sweep-types';
import leagueJson from '../../data/ai/league.json';
import { sweepReport } from './sweep-report';
import { computerGame, type World } from './world';
import { describeDiaryMeasure, watchWhy } from './why';

const LEAGUE = leagueJson as unknown as LeagueBook;

/** The great powers whose black box is recorded in every game. */
export const WATCHED = ['DEU', 'FRA', 'GBR', 'ITA', 'JPN', 'POL', 'SUN', 'USA'];
/** Full black-box stories are kept for the first few repeats of each combination only (digests for every game). */
export const STORY_REPEATS = 2;
/** Default number of different saved worlds a war test starts from. */
export const DEFAULT_SAVES = 4;
/** The history yardsticks of the road to war (a game stopped by `until`): what had to happen between 1936 and 1 September 1939. */
export const PEACE_MILESTONES = ['ethiopia', 'china_war', 'beijing', 'anschluss', 'nanking', 'no_early_world_war', 'bohemia', 'german_soviet_treaty', 'poland_war', 'spain_ends', 'spain_nationalists_win'];

export function checkPlan(plan: SweepPlan): void {
  if (!plan.name || !/^[\w.-]+$/.test(plan.name)) throw new Error('The plan needs a "name" of letters, digits, - or _ (it names the results folder).');
  if (!plan.test || (plan.test.kind !== 'war' && plan.test.kind !== 'game')) throw new Error('The plan needs a "test": {"kind": "war", "war": "france"} or {"kind": "game", "years": 4}.');
  if (plan.test.kind === 'war' && !WARS[plan.test.war]) throw new Error('A war test needs "war": "france" or "soviet".');
  if (plan.test.kind === 'game' && !(Number.isInteger(plan.test.years) && plan.test.years > 0)) throw new Error('A game test needs "years", a whole number above 0.');
  if (!Number.isInteger(plan.repeats) || plan.repeats < 1) throw new Error('"repeats" must be a whole number of at least 1.');
  for (const [path, values] of Object.entries(plan.settings ?? {})) {
    if (!/^(rules|land)\./.test(path)) throw new Error(`Setting "${path}" must start with rules. or land.`);
    if (isRange(values)) {
      if (!(values.min < values.max)) throw new Error(`Setting "${path}": "min" must be below "max".`);
      if ((plan.design ?? 'grid') === 'grid') throw new Error(`Setting "${path}" is a range, so the plan needs "design": {"random": N}.`);
    } else if (!Array.isArray(values) || values.length === 0) throw new Error(`Setting "${path}" needs a list of values to try, or a range {"min": a, "max": b}.`);
  }
}

/** Checks every setting path names a rule that exists, so a typo does not quietly play the same game a thousand times. */
export function checkPaths(plan: SweepPlan, world: World): string[] {
  const roots: Record<string, unknown> = { rules: RULES, land: world.land };
  const problems: string[] = [];
  for (const path of Object.keys(plan.settings ?? {})) {
    const exists = (parts: string[]) => {
      let at: unknown = roots[parts[0]!];
      for (const key of parts.slice(1)) {
        if (at === null || typeof at !== 'object' || !(key in (at as object))) return key;
        at = (at as Record<string, unknown>)[key];
      }
      return null;
    };
    const parts = path.split('.');
    const missing = exists(parts);
    if (missing === null) continue;
    // A country's strategy file only lists what differs from the default one; the rest is merged in
    // (strategyFor), so rules.strategy.countries.DEU.x is a real rule when rules.strategy.default.x is.
    if (parts[1] === 'strategy' && parts[2] === 'countries' && parts.length > 4 && exists(['rules', 'strategy', 'default', ...parts.slice(4)]) === null) continue;
    problems.push(`${path}: there is no "${missing}" here, so this setting would add a new rule nobody reads`);
  }
  return problems;
}

/** Every combination to play, baseline first. */
export function combos(plan: SweepPlan): SweepCombo[] {
  const paths = Object.keys(plan.settings ?? {}).sort();
  const design = plan.design ?? 'grid';
  let picked: Record<string, unknown>[];
  if (paths.length === 0) picked = [];
  else if (design === 'grid') {
    picked = [{}];
    for (const path of paths) picked = picked.flatMap((g) => (plan.settings[path] as unknown[]).map((v) => ({ ...g, [path]: v })));
  } else {
    // A fixed random draw (the same plan always picks the same combinations).
    let x = (design.seed ?? 1) >>> 0 || 1;
    const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
    const shuffled = (n: number) => { const o = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = next() % (i + 1); [o[i], o[j]] = [o[j]!, o[i]!]; } return o; };
    const n = design.random;
    const lists = paths.filter((p) => !isRange(plan.settings[p]));
    const gridSize = lists.reduce((m, p) => m * (plan.settings[p] as unknown[]).length, 1);
    if (lists.length === paths.length) {
      // Lists only: that many distinct combinations from the grid (or all of it).
      if (n >= gridSize) return combos({ ...plan, design: 'grid' });
      const grid = combos({ ...plan, design: 'grid', baseline: false }).map((c) => c.values);
      picked = shuffled(grid.length).slice(0, n).sort((a, b) => a - b).map((i) => grid[i]!);
      const out: SweepCombo[] = [];
      if (plan.baseline !== false) out.push({ id: 0, values: {} });
      for (const values of picked) out.push({ id: out.length, values });
      return out;
    }
    // Latin hypercube: each setting's range (or list) is cut into n slices, every slice used once,
    // the slices of different settings paired at random. Even coverage with few games.
    picked = Array.from({ length: n }, () => ({}));
    for (const path of paths) {
      const spec = plan.settings[path]!;
      const order = shuffled(n);
      for (let k = 0; k < n; k++) {
        const slice = order[k]!;
        let value: unknown;
        if (isRange(spec)) {
          const u = (slice + (next() % 1000) / 1000) / n;
          const raw = spec.min + u * (spec.max - spec.min);
          value = spec.whole === false ? Math.round(raw * 1000) / 1000 : Math.round(raw);
        } else value = spec[Math.floor((slice * spec.length) / n)];
        picked[k]![path] = value;
      }
    }
    // Lists alone can repeat a combination: keep each once.
    const seen = new Set<string>();
    picked = picked.filter((c) => { const key = JSON.stringify(c); if (seen.has(key)) return false; seen.add(key); return true; });
  }
  const out: SweepCombo[] = [];
  if (plan.baseline !== false || picked.length === 0) out.push({ id: 0, values: {} });
  for (const values of picked) out.push({ id: out.length, values });
  return out;
}

export interface SweepGame { run: string; combo: number; values: Record<string, unknown>; rep: number; seed: number }

export function games(plan: SweepPlan): SweepGame[] {
  const first = plan.seed ?? 1;
  return combos(plan).flatMap((c) => Array.from({ length: plan.repeats }, (_, rep) => ({ run: `${c.id}#${rep}`, combo: c.id, values: c.values, rep, seed: first + rep })));
}

/** Which of the games a shard "K/N" plays (K from 1). */
export function shardOf(list: SweepGame[], shard: string | undefined): SweepGame[] {
  if (!shard) return list;
  const m = /^(\d+)\/(\d+)$/.exec(shard);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) throw new Error('--shard must look like 3/10');
  const k = Number(m[1]) - 1, n = Number(m[2]);
  return list.filter((_, i) => i % n === k);
}

export function outcomeInfo(plan: SweepPlan, names: Iterable<string>): Record<string, OutcomeInfo> {
  const war = plan.test.kind === 'war' ? WARS[plan.test.war] : null;
  const fixed: Record<string, OutcomeInfo> = war
    ? {
        fellDays: { label: `Days until ${war.defender}'s capital fell`, unit: 'days', note: 'counted from the cut date; empty when it held' },
        inWindow: { label: 'Capital fell in the history window', unit: 'yes=1', note: `${war.from} to ${war.to}` },
        capitalHeld: { label: `${war.defender}'s capital never fell`, unit: 'yes=1', note: `held to the end of the test (${war.until})` },
        held3: { label: `${war.defender} provinces held by ${war.attacker} after 3 months`, unit: 'provinces' },
        held6: { label: `${war.defender} provinces held by ${war.attacker} after 6 months`, unit: 'provinces' },
        lost: { label: `${war.attacker} provinces held by ${war.defender} at the end`, unit: 'provinces' },
        attackerFormations: { label: `${war.attacker} formations at the end`, unit: 'formations' },
        defenderFormations: { label: `${war.defender} formations at the end`, unit: 'formations' },
      }
    : {
        score: { label: 'History score', unit: '%', note: 'share of the yardsticks met that the game ran long enough to judge' },
        majorsAlive: { label: 'Great powers still standing', unit: 'countries' },
        alarms: { label: 'Sanity alarms (bugs)', unit: 'alarms' },
        worldAlarm: { label: 'World tension (Alarm) on the last day', unit: '%', note: '0 calm, 100 the brink of world war; history: high in 1939' },
      };
  const out: Record<string, OutcomeInfo> = {};
  const book = plan.test.kind === 'game' ? LEAGUE : null;
  for (const name of [...names].sort()) {
    if (fixed[name]) out[name] = fixed[name]!;
    else if (name.startsWith('ms.') && book) {
      const m = book.milestones.find((x) => `ms.${x.id}` === name);
      out[name] = { label: m ? `${m.never ? 'Did not: ' : ''}${m.text}` : name, unit: 'yes=1', note: m ? `${m.from ? `${m.from} to ` : 'by '}${m.by}` : undefined };
    } else if (/^[A-Z]{3}\.states$/.test(name)) out[name] = { label: `${name.slice(0, 3)} states owned at the end`, unit: 'states' };
    else if (/^[A-Z]{3}\.capitalFell$/.test(name)) out[name] = { label: `${name.slice(0, 3)}: year its capital first fell to an enemy`, unit: 'year', note: 'two decimals: 1940.45 is mid-June 1940; empty = never fell. History: POL 1939.74, FRA 1940.45, CHN 1937.95; SUN, GBR never' };
    else if (/^[A-Z]{3}\.(arsenals|workshops|formations)39$/.test(name)) out[name] = { label: `${name.slice(0, 3)}: ${name.slice(4, -2)} on 1 September 1939`, unit: name.slice(4, -2), note: 'the build-up when the war in Europe began' };
    else if (name === 'worldAlarm39') out[name] = { label: 'World tension (Alarm) on 1 September 1939', unit: '%' };
    else if (/^[A-Z]{3}\.arsenals$/.test(name)) out[name] = { label: `${name.slice(0, 3)}: arsenals (military factories) on the last day`, unit: 'arsenals', note: 'the re-armament snapshot' };
    else if (/^[A-Z]{3}\.workshops$/.test(name)) out[name] = { label: `${name.slice(0, 3)}: workshops (civilian factories) on the last day`, unit: 'workshops', note: 'the build-up snapshot' };
    else out[name] = describeDiaryMeasure(name) ?? describeTelemetryOutcome(name);
  }
  return out;
}

const dateText = (hour: number) => {
  const d = dateFromHour(hour);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};

function heldBy(state: GameState, world: World, owner: string, by: string): number {
  let n = 0;
  for (const p in state.control) if (state.control[Number(p)] === by && state.states[world.land.state[Number(p)] ?? '']?.owner === owner) n++;
  return n;
}

/** The capitals whole games time: when each first fell to an enemy (history: Warsaw 1939, Paris 1940; Moscow and London never). */
const CAPITALS = ['POL', 'FRA', 'SUN', 'GBR', 'CHN', 'DEU', 'ITA', 'JPN'];
/** A game day as a year with two decimals (1940.45 is mid-June 1940). */
const yearOf = (day: number) => Math.round((1936 + day / 365.25) * 100) / 100;

/** Factories, formations and the world's Alarm today, for the watched great powers; `tag` follows each name ("39" = on 1 September 1939). */
function buildUp(s: GameState, tag: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of WATCHED) {
    let work = 0, arms = 0, units = 0;
    for (const sid in s.states) if (s.states[sid]!.owner === id) { work += s.states[sid]!.workshops; arms += s.states[sid]!.arsenals; }
    for (const u of Object.values(s.units)) if (u.owner === id) units++;
    out[`${id}.workshops${tag}`] = work;
    out[`${id}.arsenals${tag}`] = arms;
    if (tag) out[`${id}.formations${tag}`] = units;
  }
  out[`worldAlarm${tag}`] = Math.round(s.diplomacy.alarmMilli / 10);
  return out;
}

/** How many reasons and alarms of each kind a record keeps (the most frequent first). */
export const BEHAVIOUR_CAP = 12;

/**
 * What the computer did in one game, as counted text keys, so a summary can say in how many
 * games each thing happened: why the rules refused its orders ("DEU army.attack: <reason>") and
 * the design alarms that rang ("DEU army.idle").
 */
export function behaviourOf(story: GameStory): NonNullable<SweepRecord['behaviour']> {
  const top = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, BEHAVIOUR_CAP));
  const refused: Record<string, number> = {};
  for (const [who, reasons] of Object.entries(story.decisions.refusedWhy)) for (const [why, n] of Object.entries(reasons)) refused[`${who}: ${why}`] = n;
  const alarms: Record<string, number> = {};
  for (const a of story.alarms) { const k = `${a.country} ${a.code}`; alarms[k] = (alarms[k] ?? 0) + Math.max(1, a.days); }
  return { refused: top(refused), alarms: top(alarms) };
}

/** Gives a loaded world its own dice (the battle dice and the computer's luck) for repeat `seed`. */
export function reroll(state: GameState, seed: number): void {
  state.rngState = (state.rngState ^ Math.imul(seed, 0x9e3779b1)) >>> 0;
  state.aiSeed = ((state.aiSeed ?? state.rngState) ^ Math.imul(seed, 0x85ebca6b)) >>> 0;
}

/** The saved world a war test's repeat starts from: one of `saves` worlds, made once and kept in reports/quick/. */
export function warSave(world: World, plan: SweepPlan, rep: number, fresh = false): string {
  if (plan.test.kind !== 'war') throw new Error('not a war test');
  const saves = plan.test.saves ?? DEFAULT_SAVES;
  return savedWorld(world, WARS[plan.test.war], plan.test.war, (plan.seed ?? 1) + (rep % saves), fresh);
}

export interface PlayedGame { record: SweepRecord; story: unknown; digest: string; /** The why report (the computer's diary read back as the chain from armies to objective), Markdown. */ why?: string }

/** Where a game starts when not from the repository's files (the Tuning Lab passes its own saved worlds). */
export interface SweepSources {
  /** The save text a war test's repeat starts from (default: warSave, kept in reports/quick/). */
  warSave?: (plan: SweepPlan, rep: number) => string;
  /** The save text of the 1939 start (default: public/scenario/1939.json read from the repository). */
  start1939?: () => string;
}

/** Plays one game of a sweep in this process. Settings change the shared rule books, so one game per process. */
export function playSweepGame(world: World, plan: SweepPlan, game: SweepGame, sources: SweepSources = {}): PlayedGame {
  const began = Date.now();
  const outcomes: Record<string, number | null> = {};
  let session: GameSession;
  let telemetry: Telemetry;
  let watch: ReturnType<typeof watchWhy> | undefined;
  if (plan.test.kind === 'war') {
    const test = plan.test;
    const spec = WARS[test.war as QuickWar];
    const save = sources.warSave ? sources.warSave(plan, game.rep) : warSave(world, plan, game.rep);
    applySets(world, Object.entries(game.values).map(([k, v]) => `${k}=${JSON.stringify(v)}`));
    const state = loadGame(save);
    reroll(state, game.seed);
    session = new GameSession(state, RULES, world.land);
    session.aiCountries = sortedIds(session.state.countries);
    telemetry = new Telemetry(session, world.land, { countries: WATCHED });
    const until = test.until ?? spec.until;
    watch = watchWhy(world, session, { attacker: spec.attacker, defender: spec.defender, until, war: test.war as QuickWar, seed: game.seed, sets: Object.entries(game.values).map(([k, v]) => `${k}=${JSON.stringify(v)}`) });
    const start = session.state.hour;
    const end = dayFromText(until) * HOURS_PER_DAY;
    let fell: number | null = null, held3: number | null = null, held6: number | null = null;
    while (session.state.hour < end) {
      session.advance(HOURS_PER_DAY);
      telemetry.day();
      watch.day();
      const s = session.state;
      const cap = s.countries[spec.defender]?.capital ?? 0;
      const holder = cap > 0 ? s.control[cap] : undefined;
      const days = Math.round((s.hour - start) / HOURS_PER_DAY);
      if (held3 === null && days >= 90) held3 = heldBy(s, world, spec.defender, spec.attacker);
      if (held6 === null && days >= 180) held6 = heldBy(s, world, spec.defender, spec.attacker);
      if (!s.countries[spec.defender] || (holder !== undefined && holder !== spec.defender && atWar(s, spec.defender, holder))) { fell = days; break; }
    }
    const s = session.state;
    const fellText = fell === null ? '' : dateText(s.hour);
    const count = (c: string) => Object.values(s.units).filter((u) => u.owner === c).length;
    // A capital that fell early counts its later provinces as held at the fall.
    const heldNow = heldBy(s, world, spec.defender, spec.attacker);
    Object.assign(outcomes, {
      fellDays: fell,
      capitalHeld: fell === null ? 1 : 0,
      inWindow: fellText !== '' && fellText >= spec.from && fellText <= spec.to ? 1 : 0,
      held3: held3 ?? heldNow, held6: held6 ?? heldNow,
      lost: heldBy(s, world, spec.attacker, spec.defender),
      attackerFormations: count(spec.attacker), defenderFormations: count(spec.defender),
    });
  } else {
    const test = plan.test;
    applySets(world, Object.entries(game.values).map(([k, v]) => `${k}=${JSON.stringify(v)}`));
    const book = LEAGUE;
    if (test.start === '1939' && sources.start1939) {
      // As computerGame does for the 1939 start, from the save text given.
      const state = loadGame(sources.start1939());
      state.rngState = (state.rngState ^ Math.imul(game.seed, 0x9e3779b1)) >>> 0;
      session = new GameSession(state, RULES, world.land);
      session.aiCountries = sortedIds(session.state.countries);
    } else session = computerGame(world, game.seed, test.start ?? '1936');
    if (test.mode === 'free') session.state.options = { computer: 'free' };
    telemetry = new Telemetry(session, world.land, { countries: WATCHED });
    const years = test.years + (test.start === '1939' ? 3 : 0);
    // A game stopped on a date (the road to war) ends then, not at a year's end.
    const stopAt = test.until ? dayFromText(test.until) * HOURS_PER_DAY : undefined;
    // A whole game's why report follows Germany's war on France (Paris) until the game ends; the road to war has none.
    const w = !test.until ? watchWhy(world, session, { attacker: 'DEU', defender: 'FRA', objective: 'FRA-009', until: `${1936 + years}-01-01`, start: test.start ?? '1936', seed: game.seed }) : undefined;
    watch = w;
    // Through a whole game: the build-up on the day the war in Europe began, and when each capital fell.
    const warDay = dayFromText('1939-09-01');
    const fellOn: Record<string, number> = {};
    const timeline = () => {
      const s = session.state;
      const day = Math.floor(s.hour / HOURS_PER_DAY);
      if (!test.until && day === warDay) Object.assign(outcomes, buildUp(s, '39'));
      for (const c of CAPITALS) {
        if (fellOn[c] !== undefined) continue;
        const cap = s.countries[c]?.capital ?? 0;
        const holder = cap > 0 ? s.control[cap] : undefined;
        if (!s.countries[c] || (holder !== undefined && holder !== c && atWar(s, c, holder))) fellOn[c] = day;
      }
    };
    const league = playLeagueGame(book, world.scenario, world.land, game.seed, years, { day: () => { telemetry.day(); w?.day(); timeline(); } }, session, stopAt);
    if (!test.until) for (const c of CAPITALS) outcomes[`${c}.capitalFell`] = fellOn[c] === undefined ? null : yearOf(fellOn[c]!);
    // The history score as the league counts it: yardsticks met out of those the game ran long enough to judge.
    const lastDay = test.until ? dayFromText(test.until) : dayFromText(`${1936 + years}-01-01`);
    // A game from the 1939 start cannot be judged on what was due before it began.
    const firstDay = test.start === '1939' ? dayFromText('1939-09-01') : 0;
    const judged = book.milestones.filter((m) => (test.until ? PEACE_MILESTONES.includes(m.id) : dayFromText(m.by) <= lastDay && dayFromText(m.by) >= firstDay));
    for (const m of judged) outcomes[`ms.${m.id}`] = passed(m, league.firstSeen[m.id] ?? null) ? 1 : 0;
    outcomes.score = judged.length === 0 ? null : Math.round((judged.filter((m) => outcomes[`ms.${m.id}`] === 1).length * 100) / judged.length);
    for (const id of book.majors) outcomes[`${id}.states`] = league.countries[id]?.statesAfter ?? 0;
    outcomes.majorsAlive = league.health.majorsAlive;
    outcomes.alarms = league.alarms.length;
    if (test.until) {
      // The build-up on the last day: factories by country (formations and the rest come from the black box) and the world's tension.
      const s = session.state;
      Object.assign(outcomes, buildUp(s, ''));
    }
  }
  const { outcomes: extra, story } = telemetry.finish();
  const fellOn = plan.test.kind === 'war' && outcomes.fellDays != null ? dateText(session.state.hour) : undefined;
  const why = watch?.finish({ fell: fellOn });
  for (const [k, v] of Object.entries(extra)) if (!(k in outcomes)) outcomes[k] = v;
  if (why) Object.assign(outcomes, why.measures);
  const record: SweepRecord = { run: game.run, combo: game.combo, values: game.values, rep: game.rep, seed: game.seed, outcomes, seconds: Math.round((Date.now() - began) / 100) / 10, ...(why ? { why: why.headline } : {}), behaviour: behaviourOf(story) };
  const head = `# Game ${game.run}\n\nSettings: ${Object.keys(game.values).length ? Object.entries(game.values).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ') : 'the rules as they are (baseline)'}. Seed ${game.seed}.\n\nOutcomes: ${Object.entries(outcomes).filter(([k]) => !k.includes('.')).slice(0, 12).map(([k, v]) => `${k} ${v ?? '-'}`).join(', ')}.\n\n`;
  return { record, story, digest: head + (why ? `Why: ${why.headline}. The computer's diary and the chain from armies to objective are in the why report (stories/${runFile(game.run)}.why.md).\n\n` : '') + storyDigest(story as Parameters<typeof storyDigest>[0]), why: why?.body };
}

/** File-safe name of a run. */
export const runFile = (run: string) => run.replace('#', '-r');

/** Reads every results*.jsonl in a folder; a game recorded twice (a re-run) counts once, the last line winning. */
export function readResults(dir: string): SweepRecord[] {
  const byRun = new Map<string, SweepRecord>();
  if (!existsSync(dir)) return [];
  for (const file of readdirSync(dir).filter((f: string) => /^results.*\.jsonl$/.test(f)).sort()) {
    for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line) as SweepRecord; byRun.set(r.run, r); } catch { /* a line cut off by a stopped run */ }
    }
  }
  return [...byRun.values()].sort((a, b) => a.combo - b.combo || a.rep - b.rep);
}

/** Keeps one finished game: its line in the results, its digest, and (for the first repeats) its full black box. */
export function keepGame(dir: string, resultsFile: string, played: PlayedGame): void {
  mkdirSync(join(dir, 'stories'), { recursive: true });
  appendFileSync(join(dir, resultsFile), JSON.stringify(played.record) + '\n');
  writeFileSync(join(dir, 'stories', `${runFile(played.record.run)}.md`), played.digest);
  if (played.why) writeFileSync(join(dir, 'stories', `${runFile(played.record.run)}.why.md`), played.why);
  if (played.record.rep < STORY_REPEATS) writeFileSync(join(dir, 'stories', `${runFile(played.record.run)}.json.gz`), gzipSync(JSON.stringify(played.story)));
}

/** The report of a sweep folder: summary.md, dashboard.html and results.csv, from its plan and records. */
export function writeSweepReport(dir: string, plan: SweepPlan, records: SweepRecord[] = readResults(dir)): void {
  const names = new Set<string>();
  for (const r of records) for (const k in r.outcomes) names.add(k);
  const errors = records.filter((r) => r.error);
  // Point Claude at the games worth reading: the baseline's first games and every crash.
  const links = records.filter((r) => (r.combo === 0 && r.rep < 2) || r.error).slice(0, 20)
    .flatMap((r) => [{ label: `${r.error ? 'Crashed game' : 'Baseline game'} ${r.run}`, path: `stories/${runFile(r.run)}.md` }, ...(r.why ? [{ label: `Why report of ${r.run}`, path: `stories/${runFile(r.run)}.why.md` }] : [])]);
  const notes = [
    'Every game has a short digest in stories/<combo>-r<repeat>.md (events, alarms, each great power\'s arc, refused orders); the first repeats of each combination also keep the full black box as stories/*.json.gz (monthly vitals, battles, the computer\'s orders, alarms).',
    ...(records.some((r) => r.why) ? ['Every war game also has a why report, stories/<combo>-r<repeat>.why.md: the computer\'s diary read back as the chain from armies to objective with its first broken link, each side\'s war plan, each army\'s reasons day by day and the defender\'s will to fight month by month.'] : []),
    ...(errors.length ? [`${errors.length} game(s) crashed: ${errors.slice(0, 5).map((r) => `${r.run} (${r.error!.split('\n')[0]!.slice(0, 120)})`).join('; ')}.`] : []),
  ];
  const { summary, html, csv } = sweepReport(plan, outcomeInfo(plan, names), records, { links, notes });
  writeFileSync(join(dir, 'summary.md'), summary);
  writeFileSync(join(dir, 'dashboard.html'), html);
  writeFileSync(join(dir, 'results.csv'), csv);
}

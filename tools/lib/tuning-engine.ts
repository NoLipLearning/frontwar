// The Tuning Lab's engine: everything the Tuning Lab app (tools/lab/app/server.mjs) needs from the
// game, in one file. `npm run tuning-lab` and `npm run lab:pack` bundle it with the whole game into
// `tuning-engine.mjs`, so the app runs anywhere Node runs, with no repository. See tools/lab/app/API.md.
//
// Nothing here reads the repository at run time: the scenario, the map, the 1939 start and the rule
// books are imported (bundled), and war tests start from the lab's saved worlds in a folder the
// caller names (`worldsDir/<history>-<date>.gz`, made by tools/lib/lab-worlds.ts).
//
// Rule changes are global (they change the shared rule books), so the app plays each game in a fresh
// worker thread.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import pkg from '../../package.json';
import { RULES, buildLand, type Scenario } from '../../src/game/setup';
import type { WorldMap } from '../../src/sim';
import scenarioJson from '../../public/scenario/1936.json';
import worldJson from '../../public/map/world.json';
import start1939Json from '../../public/scenario/1939.json';
import { buildCatalog, runContext } from './sweep-context';
import {
  checkPaths, checkPlan as checkPlanShape, combos, games, keepGame as keepSweepGame, outcomeInfo, planWarnings, playSweepGame, readResults as readSweepResults,
  writeSweepReport, type PlayedGame, type SweepGame,
} from './sweep';
import { SCALE_PREFIX, WARS } from './quick';
import { isRange, type OutcomeInfo, type SweepGoal, type SweepPlan, type SweepRecord, type SweepTest } from './sweep-types';
import type { World } from './world';

export type { PlayedGame, SweepGame } from './sweep';
export type { SweepPlan, SweepRecord } from './sweep-types';
export type { RuleEntry } from './sweep-context';
type RuleEntry = ReturnType<typeof buildCatalog>[number];

/** The game version the engine was built from. */
export const VERSION: string = pkg.version;

let cached: World | null = null;
/** The 1936 world (scenario, map and land rules), built once per thread. */
function world(): World {
  if (cached) return cached;
  const scenario = scenarioJson as unknown as Scenario;
  const map = worldJson as unknown as WorldMap;
  const names: Record<string, string> = {};
  for (const c of scenario.countries) names[c.id] = c.name;
  cached = { scenario, map, land: buildLand(map, scenario), names };
  return cached;
}

// ---------------------------------------------------------------------------------------------
// Tests

export interface TestInfo {
  /** france, soviet, game1939, game1936, peace1936. */
  id: string;
  label: string;
  /** One or two plain sentences. */
  description: string;
  /** What to put in a plan's "test". */
  test: SweepTest;
  /** Every outcome a game of this test records that is worth a chart (the black box adds more). */
  outcomes: Record<string, OutcomeInfo>;
  /** What good looks like, as a plan's "goals". */
  goals: Record<string, SweepGoal>;
  /** About how long one game takes on one processor core. */
  minutesPerGame: number;
}

const TESTS: TestInfo[] = [
  {
    id: 'france', label: 'France 1940',
    description: 'Germany against France from 1 March 1940 (a saved world just before the war in the West), played to October 1940. Does Paris fall, how fast, and at what cost? (Historically it fell on 14 June 1940, day 105.)',
    test: { kind: 'war', war: 'france' }, outcomes: {},
    goals: { inWindow: { target: 1, weight: 2 }, fellDays: { target: 105, tolerance: 30 } },
    minutesPerGame: 0.4,
  },
  {
    id: 'soviet', label: 'Russia 1941',
    description: 'Germany against the Soviet Union from 1 June 1941, played to March 1942. How far does Germany get, does Moscow hold (historically it did), how many formations are lost?',
    test: { kind: 'war', war: 'soviet' }, outcomes: {},
    goals: { capitalHeld: { target: 1, weight: 2 }, held6: { better: 'higher' } },
    minutesPerGame: 1.2,
  },
  {
    id: 'game1939', label: 'Whole game from 1939',
    description: 'The whole world from 1 September 1939, four years, every country played by the computer, scored against the history yardsticks.',
    test: { kind: 'game', years: 4, start: '1939' }, outcomes: {},
    goals: { score: { better: 'higher', weight: 3 }, alarms: { better: 'lower' } },
    minutesPerGame: 4,
  },
  {
    id: 'game1936', label: 'Whole game 1936-45',
    description: 'The whole world from 1 January 1936 to the end of 1945, every country played by the computer, scored against every history yardstick. Also records the build-up on 1 September 1939 and the year each capital fell, and the computer\'s decision scorecard. About 10 minutes a game.',
    test: { kind: 'game', years: 10, start: '1936' }, outcomes: {},
    goals: { score: { better: 'higher', weight: 3 }, alarms: { better: 'lower' } },
    minutesPerGame: 10,
  },
  {
    id: 'peace1936', label: 'Road to war 1936-39',
    description: 'The whole world from 1 January 1936 to 1 September 1939, every country played by the computer. Does it build up and re-arm, and hit the pre-war dates (Ethiopia, Spain, Anschluss, Bohemia, the Molotov treaty, Poland)? Records each great power\'s arsenals, workshops and formations and the world\'s Alarm on the last day.',
    test: { kind: 'game', years: 4, start: '1936', until: '1939-09-01' }, outcomes: {},
    goals: { score: { better: 'higher', weight: 3 }, alarms: { better: 'lower' } },
    minutesPerGame: 0.9,
  },
];

/** The tests the app offers, with their outcomes and default goals. */
export function tests(): TestInfo[] {
  return TESTS.map((t) => {
    const plan: SweepPlan = { name: t.id, test: t.test, settings: {}, repeats: 1 };
    const SNAP = ['DEU', 'FRA', 'GBR', 'SUN', 'ITA', 'JPN', 'POL', 'USA'];
    const names = t.test.kind === 'war' ? ['fellDays', 'capitalHeld', 'inWindow', 'held3', 'held6', 'lost', 'attackerFormations', 'defenderFormations']
      : t.test.until ? ['score', 'majorsAlive', 'alarms', 'worldAlarm', ...SNAP.flatMap((c) => [`${c}.arsenals`, `${c}.workshops`, `${c}.formations`])]
      : ['score', 'majorsAlive', 'alarms'];
    return { ...structuredClone(t), outcomes: outcomeInfo(plan, names) };
  });
}

/** Which test a plan plays (by its "test"), or undefined. */
export function testOf(plan: SweepPlan): TestInfo | undefined {
  const t = plan.test;
  if (!t) return undefined;
  if (t.kind === 'war') return TESTS.find((x) => x.test.kind === 'war' && x.test.war === t.war);
  return TESTS.find((x) => x.test.kind === 'game' && (x.test.start ?? '1936') === (t.start ?? '1936') && (x.test.until ?? '') === (t.until ?? ''));
}

/** Rough minutes for one game of a plan on one core. */
export function minutesPerGame(plan: SweepPlan): number {
  const t = testOf(plan);
  if (!t) return 1;
  if (plan.test.kind === 'game' && t.test.kind === 'game' && !t.test.until) return (t.minutesPerGame * plan.test.years) / t.test.years;
  return t.minutesPerGame;
}

// ---------------------------------------------------------------------------------------------
// Plans

/** Every number the owner can vary. Empty if the catalog cannot be built. */
let catalogCache: RuleEntry[] | null = null;
export function catalog(): RuleEntry[] {
  return (catalogCache ??= buildCatalog());
}

/** Warnings that do not stop a plan: settings that miss the great powers. */
export function warnings(plan: SweepPlan): string[] {
  try { return planWarnings(plan); } catch { return []; }
}

/** Problems with a plan (empty = fine), including settings that name no rule. */
export function checkPlan(plan: SweepPlan): string[] {
  try {
    checkPlanShape(plan);
  } catch (error) {
    return [(error as Error).message];
  }
  return checkPaths(plan, world());
}

export function listGames(plan: SweepPlan): SweepGame[] {
  return games(plan);
}

export function combinations(plan: SweepPlan): number {
  return combos(plan).length;
}

// ---------------------------------------------------------------------------------------------
// Playing

/** The histories (world seeds) saved in a worlds folder at a date, in order. */
export function histories(worldsDir: string, date: string): number[] {
  if (!existsSync(worldsDir)) return [];
  return readdirSync(worldsDir)
    .map((f) => new RegExp(`^(\\d+)-${date}\\.gz$`).exec(f))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
}

/** The saved world repeat `rep` of a war test starts from: history 1 + rep % 9 when all nine are there. */
export function warWorldFile(worldsDir: string, plan: SweepPlan, rep: number): string {
  if (plan.test.kind !== 'war') throw new Error('not a war test');
  const date = WARS[plan.test.war].cut;
  const have = histories(worldsDir, date);
  if (have.length === 0) throw new Error(`No saved worlds for ${date} in ${worldsDir}: the lab needs its worlds folder.`);
  const n = Math.min(have.length, plan.test.saves ?? have.length);
  return join(worldsDir, `${have[rep % n]}-${date}.gz`);
}

/** Plays one game of a plan in this thread. Changes the rule books: one game per thread. */
export function playGame(plan: SweepPlan, game: SweepGame, worldsDir: string): PlayedGame {
  return playSweepGame(world(), plan, game, {
    warSave: (p, rep) => gunzipSync(readFileSync(warWorldFile(worldsDir, p, rep))).toString(),
    start1939: () => (start1939Json as unknown as { save: string }).save,
  });
}

/** Keeps one finished game in a run folder: its line in results.jsonl, its digest and (first repeats) its black box. */
export function keepGame(dir: string, played: PlayedGame, resultsFile = 'results.jsonl'): void {
  keepSweepGame(dir, resultsFile, played);
}

/** A crashed game, recorded as such so the run goes on. */
export function crashedGame(game: SweepGame, error: string): PlayedGame {
  const record: SweepRecord = { run: game.run, combo: game.combo, values: game.values, rep: game.rep, seed: game.seed, outcomes: {}, seconds: 0, error: error.slice(0, 2000) };
  return { record, story: null, digest: `# Game ${game.run} crashed\n\n${record.error}\n` };
}

/** What each outcome recorded in a run's games means (label, unit). */
export function outcomes(plan: SweepPlan, records: SweepRecord[]): Record<string, OutcomeInfo> {
  const names = new Set<string>(Object.keys(tests().find((t) => t.id === testOf(plan)?.id)?.outcomes ?? {}));
  for (const r of records) for (const k in r.outcomes) names.add(k);
  return outcomeInfo(plan, names);
}

export function readResults(dir: string): SweepRecord[] {
  return readSweepResults(dir);
}

export { runFile, DEFAULT_SAVES } from './sweep';

// ---------------------------------------------------------------------------------------------
// Reports

/** An earlier run of the same test, for comparison in CONTEXT.md. */
export interface PreviousRun { id?: string; plan: SweepPlan; records: SweepRecord[] }

/**
 * Writes summary.md, dashboard.html, results.csv, context.json and CONTEXT.md for a run folder
 * (plan.json and results*.jsonl). `previous` is the last earlier run of the same test, if any.
 */
export function writeReport(dir: string, previous?: PreviousRun, about: { version?: { game: string; commit: string; built?: string }; worlds?: number } = {}): void {
  const plan = JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')) as SweepPlan;
  const records = readSweepResults(dir);
  writeSweepReport(dir, plan, records);
  let worlds = about.worlds;
  if (plan.test.kind === 'war' && plan.test.saves && worlds) worlds = Math.min(worlds, plan.test.saves);
  const context = runContext(plan, records, { previous, version: about.version, catalog: catalog(), outcomes: outcomes(plan, records), worlds });
  writeFileSync(join(dir, 'context.json'), JSON.stringify(context.json, null, 1));
  writeFileSync(join(dir, 'CONTEXT.md'), context.markdown);
}

// ---------------------------------------------------------------------------------------------
// Studies: many runs queued and exported together, for Claude to analyse later

export interface StudyInfo {
  id: string;
  label: string;
  description: string;
  /** The games budget these runs were built for. */
  budget: number;
  games: number;
  /** Rough hours on one core (divide by the number of games at once). */
  coreHours: number;
  runs: { name: string; test: string; plan: SweepPlan }[];
}

/** The most influential numbers for each test, hand-picked: German attack habits, breakthrough, forts, organisation, supply. */
const STUDY_PATHS: Record<string, string[]> = {
  france: [
    'rules.strategy.countries.DEU.offensive.oddsMilli',
    'rules.strategy.countries.DEU.offensive.holdMilli',
    'rules.strategy.countries.DEU.offensive.mainWantMilli',
    'land.rules.combat.breakthrough.maxCutMilli',
    'land.rules.combat.breakthrough.perPointMilli',
    'land.rules.combat.fortDefencePerLevelMilli',
    'land.rules.combat.orgRecoveryDailyMilli',
    'land.rules.supply.foreignGroundMilli',
  ],
  soviet: [
    'rules.strategy.countries.DEU.offensive.oddsMilli',
    'rules.strategy.countries.DEU.offensive.holdMilli',
    'rules.strategy.countries.DEU.offensive.mainWantMilli',
    'land.rules.combat.breakthrough.maxCutMilli',
    'land.rules.combat.orgRecoveryDailyMilli',
    'land.rules.supply.foreignGroundMilli',
    'land.rules.supply.weatherAttrition.snowDailyMilli',
    'land.rules.manpower.growthYearlyMilli',
    'land.rules.combat.fortDefencePerLevelMilli',
  ],
  // Strategy numbers that great powers set in their own files are scaled (rules.strategy.scale.*), so
  // every country moves and keeps what sets it apart; a default-file path would only reach small countries.
  // Fewer numbers than the wars: a whole game is long and noisy, so each mix gets more games.
  game1936: [
    'rules.strategy.scale.offensive.oddsMilli',
    'rules.strategy.scale.offensive.mainWantMilli',
    'land.rules.combat.breakthrough.maxCutMilli',
    'land.rules.supply.foreignGroundMilli',
    'rules.strategy.scale.arsenalShareMilli.war',
    'rules.strategy.scale.prepareAtAlarmMilli',
  ],
  game1939: [
    'rules.strategy.scale.offensive.oddsMilli',
    'rules.strategy.scale.offensive.holdMilli',
    'rules.strategy.scale.offensive.mainWantMilli',
    'rules.strategy.scale.offensive.minManpowerMilli',
    'land.rules.combat.breakthrough.maxCutMilli',
    'land.rules.combat.fortDefencePerLevelMilli',
    'land.rules.combat.orgRecoveryDailyMilli',
    'land.rules.supply.foreignGroundMilli',
  ],
  // The peaceful years: how fast the computer builds and arms, when it goes to a war footing, and how tension and war support build.
  peace1936: [
    'rules.strategy.scale.arsenalShareMilli.build',
    'rules.strategy.scale.arsenalShareMilli.prepare',
    'rules.strategy.scale.prepareAtAlarmMilli',
    'rules.strategy.scale.habits.threatShareMilli',
    'rules.peaceSlowdown.DEU.constructionMilli',
    'rules.politics.alarm.justifyBaseMilli',
    'rules.politics.alarm.decayMilli',
    'rules.politics.warSupport.fromAlarmMilli',
  ],
};

/** The value a rule path has now (a country's strategy falls back to the default one), or undefined. */
export function ruleValue(path: string): unknown {
  if (path.startsWith(SCALE_PREFIX)) return 1000;
  const roots: Record<string, unknown> = { rules: RULES, land: world().land };
  const get = (parts: string[]) => {
    let at: unknown = roots[parts[0]!];
    for (const k of parts.slice(1)) {
      if (at === null || typeof at !== 'object') return undefined;
      at = (at as Record<string, unknown>)[k];
    }
    return at;
  };
  const parts = path.split('.');
  const v = get(parts);
  if (v === undefined && parts[1] === 'strategy' && parts[2] === 'countries') return get(['rules', 'strategy', 'default', ...parts.slice(4)]);
  return v;
}

/** The range a study draws a number from: the catalog's min and max when it has them, else half to one and a half times its value. */
function studyRange(path: string, entries: Map<string, RuleEntry>): { min: number; max: number } | null {
  // Every country's own value from 60% to 140% of what it is now.
  if (path.startsWith(SCALE_PREFIX)) return { min: 600, max: 1400 };
  const e = entries.get(path) as { min?: number; max?: number; value?: unknown } | undefined;
  const value = typeof e?.value === 'number' ? e.value : ruleValue(path);
  if (e && typeof e.min === 'number' && typeof e.max === 'number' && e.min < e.max) return { min: e.min, max: e.max };
  if (typeof value !== 'number') return null;
  if (Math.abs(value) <= 2) return { min: 0, max: Math.max(3, value * 3) };
  const a = Math.round(value * 0.5), b = Math.round(value * 1.5);
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

const STUDIES = [
  { id: 'claude', label: 'Study for Claude', description: 'Mostly whole games from 1936 to the end of 1945, every country played by the computer, each mixing the numbers that matter most at random (plus the rules as they are): the build-up, the road to war, how each war goes and how it ends. A share of quick France 1940 and Russia 1941 games, started from saved worlds just before each war, pin down what decides those two wars. Exported as one bundle for Claude to analyse.', share: { game1936: 0.7, france: 0.15, soviet: 0.15 } },
  { id: 'wars', label: 'Wars only (faster)', description: 'France 1940 and Russia 1941 only, each with random mixes of the numbers that matter most for that war. A good first study: no whole games, so it finishes in a fraction of the time.', share: { france: 0.5, soviet: 0.5 } },
] as const;

export const DEFAULT_BUDGET = 400;

/** The plans of a study for a games budget, spread over its tests. */
export function studyPlans(id: string, budget = DEFAULT_BUDGET): SweepPlan[] {
  const study = STUDIES.find((s) => s.id === id);
  if (!study) throw new Error(`No study "${id}"`);
  budget = Math.max(4, Math.round(budget));
  let entries = new Map<string, RuleEntry>();
  try { entries = new Map(catalog().map((e) => [(e as { path: string }).path, e])); } catch { /* ranges from the values */ }
  const plans: SweepPlan[] = [];
  for (const [testId, share] of Object.entries(study.share) as [string, number][]) {
    const info = TESTS.find((t) => t.id === testId)!;
    const games = Math.max(2, Math.round(budget * share));
    const big = budget >= 60;
    // Whole games: luck decides most of a ten-year game (65% of the spread in the first overnight
    // study), so big studies play each mix five times rather than three.
    const repeats = info.test.kind === 'game' ? (big ? 5 : 1) : big ? 4 : games >= 4 ? 2 : 1;
    const mixes = Math.max(1, Math.floor(games / repeats) - 1);
    const settings: SweepPlan['settings'] = {};
    for (const path of STUDY_PATHS[testId] ?? []) {
      const r = studyRange(path, entries);
      if (r) settings[path] = r;
    }
    // Small studies keep whole games short; big ones play the 1936 game ten years, to 1946, to see how the war ends.
    const test: SweepTest = info.test.kind === 'game' && !big && !info.test.until ? { ...info.test, years: 1 } : info.test.kind === 'game' && testId === 'game1936' ? { ...info.test, years: 10 } : structuredClone(info.test);
    plans.push({
      name: `study-${testId}`,
      description: `${study.label}: ${info.label}, ${mixes} random mixes of ${Object.keys(settings).length} numbers (each drawn from its range, spread evenly) and the rules as they are, ${repeats} game(s) each with the same dice.`,
      test, settings, design: { random: mixes, seed: 1 }, baseline: true, repeats, seed: 1, goals: structuredClone(info.goals),
    });
  }
  return plans;
}

/** The studies the app offers, built for a budget. */
export function studies(budget = DEFAULT_BUDGET): StudyInfo[] {
  return STUDIES.map((s) => {
    const plans = studyPlans(s.id, budget);
    const runs = plans.map((plan) => ({ name: plan.name, test: testOf(plan)?.id ?? '', plan }));
    const n = plans.reduce((t, p) => t + games(p).length, 0);
    const minutes = plans.reduce((t, p) => t + games(p).length * minutesPerGame(p), 0);
    return { id: s.id, label: s.label, description: s.description, budget, games: n, coreHours: Math.round(minutes / 6) / 10, runs };
  });
}

/** True when a plan's setting is drawn from a range (for the app's labels). */
export { isRange };

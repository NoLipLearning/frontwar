// The Tuning Lab: its engine's plans and studies, its zip writer, and its server (queue, stop and
// resume, files, export, path safety) driven over HTTP with a stand-in engine that plays fake games.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkPlan, histories, outcomes, studies, studyPlans, testOf, tests, warWorldFile, warnings } from '../tools/lib/tuning-engine';
import { describeDecision, games, outcomeInfo } from '../tools/lib/sweep';
import { EYES_DATES, EYES_DAYS, eyesMarkdown, eyesSnapshot } from '../tools/lib/eyes';
import type { SweepPlan } from '../tools/lib/sweep-types';

const APP = resolve('tools/lab/app');

describe('Tuning Lab engine', () => {
  it('offers the five tests, with outcomes and goals that history agrees with', () => {
    const list = tests();
    expect(list.map((t) => t.id)).toEqual(['france', 'soviet', 'game1939', 'game1936', 'peace1936']);
    const soviet = list.find((t) => t.id === 'soviet')!;
    expect(soviet.outcomes.capitalHeld).toBeDefined();
    // Moscow held in 1941: the Russia test must not reward its fall.
    expect(soviet.goals.capitalHeld).toEqual({ target: 1, weight: 2 });
    expect(soviet.goals.inWindow).toBeUndefined();
    expect(list.find((t) => t.id === 'france')!.goals.fellDays).toEqual({ target: 105, tolerance: 30 });
    expect(outcomeInfo({ name: 'x', test: { kind: 'war', war: 'france' }, settings: {}, repeats: 1 }, ['capitalHeld']).capitalHeld!.unit).toBe('yes=1');
    for (const t of list) expect(testOf({ name: 'x', test: t.test, settings: {}, repeats: 1 })?.id).toBe(t.id);
  });

  it('offers the road to war 1936-39 as a test and in the Claude study', () => {
    const peace = tests().find((t) => t.id === 'peace1936')!;
    expect(peace.test).toEqual({ kind: 'game', years: 4, start: '1936', until: '1939-09-01' });
    expect(peace.outcomes.worldAlarm).toBeDefined();
    expect(peace.outcomes['DEU.arsenals']!.label).toMatch(/arsenals/);
    expect(peace.outcomes['SUN.workshops']).toBeDefined();
    expect(peace.outcomes['ms.anschluss']).toBeUndefined(); // milestones appear once a game records them
    expect(peace.goals.score).toEqual({ better: 'higher', weight: 3 });
    expect(testOf({ name: 'x', test: { kind: 'game', years: 4, start: '1936', until: '1939-09-01' }, settings: {}, repeats: 1 })?.id).toBe('peace1936');
    expect(testOf({ name: 'x', test: { kind: 'game', years: 10, start: '1936' }, settings: {}, repeats: 1 })?.id).toBe('game1936');
    const claude = studies(400).find((s) => s.id === 'claude')!;
    const run = claude.runs.find((r) => r.test === 'game1936')!;
    expect(run).toBeDefined();
    expect(run.plan.test).toEqual({ kind: 'game', years: 10, start: '1936' });
    expect(checkPlan(run.plan)).toEqual([]);
    expect(Object.keys(run.plan.settings)).toHaveLength(6);
    expect(run.plan.repeats).toBe(5);
    const info = outcomes(run.plan, [{ run: '0#0', combo: 0, values: {}, rep: 0, seed: 1, seconds: 1, outcomes: { 'FRA.capitalFell': 1940.45, 'DEU.arsenals39': 70, 'SUN.lostPct41': 40, alarmYear75: 1938.7 } }]);
    expect(info['FRA.capitalFell']!.unit).toBe('year');
    expect(info['SUN.lostPct41']!.unit).toBe('%');
    expect(info.alarmYear75!.unit).toBe('year');
    // Every study number reaches the great powers (none is shadowed by a country's own strategy file).
    for (const s of studies(400)) for (const r of s.runs) expect(warnings(r.plan)).toEqual([]);
  });

  it('checks plans, including settings that name no rule', () => {
    const plan: SweepPlan = { name: 'ok', test: { kind: 'war', war: 'france' }, settings: { 'rules.strategy.countries.DEU.offensive.oddsMilli': { min: 200, max: 500 } }, design: { random: 2 }, repeats: 2 };
    expect(checkPlan(plan)).toEqual([]);
    expect(checkPlan({ ...plan, settings: { 'land.rules.combat.nothingHere': [1] } })[0]).toMatch(/nothingHere/);
    expect(checkPlan({ ...plan, name: 'bad name' })).toHaveLength(1);
    expect(checkPlan({ ...plan, design: 'grid' })[0]).toMatch(/random/);
    // A scaled strategy number must exist in the default file; a default-file number that the great powers set themselves is flagged.
    expect(checkPlan({ ...plan, settings: { 'rules.strategy.scale.arsenalShareMilli.war': { min: 600, max: 1400 } } })).toEqual([]);
    expect(checkPlan({ ...plan, settings: { 'rules.strategy.scale.noSuchNumber': [1000] } })[0]).toMatch(/noSuchNumber/);
    expect(warnings({ ...plan, settings: { 'rules.strategy.default.arsenalShareMilli.war': [500] } })[0]).toMatch(/does not reach .*DEU.*scale\.arsenalShareMilli\.war/);
    expect(warnings(plan)).toEqual([]);
  });

  it('builds studies that fit their games budget and only vary real rules', () => {
    for (const budget of [12, 100, 400]) {
      for (const s of studies(budget)) {
        expect(s.games).toBeLessThanOrEqual(budget + 2);
        expect(s.games).toBeGreaterThanOrEqual(Math.min(budget, 8) / 2);
        for (const run of s.runs) {
          expect(checkPlan(run.plan)).toEqual([]);
          expect(Object.keys(run.plan.settings).length).toBeGreaterThanOrEqual(6);
          expect(games(run.plan).length).toBeGreaterThan(0);
        }
      }
    }
    const big = studyPlans('claude', 400);
    expect(big.map((p) => p.name)).toEqual(['study-game1936', 'study-france', 'study-soviet']);
    expect(big[1]!.repeats).toBe(4);
    expect(() => studyPlans('nope')).toThrow();
  });

  it('starts war repeats from the lab worlds, one history per repeat', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tl-worlds-'));
    try {
      for (const s of [1, 2, 3]) writeFileSync(join(dir, `${s}-1940-03-01.gz`), '');
      writeFileSync(join(dir, '9-1941-06-01.gz'), '');
      expect(histories(dir, '1940-03-01')).toEqual([1, 2, 3]);
      const plan: SweepPlan = { name: 'w', test: { kind: 'war', war: 'france' }, settings: {}, repeats: 5 };
      expect([0, 1, 2, 3].map((rep) => warWorldFile(dir, plan, rep).split(/[\\/]/).pop())).toEqual(['1-1940-03-01.gz', '2-1940-03-01.gz', '3-1940-03-01.gz', '1-1940-03-01.gz']);
      expect(warWorldFile(dir, { ...plan, test: { kind: 'war', war: 'france', saves: 2 } }, 2)).toMatch(/1-1940-03-01\.gz$/);
      expect(() => warWorldFile(dir, { ...plan, test: { kind: 'war', war: 'soviet' } }, 0)).not.toThrow();
      expect(() => warWorldFile(join(dir, 'none'), plan, 0)).toThrow(/saved worlds/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('describes every outcome a run recorded', () => {
    const plan: SweepPlan = { name: 'w', test: { kind: 'war', war: 'soviet' }, settings: {}, repeats: 1 };
    const info = outcomes(plan, [{ run: '0#0', combo: 0, values: {}, rep: 0, seed: 1, outcomes: { held6: 3, 'DEU.formations': 100 }, seconds: 1 }]);
    expect(info.held6!.label).toMatch(/SUN/);
    expect(info['DEU.formations']).toBeDefined();
  });
});

describe('Tuning Lab zip writer', () => {
  it('writes zips that unzip back to the same bytes', async () => {
    const { makeZip, crc32 } = (await import(pathToFileURL(join(APP, 'zip.mjs')).href)) as {
      makeZip: (e: { name: string; data: Buffer }[]) => Buffer; crc32: (b: Buffer) => number;
    };
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    const files = [
      { name: 'README-FIRST.md', data: Buffer.from('# Hello\n'.repeat(200)) },
      { name: 'stories/0-r0.json.gz', data: Buffer.from([0x1f, 0x8b, 1, 2, 3]) },
      { name: 'empty.txt', data: Buffer.alloc(0) },
      { name: 'ünïcode.md', data: Buffer.from('é') },
    ];
    const zip = makeZip(files);
    // Read it back: walk the central directory.
    const end = zip.length - 22;
    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(files.length);
    let at = zip.readUInt32LE(end + 16);
    for (const f of files) {
      expect(zip.readUInt32LE(at)).toBe(0x02014b50);
      const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), nameLen = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
      expect(zip.subarray(at + 46, at + 46 + nameLen).toString('utf8')).toBe(f.name);
      const start = local + 30 + zip.readUInt16LE(local + 26);
      const body = zip.subarray(start, start + size);
      const data = method === 8 ? inflateRawSync(body) : body;
      expect(Buffer.compare(data, f.data)).toBe(0);
      expect(zip.readUInt32LE(at + 16)).toBe(crc32(f.data));
      at += 46 + nameLen;
    }
    let hasUnzip = true;
    try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); } catch { hasUnzip = false; }
    if (hasUnzip) {
      const dir = mkdtempSync(join(tmpdir(), 'tl-zip-'));
      writeFileSync(join(dir, 'a.zip'), zip);
      expect(execFileSync('unzip', ['-t', join(dir, 'a.zip')], { encoding: 'utf8' })).toMatch(/No errors/);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// A stand-in engine: the same exports as tuning-engine.mjs, with games that take a moment and invent results.
const FAKE_ENGINE = `
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export const VERSION = '9.9.9';
export const DEFAULT_BUDGET = 6;
const T = [{ id: 'france', label: 'France 1940', description: 'd', test: { kind: 'war', war: 'france' }, outcomes: { fellDays: { label: 'Days', unit: 'days' } }, goals: {}, minutesPerGame: 0.01 }];
export const tests = () => T;
export const testOf = (plan) => T.find((t) => plan.test && t.test.war === plan.test.war);
export const histories = () => [1, 2];
export const catalog = () => [{ path: 'rules.a', value: 1, file: 'f', group: 'g', label: 'A', unit: '' }];
export const checkPlan = (plan) => (plan.name && /^[\\w.-]+$/.test(plan.name) ? (plan.settings && plan.settings['rules.bad'] ? ['rules.bad: no rule'] : []) : ['name']);
export const listGames = (plan) => Array.from({ length: plan.repeats }, (_, rep) => ({ run: '0#' + rep, combo: 0, values: {}, rep, seed: 1 + rep }));
export const combinations = () => 1;
export const minutesPerGame = () => 0.01;
export function playGame(plan, game) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, plan.ms ?? 150);
  if (game.rep === 1 && plan.crash) throw new Error('boom');
  return { record: { run: game.run, combo: 0, values: {}, rep: game.rep, seed: game.seed, outcomes: { fellDays: 100 + game.rep }, seconds: 0.1 }, story: { x: 1 }, digest: '# Game ' + game.run };
}
export function crashedGame(game, error) { return { record: { run: game.run, combo: 0, values: {}, rep: game.rep, seed: game.seed, outcomes: {}, seconds: 0, error }, story: null, digest: 'crash' }; }
export function keepGame(dir, played) {
  mkdirSync(join(dir, 'stories'), { recursive: true });
  appendFileSync(join(dir, 'results.jsonl'), JSON.stringify(played.record) + '\\n');
  writeFileSync(join(dir, 'stories', played.record.run.replace('#', '-r') + '.md'), played.digest);
}
export function readResults(dir) {
  const f = join(dir, 'results.jsonl');
  return existsSync(f) ? readFileSync(f, 'utf8').split('\\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
export const outcomes = () => T[0].outcomes;
export function writeReport(dir, previous) {
  writeFileSync(join(dir, 'summary.md'), '# Sweep\\n\\n- Games: ' + readResults(dir).length + '\\n\\n## Combination ranking\\n\\n| a |\\n|---|\\n| 1 |\\n');
  writeFileSync(join(dir, 'CONTEXT.md'), '# Context\\nprevious: ' + (previous ? previous.id : 'none'));
}
export function studyPlans(id, budget = 6) { return [{ name: 'study-france', test: { kind: 'war', war: 'france' }, settings: {}, repeats: Math.max(1, Math.floor(budget / 2)), ms: 50 }, { name: 'study-france2', test: { kind: 'war', war: 'france' }, settings: {}, repeats: 2, ms: 50 }]; }
export function studies(budget = 6) {
  const runs = studyPlans('claude', budget).map((plan) => ({ name: plan.name, test: 'france', plan }));
  return [{ id: 'claude', label: 'Study for Claude', description: 'd', budget, games: runs.reduce((t, r) => t + r.plan.repeats, 0), coreHours: 0, runs }];
}
`;

describe('Tuning Lab server', () => {
  let lab = '';
  let server: ChildProcess | null = null;
  let base = '';
  let log = '';

  const startServer = () => new Promise<void>((ok, no) => {
    server = spawn(process.execPath, [join(APP, 'server.mjs'), '--dir', lab, '--no-open', '--port', '4517', '--jobs', '2'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let mine = '';
    let started = false;
    const timer = setTimeout(() => { if (!started) no(new Error(`The server did not start:\n${log}`)); }, 15000);
    const read = (b: Buffer) => {
      log += b.toString();
      mine += b.toString();
      const m = /running at (http:\/\/127\.0\.0\.1:\d+\/)/.exec(mine);
      if (m && !started) { started = true; base = m[1]!; clearTimeout(timer); ok(); }
    };
    server.stdout!.on('data', read);
    server.stderr!.on('data', read);
  });
  const stopServer = () => new Promise<void>((ok) => {
    if (!server) return ok();
    server.on('exit', () => ok());
    server.kill('SIGTERM');
    server = null;
    base = '';
  });
  const api = async (path: string, init?: { method?: string; body?: unknown }) => {
    const res = await fetch(base + path.replace(/^\//, ''), { method: init?.method ?? 'GET', body: init?.body === undefined ? undefined : JSON.stringify(init.body) });
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, type, json: type.includes('json') ? await res.json() : null, bytes: type.includes('json') ? null : Buffer.from(await res.arrayBuffer()), headers: res.headers };
  };
  const waitFor = async (path: string, done: (j: any) => boolean, ms = 20000) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const t0 = Date.now();
    for (;;) {
      const r = await api(path);
      if (done(r.json)) return r.json;
      if (Date.now() - t0 > ms) throw new Error(`Timed out on ${path}: ${JSON.stringify(r.json)}\n${log}`);
      await new Promise((ok) => setTimeout(ok, 100));
    }
  };

  beforeAll(async () => {
    lab = mkdtempSync(join(tmpdir(), 'tl-lab-'));
    writeFileSync(join(lab, 'tuning-engine.mjs'), FAKE_ENGINE);
    writeFileSync(join(lab, 'index.html'), '<!doctype html><title>page</title>');
    mkdirSync(join(lab, 'worlds'));
    await startServer();
  }, 20000);
  afterAll(async () => {
    await stopServer();
    rmSync(lab, { recursive: true, force: true });
  });

  it('serves the page, the info, the catalog and plan checks', async () => {
    expect((await api('/')).bytes!.toString()).toMatch(/page/);
    const info = (await api('/api/info')).json;
    expect(info.version).toBe('9.9.9');
    expect(info.defaultJobs).toBe(2);
    expect(info.tests[0].id).toBe('france');
    expect((await api('/api/catalog')).json).toHaveLength(1);
    const ok = (await api('/api/check', { method: 'POST', body: { name: 'p', test: { kind: 'war', war: 'france' }, settings: {}, repeats: 3 } })).json;
    expect(ok).toMatchObject({ problems: [], games: 3, combinations: 1 });
    expect((await api('/api/check', { method: 'POST', body: { name: 'p', settings: { 'rules.bad': [1] }, repeats: 1 } })).json.problems).toHaveLength(1);
  });

  it('plays a run, keeps a crashed game, writes reports and exports a zip', async () => {
    const bad = await api('/api/runs', { method: 'POST', body: { plan: { name: 'p', settings: { 'rules.bad': [1] }, repeats: 1 } } });
    expect(bad.status).toBe(400);
    const { id } = (await api('/api/runs', { method: 'POST', body: { plan: { name: 'first', test: { kind: 'war', war: 'france' }, settings: {}, repeats: 4, crash: true }, jobs: 2 } })).json;
    expect(id).toMatch(/^\d{8}-\d{6}-first$/);
    const run = await waitFor(`/api/runs/${id}`, (j) => j.meta.status === 'done');
    expect(run.progress).toMatchObject({ done: 4, total: 4, failed: 1, etaMinutes: 0 });
    expect(run.recent).toHaveLength(4);
    expect((await api(`/api/runs/${id}/records`)).json).toHaveLength(4);
    expect((await api(`/api/runs/${id}/file/summary.md`)).bytes!.toString()).toMatch(/Games: 4/);
    const story = await api(`/api/runs/${id}/file/stories/0-r0.md`);
    expect(story.type).toMatch(/markdown/);
    for (const bad of ['..%2Fmeta.json', 'stories%2F..%2F..%2Fx', '%2Fetc%2Fpasswd', 'a\\b']) {
      expect([400, 404]).toContain((await api(`/api/runs/${id}/file/${bad}`)).status);
    }
    expect((await api('/api/runs/..%2F..%2Fx')).status).toBeGreaterThanOrEqual(400);
    const zip = await api(`/api/runs/${id}/export`);
    expect(zip.type).toBe('application/zip');
    expect(zip.headers.get('content-disposition')).toContain(`FrontWar-${id}.zip`);
    const names = zip.bytes!.toString('latin1');
    for (const f of ['README-FIRST.md', 'summary.md', 'results.jsonl', 'plan.json', 'meta.json', 'stories/0-r0.md']) expect(names).toContain(f);
  });

  it('stops after the games under way, resumes, and stops runs cut off by a restart', async () => {
    const plan = { name: 'second', test: { kind: 'war', war: 'france' }, settings: {}, repeats: 12, ms: 300 };
    const { id } = (await api('/api/runs', { method: 'POST', body: { plan, jobs: 2 } })).json;
    await waitFor(`/api/runs/${id}`, (j) => j.meta.done >= 2);
    await api(`/api/runs/${id}/stop`, { method: 'POST' });
    const stopped = await waitFor(`/api/runs/${id}`, (j) => j.meta.status === 'stopped');
    expect(stopped.meta.done).toBeLessThan(12);
    // CONTEXT.md compares with the earlier run of the same test.
    expect(readFileSync(join(lab, 'runs', id, 'CONTEXT.md'), 'utf8')).toMatch(/previous: \d{8}-\d{6}-first/);
    expect((await api(`/api/runs/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect(existsSync(join(lab, 'runs', id))).toBe(false);

    const again = (await api('/api/runs', { method: 'POST', body: { plan, jobs: 2 } })).json.id;
    await waitFor(`/api/runs/${again}`, (j) => j.meta.done >= 2);
    expect((await api(`/api/runs/${again}`, { method: 'DELETE' })).status).toBe(409);
    await stopServer();
    await startServer();
    const after = (await api(`/api/runs/${again}`)).json;
    expect(after.meta.status).toBe('stopped');
    const before = after.meta.done;
    await api(`/api/runs/${again}/resume`, { method: 'POST' });
    const done = await waitFor(`/api/runs/${again}`, (j) => j.meta.status === 'done', 30000);
    expect(done.meta.done).toBe(12);
    // Games already recorded were not played again.
    const runs = (await api(`/api/runs/${again}/records`)).json.map((r: { run: string }) => r.run);
    expect(new Set(runs).size).toBe(12);
    expect(before).toBeGreaterThan(0);
  }, 60000);

  it('queues a study and exports it as one zip with STUDY.md', async () => {
    const list = (await api('/api/studies')).json;
    expect(list.studies[0].id).toBe('claude');
    expect((await api('/api/studies', { method: 'POST', body: { id: 'nope' } })).status).toBe(404);
    const { studyId, runIds } = (await api('/api/studies', { method: 'POST', body: { id: 'claude', budget: 6, jobs: 2 } })).json;
    expect(runIds).toHaveLength(2);
    for (const id of runIds) expect((await api(`/api/runs/${id}`)).json.meta.study).toBe(studyId);
    const s = await waitFor(`/api/studies/${studyId}`, (j) => j.progress.status === 'done', 30000);
    expect(s.progress).toMatchObject({ done: 5, total: 5 });
    expect((await api('/api/studies')).json.started[0].studyId).toBe(studyId);
    const zip = await api(`/api/studies/${studyId}/export`);
    const text = zip.bytes!.toString('latin1');
    expect(text).toContain('STUDY.md');
    for (const id of runIds) expect(text).toContain(`runs/${id}/summary.md`);
  }, 40000);
});

describe('decision scorecard and the computer\'s eyes in the lab', () => {
  it('labels every scorecard outcome in plain words', () => {
    expect(describeDecision('dec.DEU.mainEffort.FRA')).toMatchObject({ label: 'DEU: Main effort where history put it (against FRA)', unit: 'yes=1' });
    expect(describeDecision('dec.GBR.idle').label).toBe('GBR: Nobody idle at war');
    expect(describeDecision('dec.DEU.borderDayOne.SUN.value').label).toContain('the figure judged');
  });
  it('takes five snapshots on the review\'s dates', () => {
    expect(EYES_DATES).toEqual(['1939-09-01', '1940-05-10', '1941-06-22', '1941-12-01', '1944-06-01']);
    expect(EYES_DAYS).toHaveLength(5);
    expect([...EYES_DAYS].sort((a, b) => a - b)).toEqual(EYES_DAYS);
  });
  it('reads what each great power meant to do from the 1939 start', async () => {
    const { buildLand } = await import('../src/game/setup');
    const { loadGame } = await import('../src/sim');
    const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
    const land = buildLand(read('public/map/world.json'), read('public/scenario/1936.json'));
    const state = loadGame((read('public/scenario/1939.json') as { save: string }).save);
    const snap = eyesSnapshot(state, land, ['DEU', 'FRA', 'SUN'], '1939-08-31');
    expect(snap.countries.map((c) => c.country)).toEqual(['DEU', 'FRA', 'SUN']);
    const deu = snap.countries[0]!;
    expect(deu.formations).toBeGreaterThan(50);
    expect(eyesMarkdown([snap])).toContain('DEU');
  });
});


// The Tuning Lab: a small web server on this computer only (127.0.0.1) that plans, plays, watches,
// browses and exports tuning sweeps, and opens its page in the browser. Needs only Node.js 22+.
//
//   node server.mjs [--dir LABFOLDER] [--port 4317] [--jobs N] [--no-open]
//
// The lab folder holds tuning-engine.mjs (the game), worlds/ (saved worlds the war tests start from),
// index.html (the page) and runs/ (every run: plan, results, stories, reports). Each game is played in
// a fresh worker thread (play-worker.mjs), several at once; this thread alone writes the files.
// The routes are described in API.md.
import http from 'node:http';
import { Worker } from 'node:worker_threads';
import { availableParallelism, totalmem, platform } from 'node:os';
import { spawn } from 'node:child_process';
import { makeZip } from './zip.mjs';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------------------------
// Options

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const LAB = resolve(opt('dir', here));
const ENGINE = join(LAB, 'tuning-engine.mjs');
const WORLDS = join(LAB, 'worlds');
const RUNS = join(LAB, 'runs');
const STUDIES = join(LAB, 'studies');
const WORKER = join(here, 'play-worker.mjs');
const OPEN = !argv.includes('--no-open');
const FIRST_PORT = Number(opt('port', 4317));
const REPORT_EVERY = 25;

if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error('The Tuning Lab needs Node.js 22 or newer: download the LTS version from https://nodejs.org');
  process.exit(1);
}
if (!existsSync(ENGINE)) {
  console.error(`No tuning-engine.mjs in ${LAB}. Start the Tuning Lab from the lab folder (or npm run tuning-lab in the repository).`);
  process.exit(1);
}
const E = await import(pathToFileURL(ENGINE).href);

const CORES = availableParallelism();
// Each game thread needs memory for a whole world: keep about 1.25 GB per game.
const MAX_JOBS = Math.max(1, Math.min(CORES, Math.floor(totalmem() / 1024 ** 3 / 1.25), 64));
const DEFAULT_JOBS = Math.max(1, Math.min(MAX_JOBS, Number(opt('jobs', 0)) || CORES - 1 || 1));

const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };
const versionFile = readJson(join(LAB, 'version.json'), {});
const INFO = {
  version: versionFile.game ?? E.VERSION,
  commit: versionFile.commit ?? 'unknown',
  built: versionFile.date ?? null,
  cores: CORES,
  defaultJobs: DEFAULT_JOBS,
  maxJobs: MAX_JOBS,
  worlds: (E.histories(WORLDS, '1940-03-01') ?? []).length,
  tests: E.tests(),
};

// ---------------------------------------------------------------------------------------------
// Runs on disk and the queue

/** id -> { id, dir, meta, plan, todo, inflight, stopping, wall[], sinceReport } */
const runs = new Map();
/** Run ids waiting their turn, in order. */
const queue = [];
let active = null;

const SAFE_ID = /^[\w.-]+$/;
const safeId = (id) => typeof id === 'string' && SAFE_ID.test(id) && !id.includes('..');
const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const saveMeta = (r) => writeFileSync(join(r.dir, 'meta.json'), JSON.stringify(r.meta, null, 1));

function countRecords(r) {
  const records = E.readResults(r.dir);
  r.meta.done = records.length;
  r.meta.failed = records.filter((x) => x.error).length;
  return records;
}

function loadRuns() {
  mkdirSync(RUNS, { recursive: true });
  for (const id of readdirSync(RUNS).sort()) {
    const dir = join(RUNS, id);
    const meta = readJson(join(dir, 'meta.json'), null);
    const plan = readJson(join(dir, 'plan.json'), null);
    if (!meta || !plan || !safeId(id)) continue;
    const r = { id, dir, meta, plan, todo: [], inflight: new Set(), stopping: false, wall: [], sinceReport: 0 };
    // A run cut off by closing the lab is stopped; it carries on with Resume.
    if (meta.status === 'running' || meta.status === 'queued') meta.status = 'stopped';
    countRecords(r);
    saveMeta(r);
    runs.set(id, r);
  }
}

function newRun(plan, jobs, study) {
  const base = `${stamp()}-${plan.name}`;
  let id = base;
  for (let n = 2; runs.has(id) || existsSync(join(RUNS, id)); n++) id = `${base}-${n}`;
  const dir = join(RUNS, id);
  mkdirSync(join(dir, 'stories'), { recursive: true });
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
  const meta = {
    id, name: plan.name, created: new Date().toISOString(), version: INFO.version, commit: INFO.commit,
    jobs: Math.max(1, Math.min(MAX_JOBS, Math.round(Number(jobs) || DEFAULT_JOBS))),
    status: 'queued', done: 0, total: E.listGames(plan).length, failed: 0, started: null, finished: null, secondsPerGame: null,
    ...(study ? { study } : {}),
  };
  const r = { id, dir, meta, plan, todo: [], inflight: new Set(), stopping: false, wall: [], sinceReport: 0 };
  runs.set(id, r);
  saveMeta(r);
  queue.push(id);
  return r;
}

function pump() {
  while (!active && queue.length) {
    const r = runs.get(queue.shift());
    if (!r || r.meta.status !== 'queued') continue;
    start(r);
  }
}

function start(r) {
  active = r;
  r.stopping = false;
  r.sinceReport = 0;
  const all = E.listGames(r.plan);
  const have = new Set(countRecords(r).map((x) => x.run));
  r.todo = all.filter((g) => !have.has(g.run));
  Object.assign(r.meta, { status: 'running', total: all.length, started: r.meta.started ?? new Date().toISOString(), finished: null });
  saveMeta(r);
  console.log(`Run ${r.id}: ${all.length} games, ${have.size} already played, ${r.meta.jobs} at once.`);
  fill(r);
}

function fill(r) {
  while (!r.stopping && r.inflight.size < r.meta.jobs && r.todo.length) launch(r, r.todo.shift());
  if (r.inflight.size === 0 && (r.stopping || r.todo.length === 0)) finish(r);
}

function launch(r, game) {
  const began = Date.now();
  const worker = new Worker(WORKER, { workerData: { engine: ENGINE, plan: r.plan, game, worldsDir: WORLDS } });
  r.inflight.add(worker);
  let settled = false;
  const settle = (played, loadSeconds) => {
    if (settled) return;
    settled = true;
    r.inflight.delete(worker);
    worker.terminate().catch(() => {});
    try {
      E.keepGame(r.dir, played);
    } catch (error) {
      console.error(`Could not keep game ${game.run}: ${error.message}`);
    }
    r.meta.done++;
    if (played.record.error) {
      r.meta.failed++;
      console.log(`  game ${game.run} CRASHED: ${played.record.error.split('\n')[0]}`);
    } else {
      r.wall.push((Date.now() - began) / 1000);
      if (r.wall.length > 20) r.wall.shift();
      r.meta.secondsPerGame = Math.round((r.wall.reduce((a, b) => a + b, 0) / r.wall.length) * 10) / 10;
      if (loadSeconds !== undefined) r.meta.loadSeconds = Math.round(loadSeconds * 10) / 10;
      console.log(`  ${r.meta.done}/${r.meta.total} game ${game.run} ${played.record.seconds}s (about ${etaMinutes(r)} min left)`);
    }
    saveMeta(r);
    if (++r.sinceReport >= REPORT_EVERY) { r.sinceReport = 0; report(r); }
    fill(r);
  };
  worker.on('message', (m) => settle(m.ok ? m.played : E.crashedGame(game, m.error), m.loadSeconds));
  worker.on('error', (error) => settle(E.crashedGame(game, String(error?.stack ?? error))));
  worker.on('exit', (code) => settle(E.crashedGame(game, `The game's thread stopped (code ${code}) before it finished.`)));
}

function finish(r) {
  if (active !== r) return;
  const complete = !r.stopping && r.todo.length === 0;
  Object.assign(r.meta, { status: complete ? 'done' : 'stopped', finished: complete ? new Date().toISOString() : null });
  r.todo = [];
  r.stopping = false;
  report(r);
  saveMeta(r);
  console.log(`Run ${r.id} ${r.meta.status}: ${r.meta.done}/${r.meta.total} games, ${r.meta.failed} crashed.`);
  active = null;
  pump();
}

/** The last earlier run of the same test with results, for comparison in CONTEXT.md. */
function previousOf(r) {
  const test = E.testOf(r.plan)?.id;
  const earlier = [...runs.values()]
    .filter((x) => x !== r && x.meta.created < r.meta.created && E.testOf(x.plan)?.id === test && x.meta.done > 0)
    .sort((a, b) => (a.meta.created < b.meta.created ? 1 : -1))[0];
  return earlier ? { id: earlier.id, plan: earlier.plan, records: E.readResults(earlier.dir) } : undefined;
}

function report(r) {
  if (!existsSync(join(r.dir, 'results.jsonl'))) return false;
  try {
    E.writeReport(r.dir, previousOf(r), { version: { game: INFO.version, commit: INFO.commit, built: INFO.built ?? undefined }, worlds: INFO.worlds || undefined });
    return true;
  } catch (error) {
    console.error(`Report for ${r.id} failed: ${error.stack ?? error}`);
    return false;
  }
}

function etaMinutes(r) {
  const left = r.meta.status === 'running' || r.meta.status === 'queued' ? r.meta.total - r.meta.done : 0;
  if (left <= 0) return 0;
  const each = r.meta.secondsPerGame ?? E.minutesPerGame(r.plan) * 60;
  return Math.ceil((each * left) / Math.max(1, Math.min(r.meta.jobs, left)) / 60);
}

const progress = (r) => ({ done: r.meta.done, total: r.meta.total, failed: r.meta.failed, etaMinutes: etaMinutes(r) });

function stop(r) {
  if (r.meta.status === 'queued') {
    const at = queue.indexOf(r.id);
    if (at >= 0) queue.splice(at, 1);
    r.meta.status = 'stopped';
    saveMeta(r);
  } else if (r.meta.status === 'running') {
    r.stopping = true;
    fill(r);
  }
}

function resume(r) {
  if (r.meta.status === 'running' || r.meta.status === 'queued') return;
  r.meta.status = 'queued';
  saveMeta(r);
  queue.push(r.id);
  pump();
}

/** The last records in the order they were played (results.jsonl order). */
function recentRecords(r, n) {
  const file = join(r.dir, 'results.jsonl');
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a cut-off line */ }
  }
  return out.slice(-n);
}

// ---------------------------------------------------------------------------------------------
// Studies

const studies = new Map();
function loadStudies() {
  mkdirSync(STUDIES, { recursive: true });
  for (const f of readdirSync(STUDIES).filter((x) => x.endsWith('.json')).sort()) {
    const s = readJson(join(STUDIES, f), null);
    if (s && safeId(s.studyId)) studies.set(s.studyId, s);
  }
}
function studyProgress(s) {
  const p = { done: 0, total: 0, failed: 0, etaMinutes: 0 };
  for (const id of s.runIds) {
    const r = runs.get(id);
    if (!r) continue;
    const q = progress(r);
    p.done += q.done; p.total += q.total; p.failed += q.failed;
    p.etaMinutes += r.meta.status === 'queued' || r.meta.status === 'running'
      ? (r === active ? q.etaMinutes : Math.ceil(((q.total - q.done) * E.minutesPerGame(r.plan)) / Math.max(1, r.meta.jobs))) : 0;
  }
  const statuses = s.runIds.map((id) => runs.get(id)?.meta.status).filter(Boolean);
  const status = statuses.some((x) => x === 'running') ? 'running' : statuses.some((x) => x === 'queued') ? 'queued'
    : statuses.length && statuses.every((x) => x === 'done') ? 'done' : 'stopped';
  return { ...p, status };
}
const studyView = (s) => ({ ...s, progress: studyProgress(s), runs: s.runIds.map((id) => runs.get(id)?.meta).filter(Boolean) });

function startStudy(id, budget, jobs) {
  const info = E.studies(budget).find((s) => s.id === id);
  if (!info) return null;
  const studyId = `${stamp()}-study-${id}`;
  const runIds = info.runs.map((x) => newRun(x.plan, jobs, studyId).id);
  const s = { studyId, id, label: info.label, description: info.description, budget: info.budget, games: info.games, runIds, created: new Date().toISOString() };
  writeFileSync(join(STUDIES, `${studyId}.json`), JSON.stringify(s, null, 1));
  studies.set(studyId, s);
  pump();
  return s;
}

/** Every file in a folder, as zip entries under `prefix`. */
function folderEntries(dir, prefix) {
  const out = [];
  const walk = (d, p) => {
    for (const f of readdirSync(d).sort()) {
      const full = join(d, f);
      const st = statSync(full);
      if (st.isDirectory()) walk(full, `${p}${f}/`);
      else if (st.isFile()) out.push({ name: `${p}${f}`, data: readFileSync(full), mtime: st.mtime });
    }
  };
  walk(dir, prefix);
  return out;
}

const describeFiles = `- \`summary.md\` — read this first: the ranking of the mixes of numbers tried, which numbers mattered, and how sure that is.
- \`CONTEXT.md\` / \`context.json\` — what the games themselves don't say: what each number is and where it lives in the rules, the history yardsticks, how much luck moves each result, and how this run compares with the one before it.
- \`plan.json\` — what was tried (the numbers and their ranges, games per mix, goals).
- \`meta.json\` — when it ran, on which game version, how many games, how long each took.
- \`results.jsonl\` / \`results.csv\` — one line per game: the numbers used and every outcome.
- \`dashboard.html\` — the charts, for a person to open in a browser.
- \`stories/<mix>-r<game>.md\` — a short story of each game (events, alarms, each great power's arc); \`stories/*.json.gz\` — the full black box of the first games of each mix (monthly vitals, battles, the computer's orders); \`stories/*.why.md\` — the why report of each war game: the computer's diary read back as the chain from armies to objective with its first broken link, each side's war plan, each army's reasons day by day, the defender's will to fight. summary.md tallies the verdicts under "Why it went the way it did". In whole games each story also has the decision scorecard (did the computer's main effort, army at the border, objectives, wars on time and attacks match what history needs; checks in data/ai/decisions.json; outcomes \`dec.<country>.<check>\`) and "What the computer saw" on five dates (posture, rival, each army's plan and target, formations near each front); summary.md has the pass rate of every check under "Decisions the computer made".`;

function runReadme(r) {
  const t = E.testOf(r.plan);
  return `# FrontWar tuning run ${r.id}

Hand this whole zip to Claude and ask it to read this file first, then \`summary.md\` and \`CONTEXT.md\`, and to suggest the next change to the rules (or the next run to try).

- Test: ${t ? t.label : JSON.stringify(r.plan.test)}
- ${r.plan.description ?? ''}
- Games: ${r.meta.done} of ${r.meta.total} played (${r.meta.failed} crashed); status ${r.meta.status}
- Game version ${r.meta.version} (${r.meta.commit}); created ${r.meta.created}

## The files

${describeFiles}
`;
}

/** A run's result in a few lines, from its summary: the overview and the top of the ranking. */
function summaryGist(dir) {
  const text = existsSync(join(dir, 'summary.md')) ? readFileSync(join(dir, 'summary.md'), 'utf8') : '';
  if (!text) return '_No summary yet: the run has no finished games._';
  const lines = text.split('\n');
  const out = [];
  let i = 1;
  for (; i < lines.length && !lines[i].startsWith('## '); i++) if (lines[i].trim()) out.push(lines[i]);
  const rank = lines.findIndex((l) => l.startsWith('## Combination ranking') || l.startsWith('## Combinations'));
  if (rank >= 0) {
    const table = [];
    for (let j = rank + 1; j < lines.length && !lines[j].startsWith('## '); j++) if (lines[j].startsWith('|')) table.push(lines[j]);
    if (table.length) out.push('', 'Top of the ranking:', '', ...table.slice(0, 5));
  }
  return out.join('\n');
}

function studyReadme(s) {
  const p = studyProgress(s);
  const parts = s.runIds.map((id) => {
    const r = runs.get(id);
    if (!r) return `## ${id}\n\n(missing)`;
    const t = E.testOf(r.plan);
    return `## ${t ? t.label : r.plan.name} — \`runs/${id}/\`

${r.meta.done} of ${r.meta.total} games (${r.meta.failed} crashed), ${r.meta.status}. Read \`runs/${id}/summary.md\` and \`runs/${id}/CONTEXT.md\`.

${summaryGist(r.dir)}`;
  });
  return `# FrontWar study: ${s.label} (${s.studyId})

${s.description ?? ''}

Hand this whole zip to Claude. It holds ${s.runIds.length} runs, ${p.done} games in all (${p.failed} crashed), each run in its own folder under \`runs/\`. Game version ${INFO.version} (${INFO.commit}); started ${s.created}; games budget ${s.budget}.

## What to ask Claude

- "Read STUDY.md, then each run's summary.md and CONTEXT.md. Which numbers matter most in each war, and in which direction?"
- "Which mix comes closest to history in France 1940 and in Russia 1941 at the same time? Is the difference bigger than luck?"
- "What would you change in the rule files, and what should the next, smaller run test to confirm it?"
- "Read each summary's 'Why it went the way it did' and 'What the computer did, across all games'. Which habits of the computer's play show up whatever the numbers, and what in its logic would you change?"
- "In the whole 1936-45 games, when did each capital fall (capitalFell), how much ground had each great power lost on 1 Dec 1941, 1 Jul 1943 and 1 May 1945 (lostPct41/43/45), and what do the why reports for Barbarossa, Japan in China and the Allies' way back to Berlin say broke first?"
- "Read 'Decisions the computer made' in summary.md: which of the computer's decisions fail most often, and which failed decision explains each missed yardstick? Use the five 'What the computer saw' snapshots in the stories to show where its armies were."

## In each run folder

${describeFiles}

${parts.join('\n\n')}
`;
}

// ---------------------------------------------------------------------------------------------
// HTTP

const TYPES = {
  '.md': 'text/markdown; charset=utf-8', '.html': 'text/html; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jsonl': 'application/x-ndjson; charset=utf-8', '.gz': 'application/gzip', '.txt': 'text/plain; charset=utf-8',
};
const typeOf = (name) => TYPES[(/\.[^.]+$/.exec(name) ?? [''])[0]] ?? 'application/octet-stream';

function send(res, code, body, type = 'application/json; charset=utf-8', headers = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const fail = (res, code, error, extra = {}) => send(res, code, { error, ...extra });

function readBody(req) {
  return new Promise((ok, no) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 5e6) { no(new Error('Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      try { ok(text ? JSON.parse(text) : {}); } catch { no(new Error('The request is not valid JSON.')); }
    });
    req.on('error', no);
  });
}

/** A file of a run folder, or null when the name is unsafe or leaves the folder. */
function runFilePath(r, name) {
  if (typeof name !== 'string' || name.includes('..') || name.includes('\\') || name.includes('\0')) return null;
  if (!/^(stories\/)?[\w][\w.-]*$/.test(name)) return null;
  const full = resolve(r.dir, name);
  if (!full.startsWith(r.dir + sep)) return null;
  return full;
}

function check(plan) {
  const problems = E.checkPlan(plan);
  let games = 0, combinations = 0;
  if (!problems.length) { games = E.listGames(plan).length; combinations = E.combinations(plan); }
  const minutes = Math.ceil((games * E.minutesPerGame(plan)) / DEFAULT_JOBS);
  return { problems, warnings: problems.length || typeof E.warnings !== "function" ? [] : E.warnings(plan), games, combinations, minutes };
}

let catalogCache = null;
function catalog() {
  if (!catalogCache) {
    try { catalogCache = E.catalog(); } catch (error) { console.error(`The rule catalog could not be built: ${error.message}`); catalogCache = []; }
  }
  return catalogCache;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return fail(res, 400, 'Bad address.'); }
  const method = req.method;
  let m;

  if (method === 'GET' && (p === '/' || p === '/index.html')) {
    const page = [join(LAB, 'index.html'), join(here, 'index.html')].find((f) => existsSync(f));
    if (!page) return send(res, 200, '<!doctype html><meta charset="utf-8"><title>Tuning Lab</title><p>The Tuning Lab page (index.html) is missing from this folder. The API is running.</p>', 'text/html; charset=utf-8');
    return send(res, 200, readFileSync(page), 'text/html; charset=utf-8');
  }
  if (method === 'GET' && p === '/api/info') return send(res, 200, INFO);
  if (method === 'POST' && p === '/api/quit') { send(res, 200, { status: 'closing' }); setTimeout(() => shutdown(), 200); return; }
  if (method === 'GET' && p === '/api/catalog') return send(res, 200, catalog());
  if (method === 'POST' && p === '/api/check') return send(res, 200, check(await readBody(req)));

  if (p === '/api/runs') {
    if (method === 'GET') return send(res, 200, [...runs.values()].map((r) => r.meta).sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0)));
    if (method === 'POST') {
      const body = await readBody(req);
      const plan = body?.plan;
      if (!plan || typeof plan !== 'object') return fail(res, 400, 'Send { plan, jobs }.');
      const problems = E.checkPlan(plan);
      if (problems.length) return fail(res, 400, problems.join(' '), { problems });
      const r = newRun(plan, body.jobs);
      pump();
      return send(res, 200, { id: r.id });
    }
  }

  if (p === '/api/studies') {
    if (method === 'GET') {
      const budget = Number(url.searchParams.get('budget')) || E.DEFAULT_BUDGET;
      return send(res, 200, {
        studies: E.studies(budget),
        started: [...studies.values()].sort((a, b) => (a.created < b.created ? 1 : -1)).map(studyView),
      });
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const budget = Math.max(4, Math.min(100000, Math.round(Number(body.budget) || E.DEFAULT_BUDGET)));
      if (typeof body.id !== 'string') return fail(res, 400, 'Send { id, budget, jobs }.');
      const s = startStudy(body.id, budget, body.jobs);
      if (!s) return fail(res, 404, `No study "${body.id}".`);
      return send(res, 200, { studyId: s.studyId, runIds: s.runIds });
    }
  }
  if ((m = /^\/api\/studies\/([^/]+)(?:\/(export|stop|resume))?$/.exec(p))) {
    if (!safeId(m[1])) return fail(res, 400, 'Bad study id.');
    const s = studies.get(m[1]);
    if (!s) return fail(res, 404, 'No such study.');
    const action = m[2];
    if (!action && method === 'GET') return send(res, 200, studyView(s));
    if (action === 'export' && method === 'GET') {
      for (const id of s.runIds) { const r = runs.get(id); if (r && r !== active && r.meta.done > 0 && !existsSync(join(r.dir, 'summary.md'))) report(r); }
      const entries = [{ name: 'STUDY.md', data: Buffer.from(studyReadme(s)) }];
      for (const id of s.runIds) if (runs.get(id)) entries.push(...folderEntries(runs.get(id).dir, `runs/${id}/`));
      return send(res, 200, makeZip(entries), 'application/zip', { 'content-disposition': `attachment; filename="FrontWar-${s.studyId}.zip"` });
    }
    if (action === 'stop' && method === 'POST') { for (const id of s.runIds) if (runs.get(id)) stop(runs.get(id)); return send(res, 200, { ok: true }); }
    if (action === 'resume' && method === 'POST') { for (const id of s.runIds) if (runs.get(id) && runs.get(id).meta.status !== 'done') resume(runs.get(id)); return send(res, 200, { ok: true }); }
    return fail(res, 405, 'Not allowed.');
  }

  if ((m = /^\/api\/runs\/([^/]+)(?:\/(records|stop|resume|report|export|file\/(.+)))?$/.exec(p))) {
    if (!safeId(m[1])) return fail(res, 400, 'Bad run id.');
    const r = runs.get(m[1]);
    if (!r) return fail(res, 404, 'No such run.');
    const action = m[2];
    if (!action) {
      if (method === 'GET') {
        return send(res, 200, { meta: r.meta, plan: r.plan, recent: recentRecords(r, 20), progress: progress(r), outcomes: E.outcomes(r.plan, recentRecords(r, 50)) });
      }
      if (method === 'DELETE') {
        if (r.meta.status === 'running') return fail(res, 409, 'Stop the run first.');
        stop(r);
        runs.delete(r.id);
        rmSync(r.dir, { recursive: true, force: true });
        return send(res, 200, { ok: true });
      }
      return fail(res, 405, 'Not allowed.');
    }
    if (action === 'records' && method === 'GET') return send(res, 200, E.readResults(r.dir));
    if (action === 'stop' && method === 'POST') { stop(r); return send(res, 200, { ok: true, status: r.stopping ? 'stopping' : r.meta.status }); }
    if (action === 'resume' && method === 'POST') { resume(r); return send(res, 200, { ok: true, status: r.meta.status }); }
    if (action === 'report' && method === 'POST') return send(res, 200, { ok: report(r) });
    if (action === 'export' && method === 'GET') {
      if (r !== active && r.meta.done > 0 && !existsSync(join(r.dir, 'summary.md'))) report(r);
      const entries = [{ name: 'README-FIRST.md', data: Buffer.from(runReadme(r)) }, ...folderEntries(r.dir, '')];
      return send(res, 200, makeZip(entries), 'application/zip', { 'content-disposition': `attachment; filename="FrontWar-${r.id}.zip"` });
    }
    if (m[3] !== undefined && method === 'GET') {
      const full = runFilePath(r, m[3]);
      if (!full) return fail(res, 400, 'Bad file name.');
      if (!existsSync(full) || !statSync(full).isFile()) return fail(res, 404, 'Not written yet.');
      return send(res, 200, readFileSync(full), typeOf(full));
    }
    return fail(res, 405, 'Not allowed.');
  }
  return fail(res, 404, 'Not found.');
}

// ---------------------------------------------------------------------------------------------
// Start

loadRuns();
loadStudies();

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) fail(res, 500, String(error?.message ?? error));
    else res.end();
  });
});

function listen(port) {
  return new Promise((ok, no) => {
    const onError = (error) => { server.off('listening', onListen); no(error); };
    const onListen = () => { server.off('error', onError); ok(port); };
    server.once('error', onError);
    server.once('listening', onListen);
    server.listen(port, '127.0.0.1');
  });
}
let port = FIRST_PORT;
for (;; port++) {
  try { await listen(port); break; } catch (error) {
    if (error.code !== 'EADDRINUSE' || port > FIRST_PORT + 50) throw error;
  }
}
const address = `http://127.0.0.1:${port}/`;
console.log(`FrontWar Tuning Lab ${INFO.version} (${INFO.commit}) is running at ${address}`);
console.log(`Lab folder: ${LAB}. ${CORES} processor cores, ${DEFAULT_JOBS} games at once by default. Close this window (or press Ctrl+C) to stop it; runs carry on with Resume next time.`);
if (INFO.worlds === 0) console.log('Warning: no saved worlds in worlds/, so the war tests cannot start.');

if (OPEN) {
  const os = platform();
  const [cmd, args] = os === 'darwin' ? ['open', [address]] : os === 'win32' ? ['cmd', ['/c', 'start', '', address]] : ['xdg-open', [address]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* the address is printed */ }
}

const shutdown = () => {
  console.log('\nStopping: games under way are lost, finished ones are kept. Resume carries on next time.');
  for (const r of runs.values()) if (r.meta.status === 'running' || r.meta.status === 'queued') { r.meta.status = 'stopped'; try { saveMeta(r); } catch { /* */ } }
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

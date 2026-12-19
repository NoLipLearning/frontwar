// A stand-in for tools/lab/app/server.mjs, for working on index.html without the game engine.
// It serves index.html and fakes every API route in API.md with plausible data; a started run
// "plays" a few games a second so the page's progress, charts and reports can be watched.
// Usage: node tools/lab/app/mock-server.mjs [port]   (default 4399)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const port = Number(process.argv[2] || 4399);

// ---- catalog, from the real rule books where they exist ----
const catalog = [];
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(path.join(repo, p), 'utf8')); } catch { return {}; } };
const human = (k) => k.replace(/Milli$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
function walk(o, p, file, group) {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number') {
      const milli = /Milli$/.test(k);
      const parent = p.split('.').slice(-1)[0];
      catalog.push({
        path: `${p}.${k}`, value: v, file, group,
        label: `${human(parent)}: ${human(k).toLowerCase()}`,
        unit: milli ? 'thousandths' : /hours?$/i.test(k) ? 'hours' : /days?$/i.test(k) ? 'days' : '',
        note: k === 'maxCutMilli' ? 'How much armour that breaks through can cut the defender\'s losses <b>(test escaping)</b>.' : undefined,
        min: v === 0 ? 0 : Math.round(v * 0.5), max: v === 0 ? (milli ? 500 : 10) : Math.round(v * 1.6),
        usedIn: k.length % 2 ? ['land combat'] : ['the computer\'s plans', 'operations'],
      });
    } else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, `${p}.${k}`, file, group);
  }
}
const land = readJson('data/rules/land.json');
walk(land.combat || {}, 'land.rules.combat', 'data/rules/land.json', 'Land combat');
walk(land.supply || {}, 'land.rules.supply', 'data/rules/land.json', 'Supply');
walk(readJson('data/ai/default.json'), 'rules.strategy.default', 'data/ai/default.json', 'Computer strategy (everyone)');
for (const [k, v, lab] of [['holdMilli', 350, 'Germany: share of the army left holding the line'], ['oddsMilli', 350, 'Germany: attack-odds bar'], ['mainWantMilli', 2000, 'Germany: size of the main effort']])
  catalog.push({ path: `rules.strategy.countries.DEU.offensive.${k}`, value: v, file: 'data/ai/DEU.json', group: 'Computer strategy (Germany)', label: lab, unit: 'thousandths', min: Math.round(v * 0.5), max: Math.round(v * 1.5), usedIn: ['the computer\'s offensives'] });

// ---- tests ----
const warOutcomes = (att, def) => ({
  fellDays: { label: `Days until ${def}'s capital fell`, unit: 'days', note: 'counted from the cut date; empty when it held' },
  inWindow: { label: 'Capital fell in the history window', unit: 'yes=1' },
  held3: { label: `${def} provinces held by ${att} after 3 months`, unit: 'provinces' },
  lost: { label: `${att} provinces held by ${def} at the end`, unit: 'provinces' },
  attackerFormations: { label: `${att} formations at the end`, unit: 'formations' },
});
const gameOutcomes = { score: { label: 'History score', unit: '%' }, majorsAlive: { label: 'Great powers still standing', unit: 'countries' }, alarms: { label: 'Sanity alarms (bugs)', unit: 'alarms' } };
const tests = [
  { id: 'france', label: 'France 1940', description: 'Germany\'s war with France from a saved world in spring 1940. Fast: rule changes act from the cut date.', minutesPerGame: 1.5, test: { kind: 'war', war: 'france' }, outcomes: warOutcomes('DEU', 'FRA'), goals: { inWindow: { target: 1, weight: 2 }, fellDays: { target: 60, tolerance: 45 } } },
  { id: 'soviet', label: 'Russia 1941', description: 'Germany\'s attack on the Soviet Union from June 1941, played to the end of the year.', minutesPerGame: 4, test: { kind: 'war', war: 'soviet' }, outcomes: warOutcomes('DEU', 'SOV'), goals: { held3: { better: 'higher' } } },
  { id: 'game1939', label: 'Whole game from 1939', description: 'Four years from the 1939 start, scored against the history yardsticks.', minutesPerGame: 9, test: { kind: 'game', years: 4, start: '1939' }, outcomes: gameOutcomes, goals: { score: { better: 'higher', weight: 3 }, alarms: { better: 'lower' } } },
  { id: 'game1936', label: 'Whole game from 1936', description: 'Six years from the 1936 start: slow, but everything happens.', minutesPerGame: 14, test: { kind: 'game', years: 6, start: '1936' }, outcomes: gameOutcomes, goals: { score: { better: 'higher', weight: 3 } } },
];
const testOf = (t) => tests.find((x) => JSON.stringify(x.test) === JSON.stringify(t)) || tests.find((x) => x.test.kind === t?.kind && (x.test.war === t?.war)) || tests[0];

const info = { version: '0.42.0', commit: 'abc1234', built: '2026-12-18T10:00:00Z', cores: 10, defaultJobs: 9, tests };

// ---- plans ----
const isRange = (v) => v && typeof v === 'object' && !Array.isArray(v) && typeof v.min === 'number';
function combos(plan) {
  const keys = Object.keys(plan.settings || {});
  if (!keys.length) return 0;
  if (plan.design === 'grid' || !plan.design) return keys.reduce((n, k) => n * (Array.isArray(plan.settings[k]) ? plan.settings[k].length : 1), 1);
  return plan.design.random || 0;
}
function check(plan) {
  const problems = [];
  if (!plan.name) problems.push('The run needs a name.');
  const known = new Set(catalog.map((c) => c.path));
  for (const [k, v] of Object.entries(plan.settings || {})) {
    if (!known.has(k)) problems.push(`${k} is not a number the rules have.`);
    if (isRange(v) && (plan.design === 'grid' || !plan.design)) problems.push(`${k} is a range: every combination needs lists. Use random mixes.`);
    if (Array.isArray(v) && !v.length) problems.push(`${k} has no values.`);
    if (isRange(v) && v.min > v.max) problems.push(`${k}: low is above high.`);
  }
  if (!(plan.repeats >= 1)) problems.push('Games per mix must be at least 1.');
  const c = combos(plan);
  const games = (c + (plan.baseline === false ? 0 : 1)) * (plan.repeats || 0);
  const minutes = Math.round((games * testOf(plan.test).minutesPerGame) / info.defaultJobs);
  return { problems, games, combinations: c, minutes };
}

// ---- runs ----
const runs = new Map(); // id -> { meta, plan, records, timer }
const studies = new Map();
let queue = [];
const stamp = (d = new Date()) => d.toISOString().replace(/[-:T]/g, '').slice(0, 14).replace(/^(\d{8})/, '$1-');
function drawValues(plan, i) {
  const v = {};
  let s = i * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (const [k, set] of Object.entries(plan.settings)) {
    if (isRange(set)) { const x = set.min + rnd() * (set.max - set.min); v[k] = set.whole === false ? Math.round(x * 1000) / 1000 : Math.round(x); }
    else v[k] = set[Math.floor(rnd() * set.length)];
  }
  return v;
}
function gameList(plan) {
  const list = [];
  const c = combos(plan);
  const base = plan.baseline !== false;
  const sets = [];
  if (base) sets.push({ id: 0, values: {} });
  for (let i = 0; i < c; i++) sets.push({ id: sets.length, values: drawValues(plan, i + 1) });
  for (const s of sets) for (let r = 0; r < plan.repeats; r++) list.push({ combo: s.id, values: s.values, rep: r, seed: (plan.seed || 1) + r });
  return list;
}
function fakeOutcomes(test, values, rep) {
  const keys = Object.keys(values);
  const push = keys.reduce((a, k, i) => a + ((Number(values[k]) || 0) % 97) * (i % 2 ? -0.4 : 0.6), 0);
  const noise = ((rep * 7919 + keys.length * 31 + Math.floor(push)) % 23) - 11;
  if (test.test.kind === 'war') {
    const days = Math.max(15, Math.round(70 + push / 3 + noise * 2));
    const fell = days < 140 ? days : null;
    return { fellDays: fell, inWindow: fell && fell >= 25 && fell <= 75 ? 1 : 0, held3: Math.max(0, Math.round(60 + push / 4 + noise)), lost: Math.max(0, Math.round(4 - noise / 4)), attackerFormations: 120 + noise, defenderFormations: 80 - noise };
  }
  return { score: Math.max(0, Math.min(100, Math.round(55 + push / 5 + noise))), majorsAlive: 6 + (noise > 5 ? 1 : 0), alarms: noise > 9 ? 1 : 0 };
}
function newRun(plan, jobs, study) {
  const id = `${stamp()}-${plan.name}`.replace(/[^\w.-]/g, '-') + (runs.has(`${stamp()}-${plan.name}`) ? `-${runs.size}` : '');
  const games = gameList(plan);
  const meta = { id, name: plan.name, created: new Date().toISOString(), version: info.version, commit: info.commit, jobs: jobs || info.defaultJobs, status: 'queued', done: 0, total: games.length, failed: 0, started: null, finished: null, secondsPerGame: null, study };
  runs.set(id, { meta, plan, records: [], games });
  queue.push(id);
  pump();
  return id;
}
function pump() {
  if ([...runs.values()].some((r) => r.meta.status === 'running')) return;
  const next = queue.shift();
  if (!next) return;
  const r = runs.get(next);
  if (!r || r.meta.status !== 'queued') return pump();
  r.meta.status = 'running';
  r.meta.started ||= new Date().toISOString();
  const test = testOf(r.plan.test);
  r.timer = setInterval(() => {
    const doneRuns = new Set(r.records.map((x) => `${x.combo}#${x.rep}`));
    const todo = r.games.filter((g) => !doneRuns.has(`${g.combo}#${g.rep}`)).slice(0, 2);
    for (const g of todo) {
      const fail = (g.combo * 13 + g.rep) % 47 === 5;
      const rec = { run: `${g.combo}#${g.rep}`, combo: g.combo, values: g.values, rep: g.rep, seed: g.seed, outcomes: fail ? {} : fakeOutcomes(test, g.values, g.rep), seconds: Math.round((test.minutesPerGame * 60 + g.rep * 3) * 10) / 10 };
      if (fail) rec.error = 'Error: <script>alert(1)</script> province 4411 has no owner (made-up crash)';
      r.records.push(rec);
      r.meta.done = r.records.length;
      r.meta.failed = r.records.filter((x) => x.error).length;
      r.meta.secondsPerGame = Math.round((test.minutesPerGame * 60) / r.meta.jobs);
      if (r.meta.done >= 25) r.reported = true;
    }
    if (r.meta.done >= r.meta.total) { finish(r, 'done'); }
  }, 700);
}
function finish(r, status) {
  clearInterval(r.timer);
  r.timer = null;
  r.meta.status = status;
  if (status === 'done') { r.meta.finished = new Date().toISOString(); r.reported = true; }
  pump();
}
function progress(r) {
  const left = r.meta.total - r.meta.done;
  return { done: r.meta.done, total: r.meta.total, failed: r.meta.failed, etaMinutes: r.meta.status === 'done' ? 0 : Math.round((left * testOf(r.plan.test).minutesPerGame) / r.meta.jobs) };
}

// One finished run to browse from the start.
{
  const plan = JSON.parse(fs.readFileSync(path.join(repo, 'sweeps/random-france.json'), 'utf8'));
  plan.design = { random: 8, seed: 1 };
  plan.repeats = 4;
  plan.name = 'earlier-france';
  const id = newRun(plan, 9);
  const r = runs.get(id);
  queue = queue.filter((q) => q !== id);
  clearInterval(r.timer);
  const test = testOf(plan.test);
  for (const g of r.games) r.records.push({ run: `${g.combo}#${g.rep}`, combo: g.combo, values: g.values, rep: g.rep, seed: g.seed, outcomes: fakeOutcomes(test, g.values, g.rep), seconds: 88.2 });
  Object.assign(r.meta, { status: 'done', done: r.records.length, started: new Date(Date.now() - 3600e3).toISOString(), finished: new Date(Date.now() - 1800e3).toISOString(), secondsPerGame: 10, created: new Date(Date.now() - 3700e3).toISOString() });
  r.meta.id = id;
  r.reported = true;
}

// ---- studies ----
const studyInfo = (budget = 400) => {
  const pick = (prefix, n) => catalog.filter((c) => c.path.includes(prefix)).slice(0, n);
  const settings = (list) => Object.fromEntries(list.map((c) => [c.path, { min: c.min, max: c.max }]));
  const share = (f) => Math.max(1, Math.round((budget * f) / 4));
  return [{
    id: 'claude', label: 'Study for Claude', budget,
    description: 'Hundreds of games across France 1940, Russia 1941 and whole games from 1939, each with random mixes of the numbers that matter most for it.',
    runs: [
      { name: 'study-france', plan: { name: 'study-france', test: tests[0].test, settings: settings(pick('offensive', 4).concat(pick('breakthrough', 3))), design: { random: share(0.4), seed: 1 }, baseline: true, repeats: 4, goals: tests[0].goals } },
      { name: 'study-soviet', plan: { name: 'study-soviet', test: tests[1].test, settings: settings(pick('supply', 6)), design: { random: share(0.35), seed: 1 }, baseline: true, repeats: 4, goals: tests[1].goals } },
      { name: 'study-1939', plan: { name: 'study-1939', test: tests[2].test, settings: settings(pick('habits', 5)), design: { random: Math.max(1, Math.round((budget * 0.25) / 3)), seed: 1 }, baseline: true, repeats: 3, goals: tests[2].goals } },
    ],
  }];
};
function studyProgress(s) {
  const rs = s.runIds.map((i) => runs.get(i)).filter(Boolean);
  const p = { done: 0, total: 0, failed: 0, etaMinutes: 0 };
  for (const r of rs) { const q = progress(r); p.done += q.done; p.total += q.total; p.failed += q.failed; p.etaMinutes += q.etaMinutes; }
  return p;
}

// ---- files ----
function summaryMd(r) {
  const p = progress(r);
  return `# Sweep ${r.meta.name}\n\n${r.plan.description || ''}\n\n**${p.done} of ${p.total} games** played, ${p.failed} failed.\n\n## Best mixes\n\n| Mix | Goal score | fellDays | inWindow |\n|---|---:|---:|---:|\n| baseline | 0.61 | 58 | 0.75 |\n| 3 | **0.82** | 62 | 1 |\n| 5 | 0.40 | 101 | 0.25 |\n\n## What mattered\n\n- \`land.rules.combat.breakthrough.maxCutMilli\` moves *fellDays* most\n- the rest is within luck\n  - nested point\n\n1. Confirm mix 3 with \`npm run balance -- --quick\`.\n2. Then change the rule books.\n\n\`\`\`\nnpm run quick -- --war france --seeds 8\n\`\`\`\n\nA name with markup: <img src=x onerror=alert(1)> and a [link](https://example.com) and a [bad link](javascript:alert(1)).\n`;
}
function contextMd(r) {
  return `# Context for Claude\n\nVersion ${info.version} (${info.commit}).\n\n## Numbers tried\n\n${Object.keys(r.plan.settings).map((k) => `- \`${k}\` normally ${catalog.find((c) => c.path === k)?.value ?? '?'}`).join('\n')}\n\n## Noise\n\nGame-to-game spread of *fellDays* with the same rules: about 18 days.\n\n> Differences smaller than that are luck.\n`;
}
function dashboard(r) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{background:#1b1d21;color:#e6e6e6;font:14px system-ui;margin:20px}</style></head><body><h1>Dashboard (mock) for ${r.meta.name.replace(/</g, '&lt;')}</h1><p>${r.records.length} games.</p><svg width="600" height="200"><rect width="600" height="200" fill="#24272d"/>${r.records.slice(0, 200).map((x, i) => `<circle cx="${10 + (i * 590) / Math.max(1, r.records.length)}" cy="${190 - ((x.outcomes.fellDays ?? x.outcomes.score ?? 0) % 180)}" r="3" fill="#56b4e9"/>`).join('')}</svg></body></html>`;
}
function fileOf(r, name) {
  if (!r.reported && /^(summary\.md|dashboard\.html|results\.csv|CONTEXT\.md|context\.json)$/.test(name)) return null;
  if (name === 'summary.md') return ['text/markdown; charset=utf-8', summaryMd(r)];
  if (name === 'CONTEXT.md') return ['text/markdown; charset=utf-8', contextMd(r)];
  if (name === 'dashboard.html') return ['text/html; charset=utf-8', dashboard(r)];
  if (name === 'plan.json') return ['application/json', JSON.stringify(r.plan, null, 2)];
  if (name === 'meta.json') return ['application/json', JSON.stringify(r.meta, null, 2)];
  if (name === 'context.json') return ['application/json', JSON.stringify({ version: info.version }, null, 2)];
  if (name === 'results.jsonl') return ['application/x-ndjson', r.records.map((x) => JSON.stringify(x)).join('\n')];
  if (name === 'results.csv') return ['text/csv', 'run,combo,rep\n' + r.records.map((x) => `${x.run},${x.combo},${x.rep}`).join('\n')];
  const m = /^stories\/(\d+)-r(\d+)\.md$/.exec(name);
  if (m) {
    const rec = r.records.find((x) => x.combo === +m[1] && x.rep === +m[2]);
    if (!rec) return null;
    return ['text/markdown; charset=utf-8', `# Game ${rec.run}\n\nSettings: ${Object.entries(rec.values).map(([k, v]) => `${k}=${v}`).join(', ') || 'the rules as they are (baseline)'}. Seed ${rec.seed}.\n\n## Week by week\n\n- 10 May 1940: Germany attacks through the Ardennes.\n- 14 May: breakthrough at Sedan.\n- ${rec.outcomes.fellDays ?? 'never'}: Paris falls.\n\n| Date | DEU provinces | FRA provinces |\n|---|---:|---:|\n| 1 Jun | 40 | 210 |\n| 1 Jul | 160 | 90 |\n`];
  }
  return null;
}

// ---- http ----
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });
const fakeZip = (name) => Buffer.concat([Buffer.from('PK\x05\x06'), Buffer.alloc(18), Buffer.from(name)]);

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  const m = (re) => re.exec(p);
  let x;
  try {
    if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(path.join(here, 'index.html')), 'text/html; charset=utf-8');
    if (p === '/api/info') return send(res, 200, info);
    if (p === '/api/catalog') return send(res, 200, catalog);
    if (p === '/api/check' && req.method === 'POST') return send(res, 200, check(await body(req)));
    if (p === '/api/runs' && req.method === 'POST') {
      const b = await body(req);
      const c = check(b.plan || {});
      if (c.problems.length) return send(res, 400, { error: c.problems.join(' ') });
      return send(res, 200, { id: newRun(b.plan, b.jobs) });
    }
    if (p === '/api/runs') return send(res, 200, [...runs.values()].map((r) => r.meta).sort((a, b) => (a.created < b.created ? 1 : -1)));
    if (p === '/api/studies' && req.method === 'POST') {
      const b = await body(req);
      const st = studyInfo(b.budget || 400).find((s) => s.id === b.id);
      if (!st) return send(res, 404, { error: 'No such study.' });
      const studyId = `${stamp()}-study-${st.id}`;
      const runIds = st.runs.map((r) => newRun({ ...r.plan, name: `${r.name}` }, b.jobs, studyId));
      studies.set(studyId, { studyId, label: st.label, runIds, created: new Date().toISOString(), budget: b.budget });
      return send(res, 200, { studyId, runIds });
    }
    if (p === '/api/studies') return send(res, 200, { studies: studyInfo(), started: [...studies.values()].map((s) => ({ ...s, progress: studyProgress(s) })) });
    if ((x = m(/^\/api\/studies\/([^/]+)\/export$/))) {
      if (!studies.has(x[1])) return send(res, 404, { error: 'No such study.' });
      res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="FrontWar-${x[1]}.zip"` });
      return res.end(fakeZip(x[1]));
    }
    if ((x = m(/^\/api\/studies\/([^/]+)$/))) {
      const s = studies.get(x[1]);
      if (!s) return send(res, 404, { error: 'No such study.' });
      return send(res, 200, { ...s, progress: studyProgress(s) });
    }
    if ((x = m(/^\/api\/runs\/([^/]+)(?:\/(.*))?$/))) {
      const r = runs.get(x[1]);
      if (!r) return send(res, 404, { error: 'No such run.' });
      const rest = x[2] || '';
      if (!rest && req.method === 'DELETE') {
        if (r.meta.status === 'running' || r.meta.status === 'queued') return send(res, 409, { error: 'Stop the run first.' });
        runs.delete(x[1]);
        return send(res, 200, { ok: true });
      }
      if (!rest) return send(res, 200, { meta: r.meta, plan: r.plan, recent: r.records.slice(-20), progress: progress(r), outcomes: testOf(r.plan.test).outcomes });
      if (rest === 'records') return send(res, 200, r.records);
      if (rest === 'stop' && req.method === 'POST') { if (r.meta.status === 'running') finish(r, 'stopped'); else if (r.meta.status === 'queued') r.meta.status = 'stopped'; return send(res, 200, { ok: true }); }
      if (rest === 'resume' && req.method === 'POST') { if (r.meta.status !== 'running') { r.meta.status = 'queued'; queue.push(r.meta.id); pump(); } return send(res, 200, { ok: true }); }
      if (rest === 'report' && req.method === 'POST') { r.reported = true; return send(res, 200, { ok: true }); }
      if (rest === 'export') { res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="FrontWar-${r.meta.id}.zip"` }); return res.end(fakeZip(r.meta.id)); }
      if (rest.startsWith('file/')) {
        const f = fileOf(r, rest.slice(5));
        if (!f) return send(res, 404, 'Not written yet', 'text/plain');
        return send(res, 200, f[1], f[0]);
      }
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    send(res, 500, { error: String(e) });
  }
}).listen(port, '127.0.0.1', () => console.log(`mock lab on http://127.0.0.1:${port}/`));

// The Tuning Lab from the repository: builds the lab folder in reports/tuning-lab/ and starts it.
//
//   npm run tuning-lab                      make missing saved worlds, bundle the engine, start the app and open the browser
//   npm run tuning-lab -- --no-open         ...without opening the browser (the address is printed)
//   npm run tuning-lab -- --histories 3     make only 3 histories of saved worlds (default 9; existing ones are kept)
//   npm run tuning-lab -- --port 4400 --jobs 6 --out some/dir
//
// The app itself (tools/lab/app/) is the same one the offline lab download carries (npm run lab:pack):
// a small server on 127.0.0.1 that plans, plays, watches and exports tuning sweeps. See tools/lab/app/API.md.
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { build } from 'vite';
import pkg from '../package.json';
import { writeRuleNotes } from './lib/sweep-context';
import { LAB_DATES, LAB_HISTORIES } from './lib/lab-worlds';
import { defaultJobs, runJobs } from './lib/parallel';
import { Args, ROOT } from './lib/world';

/** The app's own files, copied into a lab folder (the page, the server, its worker, the starters). */
export const APP_DIR = join(ROOT, 'tools/lab/app');
const NOT_SHIPPED = new Set(['mock-server.mjs']);

/** Bundles tools/lib/tuning-engine.ts with the whole game into `<dir>/tuning-engine.mjs`. */
export async function bundleTuningEngine(dir: string): Promise<void> {
  // The rule catalog's notes (where each number is read, its doc comment) come from the source: refresh them first.
  writeRuleNotes(ROOT);
  await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    ssr: { noExternal: true },
    build: {
      ssr: join(ROOT, 'tools/lib/tuning-engine.ts'),
      outDir: dir,
      emptyOutDir: false,
      minify: false,
      target: 'node22',
      rollupOptions: { output: { format: 'es', entryFileNames: 'tuning-engine.mjs', codeSplitting: false } },
    },
  });
}

/** Copies the Tuning Lab app (tools/lab/app/*) into a lab folder. */
export function copyTuningApp(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(APP_DIR)) if (!NOT_SHIPPED.has(f)) cpSync(join(APP_DIR, f), join(dir, f));
}

export function commit(): string {
  const env = process.env.GITHUB_SHA;
  if (env) return env.slice(0, 7);
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return 'unknown'; }
}

/** The history seeds with every lab date saved in a worlds folder. */
export function savedHistories(worlds: string): number[] {
  if (!existsSync(worlds)) return [];
  const files = new Set(readdirSync(worlds));
  const seeds = new Set<number>();
  for (const f of files) { const m = /^(\d+)-/.exec(f); if (m) seeds.add(Number(m[1])); }
  return [...seeds].filter((s) => LAB_DATES.every((d) => files.has(`${s}-${d}.gz`))).sort((a, b) => a - b);
}

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  const dir = resolve(ROOT, args.text('out', 'reports/tuning-lab'));
  const worlds = join(dir, 'worlds');
  const histories = args.whole('histories', LAB_HISTORIES);
  const jobs = args.whole('jobs', defaultJobs());
  const t0 = Date.now();

  // 1. Saved worlds: the 1936 start played on by the computer, one history per seed (kept between runs).
  const have = new Set(savedHistories(worlds));
  const missing = Array.from({ length: histories }, (_, i) => i + 1).filter((s) => !have.has(s));
  if (missing.length) {
    console.log(`Making ${missing.length} saved histories (${jobs} at once, about a minute and a half each)...`);
    await runJobs(missing.map((seed) => ({ kind: 'labworld', label: `history ${seed}`, params: { seed, dir: worlds } })), jobs);
  }

  // 2. The engine and the app.
  console.log('Bundling the engine...');
  const t1 = Date.now();
  await bundleTuningEngine(dir);
  copyTuningApp(dir);
  writeFileSync(join(dir, 'version.json'), JSON.stringify({ game: pkg.version, commit: commit(), date: new Date().toISOString().slice(0, 10) }, null, 1));
  console.log(`Ready in ${Math.round((Date.now() - t0) / 1000)}s (engine bundled in ${Math.round((Date.now() - t1) / 1000)}s). Starting the Tuning Lab...`);

  // 3. The server, in its own process (it plays games in worker threads); this tool waits for it.
  const pass = argv.filter((a, i) => !['--out', '--histories'].includes(a) && !['--out', '--histories'].includes(argv[i - 1] ?? ''));
  const child = spawn(process.execPath, [join(dir, 'server.mjs'), '--dir', dir, ...pass], { stdio: 'inherit' });
  const stop = () => child.kill('SIGTERM');
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return await new Promise<number>((ok) => child.on('exit', (code) => ok(code ?? 0)));
}

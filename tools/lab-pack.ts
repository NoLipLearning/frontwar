// Builds the offline test lab: a folder (and zip) Eric can run on his own computer with only Node installed.
//
//   npm run lab:pack                 build reports/lab/FrontWar-Lab/ and reports/lab/FrontWar-Lab.zip
//   npm run lab:pack -- --reuse-worlds   keep the saved worlds already in the folder (fast, for tool changes)
//   npm run lab:pack -- --out some/dir --jobs 4 --histories 9
//
// The lab's `engine.mjs` is the game's own simulation (tools/lib/lab-engine.ts) bundled by Vite, and its
// saved worlds are the 1936 start played on by the computer with the rules as they stand now, so a rebuild
// always matches the current game. The runner files are in tools/lab/static/ and tools/lab/START-HERE.md.tpl;
// the Tuning Lab app (tools/lab/app/, started with Tuning-Lab.command / .cmd / tuning-lab.sh) and its
// engine (tools/lib/tuning-engine.ts, bundled as tuning-engine.mjs) ride along and use the same worlds.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';
import pkg from '../package.json';
import { currentDefaults } from './lib/lab-engine';
import { writeRuleNotes } from './lib/sweep-context';
import { LAB_DATES, LAB_HISTORIES, type LabWorldResult } from './lib/lab-worlds';
import { defaultJobs, runJobs } from './lib/parallel';
import { bundleTuningEngine, copyTuningApp } from './tuning-lab';
import { Args, ROOT } from './lib/world';

const LINK = 'https://github.com/noliplearning/frontwar/releases/tag/lab-latest';

function commit(): string {
  const env = process.env.GITHUB_SHA;
  if (env) return env.slice(0, 7);
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return 'unknown'; }
}

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  const outRoot = resolve(ROOT, args.text('out', 'reports/lab'));
  const dir = join(outRoot, 'FrontWar-Lab');
  const histories = args.whole('histories', LAB_HISTORIES);
  const jobs = args.whole('jobs', defaultJobs());
  const reuse = args.flag('reuse-worlds');
  const worlds = join(dir, 'worlds');
  const t0 = Date.now();

  // 1. Start from the runner files; keep the worlds if asked.
  if (!reuse) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(join(ROOT, 'tools/lab/static'))) cpSync(join(ROOT, 'tools/lab/static', f), join(dir, f));

  // 2. Saved worlds: one history per seed, saved at each start date (a few minutes, in parallel).
  if (!reuse) {
    console.log(`Playing ${histories} histories from 1936 (${jobs} at once)...`);
    const results = await runJobs<LabWorldResult>(
      Array.from({ length: histories }, (_, i) => ({ kind: 'labworld', label: `history ${i + 1}`, params: { seed: i + 1, dir: worlds } })),
      jobs,
    );
    const pre: Record<number, Record<string, number | null>> = {};
    for (const r of results) pre[r.seed] = r.seen;
    writeFileSync(join(worlds, 'prehistory.json'), JSON.stringify(pre));
  } else if (!existsSync(join(worlds, 'prehistory.json'))) throw new Error('--reuse-worlds needs worlds already in the folder');

  // 3. The engine: the game's simulation and this lab's scenarios, in one file.
  console.log('Bundling the engine...');
  await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    ssr: { noExternal: true },
    build: {
      ssr: join(ROOT, 'tools/lib/lab-engine.ts'),
      outDir: dir,
      emptyOutDir: false,
      minify: false,
      target: 'node22',
      rollupOptions: { output: { format: 'es', entryFileNames: 'engine.mjs', codeSplitting: false } },
    },
  });
  // The Tuning Lab app (tools/lab/app/: the page, its server and the double-click starters) and its engine.
  console.log('Bundling the Tuning Lab...');
  await bundleTuningEngine(dir);
  copyTuningApp(dir);

  // 4. Version, defaults and the guide.
  const info = { game: pkg.version, commit: commit(), date: new Date().toISOString().slice(0, 10), text: '' };
  info.text = `FrontWar ${info.game} · ${info.commit} · lab built ${info.date}`;
  writeFileSync(join(dir, 'version.json'), JSON.stringify(info, null, 1));
  writeFileSync(join(dir, 'defaults.json'), JSON.stringify(currentDefaults()));
  const guide = readFileSync(join(ROOT, 'tools/lab/START-HERE.md.tpl'), 'utf8')
    .replaceAll('{{game}}', info.game).replaceAll('{{commit}}', info.commit).replaceAll('{{date}}', info.date).replaceAll('{{link}}', LINK);
  writeFileSync(join(dir, 'START-HERE.md'), guide);

  // 5. Check it opens, then zip it.
  console.log('Checking the lab opens...');
  execFileSync(process.execPath, ['run.mjs', 'check'], { cwd: dir, stdio: 'inherit' });
  rmSync(join(dir, 'output'), { recursive: true, force: true });
  const zip = join(outRoot, 'FrontWar-Lab.zip');
  rmSync(zip, { force: true });
  execFileSync('zip', ['-qr', zip, 'FrontWar-Lab'], { cwd: outRoot, stdio: 'inherit' });
  console.log(`Lab ${info.text}\n  ${zip} (${Math.round(statSync(zip).size / 1e6)} MB, ${LAB_DATES.length * histories} saved worlds) in ${Math.round((Date.now() - t0) / 1000)}s`);
  return 0;
}

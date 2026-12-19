// The tuning sweep: plays many computer-only games for every combination of rule settings in a plan,
// with no Claude involved, and writes a results file, a chart dashboard and a summary for Claude.
//
//   npm run sweep -- sweeps/example-france.json            play the plan (all cores but one), then write the report
//   npm run sweep -- sweeps/example-france.json --limit 4  play at most 4 new games (a smoke test)
//   npm run sweep -- PLAN --shard 3/10 --out DIR           play every 10th game, starting with the 3rd (GitHub runs these side by side)
//   npm run sweep -- PLAN --prepare [--fresh]              only make the saved worlds a war test starts from
//   npm run sweep -- --report DIR                          merge every results*.jsonl in DIR and write the report
//
// Results go to reports/sweeps/<plan name>/ unless --out says otherwise. A stopped sweep continues where
// it stopped when started again: games already in the results are skipped. See sweeps/README.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defaultJobs, runJobs } from './lib/parallel';
import { checkPlan, checkPaths, games, readResults, shardOf, writeSweepReport, DEFAULT_SAVES } from './lib/sweep';
import type { SweepPlan } from './lib/sweep-types';
import { Args, ROOT, loadWorld } from './lib/world';

function readPlan(path: string): SweepPlan {
  const plan = JSON.parse(readFileSync(resolve(ROOT, path), 'utf8')) as SweepPlan;
  checkPlan(plan);
  return plan;
}

/** Writes summary.md, dashboard.html and results.csv for the results in `dir`. */
export function writeReport(dir: string, plan?: SweepPlan): string {
  plan ??= JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')) as SweepPlan;
  writeSweepReport(dir, plan, readResults(dir));
  return dir;
}

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  if (args.flag('report')) {
    const dir = resolve(ROOT, args.text('report', ''));
    if (!existsSync(join(dir, 'plan.json'))) throw new Error(`No plan.json in ${dir}: give the folder a sweep wrote.`);
    writeReport(dir);
    console.log(`Report: ${join(dir, 'summary.md')}\nDashboard: ${join(dir, 'dashboard.html')}`);
    return 0;
  }
  const planPath = argv.find((a) => a.endsWith('.json'));
  if (!planPath) throw new Error('Usage: npm run sweep -- sweeps/<plan>.json [--jobs N] [--shard K/N] [--out DIR] [--limit N] [--prepare] [--fresh]');
  const plan = readPlan(planPath);
  const world = loadWorld();
  const problems = checkPaths(plan, world);
  if (problems.length) throw new Error(`Some settings name no rule:\n  ${problems.join('\n  ')}`);
  const dir = resolve(ROOT, args.text('out', join('reports', 'sweeps', plan.name)));
  const jobs = args.whole('jobs', defaultJobs());

  // A war test starts from saved worlds; make the missing ones first (a few minutes each, side by side).
  if (plan.test.kind === 'war') {
    const saves = Math.min(plan.test.saves ?? DEFAULT_SAVES, plan.repeats);
    const prep = Array.from({ length: saves }, (_, rep) => ({ kind: 'sweep-save', label: `save ${rep + 1}`, params: { plan, rep, fresh: args.flag('fresh') } }));
    console.log(`Making or checking ${saves} saved world(s) before the war...`);
    await runJobs(prep, jobs, () => {});
  }
  if (args.flag('prepare')) { console.log('Saved worlds ready.'); return 0; }

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan, null, 2));
  const shard = args.text('shard', '');
  const resultsFile = shard ? `results-shard-${shard.split('/')[0]}.jsonl` : 'results.jsonl';
  const done = new Set(readResults(dir).map((r) => r.run));
  let todo = shardOf(games(plan), shard || undefined).filter((g) => !done.has(g.run));
  if (args.flag('limit')) todo = todo.slice(0, args.whole('limit', todo.length));
  const all = games(plan).length;
  console.log(`${plan.name}: ${all} games in all (${all / plan.repeats} combinations × ${plan.repeats} repeats); ${done.size} already played; playing ${todo.length} now, ${jobs} at a time.`);
  const t0 = Date.now();
  let finished = 0;
  await runJobs(todo.map((game) => ({ kind: 'sweep', label: game.run, params: { plan, game, dir, resultsFile } })), jobs, (line) => {
    if (!line.includes('@done')) return;
    finished++;
    const each = (Date.now() - t0) / finished;
    const left = Math.round((each * (todo.length - finished)) / 60000);
    console.log(`  ${finished}/${todo.length} ${line.replace(/^.*@done\s*/, '')}  (about ${left} min left)`);
  });
  console.log(`Played ${todo.length} games in ${Math.round((Date.now() - t0) / 60000)} min.`);
  if (shard) { console.log(`Shard results: ${join(dir, resultsFile)}`); return 0; }
  writeReport(dir, plan);
  console.log(`\nSummary for Claude: ${join(dir, 'summary.md')}\nDashboard (open in a browser): ${join(dir, 'dashboard.html')}\nEvery game: ${join(dir, 'results.csv')}`);
  return 0;
}

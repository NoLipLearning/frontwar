// npm run decisions: plays computer-only games with the decision scorecard on (tools/lib/decisions.ts,
// checks in data/ai/decisions.json) and writes reports/decisions/: one scorecard per game and how
// often each check passed across them. Options after --: --games 4 --seed 1 --start 1939|1936
// --until 1945-05-01 --jobs N.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Args, ROOT } from './lib/world';
import { defaultJobs, runJobs } from './lib/parallel';
import { passRates, type DecisionGame, type DecisionGameParams } from './lib/decisions';

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  const games = args.whole('games', 4), seed = args.whole('seed', 1, 0);
  const start = args.text('start', '1939') === '1936' ? '1936' : '1939';
  const until = args.text('until', '1945-05-01');
  const jobs = args.whole('jobs', defaultJobs());
  const params: DecisionGameParams[] = Array.from({ length: games }, (_, i) => ({ seed: seed + i, start, until }));
  const t0 = Date.now();
  const results = await runJobs<DecisionGame>(params.map((p) => ({ kind: 'decisions', label: `seed ${p.seed}`, params: p })), jobs);
  const dir = join(ROOT, 'reports', 'decisions');
  mkdirSync(dir, { recursive: true });
  for (const g of results) writeFileSync(join(dir, `seed-${g.seed}.md`), `# Decision scorecard, seed ${g.seed} (from ${start} to ${until})\n\n${g.markdown}\n`);
  const rates = passRates(results.map((g) => g.result));
  const lines = [`# Decision checks: ${games} games from ${start} to ${until}, seeds ${seed}-${seed + games - 1}`, '', '| Check | Passed |', '|---|---|'];
  for (const r of rates) lines.push(`| ${r.key} | ${r.passed} of ${r.of} |`);
  lines.push('', '| Capital first held by an enemy | ' + results.map((g) => `seed ${g.seed}`).join(' | ') + ' |', '|---|' + results.map(() => '---|').join(''));
  const caps = [...new Set(results.flatMap((g) => Object.keys(g.result.capitalLost)))].sort();
  for (const c of caps) lines.push(`| ${c} | ${results.map((g) => g.result.capitalLost[c] ?? 'held').join(' | ')} |`);
  lines.push('', `Took ${Math.round((Date.now() - t0) / 1000)} s. One scorecard per game: seed-N.md.`);
  writeFileSync(join(dir, 'summary.md'), lines.join('\n') + '\n');
  writeFileSync(join(dir, 'results.json'), JSON.stringify(results.map((g) => ({ seed: g.seed, values: g.result.values })), null, 1));
  console.log(lines.join('\n'));
  return 0;
}

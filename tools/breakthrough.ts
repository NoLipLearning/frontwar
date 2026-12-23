// The scripted attack of May 1940 (tools/lib/breakthrough.ts): Germany's armies follow a hand-written
// plan, the computer plays the rest. It asks whether the rules let a well-played attack win a war.
//
//   npm run breakthrough -- --seeds 4
//   npm run breakthrough -- --seeds 4 --set land.rules.combat.retreat.depth=2
//
// Pass mark: 30 or more Allied formations destroyed within 60 days and France out of the war by
// 10 August 1940, in most seeds. Uses the same saved worlds as npm run quick (--fresh makes them again).
import { checkSets } from './lib/knobs';
import { defaultJobs, runJobs } from './lib/parallel';
import { loadWorld } from './lib/world';
import type { BreakthroughResult } from './lib/breakthrough';

export async function main(args: string[]): Promise<number> {
  const value = (name: string, fallback: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1]! : fallback; };
  const sets = args.flatMap((a, i) => (a === '--set' ? [args[i + 1]!] : []));
  checkSets(loadWorld(), sets);
  const first = Number(value('seed', '1')), seeds = Number(value('seeds', '4'));
  const jobs = Array.from({ length: seeds }, (_, i) => ({ kind: 'breakthrough', label: `seed ${first + i}`, params: { seed: first + i, sets, fresh: args.includes('--fresh'), until: args.includes('--until') ? value('until', '') : undefined } }));
  const results = await runJobs<BreakthroughResult>(jobs, defaultJobs());
  let passed = 0;
  for (const r of results) {
    const pass = r.lost60 >= 30 && r.out !== '' && r.out <= '1940-08-10';
    if (pass) passed++;
    if (!args.includes('--short')) for (const line of r.log) console.log(`    ${line}`);
    console.log(`  seed ${r.seed}: ${pass ? 'pass' : 'FAIL'} | Channel ${r.coast || 'never'} | Paris ${r.paris || 'holds'} | France ${r.out ? `out ${r.out}` : 'fights on'} | Allied formations destroyed: ${r.lost60} in 60 days, ${r.lostEnd} in all; German ${r.germanLost} | ${r.seconds}s`);
  }
  console.log(`${passed} of ${results.length} pass.`);
  return 0;
}

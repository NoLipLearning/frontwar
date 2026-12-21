// The "why" report: plays one war with the computer's diary open and says, link by link, why the
// objective fell or held, and what each army was doing and why on every day of it.
//
//   npm run why -- --war soviet --seeds 2                 (from the quick-test saves; add --fresh after rule changes)
//   npm run why -- --war france --seed 3
//   npm run why -- --start 1936 --attacker JPN --defender CHN --objective CHN-004 --until 1938-07-01
//   npm run why -- --war soviet --set rules.strategy.countries.DEU.offensive.holdMilli=300
//
// Reports go to reports/why/<war>-<attacker>-<defender>-seed<N>.md. See docs/testing.md, "Why a game went wrong".
import { checkSets } from './lib/knobs';
import { defaultJobs, runJobs } from './lib/parallel';
import { loadWorld } from './lib/world';
import { WARS, type QuickWar } from './lib/quick';
import type { WhyParams, WhyResult } from './lib/why';

export async function main(args: string[]): Promise<number> {
  const value = (name: string, fallback?: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1]! : fallback; };
  const war = value('war') as QuickWar | undefined;
  if (war && !WARS[war]) throw new Error('--war must be france or soviet');
  const start = value('start') as '1936' | '1939' | undefined;
  if (!war && !start) throw new Error('Give --war france|soviet, or --start 1936|1939 with --attacker, --defender and --until');
  const attacker = value('attacker', war ? WARS[war].attacker : undefined);
  const defender = value('defender', war ? WARS[war].defender : undefined);
  if (!attacker || !defender) throw new Error('--attacker and --defender are needed with --start');
  const seeds = Number(value('seeds', '1')), first = Number(value('seed', '1'));
  const sets = args.flatMap((a, i) => (a === '--set' ? [args[i + 1]!] : []));
  checkSets(loadWorld(), sets);
  const jobs = Array.from({ length: seeds }, (_, i) => {
    const params: WhyParams = { war, start, seed: first + i, fresh: args.includes('--fresh'), sets, attacker, defender, objective: value('objective'), until: value('until'), through: args.includes('--through') };
    return { kind: 'why', label: `seed ${first + i}`, params };
  });
  const results = await runJobs<WhyResult>(jobs, defaultJobs(), () => {});
  for (const r of results) console.log(`${r.headline}\n  ${r.file}`);
  return 0;
}

// The quick war test: one war from a saved world just before it, many seeds at once.
//
//   npm run quick -- --war france --seeds 8
//   npm run quick -- --war france --seeds 8 --set rules.strategy.countries.DEU.offensive.holdMilli=300
//   npm run quick -- --war soviet --seeds 4 --fresh      (play the saves again after a rule change before the cut date)
//
// --war france: from 1 March 1940, until Paris falls or October 1940 (the window of the history yardstick, 6 months).
// --war soviet: from 1 June 1941, until Moscow falls or March 1942. --until YYYY-MM-DD changes the end. --force starts the war on its historical day (10 May 1940, 22 June 1941) if the computer has not. --set path=value (repeatable) changes a rule after the cut; paths start with rules. or land.
// The first run of a seed plays the 1939 start up to the cut and keeps it in reports/quick/ (a few minutes);
// later runs start from that save.
import { checkSets } from './lib/knobs';
import { defaultJobs, runJobs } from './lib/parallel';
import { loadWorld } from './lib/world';
import type { QuickResult, QuickWar } from './lib/quick';
import { WARS } from './lib/quick';

export async function main(args: string[]): Promise<number> {
  const flag = (name: string) => args.includes(`--${name}`);
  const value = (name: string, fallback: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1]! : fallback; };
  const war = value('war', 'france') as QuickWar;
  if (!WARS[war]) throw new Error('--war must be france or soviet');
  const seeds = Number(value('seeds', '8')), first = Number(value('seed', '1'));
  const sets = args.flatMap((a, i) => (a === '--set' ? [args[i + 1]!] : []));
  checkSets(loadWorld(), sets);
  const jobs = Array.from({ length: seeds }, (_, i) => ({ kind: 'quick', label: `seed ${first + i}`, params: { war, seed: first + i, sets, fresh: flag('fresh'), force: flag('force'), until: args.includes('--until') ? value('until', '') : undefined } }));
  const t0 = Date.now();
  const results = await runJobs<QuickResult>(jobs, defaultJobs(), () => {});
  const spec = WARS[war];
  console.log(`${war}: ${spec.defender}'s capital should fall ${spec.from} to ${spec.to}${sets.length ? `  (settings: ${sets.join(', ')})` : ''}`);
  for (const r of results) console.log(`  seed ${r.seed}: ${r.fell ? `falls ${r.fell}${r.inWindow ? '' : ' (outside window)'}` : `holds to ${r.endDate}`} | ${spec.attacker} held ${r.held3} / ${r.held6} provinces at 3 / 6 months | ${spec.defender} holds ${r.lost} of ${spec.attacker}'s | formations ${spec.attacker} ${r.attackerFormations}, ${spec.defender} ${r.defenderFormations} | ${r.seconds}s`);
  const on = results.filter((r) => r.inWindow).length;
  console.log(`In the window: ${on} of ${results.length}. Total ${Math.round((Date.now() - t0) / 1000)}s.`);
  return 0;
}

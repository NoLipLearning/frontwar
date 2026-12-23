// Sense checks: every system tested on its own in seconds (battles, surrender, war support, air).
// Each check states which way a sound rule must push; a failure names the rule to look at.
// Use these, not history games, to judge a rule change: run before and after.
//
//   npm run sense                      (all checks, 40 battles each)
//   npm run sense -- --only surrender  (one system or check id)
//   npm run sense -- --runs 100 --set land.rules.combat.fortune.milli=600
//
// Writes reports/sense.md. Exit code 1 when any check fails and --strict is given.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkSets } from './lib/knobs';
import { runSense } from './lib/sense';
import { loadWorld } from './lib/world';

export async function main(args: string[]): Promise<number> {
  const value = (name: string, fallback: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1]! : fallback; };
  const sets = args.flatMap((a, i) => (a === '--set' ? [args[i + 1]!] : []));
  const only = args.flatMap((a, i) => (a === '--only' ? [args[i + 1]!] : []));
  const runs = Number(value('runs', '40'));
  const t0 = Date.now();
  const world = loadWorld();
  checkSets(world, sets);
  const results = runSense(world, runs, only);
  const failed = results.filter((r) => !r.holds);
  const lines = ['# Sense checks', '', `${results.length - failed.length} of ${results.length} hold (${runs} battles each, ${Math.round((Date.now() - t0) / 1000)} s).${sets.length ? ` Settings: ${sets.join(', ')}.` : ''}`, ''];
  for (const sys of [...new Set(results.map((r) => r.system))]) {
    lines.push(`## ${sys}`, '');
    for (const r of results.filter((x) => x.system === sys)) {
      lines.push(`- ${r.holds ? 'HOLDS' : '**FAILS**'} \`${r.id}\`: ${r.claim}`, `  - Measured: ${r.measured}`);
      if (!r.holds) lines.push(`  - Look at: ${r.look}`);
    }
    lines.push('');
  }
  mkdirSync(join(process.cwd(), 'reports'), { recursive: true });
  writeFileSync(join(process.cwd(), 'reports', 'sense.md'), lines.join('\n'));
  for (const r of results) console.log(`${r.holds ? 'holds' : 'FAILS'}  ${r.id.padEnd(34)} ${r.measured}`);
  console.log(`\n${results.length - failed.length} of ${results.length} hold. Report: reports/sense.md (${Math.round((Date.now() - t0) / 1000)} s)`);
  return failed.length > 0 && args.includes('--strict') ? 1 : 0;
}

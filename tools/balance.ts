// The balance report: everything the test tools measure in one readable file, compared with the
// last kept result, so the effect of a rule change shows as a list of figures that moved.
//
//   npm run balance                 the full pass: standard battles, the how-many-it-takes table, and
//                                   4 computer-only games from 1936 to 1942 with the league's yardsticks
//   npm run balance -- --quick      a few minutes: standard battles and 2 games from the 1939 start to 1941
//   npm run balance -- --keep       also keep this run as the baseline (docs/balance-baseline.json)
//
// Options: --games --years --seed --start 1936|1939 --runs --jobs --out. The comparison is only made
// against a kept result of the same kind (quick or full, same games and seeds).
// Writes reports/balance.md, balance.csv (the month-by-month metrics) and balance.json (every figure).
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { breakEven } from './battle';
import { fightMany } from './lib/battle-lab';
import { battleTable, senseChecks, type LabBook } from './lib/battle-report';
import { alarmLines, ordersTable, playGames } from './lib/games';
import { METRIC_COLUMNS } from './lib/metrics';
import { toCsv } from './lib/numbers';
import { defaultJobs } from './lib/parallel';
import { changeTable, compareFigures, countryTables, figuresFromBattles, figuresFromRows, worthALook, type Figures } from './lib/summary';
import { Args, ROOT, loadWorld, readJson, writeReport, type StartName } from './lib/world';
import { leagueReport, passed, type LeagueBook } from './league';
import { dayFromText } from '../src/sim';

interface Kept {
  when: string;
  config: string;
  figures: Figures;
  /** The end state of each game, so a run of exactly the same games can be told at a glance. */
  fingerprints?: string[];
}

const BASELINE = 'docs/balance-baseline.json';

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  const quick = args.flag('quick');
  const mode = quick ? 'quick' : 'full';
  const start = args.text('start', quick ? '1939' : '1936') as StartName;
  const games = args.whole('games', quick ? 2 : 4), years = args.whole('years', quick ? 5 : 6), seed = args.whole('seed', 1), runs = args.whole('runs', quick ? 30 : 100);
  const out = args.text('out', 'reports');
  const config = `${mode}: ${games} games from ${start} to ${1936 + years}, seeds from ${seed}, battles ${runs} runs`;
  const world = loadWorld();
  const book = readJson('data/lab/battles.json') as LabBook;
  const league = readJson('data/ai/league.json') as LeagueBook;
  const began = performance.now();

  console.log(`Battle lab: ${book.battles.length} battles, ${runs} runs each...`);
  const battles = book.battles.map((s) => fightMany(world, s, runs, seed));
  const checks = senseChecks(book, battles);
  const failedChecks = checks.filter((c) => !c.holds);
  const matrix = quick ? null : breakEven(world, 'plains', 10, seed);

  const played = await playGames(world, Array.from({ length: games }, (_, g) => ({ seed: seed + g, years, start, metrics: true, pinpoint: 3 })), args.whole('jobs', defaultJobs()));
  const rows = played.flatMap((g) => g.rows);
  const majorRows = rows.filter((r) => league.majors.includes(r.country as string));
  const figures: Figures = { ...figuresFromBattles(battles), ...figuresFromRows(majorRows, league.majors) };
  const history = start === '1936' ? leagueReport(league, played.map((g) => g.league), years, world.names) : null;
  if (history) {
    figures['league.score'] = history.score;
    const lastDay = dayFromText(`${1936 + years}-01-01`);
    for (const m of league.milestones) if (dayFromText(m.by) <= lastDay) figures[`league.${m.id}`] = played.filter((g) => passed(m, g.league.firstSeen[m.id] ?? null)).length;
  }

  const kept = existsSync(join(ROOT, BASELINE)) ? (readJson(BASELINE) as Record<string, Kept>) : {};
  const before = kept[mode]?.config === config ? kept[mode]! : null;
  const changes = before ? compareFigures(before.figures, figures) : [];
  const fingerprints = played.map((g) => g.fingerprint);
  const sameGames = !!before?.fingerprints && before.fingerprints.join() === fingerprints.join();
  const alarms = alarmLines(played);
  const notes = worthALook(figures, league.majors, world.names);

  const lines = ['# Balance report', '', `${config}. Every country played by the computer, every rule on. Game figures are averages over the games.`, '', '## In short', ''];
  lines.push(alarms.length === 0 ? '- **No sanity alarms**: nothing impossible happened in any game.' : `- **${alarms.length} sanity alarm line(s)**: these are bugs (see below).`);
  lines.push(failedChecks.length === 0 ? `- **All ${checks.length} battle sense checks hold**: every combat rule pushes the way it should.` : `- **${failedChecks.length} of ${checks.length} battle sense checks do not hold** (see the battle lab below).`);
  if (history) lines.push(`- **History score ${history.score}%** of the league's yardsticks met.`);
  lines.push(before ? `- **${changes.length} figure(s) moved** since the kept result of ${before.when}${changes.length > 0 ? ' (listed next)' : ''}.${sameGames ? ' The games played out exactly as they did then, to the last detail: nothing that was changed touches how a game runs.' : ''}` : `- No kept result of this kind to compare with yet${kept[mode] ? ' (the kept one was made with other settings)' : ''}. Run with \`--keep\` to keep this one.`);
  lines.push(`- ${notes.length} thing(s) worth a look.`, '');
  if (before) lines.push(`## What moved since ${before.when}`, '', 'Figures that changed by at least a tenth and by at least 2 in their own unit, biggest change first. One game differs from the next like one playthrough from another, so a small move in a single country can be chance; many figures moving the same way is the rules.', '', ...changeTable(changes, world.names), '');
  lines.push('## Worth a look', '', ...(notes.length === 0 ? ['Nothing stood out.'] : notes.map((n) => `- ${n}`)), '');
  if (alarms.length > 0) lines.push('## Sanity alarms (bugs)', '', ...alarms, '');
  lines.push('## Battle lab', '', `Each battle fought ${runs} times with different dice. Margin: +60% means the attackers won with 60% of their organisation left, -60% that the defenders held with 60% left. \`npm run battle\` gives the causes of each side's strength.`, '', ...battleTable(battles), '');
  for (const c of failedChecks) lines.push(`- **Does not hold:** ${c.text}`);
  if (failedChecks.length > 0) lines.push('');
  if (matrix) {
    lines.push('### How many it takes', '', 'The fewest formations of the design in each row that beat ONE defending formation of the design in each column more often than not, on open ground. "9+" means eight were not enough.', '', `| Attackers \\ Defender | ${matrix.designs.join(' | ')} |`, `|---|${matrix.designs.map(() => '---').join('|')}|`);
    for (const a of matrix.designs) lines.push(`| **${a}** | ${matrix.designs.map((d) => matrix.needed[a]![d] ?? '9+').join(' | ')} |`);
    lines.push('');
  }
  if (history) lines.push(history.text.replace(/^## /gm, '### ').replace(/^# Test league/m, '## The league: does the computer play the period believably?'), '');
  lines.push('## The great powers, year by year', '', ...countryTables(figures, league.majors, world.names));
  lines.push('## What the computer ordered', '', ...ordersTable(played, league.majors, world.names), '');
  lines.push(`Fingerprints: ${played.map((g) => `seed ${g.params.seed} \`${g.fingerprint}\``).join(', ')}. The same code and seeds always give the same fingerprints.`, '');

  const path = writeReport(out, 'balance.md', lines.join('\n'));
  writeReport(out, 'balance.csv', toCsv(rows, METRIC_COLUMNS));
  writeReport(out, 'balance.json', JSON.stringify({ when: new Date().toISOString().slice(0, 10), config, figures, changes, fingerprints: played.map((g) => g.fingerprint) }, null, 1));
  if (args.flag('keep')) {
    kept[mode] = { when: new Date().toISOString().slice(0, 10), config, figures, fingerprints };
    writeFileSync(join(ROOT, BASELINE), JSON.stringify(kept, null, 1) + '\n');
    console.log(`Kept as the new ${mode} baseline in ${BASELINE}.`);
  }
  console.log(`\n${alarms.length === 0 ? 'No sanity alarms' : `${alarms.length} sanity alarm line(s)`}; ${failedChecks.length} of ${checks.length} sense checks fail${history ? `; history score ${history.score}%` : ''}; ${before ? `${changes.length} figure(s) moved` : 'nothing kept to compare with'}; ${notes.length} worth a look.`);
  console.log(`Report: ${path} (${((performance.now() - began) / 1000).toFixed(0)} s)`);
  return alarms.length === 0 ? 0 : 1;
}

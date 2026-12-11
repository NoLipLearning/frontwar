// Per-system figures from computer-only games: for every country and every game month what it
// has (industry, men, formations, supply, ships, aircraft, politics) and what it made, lost and
// ordered that month. For working out where a balance problem comes from, in a spreadsheet or here.
//
//   npm run metrics                         2 games from 1936 to 1939, the great powers
//   npm run metrics -- --games 4 --years 6 --seed 11 --start 1936 --all --jobs 4
//   npm run metrics -- --start 1939 --years 5      from the 1939 start to 1 January 1941
//
// `--years N` ends the game on 1 January 1936 + N whichever start is used. `--all` writes every
// country, not only the great powers. Writes reports/metrics-*.csv (one row per country and month),
// .json (flows by kind of equipment and ship, orders by kind) and .md (yearly tables).
import { toCsv } from './lib/numbers';
import { METRIC_COLUMNS, columnGuide } from './lib/metrics';
import { alarmLines, ordersTable, playGames } from './lib/games';
import { defaultJobs } from './lib/parallel';
import { countryTables, figuresFromRows } from './lib/summary';
import { Args, loadWorld, readJson, writeReport, type StartName } from './lib/world';

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  const start = args.text('start', '1936') as StartName;
  if (start !== '1936' && start !== '1939') throw new Error('--start is 1936 or 1939');
  const games = args.whole('games', 2), seed = args.whole('seed', 1), out = args.text('out', 'reports');
  const years = args.whole('years', start === '1939' ? 5 : 3);
  const majors = (readJson('data/ai/league.json') as { majors: string[] }).majors;
  const world = loadWorld();
  const began = performance.now();
  const played = await playGames(world, Array.from({ length: games }, (_, g) => ({ seed: seed + g, years, start, metrics: true, countries: args.flag('all') ? undefined : majors, pinpoint: 3 })), args.whole('jobs', defaultJobs()));
  const rows = played.flatMap((g) => g.rows);
  const tag = `metrics-${start}-seed${seed}-${games}x${years}y`;
  const figures = figuresFromRows(rows, majors);
  const alarms = alarmLines(played);
  const lines = [
    '# Metrics from computer-only games',
    '',
    `${games} game(s) from the ${start} start to 1 January ${1936 + years}, seeds ${played.map((g) => g.params.seed).join(', ')}, every country played by the computer. Figures are averages over the games: what each great power had at the end of each year, and what it made and lost during it.`,
    '',
    `The full month-by-month table is in \`${tag}.csv\` (${rows.length} rows; open it in a spreadsheet), and the flows by kind of equipment and ship, with the computer's orders by kind, in \`${tag}.json\`.`,
    '',
    alarms.length === 0 ? '**No sanity alarms.**' : `## Sanity alarms (bugs)\n\n${alarms.join('\n')}`,
    '',
    '## The great powers, year by year',
    '',
    ...countryTables(figures, majors, world.names),
    "## What the computer ordered",
    '',
    ...ordersTable(played, majors, world.names),
    '',
    '## What the columns of the CSV mean',
    '',
    ...columnGuide(),
    '',
  ];
  writeReport(out, `${tag}.csv`, toCsv(rows, METRIC_COLUMNS));
  writeReport(out, `${tag}.json`, JSON.stringify({ start, years, seeds: played.map((g) => g.params.seed), fingerprints: played.map((g) => g.fingerprint), figures, flows: played.map((g) => g.detail), orders: played.map((g) => g.orders) }));
  const path = writeReport(out, `${tag}.md`, lines.join('\n'));
  console.log(`\n${rows.length} rows. ${alarms.length === 0 ? 'No sanity alarms.' : `${alarms.length} sanity alarm line(s).`} Report: ${path} (${((performance.now() - began) / 1000).toFixed(0)} s)`);
  return played.some((g) => g.league.alarms.length > 0) ? 1 : 0;
}

/**
 * Test tools that play the whole game with no player: every country is run by the computer,
 * with every rule switched on, from the same setup the game itself uses.
 *
 *   npm run soak                 several computer-only games, with a report of what happened and what looks wrong
 *   npm run stress               one game from 1936 to 2100, timing every decade
 *   npm run determinism          the same game run twice, replayed from its record, and continued from a save
 *   npm run speed                time per part of the game per game day, in peace (1936) and in a world war (from the 1939 start),
 *                                checked against the speed budget in data/rules/speed.json and the kept result in docs/speed-baseline.json
 *                                (add --keep to make this run the new kept result, --strict to fail when over budget)
 *
 * Options (after `--`): --games 3  --years 15  --seed 1  --out reports  --jobs 4 (soak: games played at once; one per processor when left out)
 * Each run writes a report to the `reports` folder and prints a short summary.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { SPEED_HOURS_PER_SECOND } from '../src/net/protocol';
import { defaultJobs, runJobs } from './lib/parallel';
import { GameSession, HOURS_PER_DAY, setProfiler, type Profiler, checkInvariants, dateFromHour, hourOfYearStart, loadGame, saveGame, sortedIds, warCensus, type Alarm, type GameState, type LandData, type WorldMap } from '../src/sim';

const ROOT = process.cwd();
const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

interface Options {
  mode: 'soak' | 'stress' | 'determinism' | 'speed';
  games: number;
  years: number;
  seed: number;
  out: string;
}

function parse(args: string[]): Options {
  const mode = (args[0] ?? 'soak') as Options['mode'];
  if (!['soak', 'stress', 'determinism', 'speed'].includes(mode)) throw new Error(`Unknown tool "${mode}". Use soak, stress, determinism or speed.`);
  const value = (name: string, fallback: number) => {
    const at = args.indexOf(`--${name}`);
    const n = at >= 0 ? Number(args[at + 1]) : fallback;
    if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} needs a whole number above 0`);
    return n;
  };
  const out = args.indexOf('--out');
  return {
    mode,
    games: value('games', mode === 'soak' ? 3 : 1),
    years: value('years', mode === 'stress' ? 164 : mode === 'soak' ? 15 : mode === 'speed' ? 1 : 5),
    seed: value('seed', 1),
    out: out >= 0 ? args[out + 1]! : 'reports',
  };
}

interface World {
  scenario: Scenario;
  land: LandData;
  names: Record<string, string>;
}

function loadWorld(): World {
  const scenario = read('public/scenario/1936.json') as Scenario;
  const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
  const names: Record<string, string> = {};
  for (const c of scenario.countries) names[c.id] = c.name;
  return { scenario, land, names };
}

/** A new game with every country played by the computer. */
function newSession(world: World, seed: number): GameSession {
  const session = new GameSession(newGameState(world.scenario, seed), RULES, world.land);
  session.aiCountries = sortedIds(session.state.countries);
  return session;
}

const day = (hour: number) => {
  const d = dateFromHour(hour);
  return `${d.day}.${d.month}.${d.year}`;
};

interface Snapshot {
  year: number;
  alive: number;
  wars: number;
  warRecords: number;
  atWar: number;
  largestSide: number;
  formations: number;
  factories: number;
  people: number;
  saveKb: number;
  seconds: number;
}

interface ConflictSeen {
  id: number;
  attackers: string[];
  defenders: string[];
  from: number;
  to: number | null;
}

interface WarRecord {
  sides: string;
  from: number;
  to: number | null;
}

interface GameReport {
  seed: number;
  endHour: number;
  seconds: number;
  snapshots: Snapshot[];
  wars: WarRecord[];
  conflicts: ConflictSeen[];
  gone: string[];
  alarms: { hour: number; alarm: Alarm }[];
  alarmTotal: number;
  top: { id: string; before: number; after: number }[];
  fingerprint: string;
  outcome: string;
}

function owners(state: GameState): Record<string, { states: number; factories: number; people: number }> {
  const out: Record<string, { states: number; factories: number; people: number }> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    const o = (out[s.owner] ??= { states: 0, factories: 0, people: 0 });
    o.states++;
    o.factories += s.workshops + s.arsenals;
    o.people += s.population;
  }
  return out;
}

function warCensusOf(state: GameState): { warRecords: number; atWar: number; largestSide: number } {
  const c = warCensus(state);
  return { warRecords: c.wars, atWar: c.countriesAtWar, largestSide: c.largestSide };
}

/** Plays one computer-only game, checking it once a game month, and measuring it every `snapshotYears`. */
export function play(world: World, seed: number, years: number, snapshotYears: number, log: (line: string) => void): GameReport {
  const session = newSession(world, seed);
  const state = session.state;
  const start = owners(state);
  const endHour = hourOfYearStart(1936 + years);
  const wars = new Map<string, WarRecord>();
  const conflicts = new Map<number, ConflictSeen>();
  const finished: WarRecord[] = [];
  const alarms: GameReport['alarms'] = [];
  const seen = new Set<string>();
  let alarmTotal = 0;
  const snapshots: Snapshot[] = [];
  const began = performance.now();
  let lap = began;
  let nextSnapshot = hourOfYearStart(1936 + snapshotYears);
  const MONTH = 30 * HOURS_PER_DAY;
  while (state.hour < endHour) {
    session.advance(Math.min(MONTH, endHour - state.hour));
    for (const c of state.conflicts) {
      // Members are kept with the reason they joined; the leader first. Members who left stay listed.
      const tag = (m: string) => `${m}:${c.why[m] ?? '?'}`;
      const seen = conflicts.get(c.id) ?? { id: c.id, attackers: [], defenders: [], from: state.hour, to: null };
      for (const m of c.attackers) if (!seen.attackers.some((x) => x.startsWith(`${m}:`))) seen.attackers.push(tag(m));
      for (const m of c.defenders) if (!seen.defenders.some((x) => x.startsWith(`${m}:`))) seen.defenders.push(tag(m));
      conflicts.set(c.id, seen);
    }
    for (const seen of conflicts.values()) if (seen.to === null && !state.conflicts.some((c) => c.id === seen.id)) seen.to = state.hour;
    const now = new Set(state.wars);
    for (const war of now) if (!wars.has(war)) wars.set(war, { sides: war, from: state.hour, to: null });
    for (const [war, record] of wars) {
      if (now.has(war)) continue;
      record.to = state.hour;
      finished.push(record);
      wars.delete(war);
    }
    for (const alarm of checkInvariants(state, RULES, world.land)) {
      alarmTotal++;
      // The same fault month after month is listed once, at its first sighting.
      const key = `${alarm.code}|${alarm.detail.replace(/-?\d[\d.,]*/g, '#')}`;
      if (seen.has(key) || alarms.length >= 60) continue;
      seen.add(key);
      alarms.push({ hour: state.hour, alarm });
    }
    if (state.hour >= nextSnapshot || state.hour >= endHour) {
      const own = owners(state);
      const ids = Object.keys(own);
      const lapNow = performance.now();
      const snapshot: Snapshot = {
        year: dateFromHour(state.hour).year,
        alive: ids.length,
        wars: state.wars.length,
        ...warCensusOf(state),
        formations: Object.keys(state.units).length,
        factories: ids.reduce((n, id) => n + own[id]!.factories, 0),
        people: ids.reduce((n, id) => n + own[id]!.people, 0),
        saveKb: Math.round(saveGame(state).length / 1024),
        seconds: (lapNow - lap) / 1000,
      };
      snapshots.push(snapshot);
      log(`  seed ${seed}: ${snapshot.year}  ${snapshot.alive} countries, ${snapshot.warRecords} wars (${snapshot.wars} pairs, ${snapshot.atWar} countries at war, largest side ${snapshot.largestSide}), ${snapshot.formations} formations, ${snapshot.seconds.toFixed(1)} s`);
      lap = lapNow;
      nextSnapshot = hourOfYearStart(snapshot.year + snapshotYears);
    }
  }
  const end = owners(state);
  const top = Object.keys(end)
    .sort((a, b) => end[b]!.factories - end[a]!.factories || (a < b ? -1 : 1))
    .slice(0, 10)
    .map((id) => ({ id, before: start[id]?.factories ?? 0, after: end[id]!.factories }));
  const outcome = state.outcome ? `${world.names[state.outcome.country] ?? state.outcome.country} (${state.outcome.kind === 'date' ? 'ahead when the game ended' : 'by domination'})` : 'not decided yet';
  return {
    seed,
    endHour: state.hour,
    seconds: (performance.now() - began) / 1000,
    snapshots,
    wars: [...finished, ...wars.values()].sort((a, b) => a.from - b.from),
    conflicts: [...conflicts.values()].sort((a, b) => a.from - b.from || a.id - b.id),
    gone: Object.keys(start).filter((id) => !end[id]).sort(),
    alarms,
    alarmTotal,
    top,
    fingerprint: session.fingerprint(),
    outcome,
  };
}

/** Things worth a look that are not bugs in themselves. */
function observations(report: GameReport, years: number): string[] {
  const notes: string[] = [];
  if (report.wars.length === 0) notes.push('No war was declared in the whole game. If the game ran past 1939, the computer is too peaceful.');
  const long = report.wars.filter((w) => ((w.to ?? report.endHour) - w.from) / (365 * HOURS_PER_DAY) >= 8);
  if (long.length > 0) notes.push(`${long.length} war(s) ran for eight years or more (the longest: ${long.sort((a, b) => (b.to ?? report.endHour) - b.from - ((a.to ?? report.endHour) - a.from))[0]!.sides.replace('|', ' against ')}). Wars that never end usually mean armies that cannot reach each other or a peace nobody asks for.`);
  const brief = report.wars.filter((w) => w.to !== null && w.to - w.from <= 60 * HOURS_PER_DAY);
  if (brief.length > 0 && brief.length * 4 >= report.wars.length) notes.push(`${brief.length} of ${report.wars.length} wars were over within two months. Wars that end almost at once are usually declared without the means to fight them, or settled by a rule rather than by fighting.`);
  const peak = report.snapshots.reduce((n, s) => Math.max(n, s.wars), 0);
  if (peak >= 60) notes.push(`${peak} wars were going on at once. Each pair of countries at war counts as one, so a world war is many; far more than history's is a sign that alliances pull in too many countries.`);
  const last = report.snapshots[report.snapshots.length - 1];
  const first = report.snapshots[0];
  if (last && first && last.saveKb > first.saveKb * 3) notes.push(`The saved game grew from ${first.saveKb} KB to ${last.saveKb} KB. Something in the game state keeps growing.`);
  if (last && last.formations === 0) notes.push('No formations were left at the end.');
  if (years >= 10 && report.gone.length === 0 && report.wars.length > 0) notes.push('Wars were fought but no country lost all its land. Peace deals may be too mild, or wars are not being won.');
  if (last && first && last.people < first.people / 2) notes.push('The world lost more than half its people.');
  return notes;
}

/**
 * Wars as lines of text. Wars that began and ended together are one line: a country that
 * fights everyone in the group is named first, with how many it fought.
 */
function warLines(wars: WarRecord[], name: (id: string) => string): string[] {
  const groups = new Map<string, WarRecord[]>();
  for (const w of wars) {
    const key = `${w.from}|${w.to}`;
    const list = groups.get(key);
    if (list) list.push(w);
    else groups.set(key, [w]);
  }
  const lines: string[] = [];
  for (const group of groups.values()) {
    const when = `${day(group[0]!.from)} to ${group[0]!.to === null ? 'still going at the end' : day(group[0]!.to)}`;
    const left = new Set(group);
    while (left.size > 0) {
      const count: Record<string, number> = {};
      for (const w of left) for (const side of w.sides.split('|')) count[side] = (count[side] ?? 0) + 1;
      const lead = Object.keys(count).sort((x, y) => count[y]! - count[x]! || (x < y ? -1 : 1))[0]!;
      const others: string[] = [];
      for (const w of [...left]) {
        const [x, y] = w.sides.split('|') as [string, string];
        if (x !== lead && y !== lead) continue;
        others.push(name(x === lead ? y : x));
        left.delete(w);
      }
      others.sort();
      const shown = others.length > 6 ? `${others.slice(0, 5).join(', ')} and ${others.length - 5} more` : others.join(', ');
      lines.push(`- ${name(lead)} against ${others.length > 1 ? `${others.length} countries (${shown})` : shown}: ${when}`);
    }
  }
  return lines;
}

function gameSection(report: GameReport, world: World, years: number): string {
  const name = (id: string) => world.names[id] ?? id;
  const lines: string[] = [];
  lines.push(`## Game with seed ${report.seed}`, '');
  lines.push(`Ran to ${day(report.endHour)} in ${report.seconds.toFixed(0)} seconds. Winner: ${report.outcome}. Fingerprint \`${report.fingerprint}\`.`, '');
  lines.push('| Year | Countries | Wars on | Formations | Factories | People (millions) | Save (KB) | Seconds |', '|---|---|---|---|---|---|---|---|');
  for (const s of report.snapshots) lines.push(`| ${s.year} | ${s.alive} | ${s.wars} | ${s.formations} | ${s.factories} | ${(s.people / 1e6).toFixed(0)} | ${s.saveKb} | ${s.seconds.toFixed(1)} |`);
  lines.push('', '### Sanity alarms', '');
  if (report.alarms.length === 0) lines.push('None. Every check passed every month.');
  else {
    lines.push(`${report.alarmTotal} alarm(s) raised over the game; each kind is listed once, at its first sighting.`, '');
    for (const a of report.alarms) lines.push(`- ${day(a.hour)} **${a.alarm.code}**: ${a.alarm.detail}`);
  }
  const notes = observations(report, years);
  lines.push('', '### Worth a look', '');
  if (notes.length === 0) lines.push('Nothing stood out.');
  else for (const n of notes) lines.push(`- ${n}`);
  lines.push('', `### Wars (${report.conflicts.length})`, '', 'Each war with its two sides, the leader first and why each member joined (subjects of a member are counted, not named).', '');
  const side = (list: string[]) => {
    const main = list.filter((m) => !m.endsWith(':subject'));
    const subjects = list.length - main.length;
    return main.map((m) => { const [c, why] = m.split(':'); return why === 'leader' ? name(c!) : `${name(c!)} [${why}]`; }).join(', ') + (subjects > 0 ? ` + ${subjects} subject(s)` : '');
  };
  for (const c of report.conflicts.slice(0, 60)) lines.push(`- ${side(c.attackers)} against ${side(c.defenders)}: ${day(c.from)} to ${c.to === null ? 'still going at the end' : day(c.to)}`);
  lines.push('', `### Pairs of countries at war (${report.wars.length})`, '');
  for (const line of warLines(report.wars, name).slice(0, 30)) lines.push(line);
  lines.push('', '### Countries that lost all their land', '', report.gone.length === 0 ? 'None.' : report.gone.map(name).join(', '));
  lines.push('', '### Ten largest industries at the end', '', '| Country | Factories in 1936 | Factories at the end |', '|---|---|---|');
  for (const t of report.top) lines.push(`| ${name(t.id)} | ${t.before} | ${t.after} |`);
  lines.push('');
  return lines.join('\n');
}

function write(out: string, file: string, text: string): string {
  mkdirSync(join(ROOT, out), { recursive: true });
  const path = join(out, file);
  writeFileSync(join(ROOT, path), text);
  return path;
}

async function soak(options: Options, world: World, jobs: number): Promise<number> {
  let reports: GameReport[] = [];
  // Several games are played at once, one per processor (--jobs 1 plays them one after another).
  if (jobs > 1 && options.games > 1) {
    console.log(`Playing ${options.games} games, ${Math.min(jobs, options.games)} at a time...`);
    reports = await runJobs<GameReport>(Array.from({ length: options.games }, (_, g) => ({ kind: 'soak', label: `seed ${options.seed + g}`, params: { seed: options.seed + g, years: options.years } })), jobs);
  } else {
    for (let g = 0; g < options.games; g++) reports.push(play(world, options.seed + g, options.years, 5, console.log));
  }
  const alarms = reports.reduce((n, r) => n + r.alarms.length, 0);
  const notes = reports.reduce((n, r) => n + observations(r, options.years).length, 0);
  const head = [
    '# Computer-only games',
    '',
    `${options.games} game(s) of ${options.years} years each, every country played by the computer, every rule switched on.`,
    '',
    alarms === 0 ? '**No sanity alarms.**' : `**${alarms} kind(s) of sanity alarm.** These are bugs: numbers or situations that should never happen.`,
    notes === 0 ? 'Nothing else stood out.' : `${notes} thing(s) worth a look (not bugs in themselves; see each game).`,
    '',
  ].join('\n');
  const path = write(options.out, `soak-seed${options.seed}-${options.games}x${options.years}y.md`, head + reports.map((r) => gameSection(r, world, options.years)).join('\n'));
  console.log(`\n${alarms === 0 ? 'No sanity alarms' : `${alarms} kind(s) of sanity alarm`}, ${notes} thing(s) worth a look. Report: ${path}`);
  return alarms === 0 ? 0 : 1;
}

/** Game days a second the fastest clock speed needs: read from the clock table, so it cannot go stale again. */
const TOP_SPEED_DAYS_PER_SECOND = Math.max(...SPEED_HOURS_PER_SECOND) / HOURS_PER_DAY;

function stress(options: Options, world: World): number {
  const report = play(world, options.seed, options.years, 10, console.log);
  let slowest = 0;
  const lines = ['# Stress test: one whole game', '', `From 1936 for ${options.years} years, every country played by the computer, every rule switched on.`, ''];
  lines.push('| Decade ending | Seconds | Game days a second | Save (KB) |', '|---|---|---|---|');
  let from = 1936;
  for (const s of report.snapshots) {
    const days = (hourOfYearStart(s.year) - hourOfYearStart(from)) / HOURS_PER_DAY;
    const rate = days / Math.max(0.001, s.seconds);
    if (slowest === 0 || rate < slowest) slowest = rate;
    lines.push(`| ${s.year} | ${s.seconds.toFixed(1)} | ${Math.round(rate)} | ${s.saveKb} |`);
    from = s.year;
  }
  const margin = slowest / TOP_SPEED_DAYS_PER_SECOND;
  const fast = margin >= 3;
  lines.push('', `The slowest decade ran at ${Math.round(slowest)} game days a second. The fastest clock speed needs ${TOP_SPEED_DAYS_PER_SECOND}, so there is ${margin.toFixed(1)} times the speed needed${fast ? '.' : ': **too little room**. Under 3 times, slower computers will stutter at top speed.'}`, '');
  const text = lines.join('\n') + '\n' + gameSection(report, world, options.years);
  const path = write(options.out, `stress-seed${options.seed}-${options.years}y.md`, text);
  console.log(`\nWhole run: ${report.seconds.toFixed(0)} s. Slowest decade ${Math.round(slowest)} game days a second (${margin.toFixed(1)}x what top speed needs). ${report.alarms.length} kind(s) of sanity alarm. Report: ${path}`);
  return report.alarms.length === 0 && fast ? 0 : 1;
}

function determinism(options: Options, world: World): number {
  const YEAR = 365 * HOURS_PER_DAY;
  const total = options.years * YEAR;
  const half = Math.floor(options.years / 2) * YEAR || Math.floor(total / 2);
  const lines = ['# Determinism check', '', `Seed ${options.seed}, ${options.years} years. Multiplayer, saves and replays all depend on the same game always playing out the same way.`, ''];
  let failed = 0;
  const verdict = (name: string, ok: boolean, detail: string) => {
    if (!ok) failed++;
    const line = `- ${ok ? 'PASS' : '**FAIL**'} ${name}: ${detail}`;
    lines.push(line);
    console.log(line);
  };

  // 1. The same game twice, compared every year.
  const a = newSession(world, options.seed);
  a.checkpointEveryDays = 0;
  const b = newSession(world, options.seed);
  let split = -1;
  let saved = '';
  for (let hour = 0; hour < total; hour += YEAR) {
    a.advance(YEAR);
    b.advance(YEAR);
    if (split < 0 && a.fingerprint() !== b.fingerprint()) split = a.state.hour;
    if (a.state.hour === half) saved = saveGame(a.state);
  }
  verdict('Same game twice', split < 0, split < 0 ? 'identical every year' : `the two runs differ from the year ending ${day(split)}`);

  // 2. Replayed from its record of commands, with no computer players thinking.
  const replay = new GameSession(loadGame(a.checkpoint.save), RULES, world.land);
  const history = a.commandHistory();
  for (const command of history) replay.schedule(command);
  replay.advance(a.state.hour - replay.state.hour);
  verdict('Replay from the record', replay.fingerprint() === a.fingerprint(), replay.fingerprint() === a.fingerprint() ? `${history.length} commands reproduce the game exactly` : 'the replay ends in a different game: something changes the game outside a command');

  // 3. Saved half way, loaded, and played on.
  if (saved) {
    const c = new GameSession(loadGame(saved), RULES, world.land);
    c.aiCountries = sortedIds(c.state.countries);
    c.advance(a.state.hour - c.state.hour);
    verdict('Save, load and play on', c.fingerprint() === a.fingerprint(), c.fingerprint() === a.fingerprint() ? 'a game continued from a save ends the same' : 'a game continued from a save ends differently: something the computer players remember is not in the save');
  }

  lines.push('', failed === 0 ? 'All checks passed.' : `${failed} check(s) failed. Multiplayer games would fall out of step.`, '');
  const path = write(options.out, `determinism-seed${options.seed}-${options.years}y.md`, lines.join('\n'));
  console.log(`Report: ${path}`);
  return failed === 0 ? 0 : 1;
}

/** Times every marked part of the game, counting each part's own time only (a part inside another is not counted twice). */
class PartTimer implements Profiler {
  ms: Record<string, number> = {};
  private stack: { part: string; at: number; inner: number }[] = [];
  begin(part: string): void {
    this.stack.push({ part, at: performance.now(), inner: 0 });
  }
  end(part: string): void {
    const top = this.stack.pop();
    if (!top || top.part !== part) throw new Error(`Timing marks out of order: ${part} ended inside ${top?.part ?? 'nothing'}`);
    const took = performance.now() - top.at;
    this.ms[part] = (this.ms[part] ?? 0) + took - top.inner;
    const parent = this.stack[this.stack.length - 1];
    if (parent) parent.inner += took;
  }
}

interface SpeedBudget {
  /** The most a game day may take, in milliseconds, in each kind of game. */
  peaceMsPerDay: number;
  worldWarMsPerDay: number;
  /** A part that got this much slower than the kept result, in percent, is flagged. */
  slowerByPercent: number;
  /** Parts smaller than this, in milliseconds a day, are never flagged: their timing is mostly noise. */
  ignoreBelowMsPerDay: number;
}

interface SpeedRun {
  name: string;
  from: string;
  days: number;
  msPerDay: number;
  parts: Record<string, number>;
}

interface SpeedResult {
  when: string;
  runs: SpeedRun[];
}

/** Plays `years` from a session and returns milliseconds per game day, by part. */
function timeRun(name: string, from: string, session: GameSession, years: number, warmYears: number): SpeedRun {
  const YEAR = 365 * HOURS_PER_DAY;
  if (warmYears > 0) session.advance(warmYears * YEAR);
  const timer = new PartTimer();
  setProfiler(timer);
  const began = performance.now();
  for (let y = 0; y < years; y++) session.advance(YEAR);
  const total = performance.now() - began;
  setProfiler(null);
  const days = years * 365;
  const parts: Record<string, number> = {};
  let counted = 0;
  for (const part of Object.keys(timer.ms)) {
    parts[part] = timer.ms[part]! / days;
    counted += timer.ms[part]!;
  }
  // Whatever the session does around the marked parts (the computer's smaller decisions, the record of commands).
  parts['other'] = Math.max(0, total - counted) / days;
  return { name, from, days, msPerDay: total / days, parts };
}

function speed(options: Options, world: World, keep: boolean, strict: boolean): number {
  const budget = read('data/rules/speed.json') as SpeedBudget;
  const baselinePath = 'docs/speed-baseline.json';
  let baseline: SpeedResult | null = null;
  try {
    baseline = read(baselinePath) as SpeedResult;
  } catch {
    // No kept result yet: this run becomes the first.
  }
  const runs: SpeedRun[] = [];
  console.log(`Peace: 1936 start, ${options.years} year(s)...`);
  runs.push(timeRun('peace', '1 January 1936', newSession(world, options.seed), options.years, 0));
  console.log(`World war: 1939 start, ${options.years} year(s) after a year of war...`);
  const start1939 = read('public/scenario/1939.json') as { save: string };
  const war = new GameSession(loadGame(start1939.save), RULES, world.land);
  war.aiCountries = sortedIds(war.state.countries);
  runs.push(timeRun('world war', '1 September 1940 (a year into the war)', war, options.years, 1));

  const limits: Record<string, number> = { peace: budget.peaceMsPerDay, 'world war': budget.worldWarMsPerDay };
  const lines = ['# Speed report', '', 'How long one game day takes on this machine, in milliseconds, and which parts of the game take it. Each part counts only its own time.', ''];
  let over = 0;
  const slower: string[] = [];
  for (const run of runs) {
    const limit = limits[run.name]!;
    const old = baseline?.runs.find((r) => r.name === run.name);
    const ok = run.msPerDay <= limit;
    if (!ok) over++;
    lines.push(`## ${run.name === 'peace' ? 'Peace' : 'World war'}: from ${run.from}, ${run.days} game days`, '');
    lines.push(`**${run.msPerDay.toFixed(1)} ms a game day** against a budget of ${limit} ms${ok ? '.' : ': **over budget**.'}${old ? ` Last kept result: ${old.msPerDay.toFixed(1)} ms.` : ''} At top speed the game asks for ${TOP_SPEED_DAYS_PER_SECOND} days a second, which is ${(1000 / TOP_SPEED_DAYS_PER_SECOND).toFixed(0)} ms a day, of which the budget lets the simulation have ${limit}.`, '');
    lines.push('| Part | ms a day | Share | Last kept | Change |', '|---|---|---|---|---|');
    const sorted = Object.keys(run.parts).sort((a, b) => run.parts[b]! - run.parts[a]! || (a < b ? -1 : 1));
    for (const part of sorted) {
      const ms = run.parts[part]!;
      const before = old?.parts[part];
      let change = '';
      if (before !== undefined && before > 0) {
        const pct = ((ms - before) / before) * 100;
        change = `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%`;
        if (pct >= budget.slowerByPercent && ms >= budget.ignoreBelowMsPerDay) {
          change = `**${change}**`;
          slower.push(`${part} (${run.name}) ${before.toFixed(2)} -> ${ms.toFixed(2)} ms a day`);
        }
      }
      lines.push(`| ${part} | ${ms.toFixed(2)} | ${((ms / run.msPerDay) * 100).toFixed(0)}% | ${before === undefined ? '' : before.toFixed(2)} | ${change} |`);
    }
    lines.push('');
  }
  lines.push('## Verdict', '');
  lines.push(over === 0 ? 'Within the speed budget.' : `**${over} kind(s) of game over the speed budget.**`);
  if (slower.length > 0) lines.push('', `Parts at least ${budget.slowerByPercent}% slower than the last kept result (machines differ, so compare runs on the same kind of machine):`, '', ...slower.map((s) => `- ${s}`));
  lines.push('');
  const result: SpeedResult = { when: new Date().toISOString().slice(0, 10), runs };
  const path = write(options.out, 'speed.md', lines.join('\n'));
  write(options.out, 'speed.json', JSON.stringify(result, null, 1));
  if (keep) {
    writeFileSync(join(ROOT, baselinePath), JSON.stringify(result, null, 1) + '\n');
    console.log(`Kept as the new baseline in ${baselinePath}.`);
  }
  for (const run of runs) console.log(`${run.name}: ${run.msPerDay.toFixed(1)} ms a game day (budget ${limits[run.name]})`);
  console.log(`Report: ${path}`);
  // Over budget is a finding for the report, not a broken build, unless asked (--strict).
  return strict && over > 0 ? 1 : 0;
}

export async function main(args: string[]): Promise<number> {
  const options = parse(args);
  const world = loadWorld();
  if (options.mode === 'stress') return stress(options, world);
  if (options.mode === 'determinism') return determinism(options, world);
  if (options.mode === 'speed') return speed(options, world, args.includes('--keep'), args.includes('--strict'));
  const jobsAt = args.indexOf('--jobs');
  return soak(options, world, jobsAt >= 0 ? Number(args[jobsAt + 1]) || 1 : defaultJobs());
}

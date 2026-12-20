// The test league: several computer-only games from 1936 with different seeds, scored against the
// historical yardsticks in data/ai/league.json and on how each great power fared. It measures
// whether the computer plays the period believably; it never fails a build except on a sanity alarm.
//
//   npm run league                      3 games to 1942
//   npm run league -- --games 5 --years 4 --seed 7 --out reports
//
// Writes reports/league-seed<S>-<N>x<Y>y.md.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { defaultJobs, runJobs } from './lib/parallel';
import { GameSession, HOURS_PER_DAY, atWar, readAnchor, checkInvariants, dateFromHour, dayFromText, hourOfYearStart, sortedIds, underTreaty, warCensus, type GameState, type LandData, type WorldMap } from '../src/sim';

const ROOT = process.cwd();
const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

export type MilestoneTest =
  | { type: 'ownedBy'; state: string; country: string }
  | { type: 'atWar'; a: string; b: string }
  | { type: 'treaty'; a: string; b: string }
  | { type: 'exists'; country: string }
  | { type: 'gone'; country: string }
  /** The country's 1936 capital is held (or owned) by someone else, or the country is gone. */
  | { type: 'capitalLost'; country: string }
  /** The country or its subjects hold at least half the provinces of a state, owned or occupied. */
  | { type: 'controls'; country: string; state: string }
  /** The two were at war and no longer are. */
  | { type: 'warOver'; a: string; b: string }
  /** The country controls the state (as `controls`) again after having lost it: a liberation or a city retaken. */
  | { type: 'regained'; country: string; state: string }
  /** The country is ruled by one of these ideologies. */
  | { type: 'ideology'; country: string; ideologies: string[] };

export interface Milestone {
  id: string;
  text: string;
  /** Last day it counts, as YYYY-MM-DD. */
  by: string;
  /** If set, the test must never hold before `by`. */
  never?: boolean;
  /** First day it counts, as YYYY-MM-DD: holding earlier is a miss too (too fast is as wrong as too slow). */
  from?: string;
  test: MilestoneTest;
}

export interface LeagueBook {
  majors: string[];
  milestones: Milestone[];
}

const owns = (state: GameState, country: string) => Object.values(state.states).some((s) => s.owner === country);

/** What some tests need beyond the state: the map, the 1936 capitals, and which pairs have been at war. */
export interface MilestoneContext {
  land: LandData;
  capitals: Record<string, number>;
  wasAtWar: Set<string>;
}

export function milestoneContext(state: GameState, land: LandData): MilestoneContext {
  const capitals: Record<string, number> = {};
  for (const id of sortedIds(state.countries)) capitals[id] = state.countries[id]!.capital;
  return { land, capitals, wasAtWar: new Set() };
}

/** Whether the test holds in this game state. Call once a step for every milestone, in order: `warOver` remembers. */
export function milestoneHolds(state: GameState, test: MilestoneTest, ctx?: MilestoneContext): boolean {
  switch (test.type) {
    case 'capitalLost': {
      if (!owns(state, test.country)) return true;
      const capital = ctx?.capitals[test.country] ?? 0;
      if (!ctx || capital === 0) return false;
      const owner = state.states[ctx.land.state[capital] ?? '']?.owner;
      return owner !== undefined && (state.control[capital] ?? owner) !== test.country;
    }
    case 'controls': {
      if (!ctx) return false;
      const provinces = ctx.land.provincesOfState[test.state] ?? [];
      const ours = (c: string | undefined) => c !== undefined && (c === test.country || state.countries[c]?.overlord === test.country);
      const held = provinces.filter((p) => ours(state.control[p] ?? state.states[test.state]?.owner)).length;
      return provinces.length > 0 && held * 2 >= provinces.length;
    }
    case 'regained': {
      const key = `lost|${test.country}|${test.state}`;
      const now = milestoneHolds(state, { type: 'controls', country: test.country, state: test.state }, ctx);
      if (!now) ctx?.wasAtWar.add(key);
      return now && !!ctx?.wasAtWar.has(key);
    }
    case 'warOver': {
      const key = `${test.a}|${test.b}`;
      const now = atWar(state, test.a, test.b);
      if (now) ctx?.wasAtWar.add(key);
      return !now && !!ctx?.wasAtWar.has(key);
    }
    case 'ownedBy': return state.states[test.state]?.owner === test.country;
    case 'atWar': return atWar(state, test.a, test.b);
    case 'treaty': return underTreaty(state, test.a, test.b);
    case 'exists': return owns(state, test.country);
    case 'gone': return !owns(state, test.country);
    case 'ideology': return test.ideologies.includes(state.politics[test.country]?.ideology ?? '');
  }
}

export interface CountryLine { survived: boolean; statesBefore: number; statesAfter: number; factoriesBefore: number; factoriesAfter: number; formations: number; posture: string }

/** How a game's Free-play health looks: when the first war between great powers began, the most wars at once, the biggest share of the world's states one country held at the end. */
export interface GameHealth { firstMajorWar: number | null; peakWars: number; topShare: number; topCountry: string; majorsAlive: number }

export interface LeagueGame {
  seed: number;
  mode?: 'historical' | 'free';
  /** Anchors (src/sim/anchors.ts): the day each first held and the pressure-days it was behind schedule (how hard history had to be pushed). */
  anchors: Record<string, { first: number | null; pressureDays: number }>;
  health: GameHealth;
  /** Milestone ID to the day (days since 1 January 1936) it first held, or null. */
  firstSeen: Record<string, number | null>;
  countries: Record<string, CountryLine>;
  alarms: string[];
  /** Wars under way at the end (war records: one per conflict, however many countries join). */
  wars: number;
  /** Country pairs at war at the end. */
  warPairs: number;
  seconds: number;
  /** Occupation at the end and over the game: states held from an enemy, unsettled land taken at a peace, average resistance there, the most states under foreign rule at once, acts of sabotage still on record, risings, collaboration governments set up, and the most formations abroad as volunteers. */
  unrest: { held: number; unsettled: number; resistance: number; peak: number; sabotages: number; risings: number; collaborations: number; volunteers: number };
}

function tally(state: GameState): Record<string, { states: number; factories: number }> {
  const out: Record<string, { states: number; factories: number }> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    const o = (out[s.owner] ??= { states: 0, factories: 0 });
    o.states++;
    o.factories += s.workshops + s.arsenals;
  }
  return out;
}

/** Lets another tool watch a league game as it is played: at the start, after every game month, and at the end. */
export interface GameObserver {
  begin?(session: GameSession): void;
  month?(session: GameSession): void;
  /** When given, the game is played a day at a time and this is called after each day (same game, only slower to watch). */
  day?(session: GameSession): void;
  end?(session: GameSession): void;
}

export function playLeagueGame(book: LeagueBook, scenario: Scenario, land: ReturnType<typeof buildLand>, seed: number, years: number, observer?: GameObserver, from?: GameSession, stopAtHour?: number): LeagueGame {
  const began = performance.now();
  const session = from ?? new GameSession(newGameState(scenario, seed), RULES, land);
  session.aiCountries = sortedIds(session.state.countries);
  observer?.begin?.(session);
  const state = session.state;
  const before = tally(state);
  const firstSeen: Record<string, number | null> = {};
  for (const m of book.milestones) firstSeen[m.id] = null;
  const ctx = milestoneContext(state, land);
  const alarms = new Set<string>();
  const endHour = stopAtHour ?? hourOfYearStart(1936 + years);
  const MONTH = 30 * HOURS_PER_DAY;
  const anchors: LeagueGame['anchors'] = {};
  for (const a of RULES.anchors?.anchors ?? []) anchors[a.id] = { first: null, pressureDays: 0 };
  const health: GameHealth = { firstMajorWar: null, peakWars: 0, topShare: 0, topCountry: '', majorsAlive: 0 };
  const unrest = { held: 0, unsettled: 0, resistance: 0, peak: 0, sabotages: 0, risings: 0, collaborations: 0, volunteers: 0 };
  let newsDay = -1;
  const collaborators = new Set<string>();
  while (state.hour < endHour) {
    const step = Math.min(MONTH, endHour - state.hour);
    if (observer?.day) {
      const until = state.hour + step;
      while (state.hour < until) { session.advance(Math.min(HOURS_PER_DAY, until - state.hour)); observer.day(session); }
    } else session.advance(step);
    const day = Math.floor(state.hour / HOURS_PER_DAY);
    // The news list is short, so count risings and collaboration governments month by month.
    for (const e of state.diplomacy.events) {
      if (e.day <= newsDay) continue;
      if (e.kind === 'uprising' || e.kind === 'uprisingCrushed') unrest.risings++;
      if (e.kind === 'collaboration') unrest.collaborations++;
    }
    // The news list is capped and a busy month can push a collaboration government off it:
    // count those standing too, once each.
    for (const target of Object.keys(state.diplomacy.collaboration ?? {})) if (!collaborators.has(target)) { collaborators.add(target); unrest.collaborations = Math.max(unrest.collaborations, collaborators.size); }
    newsDay = day;
    unrest.peak = Math.max(unrest.peak, Object.keys(state.occupation).length);
    unrest.volunteers = Math.max(unrest.volunteers, Object.values(state.units).filter((u) => u.volunteerOf).length);
    for (const m of book.milestones) if (milestoneHolds(state, m.test, ctx) && firstSeen[m.id] === null) firstSeen[m.id] = day;
    for (const a of RULES.anchors?.anchors ?? []) {
      const r = readAnchor(state, a, land, day);
      if (r.state === 'done' && anchors[a.id]!.first === null) anchors[a.id]!.first = day;
      anchors[a.id]!.pressureDays += Math.trunc((r.pressureMilli * 30) / 1000);
    }
    health.peakWars = Math.max(health.peakWars, state.wars.length);
    if (health.firstMajorWar === null) {
      for (let i = 0; i < book.majors.length && health.firstMajorWar === null; i++) for (let j = i + 1; j < book.majors.length; j++) if (atWar(state, book.majors[i]!, book.majors[j]!)) { health.firstMajorWar = day; break; }
    }
    for (const a of checkInvariants(state, RULES, land)) if (alarms.size < 20) alarms.add(`${a.code}: ${a.detail.replace(/-?\d[\d.,]*/g, '#')}`);
    const d = dateFromHour(state.hour);
    if (d.month === 1 && d.day <= 30) console.log(`  seed ${seed}: ${d.year}, ${state.wars.length} wars`);
    observer?.month?.(session);
  }
  observer?.end?.(session);
  const after = tally(state);
  {
    let total = 0;
    for (const id in after) total += after[id]!.states;
    for (const id in after) if (total > 0 && after[id]!.states * 1000 > health.topShare * total) { health.topShare = Math.round((after[id]!.states * 1000) / total); health.topCountry = id; }
    health.majorsAlive = book.majors.filter((id) => !!after[id]).length;
  }
  const countries: Record<string, CountryLine> = {};
  const units: Record<string, number> = {};
  for (const id in state.units) units[state.units[id]!.owner] = (units[state.units[id]!.owner] ?? 0) + 1;
  for (const id of book.majors) {
    countries[id] = {
      survived: !!after[id],
      statesBefore: before[id]?.states ?? 0,
      statesAfter: after[id]?.states ?? 0,
      factoriesBefore: before[id]?.factories ?? 0,
      factoriesAfter: after[id]?.factories ?? 0,
      formations: units[id] ?? 0,
      posture: state.strategy?.[id]?.posture ?? '-',
    };
  }
  let resistance = 0, foreign = 0;
  for (const id in state.occupation) {
    const o = state.occupation[id]!;
    if (state.states[id]!.core === o.occupier) continue;
    foreign++;
    resistance += o.resistanceMilli;
    unrest.sabotages += o.sabotages ?? 0;
    if (o.annexed) unrest.unsettled++;
    else unrest.held++;
  }
  unrest.resistance = foreign === 0 ? 0 : Math.round(resistance / foreign / 10);
  return { seed, mode: state.options?.computer === 'free' ? 'free' : 'historical', anchors, health, firstSeen, countries, alarms: [...alarms], wars: warCensus(state).wars, warPairs: state.wars.length, seconds: (performance.now() - began) / 1000, unrest };
}

/** Whether a game passed a milestone: done by its day, or (for 'never') not done before it. */
export function passed(m: Milestone, firstSeen: number | null): boolean {
  const by = dayFromText(m.by);
  if (m.never) return firstSeen === null || firstSeen >= by;
  return firstSeen !== null && firstSeen <= by && (m.from === undefined || firstSeen >= dayFromText(m.from));
}

const dateText = (day: number | null) => {
  if (day === null) return 'never';
  const d = dateFromHour(day * HOURS_PER_DAY);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};

/** Windowed credit for an anchor: 100 inside its window, falling to 0 over 180 days either side. */
export function windowCredit(first: number | null, from: string, by: string): number {
  if (first === null) return 0;
  const a = dayFromText(from), b = dayFromText(by);
  const off = first < a ? a - first : first > b ? first - b : 0;
  return Math.max(0, 100 - Math.trunc((off * 100) / 180));
}

/** The Timeline layer's part of the report: steered and held-out anchors apart, with partial credit and the pressure each needed. */
function anchorRows(games: LeagueGame[], years: number): string[] {
  const list = RULES.anchors?.anchors ?? [];
  if (list.length === 0) return [];
  const last = dayFromText(`${1936 + years}-01-01`);
  const judged = list.filter((a) => dayFromText(a.by) <= last);
  if (judged.length === 0) return [];
  const avg = (xs: number[]) => (xs.length === 0 ? 0 : Math.round(xs.reduce((n, x) => n + x, 0) / xs.length));
  const credit = (set: typeof judged) => avg(set.flatMap((a) => games.map((g) => windowCredit(g.anchors[a.id]?.first ?? null, a.from, a.by))));
  const steered = judged.filter((a) => a.enemy), held = judged.filter((a) => !a.enemy);
  const rows = judged.map((a) => {
    const seen = games.map((g) => g.anchors[a.id]?.first ?? null);
    const hit = seen.filter((f) => f !== null && f >= dayFromText(a.from) && f <= dayFromText(a.by)).length;
    return `| ${a.enemy ? 'steered' : 'held out'} | ${a.text} | ${a.from} to ${a.by} | ${hit} of ${games.length} | ${seen.map(dateText).join(', ')} | ${avg(games.map((g) => g.anchors[a.id]?.pressureDays ?? 0))} |`;
  });
  return [
    '## Timeline anchors',
    '',
    `Windowed score (partial credit within 180 days of the window): steered ${credit(steered)}%, held out ${credit(held)}%. The held-out anchors are never steered: they show whether steering helps beyond the yardsticks it aims at. "Pressure days" is how hard history had to be pushed: a high figure marks a rule that is really off.`,
    '',
    '| Kind | What | Window | In window | First seen in each game | Pressure days |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '## Free-play health',
    '',
    '| Seed | First great-power war | Most wars at once | Biggest country (share of states) | Great powers alive |',
    '| --- | --- | --- | --- | --- |',
    ...games.map((g) => `| ${g.seed} | ${dateText(g.health.firstMajorWar)} | ${g.health.peakWars} | ${g.health.topCountry} ${Math.round(g.health.topShare / 10)}% | ${g.health.majorsAlive} |`),
    '',
  ];
}

export function leagueReport(book: LeagueBook, games: LeagueGame[], years: number, names: Record<string, string>): { text: string; score: number } {
  const lastDay = dayFromText(`${1936 + years}-01-01`);
  // Only milestones the games ran long enough to judge.
  const judged = book.milestones.filter((m) => dayFromText(m.by) <= lastDay);
  let hits = 0;
  const rows = judged.map((m) => {
    const results = games.map((g) => passed(m, g.firstSeen[m.id] ?? null));
    const n = results.filter(Boolean).length;
    hits += n;
    const days = games.map((g) => dateText(g.firstSeen[m.id] ?? null)).join(', ');
    return `| ${m.never ? 'Must not: ' : ''}${m.text} | ${m.from ? `${m.from} to ` : 'by '}${m.by} | ${n} of ${games.length} | ${days} |`;
  });
  const score = judged.length === 0 ? 0 : Math.round((hits * 100) / (judged.length * games.length));
  const countryRows = book.majors.map((id) => {
    const lines = games.map((g) => g.countries[id]!);
    const avg = (f: (l: CountryLine) => number) => Math.round(lines.reduce((n, l) => n + f(l), 0) / lines.length);
    const survived = lines.filter((l) => l.survived).length;
    return `| ${names[id] ?? id} | ${survived} of ${lines.length} | ${avg((l) => l.statesBefore)} → ${avg((l) => l.statesAfter)} | ${avg((l) => l.factoriesBefore)} → ${avg((l) => l.factoriesAfter)} | ${avg((l) => l.formations)} | ${lines.map((l) => l.posture).join(', ')} |`;
  });
  const alarms = games.flatMap((g) => g.alarms.map((a) => `- seed ${g.seed}: ${a}`));
  const text = [
    '# Test league',
    '',
    `${games.length} computer-only game(s) from 1936 to ${1936 + years} (computer play: ${games[0]?.mode ?? 'historical'}), seeds ${games.map((g) => g.seed).join(', ')}. Every country played by the computer with its strategy file (data/ai/).`,
    '',
    `**History score: ${score}%** of the yardsticks met (${judged.length} judged per game). A believable computer scores well above half; 100% would mean it only ever replays history.`,
    '',
    '## Yardsticks',
    '',
    '| What | When | Games | First seen in each game |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    ...anchorRows(games, years),
    '## The great powers (average over the games)',
    '',
    '| Country | Survived | States | Factories | Formations at the end | Posture at the end |',
    '| --- | --- | --- | --- | --- | --- |',
    ...countryRows,
    '',
    '## Occupation and resistance',
    '',
    '| Seed | Held from an enemy at the end | Unsettled land taken at a peace | Average resistance there | Most states under foreign rule | Sabotage on record at the end | Risings | Collaboration governments | Most volunteer formations abroad |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...games.map((g) => `| ${g.seed} | ${g.unrest.held} | ${g.unrest.unsettled} | ${g.unrest.resistance}% | ${g.unrest.peak} | ${g.unrest.sabotages} | ${g.unrest.risings} | ${g.unrest.collaborations} | ${g.unrest.volunteers} |`),
    '',
    `Wars under way at the end: ${games.map((g) => g.wars).join(', ')} (war pairs: ${games.map((g) => g.warPairs).join(', ')}). Time: ${games.map((g) => `${g.seconds.toFixed(0)} s`).join(', ')}.`,
    '',
    alarms.length === 0 ? '**No sanity alarms.**' : `## Sanity alarms (bugs)\n\n${alarms.join('\n')}`,
    '',
  ].join('\n');
  return { text, score };
}

export async function main(args: string[]): Promise<number> {
  const value = (name: string, fallback: number) => {
    const at = args.indexOf(`--${name}`);
    const n = at >= 0 ? Number(args[at + 1]) : fallback;
    if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} needs a whole number above 0`);
    return n;
  };
  const games = value('games', 3), years = value('years', 6), seed = value('seed', 1);
  if (args.includes('--no-anchors')) delete RULES.anchors;
  const modeAt = args.indexOf('--mode');
  const mode: 'historical' | 'free' = modeAt >= 0 && args[modeAt + 1] === 'free' ? 'free' : 'historical';
  const outAt = args.indexOf('--out');
  const out = outAt >= 0 ? args[outAt + 1]! : 'reports';
  const book = read('data/ai/league.json') as LeagueBook;
  const scenario = read('public/scenario/1936.json') as Scenario;
  const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
  const names: Record<string, string> = {};
  for (const c of scenario.countries) names[c.id] = c.name;
  // Several games are played at once, one per processor (--jobs 1 plays them one after another).
  const jobs = Math.min(games, value('jobs', defaultJobs()));
  let results: LeagueGame[] = [];
  if (jobs > 1) {
    console.log(`Playing ${games} games, ${jobs} at a time...`);
    const played = await runJobs<{ league: LeagueGame }>(Array.from({ length: games }, (_, g) => ({ kind: 'game', label: `seed ${seed + g}`, params: { seed: seed + g, years, mode, noAnchors: args.includes('--no-anchors') } })), jobs);
    results = played.map((p) => p.league);
  } else {
    for (let g = 0; g < games; g++) {
      const session = new GameSession(newGameState(scenario, seed + g), RULES, land);
      if (mode === 'free') session.state.options = { computer: 'free' };
      results.push(playLeagueGame(book, scenario, land, seed + g, years, undefined, session));
    }
  }
  const { text, score } = leagueReport(book, results, years, names);
  mkdirSync(resolve(ROOT, out), { recursive: true });
  const path = join(out, `league-seed${seed}-${games}x${years}y${mode === 'free' ? '-free' : ''}${args.includes('--no-anchors') ? '-plain' : ''}.md`);
  writeFileSync(resolve(ROOT, path), text);
  console.log(`\nHistory score ${score}%. Report: ${path}`);
  return results.some((r) => r.alarms.length > 0) ? 1 : 0;
}

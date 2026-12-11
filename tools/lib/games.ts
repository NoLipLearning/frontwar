// Plays a set of watched computer-only games, side by side when the machine has the processors,
// and sums up what the computer ordered.
import { playWatchedGame, type WatchedGame, type WatchedGameParams } from './game-run';
import { runJobs } from './parallel';
import type { World } from './world';

export async function playGames(world: World, list: WatchedGameParams[], jobs: number): Promise<WatchedGame[]> {
  if (jobs <= 1 || list.length <= 1) return list.map((p) => playWatchedGame(world, p, (line) => console.log(`  [seed ${p.seed}] ${line}`)));
  console.log(`Playing ${list.length} games, ${Math.min(jobs, list.length)} at a time...`);
  return runJobs<WatchedGame>(list.map((p) => ({ kind: 'game', label: `seed ${p.seed}`, params: p })), jobs);
}

/** For each country: how often the computer gave each kind of order, averaged over the games, most frequent first. */
export function ordersByCountry(games: ReadonlyArray<WatchedGame>, countries: ReadonlyArray<string>): Record<string, { type: string; perGame: number }[]> {
  const out: Record<string, { type: string; perGame: number }[]> = {};
  for (const id of countries) {
    const totals: Record<string, number> = {};
    for (const g of games) for (const month of Object.values(g.orders[id] ?? {})) for (const type in month) totals[type] = (totals[type] ?? 0) + month[type]!;
    out[id] = Object.keys(totals).map((type) => ({ type, perGame: Math.round((totals[type]! / games.length) * 10) / 10 })).sort((a, b) => b.perGame - a.perGame || (a.type < b.type ? -1 : 1));
  }
  return out;
}

export function ordersTable(games: ReadonlyArray<WatchedGame>, countries: ReadonlyArray<string>, names: Record<string, string>, most = 10): string[] {
  const by = ordersByCountry(games, countries);
  const lines = ['| Country | Orders a game | Most frequent orders (a game) | Refused a game |', '|---|---|---|---|'];
  for (const id of countries) {
    const list = by[id]!;
    if (list.length === 0) continue;
    const total = list.reduce((n, o) => n + o.perGame, 0);
    const refused = games.reduce((n, g) => n + g.rows.filter((r) => r.country === id).reduce((m, r) => m + (r.ordersRefused as number), 0), 0) / games.length;
    lines.push(`| ${names[id] ?? id} | ${Math.round(total)} | ${list.slice(0, most).map((o) => `${o.type} ${Math.round(o.perGame)}`).join(', ')} | ${Math.round(refused)} |`);
  }
  return lines;
}

/** Sanity alarms of all games as lines, with the day each began where it was found. */
export function alarmLines(games: ReadonlyArray<WatchedGame>): string[] {
  const lines: string[] = [];
  for (const g of games) {
    const pinnedCodes = new Set(g.pinned.map((p) => p.code));
    for (const p of g.pinned) {
      lines.push(`- seed ${g.params.seed}, **${p.code}**, first on ${p.day}: ${p.detail}`);
      for (const o of p.orders.slice(0, 8)) lines.push(`  - ordered that day: \`${o.length > 200 ? `${o.slice(0, 200)}...` : o}\``);
    }
    for (const a of g.league.alarms) if (!pinnedCodes.has(a.split(':')[0]!)) lines.push(`- seed ${g.params.seed}: ${a}`);
  }
  return lines;
}

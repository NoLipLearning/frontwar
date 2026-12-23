/**
 * Builds the 1939 start (public/scenario/1939.json).
 *
 * The 1939 start is the 1936 start carried forward by the game's own rules: every country is
 * played by the computer from 1 January 1936 to 31 August 1939, with the historical events
 * (data/rules/events.json) answered as they were in history. So borders follow the record
 * (Austria, the Sudetenland, Prague, Memel, Albania, the war in China, the guarantee to Poland),
 * while armies, industry, research, laws and stockpiles are what the rules make of those
 * three and a half years. It is a derived start, not a second set of historical figures.
 *
 * Wars that history did not have on 31 August 1939 are ended with a peace that changes nothing.
 *
 *   npm run build-1939            (options after `--`: --seed 1; --out file writes elsewhere)
 *
 * The start is one played-out game, so its dice matter: over eight seeds (before PR 156) Japan
 * reached 1939 with 22 to 40 formations and China with 22 to 63. The default seed is the one whose armies were closest to
 * history (Japan 41, as in 1939; China 47; December 2026). After a rule change that moves the armies,
 * build a few seeds and choose again on the armies, not on how a later war goes.
 *
 * Run it again whenever rules or data change enough to matter. The file is a normal save, so
 * older ones keep loading through the save migrations.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { GameSession, HOURS_PER_DAY, checkInvariants, hourOfDate, saveGame, sortedIds, whitePeace, type WorldMap } from '../src/sim';

const ROOT = process.cwd();
const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
/** Wars history had between 1936 and 31 August 1939 (China, Ethiopia, Albania, the Chinese communists), by the two main countries. Subjects and rebels of either side are allowed too. */
const HISTORICAL_WARS: [string, string][] = [['CHN', 'JPN'], ['ETH', 'ITA'], ['ALB', 'ITA'], ['CHN', 'XCC'], ['JPN', 'XCC']];

export async function main(args: string[]): Promise<number> {
  const at = args.indexOf('--seed');
  const seed = at >= 0 ? Number(args[at + 1]) : 2;
  const to = args.indexOf('--out');
  const out = to >= 0 ? args[to + 1]! : 'public/scenario/1939.json';
  const scenario = read('public/scenario/1936.json') as Scenario;
  const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
  const session = new GameSession(newGameState(scenario, seed), RULES, land);
  session.aiCountries = sortedIds(session.state.countries);
  const state = session.state;
  const end = hourOfDate('1939-08-31');
  const began = performance.now();
  while (state.hour < end) {
    session.advance(Math.min(30 * HOURS_PER_DAY, end - state.hour));
    // Keep the peace that history kept: a war the record does not have is ended as soon as it is seen.
    for (const war of [...state.wars]) {
      if (!state.wars.includes(war)) continue;
      const [a, b] = war.split('|') as [string, string];
      const root = (c: string) => state.countries[c]?.overlord || c.replace(/_R$/, '');
      const known = HISTORICAL_WARS.some(([x, y]) => (root(a) === x && root(b) === y) || (root(a) === y && root(b) === x)) || root(a) === root(b);
      if (known) continue;
      console.log(`  ${state.hour / 24 | 0}: ending the unhistorical war ${war}`);
      whitePeace(state, land, a, b);
    }
  }
  const alarms = checkInvariants(state, RULES, land);
  if (alarms.length > 0) { console.error('Sanity alarms:', alarms.slice(0, 5)); return 1; }
  const owner = (id: string) => state.states[id]?.owner;
  const checks: [string, boolean][] = [
    ['Germany holds Austria', owner('AUT-002') === 'DEU'],
    ['Germany holds Bohemia', owner('CSK-002') === 'DEU'],
    ['Germany holds Memel', owner('LTU-002') === 'DEU'],
    ['Japan and China are at war', state.wars.includes('CHN|JPN')],
    ['Germany and Poland are at peace', !state.wars.includes('DEU|POL')],
    ['Britain guarantees Poland', state.diplomacy.guarantees.includes('GBR>POL')],
  ];
  for (const [name, ok] of checks) console.log(`  ${ok ? 'yes' : 'NO '}  ${name}`);
  state.startHour = state.hour;
  const units: Record<string, number> = {};
  for (const id in state.units) units[state.units[id]!.owner] = (units[state.units[id]!.owner] ?? 0) + 1;
  console.log('  formations:', ['DEU', 'POL', 'FRA', 'GBR', 'SUN', 'ITA', 'JPN', 'USA', 'CHN'].map((c) => `${c} ${units[c] ?? 0}`).join(', '));
  console.log('  wars:', state.wars.join(' '));
  const file = { format: 'frontwar-start', year: 1939, seed, note: 'The 1936 start carried forward by the computer to 31 August 1939 with the historical events. Built by tools/build-1939.ts.', save: saveGame(state) };
  writeFileSync(resolve(ROOT, out), JSON.stringify(file));
  console.log(`Wrote ${out} (${Math.round(JSON.stringify(file).length / 1024)} KB) in ${Math.round((performance.now() - began) / 1000)} s`);
  return checks.every(([, ok]) => ok) ? 0 : 1;
}

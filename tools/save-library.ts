/**
 * Adds this version's saves to the save library in tests/saves/ (design doc, Engine health:
 * saves that survive updates). Every save there must keep loading in every later version:
 * tests/saves.test.ts loads each one and plays it on without a sanity alarm.
 *
 *   npm run save-library        writes v<save version>-1936-start, -1939-start and -1941-war
 *
 * Run it once for each save format version that ships (when STATE_VERSION goes up). Never
 * change or delete an old file: they are the record of what players' saves look like.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { SAVE_STAMP } from '../src/game/version';
import { GameSession, HOURS_PER_DAY, STATE_VERSION, checkInvariants, loadGame, saveGame, sortedIds, type WorldMap } from '../src/sim';

const ROOT = process.cwd();
const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

export async function main(): Promise<number> {
  const scenario = read('public/scenario/1936.json') as Scenario;
  const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
  const put = (label: string, text: string) => {
    const path = join(ROOT, 'tests', 'saves', `v${STATE_VERSION}-${label}.json.gz`);
    if (existsSync(path)) { console.log(`Kept ${path} (already there; old saves are never replaced)`); return; }
    writeFileSync(path, gzipSync(text, { level: 9 }));
    console.log(`Wrote ${path}`);
  };
  put('1936-start', saveGame(newGameState(scenario, 1936), SAVE_STAMP));
  const start1939 = loadGame((read('public/scenario/1939.json') as { save: string }).save);
  put('1939-start', saveGame(start1939, SAVE_STAMP));
  // Twenty-one months of world war: armies at the front, occupation, peace treaties signed.
  const war = new GameSession(start1939, RULES, land);
  war.aiCountries = sortedIds(war.state.countries);
  war.advance(650 * HOURS_PER_DAY);
  const alarms = checkInvariants(war.state, RULES, land);
  if (alarms.length > 0) { console.error('Sanity alarms in the war save:', alarms.slice(0, 5)); return 1; }
  put('1941-war', saveGame(war.state, SAVE_STAMP));
  return 0;
}

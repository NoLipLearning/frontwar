// What every test tool needs: the 1936 scenario, the map with all its rule books, country names,
// a computer-only game, and reading options off the command line.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RULES, buildLand, newGameState, type Scenario } from '../../src/game/setup';
import { GameSession, loadGame, sortedIds, type LandData, type WorldMap } from '../../src/sim';

export const ROOT = process.cwd();
export const readJson = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

export interface World {
  scenario: Scenario;
  map: WorldMap;
  land: LandData;
  names: Record<string, string>;
}

export function loadWorld(): World {
  const scenario = readJson('public/scenario/1936.json') as Scenario;
  const map = readJson('public/map/world.json') as WorldMap;
  const land = buildLand(map, scenario);
  const names: Record<string, string> = {};
  for (const c of scenario.countries) names[c.id] = c.name;
  return { scenario, map, land, names };
}

export type StartName = '1936' | '1939';

/** A new game with every country played by the computer, from the 1936 scenario or the 1939 start. */
export function computerGame(world: World, seed: number, start: StartName = '1936'): GameSession {
  let session: GameSession;
  if (start === '1939') {
    const state = loadGame((readJson('public/scenario/1939.json') as { save: string }).save);
    // The kept start has one seed; give each game its own dice.
    state.rngState = (state.rngState ^ Math.imul(seed, 0x9e3779b1)) >>> 0;
    session = new GameSession(state, RULES, world.land);
  } else {
    session = new GameSession(newGameState(world.scenario, seed), RULES, world.land);
  }
  session.aiCountries = sortedIds(session.state.countries);
  return session;
}

/** Options after the tool's name: `--name value` and bare `--flag`. */
export class Args {
  constructor(readonly args: string[]) {}
  flag(name: string): boolean {
    return this.args.includes(`--${name}`);
  }
  text(name: string, fallback: string): string {
    const at = this.args.indexOf(`--${name}`);
    const value = at >= 0 ? this.args[at + 1] : undefined;
    return value !== undefined && !value.startsWith('--') ? value : fallback;
  }
  whole(name: string, fallback: number, min = 1): number {
    const at = this.args.indexOf(`--${name}`);
    const n = at >= 0 ? Number(this.args[at + 1]) : fallback;
    if (!Number.isInteger(n) || n < min) throw new Error(`--${name} needs a whole number of at least ${min}`);
    return n;
  }
}

export function writeReport(out: string, file: string, text: string): string {
  // `out` may be a folder in the project or a full path elsewhere.
  mkdirSync(resolve(ROOT, out), { recursive: true });
  const path = join(out, file);
  writeFileSync(resolve(ROOT, path), text);
  return path;
}

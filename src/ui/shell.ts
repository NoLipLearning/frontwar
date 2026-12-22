/**
 * Small decisions of the screens around the game (start screen, saves, multiplayer), kept apart
 * from React so they can be tested.
 */
import { STATE_VERSION, readSaveVersion, type Outcome } from '../sim';

/** Why a save could not be opened: made by a newer FrontWar than this one, or not a save at all (or damaged). */
export function saveProblemKind(save: string): 'newer' | 'damaged' {
  const version = readSaveVersion(save);
  return version !== null && version > STATE_VERSION ? 'newer' : 'damaged';
}

/**
 * The hour of the outcome to count as already seen when a game comes on screen. A game decided more
 * than a day before the point it opens at has been played on since, so its end is not shown again.
 */
export function outcomeSeenOnOpen(outcome: Pick<Outcome, 'hour'> | null | undefined, hour: number): number {
  return outcome && hour - outcome.hour > 24 ? outcome.hour : -1;
}

/** True when the page comes from a web host that only hands out files, so it has no multiplayer server of its own. */
export function staticHost(hostname: string): boolean {
  return hostname === '' || /\.(github\.io|gitlab\.io|pages\.dev|netlify\.app|vercel\.app|itch\.zone)$/.test(hostname);
}

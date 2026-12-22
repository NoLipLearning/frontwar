/**
 * What saves the player's game when the interface breaks: the running game (useGame.ts) leaves its two ways
 * out here, and the crash screen (Crash.tsx), which stands outside it, uses them.
 */
export interface Rescue {
  /** Keeps the game in this browser's saves under a name. False when it could not. */
  save(name: string): Promise<boolean>;
  /** The game as the text of a save file. */
  file(): string;
  /** Whether a game has been started at all. */
  playing(): boolean;
}

let current: Rescue | null = null;

export const setRescue = (rescue: Rescue) => { current = rescue; };
export const rescue = () => current;

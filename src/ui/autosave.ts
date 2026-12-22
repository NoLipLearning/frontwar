/** The day of the last autosave (or of the game's first look), for one game put on screen. */
export interface AutosaveMark {
  gameNo: number;
  day: number;
}

/**
 * Whether an autosave is due today. Counted from the last one, so a day jumped over at high speed is never
 * missed. A new or loaded game (another `gameNo`, or a clock that went back) starts counting afresh.
 * `every` of 0 means autosave is off; `able` is false while the clock stands or the game may not be saved.
 */
export function autosaveStep(mark: AutosaveMark | null, gameNo: number, today: number, every: number, able: boolean): { mark: AutosaveMark; due: boolean } {
  if (!mark || mark.gameNo !== gameNo || today < mark.day) return { mark: { gameNo, day: today }, due: false };
  if (!able || every <= 0 || today - mark.day < every) return { mark, due: false };
  return { mark: { gameNo, day: today }, due: true };
}

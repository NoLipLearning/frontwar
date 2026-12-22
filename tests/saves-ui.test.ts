import { describe, expect, it } from 'vitest';
import { autosaveStep, type AutosaveMark } from '../src/ui/autosave';
import { AUTOSAVES_TOTAL, autosavesToDrop, type SaveKind } from '../src/ui/saveStore';

describe('autosave', () => {
  /** The days a game autosaves on when the screen is redrawn on the days given. */
  const saves = (days: number[], every: number) => {
    let mark: AutosaveMark | null = null;
    return days.filter((day) => {
      const next = autosaveStep(mark, 1, day, every, true);
      mark = next.mark;
      return next.due;
    });
  };

  it('is not missed when a redraw jumps over the day', () => {
    expect(saves([0, 29, 31, 45, 59, 62, 91], 30)).toEqual([31, 62]);
  });

  it('starts counting afresh for a new or loaded game', () => {
    const first = autosaveStep(null, 1, 500, 30, true);
    expect(autosaveStep(first.mark, 2, 900, 30, true).due).toBe(false);
    expect(autosaveStep(first.mark, 1, 100, 30, true).mark.day).toBe(100);
  });

  it('waits while it may not save, and saves as soon as it may', () => {
    const first = autosaveStep(null, 1, 0, 30, true);
    const paused = autosaveStep(first.mark, 1, 40, 30, false);
    expect(paused.due).toBe(false);
    expect(autosaveStep(paused.mark, 1, 41, 30, true).due).toBe(true);
  });
});

describe('autosave slots', () => {
  const auto = (id: string, gameId?: string) => ({ id, kind: 'auto' as SaveKind, gameId });

  it('keeps three for each game: a second game does not push out the first', () => {
    const library = [auto('b2', 'B'), auto('b1', 'B'), auto('a3', 'A'), auto('a2', 'A'), auto('a1', 'A'), auto('old')];
    expect(autosavesToDrop(library, auto('b3', 'B'))).toEqual([]);
    expect(autosavesToDrop(library, auto('a4', 'A'))).toEqual(['a1']);
  });

  it('drops the oldest once every game together is over the cap', () => {
    const library = Array.from({ length: AUTOSAVES_TOTAL }, (_, i) => auto(`s${i}`, `g${i}`));
    expect(autosavesToDrop(library, auto('new', 'N'))).toEqual([`s${AUTOSAVES_TOTAL - 1}`]);
  });
});

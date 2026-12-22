import { describe, expect, it } from 'vitest';
import { STATE_VERSION, saveGame } from '../src/sim';
import { BASE_BOOKS, newGameState } from '../src/game/setup';
import { modWarnings } from '../src/game/mods';
import example from '../mods/slow-build.json';
import { outcomeSeenOnOpen, saveProblemKind, staticHost } from '../src/ui/shell';
import { DEFAULT_KEYS, fitScale, keyLabel, normalise, reservedKey } from '../src/ui/settings';

describe('the screens around the game', () => {
  it('tells a save from a newer version from a damaged one', () => {
    const save = (version: number) => saveGame({ ...newGameState(null), version });
    expect(saveProblemKind('nonsense')).toBe('damaged');
    expect(saveProblemKind(save(STATE_VERSION + 1))).toBe('newer');
    expect(saveProblemKind(save(STATE_VERSION))).toBe('damaged');
  });

  it('shows the end of a game once, for each game', () => {
    expect(outcomeSeenOnOpen(null, 500)).toBe(-1);
    expect(outcomeSeenOnOpen({ hour: 500 }, 510)).toBe(-1);
    expect(outcomeSeenOnOpen({ hour: 500 }, 5000)).toBe(500);
  });

  it('knows the hosts that only hand out files', () => {
    expect(staticHost('someone.github.io')).toBe(true);
    expect(staticHost('localhost')).toBe(false);
    expect(staticHost('192.168.1.20')).toBe(false);
  });

  it('keeps settings within what the game offers', () => {
    const s = normalise({ textSize: 5000, autosaveDays: 7, skin: 'x', language: 'tlh', keysVersion: 2, keys: { ...DEFAULT_KEYS, pause: 'ControlLeft', save: 5 }, news: { wars: 'loud' } } as never);
    expect(s).toMatchObject({ textSize: 100, autosaveDays: 90, skin: 'chatgpt', language: 'en', devTools: false });
    expect(s.keys.pause).toBe('Space');
    expect(s.keys.save).toBe('F5');
    expect(s.news.wars).toBe('headline');
  });

  it('refuses modifier keys and names keys readably', () => {
    for (const code of ['ControlLeft', 'ShiftRight', 'AltLeft', 'MetaLeft', 'Tab', 'Escape']) expect(reservedKey(code)).toBe(true);
    for (const code of ['KeyP', 'F5', 'Slash', 'Space', 'Home']) expect(reservedKey(code)).toBe(false);
    expect(['Slash', 'Period', 'PageUp', 'KeyW'].map(keyLabel)).toEqual(['/', '.', 'Page Up', 'W']);
  });

  it('never scales past what the window holds', () => {
    expect(fitScale(1366, 100, 100)).toEqual({ ui: 100, bar: 1 });
    expect(fitScale(1366, 100, 150).ui).toBe(113);
    expect(fitScale(1920, 100, 150).ui).toBe(150);
    expect(fitScale(800, 100, 80).ui).toBe(80);
    expect(fitScale(1366, 200, 100).bar * 200).toBeLessThan(119);
  });

  it('points out settings in a mod that nothing reads', () => {
    expect(modWarnings(example, BASE_BOOKS)).toEqual([]);
    expect(modWarnings({ ...example, chnages: {}, changes: { economy: { bildings: {} } } }, BASE_BOOKS)).toEqual(['chnages', 'changes.economy.bildings']);
  });
});

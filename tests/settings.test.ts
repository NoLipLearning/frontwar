import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS, normalise, settings } from '../src/ui/settings';

describe('settings files', () => {
  it('fills what is missing and drops what is odd', () => {
    const s = normalise({ textSize: 125, pauseOnWar: 'yes', bogus: 1, keys: { ...DEFAULT_KEYS, pause: 'KeyP' }, keysVersion: 2 } as never);
    expect(s.textSize).toBe(125);
    expect(s.pauseOnWar).toBe(true);
    expect('bogus' in s).toBe(false);
    expect(s.keys.pause).toBe('KeyP');
    expect(s.keys.ledger).toBe(DEFAULT_KEYS.ledger);
  });

  it('exports, resets and imports', () => {
    settings.update({ textSize: 125, edgeScroll: false });
    const text = settings.exportText();
    settings.resetAll();
    expect(settings.get().textSize).toBe(100);
    expect(settings.importText(text)).toBe(true);
    expect(settings.get().textSize).toBe(125);
    expect(settings.get().edgeScroll).toBe(false);
    expect(settings.importText('not json')).toBe(false);
    expect(settings.importText('[1]')).toBe(false);
    settings.resetAll();
  });
});

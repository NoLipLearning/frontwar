import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { warText } from '../src/ui/lang/war.en';
import { DEFAULT_KEYS, KEY_ACTIONS } from '../src/ui/settings';

// The screen buttons of the top bar (src/ui/Hud.tsx), read as text so the test needs no browser.
const hud = readFileSync('src/ui/Hud.tsx', 'utf8');
const buttons = [...hud.matchAll(/\{ id: '(\w+)', screens: \[[^\]]*\], icon: '([\w-]+)', key: '(\w+)' \}/g)].map((m) => ({ id: m[1], icon: m[2], key: m[3] }));

describe('the game screen', () => {
  it('has its thirteen screen buttons', () => {
    expect(buttons.length).toBe(13);
    expect(new Set(buttons.map((b) => b.id)).size).toBe(buttons.length);
  });

  it('names and explains every screen button', () => {
    for (const b of buttons) {
      expect(warText[`hud.screen.${b.id}`], b.id).toBeTruthy();
      expect(warText[`hud.screen.${b.id}.why`], b.id).toBeTruthy();
    }
  });

  it('gives every screen button a key that can be changed in Settings', () => {
    for (const b of buttons) expect(KEY_ACTIONS as readonly string[], b.id).toContain(b.key);
    for (const a of KEY_ACTIONS) expect(warText[`key.${a}`], a).toBeTruthy();
  });

  it('uses each key once, and none of the fixed ones', () => {
    const codes = Object.values(DEFAULT_KEYS);
    expect(new Set(codes).size).toBe(codes.length);
    // Ledger, outliner, help, map modes and Escape are fixed.
    for (const fixed of ['KeyL', 'KeyO', 'KeyH', 'KeyM', 'Escape']) expect(codes).not.toContain(fixed);
  });

  it('has a picture for every screen button in the picture skin', () => {
    for (const b of buttons) {
      const file = `public/art/ui/claude/icon-${b.icon}.png`;
      expect(existsSync(file), file).toBe(true);
    }
  });

  it('gives every figure tile a hover that explains it', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const bare: string[] = [];
    for (const file of readdirSync('src/ui').filter((f) => f.endsWith('.tsx'))) {
      readFileSync(`src/ui/${file}`, 'utf8').split('\n').forEach((line, i) => {
        if (/className=(\{`|")figure[ "$`]/.test(line) && !line.includes('title=')) bare.push(`${file}:${i + 1}`);
      });
    }
    expect(bare).toEqual([]);
  });
});

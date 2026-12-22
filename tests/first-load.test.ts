import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SKINS } from '../src/ui/settings';
import { bootText } from '../src/ui/lang/boot.en';
import { MissingFile, fetchFile } from '../src/ui/fetchFile';
import { bootWords } from '../vite.config';

const html = readFileSync('index.html', 'utf8');

describe('the first load', () => {
  it('has every word of the loading screen, and the page that is built has no gap left', () => {
    const page = bootWords(html);
    expect(page).not.toContain('{{');
    expect(page).toContain(bootText['boot.fail.webgl']!);
    // Each reason the game can give has its words on the page.
    for (const why of ['file', 'webgl', 'old', 'map', 'crash']) expect(html).toContain(`data-id="fail.${why}"`);
  });

  it('asks only for files that exist', () => {
    const files = [...html.matchAll(/%BASE_URL%([\w./-]+)|'((?:map|scenario)\/[\w.-]+)'/g)].map((m) => (m[1] ?? m[2])!);
    expect(files.length).toBeGreaterThan(4);
    for (const file of files) expect(existsSync(`public/${file}`), file).toBe(true);
  });

  it('has small copies made from the pictures as they are now (else run tools/art/pack_map.py)', () => {
    const packed = JSON.parse(readFileSync('data/map/packed.json', 'utf8')) as Record<string, string>;
    const wanted = ['map/provinces.png', 'map/seas.png', ...SKINS.filter((s) => s !== 'plain').map((s) => `art/ui/${s}/ui-logo.png`)];
    expect(Object.keys(packed).sort()).toEqual(wanted.sort());
    for (const [file, print] of Object.entries(packed)) {
      expect(createHash('sha256').update(readFileSync(`public/${file}`)).digest('hex'), file).toBe(print);
      expect(existsSync(`public/${file.replace('.png', '.webp')}`), file).toBe(true);
    }
  });
});

describe('fetching a file of the game', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tries again after a dropped connection', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('dropped')).mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetch);
    expect(await fetchFile('map/world.json', (r) => r.text(), [0, 0])).toBe('ok');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('names the file that did not arrive, and does not ask twice for one that is not there', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchFile('map/world.json', (r) => r.text(), [0, 0])).rejects.toThrow(MissingFile);
    await expect(fetchFile('map/world.json', (r) => r.text(), [0, 0])).rejects.toThrow('map/world.json: 404');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

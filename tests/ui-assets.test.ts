import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('music', () => {
  it('lists only tracks that exist and say where they come from and under what licence', () => {
    const list = JSON.parse(readFileSync('public/audio/music/tracks.json', 'utf8')) as { tracks: { file: string; title: string; licence: string }[] };
    expect(Array.isArray(list.tracks)).toBe(true);
    for (const track of list.tracks) {
      expect(track.title, track.file).toBeTruthy();
      expect(track.licence.length, `${track.file} needs its licence`).toBeGreaterThan(5);
      expect(existsSync(`public/audio/music/${track.file}`), track.file).toBe(true);
    }
  });
});

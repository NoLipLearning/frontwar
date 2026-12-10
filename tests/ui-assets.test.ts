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

describe('the game\'s own score', () => {
  it('has three pieces whose bars all add up to four beats', async () => {
    const { PIECES } = await import('../src/ui/audio/score');
    expect(Object.keys(PIECES).sort()).toEqual(['peace', 'tension', 'war']);
    for (const [mood, piece] of Object.entries(PIECES)) {
      expect(piece.bass.length, mood).toBe(piece.chords.length);
      expect(piece.tune.length, mood).toBe(piece.chords.length);
      piece.tune.forEach((bar, i) => expect(bar.reduce((n, [, beats]) => n + beats, 0), `${mood} bar ${i + 1}`).toBe(4));
    }
  });
});

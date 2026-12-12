import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextTrack, tracksFor, type MusicMood, type Track } from '../src/ui/audio/playlist';

const MOODS: MusicMood[] = ['menu', 'peace', 'tension', 'war', 'end'];

describe('music', () => {
  const tracks = (JSON.parse(readFileSync('public/audio/music/tracks.json', 'utf8')) as { tracks: Track[] }).tracks;

  it('has a file, a title, a known mood and a licence for every track', () => {
    for (const t of tracks) {
      expect(existsSync(`public/audio/music/${t.file}`), t.file).toBe(true);
      expect(t.title.length, t.file).toBeGreaterThan(0);
      expect(t.licence.length, t.file).toBeGreaterThan(20);
      if (t.mood !== undefined) expect(MOODS, t.file).toContain(t.mood);
    }
  });

  it('has music of its own for every mood of the game', () => {
    for (const m of MOODS) expect(tracks.some((t) => t.mood === m), m).toBe(true);
  });

  it('plays only tracks of the mood asked for, every one in turn, never the same twice running', () => {
    for (const m of MOODS) {
      const fit = tracksFor(tracks, m);
      const heard = new Set<string>();
      let last: string | undefined;
      for (let turn = 0; turn < fit.length * 2; turn++) {
        const t = nextTrack(tracks, m, turn, last)!;
        expect(t.mood).toBe(m);
        if (fit.length > 1) expect(t.file).not.toBe(last);
        heard.add(t.file);
        last = t.file;
      }
      expect(heard.size, m).toBe(fit.length);
    }
  });

  it('falls back to the nearest mood and to tracks without a mood', () => {
    const few: Track[] = [
      { file: 'a.mp3', title: 'A', licence: 'x', mood: 'peace' },
      { file: 'b.mp3', title: 'B', licence: 'x' },
    ];
    expect(tracksFor(few, 'menu').map((t) => t.file)).toEqual(['a.mp3', 'b.mp3']);
    expect(tracksFor(few, 'war').map((t) => t.file)).toEqual(['a.mp3', 'b.mp3']);
    expect(nextTrack([], 'war', 0)).toBeUndefined();
    expect(nextTrack([few[0]!], 'peace', 3, 'a.mp3')?.file).toBe('a.mp3');
  });
});

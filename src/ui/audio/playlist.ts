/**
 * Which music track plays next. Kept apart from sound.ts so it can be tested without a browser.
 *
 * Each track in public/audio/music/tracks.json may carry a mood. The game asks for the mood it is in
 * (the menu, peace, tension, war, or the end of a war at a peace conference or the end of the game)
 * and gets a track of that mood, never the one that just played when there is another. A track
 * without a mood fits every mood. When no track has the mood asked for, the nearest mood is used
 * (tension falls back to peace, the end and the menu to peace, war to tension).
 */

export type MusicMood = 'menu' | 'peace' | 'tension' | 'war' | 'end';

export interface Track {
  file: string;
  title: string;
  /** Where the track came from and the licence it is used under. */
  licence: string;
  mood?: MusicMood;
}

const FALLBACK: Record<MusicMood, MusicMood[]> = {
  menu: ['menu', 'peace', 'tension'],
  peace: ['peace', 'menu', 'tension'],
  tension: ['tension', 'peace', 'war'],
  war: ['war', 'tension', 'peace'],
  end: ['end', 'peace', 'menu'],
};

/** The tracks that fit a mood, nearest mood first; every track when none fits. */
export function tracksFor(tracks: Track[], mood: MusicMood): Track[] {
  for (const m of FALLBACK[mood]) {
    const fit = tracks.filter((t) => t.mood === m || t.mood === undefined);
    if (fit.some((t) => t.mood === m)) return fit;
  }
  return tracks;
}

/**
 * The next track for a mood. `turn` counts the tracks played so far (it walks the list in order,
 * so the choice needs no randomness and every track gets heard); `last` is the file that just played.
 */
export function nextTrack(tracks: Track[], mood: MusicMood, turn: number, last?: string): Track | undefined {
  const fit = tracksFor(tracks, mood);
  if (fit.length === 0) return undefined;
  const start = turn % fit.length;
  for (let i = 0; i < fit.length; i++) {
    const t = fit[(start + i) % fit.length]!;
    if (t.file !== last || fit.length === 1) return t;
  }
  return fit[start];
}

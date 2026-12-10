/**
 * FrontWar's own music: three short pieces written for the game, one for each mood, played
 * live by synthesised instruments. Nothing here is recorded or taken from anywhere else.
 *
 * - Peace: D major, slow, strings and a flute-like tune. For years without war.
 * - Tension: D minor, a low pulse under held chords and a sparse reed tune. When the world is
 *   alarmed or the player is preparing a war.
 * - War: C minor, a march with side drum, bass drum and brass. While the player is at war.
 *
 * Each piece is 8 bars of 4 beats that loop. A change of mood waits for the end of the bar,
 * then the new piece fades in. Notes are MIDI numbers (60 is middle C); lengths are in beats.
 */

export type Mood = 'peace' | 'tension' | 'war';

type Note = [pitch: number | null, beats: number];

interface Piece {
  bpm: number;
  /** One chord per bar: the held notes of the strings. */
  chords: number[][];
  /** One bass note per bar. */
  bass: number[];
  /** How the bass plays each bar: 'long' holds it, 'pulse' repeats it in eighths, 'march' on beats 1 and 3. */
  bassStyle: 'long' | 'pulse' | 'march';
  /** The tune, bar by bar. */
  tune: Note[][];
  tuneVoice: 'flute' | 'reed' | 'brass';
  /** Drums: 'none', 'timpani' on the first beat of every fourth bar, or a 'march'. */
  drums: 'none' | 'timpani' | 'march';
  /** Loudness of the strings, 0 to 1. */
  strings: number;
}

export const PIECES: Record<Mood, Piece> = {
  peace: {
    bpm: 66,
    chords: [[50, 54, 57], [47, 50, 54], [47, 50, 55], [45, 49, 52], [50, 54, 57], [45, 49, 54], [47, 50, 55], [45, 49, 52]],
    bass: [38, 35, 43, 45, 38, 42, 43, 45],
    bassStyle: 'long',
    tune: [
      [[66, 2], [69, 1], [71, 1]],
      [[69, 2], [66, 1], [64, 1]],
      [[62, 1.5], [64, 0.5], [66, 1], [67, 1]],
      [[64, 3], [null, 1]],
      [[66, 2], [69, 1], [74, 1]],
      [[73, 2], [71, 1], [69, 1]],
      [[67, 1], [69, 1], [71, 1], [67, 1]],
      [[69, 3], [null, 1]],
    ],
    tuneVoice: 'flute',
    drums: 'none',
    strings: 0.8,
  },
  tension: {
    bpm: 84,
    chords: [[50, 53, 57], [50, 53, 57], [46, 50, 53], [45, 49, 52], [50, 53, 57], [46, 50, 55], [46, 51, 55], [45, 49, 52]],
    bass: [38, 38, 34, 33, 38, 43, 39, 33],
    bassStyle: 'pulse',
    tune: [
      [[69, 3], [70, 1]],
      [[69, 4]],
      [[65, 2], [67, 2]],
      [[64, 4]],
      [[74, 3], [72, 1]],
      [[70, 2], [69, 2]],
      [[67, 2], [70, 2]],
      [[69, 4]],
    ],
    tuneVoice: 'reed',
    drums: 'timpani',
    strings: 0.7,
  },
  war: {
    bpm: 100,
    chords: [[48, 51, 55], [48, 51, 55], [44, 48, 51], [46, 50, 53], [48, 51, 55], [44, 48, 53], [43, 47, 50], [43, 47, 50]],
    bass: [36, 36, 32, 34, 36, 41, 43, 43],
    bassStyle: 'march',
    tune: [
      [[67, 1.5], [67, 0.5], [72, 2]],
      [[70, 1], [68, 1], [67, 2]],
      [[68, 1.5], [68, 0.5], [72, 1], [75, 1]],
      [[74, 3], [null, 1]],
      [[67, 1.5], [67, 0.5], [72, 2]],
      [[75, 1], [74, 1], [72, 1], [68, 1]],
      [[67, 1], [71, 1], [74, 1], [71, 1]],
      [[67, 3], [null, 1]],
    ],
    tuneVoice: 'brass',
    drums: 'march',
    strings: 0.55,
  },
};

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** How far ahead notes are scheduled, in seconds, and how often the scheduler looks. */
const AHEAD = 0.6;
const LOOK_MS = 150;

/**
 * Plays the pieces bar by bar on the Web Audio clock. The tune is skipped every other time round,
 * so the music breathes and does not wear on a long evening.
 */
export class Score {
  private mood: Mood = 'peace';
  private next: Mood = 'peace';
  private bar = 0;
  private round = 0;
  private barStart = 0;
  private timer = 0;
  private bus: GainNode;
  private noise: AudioBuffer;

  constructor(private ctx: AudioContext, out: AudioNode, private reverb: AudioNode) {
    this.bus = ctx.createGain();
    this.bus.connect(out);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  start(mood: Mood): void {
    this.mood = this.next = mood;
    this.barStart = this.ctx.currentTime + 0.1;
    this.bus.gain.setValueAtTime(0, this.ctx.currentTime);
    this.bus.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 4);
    this.timer = window.setInterval(() => this.schedule(), LOOK_MS);
    this.schedule();
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5);
  }

  /** The mood to play from the end of the current bar. */
  setMood(mood: Mood): void {
    this.next = mood;
  }

  get playing(): Mood {
    return this.mood;
  }

  /** Schedules the first seconds of a mood at once, for rendering a sample to a file (OfflineAudioContext). */
  prerender(mood: Mood, seconds: number): void {
    this.mood = this.next = mood;
    this.barStart = 0;
    this.schedule(seconds);
  }

  private schedule(until = this.ctx.currentTime + AHEAD): void {
    while (this.barStart < until) {
      if (this.next !== this.mood) {
        // A new piece starts from its first bar, after a short swell.
        this.mood = this.next;
        this.bar = 0;
        this.round = 0;
        this.bus.gain.setValueAtTime(0.25, this.barStart);
        this.bus.gain.linearRampToValueAtTime(1, this.barStart + 3);
      }
      const piece = PIECES[this.mood];
      const beat = 60 / piece.bpm;
      this.playBar(piece, this.bar, this.barStart, beat, this.round % 2 === 0);
      this.barStart += beat * 4;
      this.bar += 1;
      if (this.bar === piece.chords.length) {
        this.bar = 0;
        this.round += 1;
      }
    }
  }

  private playBar(piece: Piece, bar: number, at: number, beat: number, withTune: boolean): void {
    const length = beat * 4;
    for (const note of piece.chords[bar]!) this.strings(hz(note), at, length * 1.05, 0.03 * piece.strings);
    const root = hz(piece.bass[bar]!);
    if (piece.bassStyle === 'long') this.bass(root, at, length, 0.09);
    else if (piece.bassStyle === 'pulse') for (let i = 0; i < 8; i++) this.bass(root, at + i * beat / 2, beat * 0.4, i % 2 === 0 ? 0.09 : 0.06);
    else for (const b of [0, 2]) this.bass(root, at + b * beat, beat * 0.9, 0.1);
    if (withTune) {
      let t = at;
      for (const [pitch, beats] of piece.tune[bar]!) {
        if (pitch !== null) this.voice(piece.tuneVoice, hz(pitch), t, beats * beat);
        t += beats * beat;
      }
    }
    if (piece.drums === 'timpani' && bar % 4 === 3) this.timpani(root / 2, at, 0.25);
    if (piece.drums === 'march') {
      this.kick(at, 0.3);
      this.kick(at + 2 * beat, 0.22);
      for (const b of [1, 3]) this.snare(at + b * beat, 0.12);
      for (const s of [0, 1, 2]) this.snare(at + 3.5 * beat + s * beat / 8, 0.05);
    }
  }

  private strings(f: number, at: number, seconds: number, level: number): void {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + Math.min(1.2, seconds * 0.4));
    g.gain.setValueAtTime(level, at + seconds * 0.8);
    g.gain.linearRampToValueAtTime(0, at + seconds + 0.4);
    filter.connect(g);
    g.connect(this.bus);
    g.connect(this.reverb);
    for (const detune of [-6, 6]) this.osc('sawtooth', f, at, seconds + 0.5, filter, detune);
  }

  private bass(f: number, at: number, seconds: number, level: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, at + seconds);
    g.connect(this.bus);
    this.osc('triangle', f, at, seconds + 0.05, g);
  }

  private voice(kind: Piece['tuneVoice'], f: number, at: number, seconds: number): void {
    const g = this.ctx.createGain();
    const level = kind === 'brass' ? 0.07 : kind === 'reed' ? 0.05 : 0.06;
    const attack = kind === 'flute' ? 0.12 : kind === 'reed' ? 0.06 : 0.04;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.setValueAtTime(level * 0.85, at + Math.max(attack, seconds * 0.7));
    g.gain.linearRampToValueAtTime(0, at + seconds * 0.98);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = kind === 'flute' ? 2600 : kind === 'reed' ? 1800 : 2200;
    filter.connect(g);
    g.connect(this.bus);
    g.connect(this.reverb);
    // A slow vibrato, as a player would add on a held note.
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5;
    const depth = this.ctx.createGain();
    depth.gain.value = f * 0.004;
    lfo.connect(depth);
    lfo.start(at + 0.25);
    lfo.stop(at + seconds);
    const wave: OscillatorType = kind === 'flute' ? 'sine' : kind === 'reed' ? 'square' : 'sawtooth';
    for (const detune of kind === 'brass' ? [-5, 5] : [0]) {
      const o = this.osc(wave, f, at, seconds, filter, detune);
      depth.connect(o.frequency);
    }
    if (kind === 'flute') this.osc('triangle', f * 2, at, seconds, filter).detune.value = 3;
  }

  private timpani(f: number, at: number, level: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 1.8);
    g.connect(this.bus);
    g.connect(this.reverb);
    const o = this.osc('sine', f * 1.1, at, 1.9, g);
    o.frequency.exponentialRampToValueAtTime(f, at + 0.3);
  }

  private kick(at: number, level: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
    g.connect(this.bus);
    const o = this.osc('sine', 110, at, 0.55, g);
    o.frequency.exponentialRampToValueAtTime(45, at + 0.25);
  }

  private snare(at: number, level: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.16);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.bus);
    g.connect(this.reverb);
    src.start(at, Math.random() * 0.5);
    src.stop(at + 0.2);
  }

  private osc(type: OscillatorType, f: number, at: number, seconds: number, out: AudioNode, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(out);
    o.start(at);
    o.stop(at + seconds);
    return o;
  }
}

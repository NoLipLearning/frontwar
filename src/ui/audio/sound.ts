/**
 * Sound for the interface: short effects and background music.
 *
 * Every effect is made here, in code, with the browser's Web Audio synthesiser, so the game
 * ships no recorded sound it would need a licence for. Music plays the tracks listed in
 * `public/audio/music/tracks.json` (add only music we made or hold a licence for, and record
 * the licence next to the file), choosing by the mood of the game (playlist.ts) and fading from one
 * mood to the next; while that list is empty, the game's own score (score.ts) plays instead.
 *
 * Browsers only allow sound after the person has clicked or pressed a key, so nothing starts
 * until then. This file is presentation only: it never touches the game state.
 */

import { Score } from './score';
import { nextTrack, type MusicMood, type Track } from './playlist';

export type Cue = 'click' | 'select' | 'order' | 'error' | 'war' | 'peace' | 'battle' | 'confirm' | 'build';

export interface SoundSettings {
  /** 0 to 1 for each. */
  master: number;
  effects: number;
  music: number;
  muted: boolean;
}

const KEY = 'frontwar.sound';
const DEFAULTS: SoundSettings = { master: 0.8, effects: 0.8, music: 0.35, muted: false };

class SoundBoard {
  settings: SoundSettings = { ...DEFAULTS };
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private effectsGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private listeners = new Set<() => void>();
  private lastPlayed = new Map<Cue, number>();
  private tracks: Track[] | null = null;
  private turn = 0;
  private musicElement: HTMLAudioElement | null = null;
  /** The track playing, for the settings screen. */
  nowPlaying: Track | null = null;
  private trackMood: MusicMood | null = null;
  private score: Score | null = null;
  private mood: MusicMood = 'menu';
  private musicOn = false;

  constructor() {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
      if (saved) this.settings = { ...DEFAULTS, ...(JSON.parse(saved) as Partial<SoundSettings>) };
    } catch {
      // A broken saved setting just means the defaults.
    }
    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.start();
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('keydown', unlock);
    }
  }

  /** Called on the first click or key press: the browser allows sound from then on. */
  start(): void {
    if (this.ctx || typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.masterGain = ctx.createGain();
    this.masterGain.connect(ctx.destination);
    this.effectsGain = ctx.createGain();
    this.effectsGain.connect(this.masterGain);
    this.musicGain = ctx.createGain();
    this.musicGain.connect(this.masterGain);
    // A small room, made from decaying noise, so effects and music do not sound dry.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 2.4, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    this.reverb.connect(wet);
    wet.connect(this.masterGain);
    this.applyVolumes();
    void this.startMusic();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  update(change: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch {
      // Private browsing can refuse storage; the setting then lasts for this visit only.
    }
    this.applyVolumes();
    for (const l of this.listeners) l();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const s = this.settings;
    const now = this.ctx.currentTime;
    this.masterGain!.gain.setTargetAtTime(s.muted ? 0 : s.master, now, 0.05);
    this.effectsGain!.gain.setTargetAtTime(s.effects, now, 0.05);
    this.musicGain!.gain.setTargetAtTime(s.music * 0.6, now, 0.3);
    if (this.musicElement) this.musicElement.volume = this.musicVolume();
  }

  /** Plays a short effect. The same effect is not repeated within a short time, so a burst of events does not stack up. */
  play(cue: Cue): void {
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.effects === 0) return;
    const gap = cue === 'battle' ? 1.5 : cue === 'click' ? 0.03 : 0.08;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(cue) ?? -10) < gap) return;
    this.lastPlayed.set(cue, now);
    const out = this.effectsGain!;
    switch (cue) {
      case 'click':
        noise(ctx, out, now, 0.025, 3200, 0.18);
        tone(ctx, out, now, 'sine', 1900, 1900, 0.03, 0.05);
        break;
      case 'select':
        tone(ctx, out, now, 'sine', 640, 640, 0.07, 0.10);
        tone(ctx, out, now + 0.055, 'sine', 960, 960, 0.09, 0.08);
        break;
      case 'order':
        // A rubber stamp: a dull thump and a paper slap.
        noise(ctx, out, now, 0.09, 500, 0.5);
        tone(ctx, out, now, 'sine', 150, 70, 0.14, 0.45);
        noise(ctx, out, now + 0.01, 0.03, 2600, 0.12);
        break;
      case 'error':
        tone(ctx, out, now, 'triangle', 330, 330, 0.1, 0.16);
        tone(ctx, out, now + 0.11, 'triangle', 233, 233, 0.16, 0.16);
        break;
      case 'confirm':
        [523, 659, 784].forEach((f, i) => tone(ctx, out, now + i * 0.06, 'triangle', f, f, 0.18, 0.09));
        break;
      case 'build':
        // Two hammer knocks.
        [0, 0.14].forEach((t) => {
          noise(ctx, out, now + t, 0.05, 1400, 0.3);
          tone(ctx, out, now + t, 'square', 420, 300, 0.05, 0.05);
        });
        break;
      case 'battle': {
        // Distant guns: low rumbles at slightly random times.
        for (let i = 0; i < 3; i++) {
          const t = now + i * (0.18 + Math.random() * 0.2);
          noise(ctx, out, t, 0.9, 180 + Math.random() * 120, 0.55, this.reverb!);
          tone(ctx, out, t, 'sine', 70, 38, 0.5, 0.35);
        }
        break;
      }
      case 'war': {
        // Three drum strokes, then a dark brass chord swelling up.
        [0, 0.22, 0.44].forEach((t, i) => {
          noise(ctx, out, now + t, 0.35, 260, 0.6 + i * 0.1, this.reverb!);
          tone(ctx, out, now + t, 'sine', 90, 50, 0.4, 0.5);
        });
        brass(ctx, out, this.reverb!, now + 0.6, [146.8, 174.6, 220], 2.2, 0.16);
        break;
      }
      case 'peace':
        brass(ctx, out, this.reverb!, now, [196, 246.9, 293.7], 1.8, 0.12);
        break;
    }
  }

  private async startMusic(): Promise<void> {
    if (this.musicOn || !this.ctx) return;
    this.musicOn = true;
    if (this.tracks === null) {
      try {
        const r = await fetch(`${import.meta.env.BASE_URL}audio/music/tracks.json`);
        this.tracks = r.ok ? ((await r.json()) as { tracks: Track[] }).tracks ?? [] : [];
      } catch {
        this.tracks = [];
      }
    }
    if (this.tracks.length > 0) this.playTrack();
    else this.startPad();
  }

  /** Plays a track of the game's mood, as a file streamed by the browser; the next one follows when it ends. */
  private playTrack(): void {
    const track = nextTrack(this.tracks!, this.mood, this.turn, this.nowPlaying?.file);
    if (!track) return;
    this.turn += 1;
    const el = new Audio(`${import.meta.env.BASE_URL}audio/music/${track.file}`);
    el.volume = this.musicVolume();
    el.addEventListener('ended', () => {
      if (this.musicElement === el) this.playTrack();
    });
    this.musicElement = el;
    this.nowPlaying = track;
    this.trackMood = track.mood ?? null;
    void el.play().catch(() => undefined);
    for (const l of this.listeners) l();
  }

  private musicVolume(): number {
    return this.settings.muted ? 0 : this.settings.master * this.settings.music;
  }

  /** Fades the playing track out over a few seconds, then starts one of the new mood. */
  private changeTrack(): void {
    const old = this.musicElement;
    this.musicElement = null;
    if (!old) return this.playTrack();
    const steps = 30;
    const from = old.volume;
    let i = 0;
    const timer = setInterval(() => {
      i += 1;
      old.volume = Math.max(0, from * (1 - i / steps));
      if (i >= steps) {
        clearInterval(timer);
        old.pause();
      }
    }, 100);
    this.playTrack();
  }

  /** The game's own score (score.ts), in the mood of the game. */
  private startPad(): void {
    this.score = new Score(this.ctx!, this.musicGain!, this.reverb!);
    this.score.start(padMood(this.mood));
  }

  /** The mood of the game. Recorded music fades to a track of the new mood; the score changes at the end of its bar. */
  setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.score?.setMood(padMood(mood));
    // A war that flickers on and off for a day should not restart the music: only change when
    // the playing track's mood no longer fits (peace music may carry on under the menu, and so on).
    if (this.tracks && this.tracks.length > 0 && this.musicOn) {
      const fits = nextTrack(this.tracks, mood, 0)?.mood ?? null;
      if (fits !== this.trackMood) this.changeTrack();
    }
  }

  /** Stops all music, for tests or a future settings screen. */
  stopMusic(): void {
    this.score?.stop();
    this.score = null;
    this.musicElement?.pause();
    this.musicElement = null;
    this.nowPlaying = null;
    this.musicOn = false;
  }
}

/** The game's own score has three pieces; the menu and the end use the peace one. */
function padMood(mood: MusicMood): 'peace' | 'tension' | 'war' {
  return mood === 'menu' || mood === 'end' ? 'peace' : mood;
}

function impulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** decay;
  }
  return buffer;
}

let noiseBuffer: AudioBuffer | null = null;
function noise(ctx: AudioContext, out: AudioNode, at: number, seconds: number, cutoff: number, level: number, send?: AudioNode): void {
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const g = ctx.createGain();
  g.gain.setValueAtTime(level, at);
  g.gain.exponentialRampToValueAtTime(0.0008, at + seconds);
  src.connect(filter);
  filter.connect(g);
  g.connect(out);
  if (send) g.connect(send);
  src.start(at);
  src.stop(at + seconds + 0.05);
}

function tone(ctx: AudioContext, out: AudioNode, at: number, type: OscillatorType, from: number, to: number, seconds: number, level: number): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0008, at + seconds);
  osc.connect(g);
  g.connect(out);
  osc.start(at);
  osc.stop(at + seconds + 0.05);
}

function brass(ctx: AudioContext, out: AudioNode, send: AudioNode, at: number, chord: number[], seconds: number, level: number): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(400, at);
  filter.frequency.linearRampToValueAtTime(1600, at + seconds * 0.5);
  filter.frequency.linearRampToValueAtTime(600, at + seconds);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(level, at + seconds * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0008, at + seconds);
  filter.connect(g);
  g.connect(out);
  g.connect(send);
  for (const f of chord) {
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(at);
      osc.stop(at + seconds + 0.05);
    }
  }
}

/** The one sound board for the whole interface. */
export const sound = new SoundBoard();

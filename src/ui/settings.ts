import { setLanguage } from './lang/language';
import { useSyncExternalStore } from 'react';

/** Things a key can do. The names are also the text keys (`key.<action>` in war.en.ts). */
export const KEY_ACTIONS = ['pause', 'faster', 'slower', 'charts', 'console', 'warRoom', 'research', 'agenda', 'decisions', 'save'] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];

export interface Settings {
  /** Keyboard key (KeyboardEvent.code) for each action. */
  keys: Record<KeyAction, string>;
  /** Days of game time between autosaves, or 0 for none. */
  autosaveDays: number;
  pauseOnEvent: boolean;
  /** Text size in percent of the browser's own (WCAG asks that 200% still works). */
  textSize: number;
  /** Stronger lines and lighter text on darker panels. */
  highContrast: boolean;
  /** No movement for its own sake: no animations or sliding. */
  calm: boolean;
  /** Interface language (`LANGUAGES` in lang/language.ts). */
  language: string;
}

export const TEXT_SIZES = [85, 100, 115, 130, 150, 175, 200];

export const DEFAULT_KEYS: Record<KeyAction, string> = { pause: 'Space', faster: 'Equal', slower: 'Minus', charts: 'KeyC', console: 'Backquote', warRoom: 'KeyW', research: 'KeyR', agenda: 'KeyA', decisions: 'KeyD', save: 'F5' };
const DEFAULTS: Settings = { keys: DEFAULT_KEYS, autosaveDays: 90, pauseOnEvent: true, textSize: 100, highContrast: false, calm: false, language: 'en' };
const KEY = 'frontwar.settings';

function read(): Settings {
  try {
    const saved = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '{}') as Partial<Settings>;
    return { ...DEFAULTS, ...saved, keys: { ...DEFAULT_KEYS, ...(saved.keys ?? {}) } };
  } catch {
    return DEFAULTS;
  }
}

let current = read();
applyLook(current);
const listeners = new Set<() => void>();

export const settings = {
  get: () => current,
  update(change: Partial<Settings>): void {
    current = { ...current, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // Private browsing can refuse storage; the setting then lasts for this visit only.
    }
    applyLook(current);
    for (const l of listeners) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Puts the look settings on the page: text size, contrast, motion and language. */
export function applyLook(s: Settings): void {
  setLanguage(s.language);
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = `${s.textSize}%`;
  root.classList.toggle('contrast', s.highContrast);
  root.classList.toggle('calm', s.calm);
}

export const useSettings = () => useSyncExternalStore(settings.subscribe, settings.get);

/** A key as people know it: "W" for KeyW, "5" for Digit5. */
export const keyLabel = (code: string) => code.replace(/^Key|^Digit/, '').replace('Backquote', '`').replace('Equal', '=').replace('Minus', '-');

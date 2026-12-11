import { setLanguage } from './lang/language';
import { useSyncExternalStore } from 'react';

/** Things a key can do. The names are also the text keys (`key.<action>` in war.en.ts). */
export const KEY_ACTIONS = ['pause', 'faster', 'slower', 'charts', 'console', 'warRoom', 'research', 'agenda', 'decisions', 'save', 'politics', 'diplomacy', 'trade', 'construction', 'production', 'recruit', 'navy', 'air', 'intel'] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];

export interface Settings {
  /** Keyboard key (KeyboardEvent.code) for each action. */
  keys: Record<KeyAction, string>;
  /** Which set of default keys the saved keys started from: an older set is replaced by today's defaults. */
  keysVersion: number;
  /** Days of game time between autosaves, or 0 for none. */
  autosaveDays: number;
  pauseOnEvent: boolean;
  /** Text size in percent of the browser's own (WCAG asks that 200% still works). */
  textSize: number;
  /** Stronger lines and lighter text on darker panels. */
  highContrast: boolean;
  /** No movement for its own sake: no animations or sliding. */
  calm: boolean;
  /** Dragging on the map draws a box that picks formations (the middle button and the arrow keys then move the map). Off: dragging moves the map and Shift with a drag draws the box. */
  dragSelects: boolean;
  /** Interface language (`LANGUAGES` in lang/language.ts). */
  language: string;
  /** Interface skin: 'plain' is the flat look, the others dress the screens in picture frames (`SKINS`). */
  skin: string;
}

/** Skins offered in Settings. Each is a folder of pictures in public/art/ui/<name>/ with the file names in tools/art/ui-spec.json. */
export const SKINS: string[] = ['plain', 'claude' /* , 'chatgpt': add it here when public/art/ui/chatgpt/ exists */];
/** Every skin the page address (?skin=chatgpt) may ask for, whether or not Settings lists it. */
export const ALL_SKINS: string[] = ['plain', 'claude', 'chatgpt'];

/** The frame pictures every skin folder holds (the ui-*.png files; icons are named in SkinIcon). */
export const SKIN_FRAMES = ['ui-bar-fill', 'ui-bar-track', 'ui-button-danger-hover', 'ui-button-danger-normal', 'ui-button-disabled', 'ui-button-hover', 'ui-button-normal', 'ui-button-pressed', 'ui-button-primary-hover', 'ui-button-primary-normal', 'ui-button-primary-pressed', 'ui-check-off', 'ui-check-on', 'ui-close-hover', 'ui-close-normal', 'ui-divider', 'ui-field', 'ui-heading-mark', 'ui-iconbutton-active', 'ui-iconbutton-hover', 'ui-iconbutton-normal', 'ui-inset', 'ui-logo', 'ui-map-corner', 'ui-menu-button-hover', 'ui-menu-button-normal', 'ui-nation-plate', 'ui-panel-header', 'ui-panel', 'ui-pip-active', 'ui-pip-off', 'ui-pip-on', 'ui-scroll-thumb', 'ui-scroll-track', 'ui-select-arrow', 'ui-tab-active', 'ui-tab-hover', 'ui-tab-normal', 'ui-tooltip', 'ui-topbar', 'ui-window'];

export const TEXT_SIZES = [85, 100, 115, 130, 150, 175, 200];

export const DEFAULT_KEYS: Record<KeyAction, string> = { pause: 'Space', faster: 'Equal', slower: 'Minus', charts: 'KeyC', console: 'Backquote', warRoom: 'KeyI', research: 'KeyW', agenda: 'KeyA', decisions: 'KeyD', save: 'F5', politics: 'KeyQ', diplomacy: 'KeyE', trade: 'KeyR', construction: 'KeyT', production: 'KeyY', recruit: 'KeyU', navy: 'KeyN', air: 'KeyF', intel: 'KeyG' };
/** Raised when the default keys change (2: the screen keys in a row, Q W E R T Y U I). */
const KEYS_VERSION = 2;
const DEFAULTS: Settings = { keys: DEFAULT_KEYS, keysVersion: KEYS_VERSION, autosaveDays: 90, pauseOnEvent: true, textSize: 100, highContrast: false, calm: false, dragSelects: false, language: 'en', skin: 'claude' };
const KEY = 'frontwar.settings';

function read(): Settings {
  try {
    const saved = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '{}') as Partial<Settings>;
    return { ...DEFAULTS, ...saved, keysVersion: KEYS_VERSION, keys: saved.keysVersion === KEYS_VERSION ? { ...DEFAULT_KEYS, ...(saved.keys ?? {}) } : DEFAULT_KEYS };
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

/** The skin in use: ?skin=... in the page address wins over the setting (handy for screenshots). */
export function effectiveSkin(s: Settings): string {
  let asked = '';
  try {
    asked = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('skin')) || '';
  } catch {
    asked = '';
  }
  if (ALL_SKINS.includes(asked)) return asked;
  return ALL_SKINS.includes(s.skin) ? s.skin : 'plain';
}

/** The folder of pictures for a skin. */
export function skinFolder(skin: string): string {
  return `${import.meta.env.BASE_URL}art/ui/${skin}/`;
}

/** Puts the look settings on the page: text size, contrast, motion, skin and language. */
export function applyLook(s: Settings): void {
  setLanguage(s.language);
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = `${s.textSize}%`;
  root.classList.toggle('contrast', s.highContrast);
  root.classList.toggle('calm', s.calm);
  const skin = effectiveSkin(s);
  root.dataset.skin = skin;
  const folder = skinFolder(skin);
  root.style.setProperty('--skin-url', `"${folder}"`);
  // One variable per frame picture (--skin-ui-panel and so on), so the style sheet can use them in border-image.
  for (const name of SKIN_FRAMES) {
    if (skin === 'plain') root.style.removeProperty(`--skin-${name}`);
    else root.style.setProperty(`--skin-${name}`, `url(${folder}${name}.png)`);
  }
}

/** True when a picture skin is on. */
export const useSkinned = () => effectiveSkin(useSettings()) !== 'plain';

export const useSettings = () => useSyncExternalStore(settings.subscribe, settings.get);

/** A key as people know it: "W" for KeyW, "5" for Digit5. */
export const keyLabel = (code: string) => code.replace(/^Key|^Digit/, '').replace('Backquote', '`').replace('Equal', '=').replace('Minus', '-');

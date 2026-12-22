import { LANGUAGES, setLanguage } from './lang/language';
import { useSyncExternalStore } from 'react';

/** Things a key can do. The names are also the text keys (`key.<action>` in war.en.ts). */
export const KEY_ACTIONS = ['pause', 'faster', 'slower', 'charts', 'console', 'warRoom', 'research', 'agenda', 'decisions', 'save', 'politics', 'diplomacy', 'trade', 'construction', 'production', 'recruit', 'navy', 'air', 'intel', 'ledger', 'outliner', 'wiki', 'mapMode', 'find', 'home', 'idle', 'help'] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];

export interface Settings {
  /** Keyboard key (KeyboardEvent.code) for each action. */
  keys: Record<KeyAction, string>;
  /** Which set of default keys the saved keys started from: an older set is replaced by today's defaults. */
  keysVersion: number;
  /** Days of game time between autosaves, or 0 for none. */
  autosaveDays: number;
  pauseOnEvent: boolean;
  /** Pause when your country is drawn into a new war. */
  pauseOnWar: boolean;
  /** Pause when the first battle of a fight starts. */
  pauseOnBattle: boolean;
  /** Text size in percent of the browser's own (WCAG asks that 200% still works). */
  textSize: number;
  /** Stronger lines and lighter text on darker panels. */
  highContrast: boolean;
  /** No movement for its own sake: no animations or sliding. */
  calm: boolean;
  /** Dragging on the map draws a box that picks formations (the middle button and the arrow keys then move the map). Off: dragging moves the map and Shift with a drag draws the box. */
  dragSelects: boolean;
  /** Raised when the default way of picking formations changes, so old saved settings take the new default once (1: a plain drag boxes, as in the genre). */
  selectVersion: number;
  /** Pushing the pointer against the edge of the map moves the map. */
  edgeScroll: boolean;
  /** Interface language (`LANGUAGES` in lang/language.ts). */
  language: string;
  /** Size of the whole interface around the map, in percent: panels, buttons, pictures and writing together. */
  uiScale: number;
  /** Colour-blind colours: blue for good and orange for bad in place of green and red, on panels and the supply map. */
  colourBlind: boolean;
  /** What each kind of news does when it happens (`NEWS_GROUPS`): a headline when it matters, the message log only, or nothing. */
  news: Record<NewsGroup, NewsMode>;
  /** Interface skin: 'plain' is the flat look, the others dress the screens in picture frames (`SKINS`). */
  skin: string;
  /** The night map: cooler, darker colours with the lights of towns, as at a command post after dark. */
  nightMap: boolean;
  /** Shows the tools for testing the game: the console and its key, the test controls and the stretched test language. */
  devTools: boolean;
}

/** Skins offered in Settings. Each is a folder of pictures in public/art/ui/<name>/ with the file names in tools/art/ui-spec.json. */
export const SKINS: string[] = ['plain', 'claude', 'chatgpt'];
/** Every skin the page address (?skin=chatgpt) may ask for, whether or not Settings lists it. */
export const ALL_SKINS: string[] = ['plain', 'claude', 'chatgpt'];

/** The frame pictures every skin folder holds (the ui-*.png files; icons are named in SkinIcon). */
export const SKIN_FRAMES = ['ui-army-strip', 'ui-bar-fill', 'ui-bar-track', 'ui-button-danger-hover', 'ui-button-danger-normal', 'ui-button-disabled', 'ui-button-hover', 'ui-button-normal', 'ui-button-pressed', 'ui-button-primary-hover', 'ui-button-primary-normal', 'ui-button-primary-pressed', 'ui-check-off', 'ui-check-on', 'ui-clock-dial', 'ui-clock-plate', 'ui-close-hover', 'ui-close-normal', 'ui-counter-plate', 'ui-counter-plate-selected', 'ui-divider', 'ui-field', 'ui-general-card-add', 'ui-general-card-normal', 'ui-general-card-selected', 'ui-heading-mark', 'ui-iconbutton-active', 'ui-iconbutton-hover', 'ui-iconbutton-normal', 'ui-inset', 'ui-logo', 'ui-map-corner', 'ui-menu-button-hover', 'ui-menu-button-normal', 'ui-minimap-frame', 'ui-nation-plate', 'ui-panel', 'ui-panel-header', 'ui-pip-active', 'ui-pip-off', 'ui-pip-on', 'ui-portrait-frame', 'ui-resource-cell', 'ui-scroll-thumb', 'ui-scroll-track', 'ui-section-bar', 'ui-select-arrow', 'ui-slot-empty', 'ui-slot-hover', 'ui-slot-normal', 'ui-sym-armour', 'ui-sym-cavalry', 'ui-sym-engineers', 'ui-sym-infantry', 'ui-sym-marine', 'ui-sym-motorised', 'ui-sym-mountain-infantry', 'ui-tab-active', 'ui-tab-hover', 'ui-tab-normal', 'ui-tooltip', 'ui-topbar', 'ui-window'];

export const TEXT_SIZES = [85, 100, 115, 130, 150, 175, 200];
export const UI_SCALES = [80, 90, 100, 110, 125, 150];

/** The kinds of news the message log sorts what happens into. The names are also text keys (`news.group.<id>` in setup.en.ts). */
export const NEWS_GROUPS = ['wars', 'peace', 'treaties', 'threats', 'own', 'other'] as const;
export type NewsGroup = (typeof NEWS_GROUPS)[number];
export const NEWS_MODES = ['headline', 'log', 'off'] as const;
export type NewsMode = (typeof NEWS_MODES)[number];
const DEFAULT_NEWS: Record<NewsGroup, NewsMode> = { wars: 'headline', peace: 'headline', treaties: 'headline', threats: 'headline', own: 'headline', other: 'headline' };

export const DEFAULT_KEYS: Record<KeyAction, string> = { pause: 'Space', faster: 'Equal', slower: 'Minus', charts: 'KeyC', console: 'Backquote', warRoom: 'KeyI', research: 'KeyW', agenda: 'KeyA', decisions: 'KeyD', save: 'F5', politics: 'KeyQ', diplomacy: 'KeyE', trade: 'KeyR', construction: 'KeyT', production: 'KeyY', recruit: 'KeyU', navy: 'KeyN', air: 'KeyF', intel: 'KeyG', ledger: 'KeyL', outliner: 'KeyO', wiki: 'KeyH', mapMode: 'KeyM', find: 'Slash', home: 'Home', idle: 'Period', help: 'F1' };
/** Raised when the default keys change (2: the screen keys in a row, Q W E R T Y U I). */
const KEYS_VERSION = 2;
/** Raised when the default way of picking formations changes (1: a plain left drag boxes formations). */
const SELECT_VERSION = 1;
const DEFAULTS: Settings = { keys: DEFAULT_KEYS, keysVersion: KEYS_VERSION, autosaveDays: 90, pauseOnEvent: true, pauseOnWar: true, pauseOnBattle: false, textSize: 100, highContrast: false, calm: false, dragSelects: true, selectVersion: SELECT_VERSION, edgeScroll: true, language: 'en', skin: 'chatgpt', uiScale: 100, colourBlind: false, news: DEFAULT_NEWS, nightMap: true, devTools: false };
const KEY = 'frontwar.settings';

/** The choices offered for the days between autosaves. */
export const AUTOSAVE_DAYS = [0, 30, 90, 365];

/** Keys that keep their own jobs, or only work held down with another, and so are never bound to an action. */
export const reservedKey = (code: string) => /^(Digit|Arrow|Page|Numpad|Control|Shift|Alt|Meta|OS)|^(Escape|Tab|ContextMenu|CapsLock)$/.test(code);

/** Settings from saved or imported text, every missing or odd part replaced by its default. Unknown names are dropped. */
export function normalise(saved: Partial<Settings>): Settings {
  const known: Partial<Settings> = {};
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    if (k in saved && typeof saved[k] === typeof DEFAULTS[k]) (known as Record<string, unknown>)[k] = saved[k];
  }
  saved = known;
  const keys = { ...DEFAULT_KEYS };
  if (saved.keysVersion === KEYS_VERSION) {
    for (const action of KEY_ACTIONS) {
      const code: unknown = saved.keys?.[action];
      if (typeof code === 'string' && code !== '' && !reservedKey(code)) keys[action] = code;
    }
  }
  const news = { ...DEFAULT_NEWS };
  for (const group of NEWS_GROUPS) {
    const mode = saved.news?.[group];
    if (mode !== undefined && NEWS_MODES.includes(mode)) news[group] = mode;
  }
  const out: Settings = { ...DEFAULTS, ...saved, keys, news, keysVersion: KEYS_VERSION, selectVersion: SELECT_VERSION, dragSelects: saved.selectVersion === SELECT_VERSION ? saved.dragSelects ?? DEFAULTS.dragSelects : DEFAULTS.dragSelects };
  // A figure or name the game does not offer would leave it unreadable: the default stands instead.
  if (!(out.textSize >= TEXT_SIZES[0]! && out.textSize <= TEXT_SIZES.at(-1)!)) out.textSize = DEFAULTS.textSize;
  if (!UI_SCALES.includes(out.uiScale)) out.uiScale = DEFAULTS.uiScale;
  if (!AUTOSAVE_DAYS.includes(out.autosaveDays)) out.autosaveDays = DEFAULTS.autosaveDays;
  if (!ALL_SKINS.includes(out.skin)) out.skin = DEFAULTS.skin;
  if (!Object.hasOwn(LANGUAGES, out.language)) out.language = DEFAULTS.language;
  return out;
}

function read(): Settings {
  try {
    return normalise(JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '{}') as Partial<Settings>);
  } catch {
    return DEFAULTS;
  }
}

let current = read();
applyLook(current);
// A narrower or wider window changes what fits.
if (typeof window !== 'undefined') window.addEventListener('resize', () => applyLook(current));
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
  /** Everything back to how the game ships. */
  resetAll(): void {
    settings.update({ ...DEFAULTS, keys: { ...DEFAULT_KEYS }, news: { ...DEFAULT_NEWS } });
  },
  /** The settings as text for a file. */
  exportText: (): string => JSON.stringify(current, null, 2),
  /** Takes settings from text made by `exportText`. False when the text is not settings. */
  importText(text: string): boolean {
    try {
      const data = JSON.parse(text) as unknown;
      if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
      settings.update(normalise(data as Partial<Settings>));
      return true;
    } catch {
      return false;
    }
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

/**
 * The folder of pictures for a skin, as a full address. The game is built with a relative base ('./') so it
 * runs from any folder (GitHub Pages serves it under /frontwar/). A relative url() inside a CSS variable is
 * read against the style sheet that uses it (assets/), not the page, so the frames would go missing there.
 */
export function skinFolder(skin: string): string {
  const rel = `${import.meta.env.BASE_URL}art/ui/${skin}/`;
  return typeof document === 'undefined' ? rel : new URL(rel, document.baseURI).href;
}

/**
 * The sizes a window of this width can take. The interface as a whole stops growing where the screen
 * would no longer hold it (never below 100%, so choosing a small size still works everywhere). The top
 * bar is held further in, so large text never pushes its clock and buttons off the screen: `bar` is
 * what it is shrunk by, while every other panel keeps the full text size.
 */
export function fitScale(width: number, textSize: number, uiScale: number): { ui: number; bar: number } {
  const ui = Math.min(uiScale, Math.max(100, Math.floor(width / 12)));
  const bar = Math.min(1, Math.max(100, width / 11.5) / ((ui * textSize) / 100));
  return { ui, bar };
}

/** Puts the look settings on the page: text size, contrast, motion, skin and language. */
export function applyLook(s: Settings): void {
  setLanguage(s.language);
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = `${s.textSize}%`;
  root.classList.toggle('contrast', s.highContrast);
  root.classList.toggle('calm', s.calm);
  root.classList.toggle('colour-blind', s.colourBlind);
  // The interface is scaled as a whole and the map scaled back, so the map keeps its sharpness and its own zoom.
  const fit = fitScale(typeof window === 'undefined' ? 1920 : window.innerWidth, s.textSize, s.uiScale);
  root.style.setProperty('--ui-scale', String(fit.ui / 100));
  root.style.setProperty('--bar-fit', String(fit.bar));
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

const KEY_NAMES: Record<string, string> = { Backquote: '`', Equal: '=', Minus: '-', Slash: '/', Backslash: '\\', IntlBackslash: '\\', Period: '.', Comma: ',', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']' };

/** A key as people know it: "W" for KeyW, "5" for Digit5, "/" for Slash, "Page Up" for PageUp. */
export const keyLabel = (code: string) => KEY_NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/([a-z])([A-Z])/g, '$1 $2');

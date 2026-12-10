/**
 * Which language the interface speaks, and how it writes numbers.
 *
 * English is the source: every text file (`en.ts`, `war.en.ts`, `research.en.ts`, `agendas.en.ts`,
 * `console.en.ts`) holds the English words by key. A translation is a flat list of the same keys
 * (`<key>: <words>`, placeholders such as `{n}` kept), registered in `LANGUAGES`; any key it lacks
 * falls back to English, so a half-done translation still plays.
 *
 * "Stretched test text" is a pretend language for checking the screens: every word is accented and
 * made about a third longer, and wrapped in ⟦ ⟧. Text that shows plain is not going through a
 * language file; text cut off at the ⟧ is in a box too small for longer languages.
 */

export interface Language {
  id: string;
  /** The language's own name for itself. */
  name: string;
  /** For numbers and dates (a BCP 47 tag). */
  locale: string;
  /** Words by key, from every text file. Missing keys fall back to English. */
  text: Record<string, string>;
  /** Changes every English text shown (the test language only). */
  transform?: (english: string) => string;
}

const ACCENTS: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', A: 'Å', E: 'É', I: 'Î', O: 'Ø', U: 'Û', c: 'ç', n: 'ñ', y: 'ý' };

/** Accents every letter outside {placeholders} and lengthens the text by about a third. */
export function stretch(english: string): string {
  let out = '', depth = 0, letters = 0;
  for (const ch of english) {
    if (ch === '{') depth++;
    if (depth === 0 && /[A-Za-z]/.test(ch)) {
      out += ACCENTS[ch] ?? ch;
      letters++;
    } else out += ch;
    if (ch === '}') depth = Math.max(0, depth - 1);
  }
  return `⟦${out}${'·'.repeat(Math.ceil(letters / 3))}⟧`;
}

export const LANGUAGES: Record<string, Language> = {
  en: { id: 'en', name: 'English', locale: 'en-GB', text: {} },
  test: { id: 'test', name: 'Stretched test text', locale: 'de-DE', text: {}, transform: stretch },
};

let active: Language = LANGUAGES.en!;

export function setLanguage(id: string): void {
  active = LANGUAGES[id] ?? LANGUAGES.en!;
  if (typeof document !== 'undefined') document.documentElement.lang = active.id === 'test' ? 'en' : active.id;
}

export const language = () => active;
export const locale = () => active.locale;

/** The words for a key in the active language: its translation, else the English given. */
export function localise(key: string, english: string): string {
  const words = active.text[key] ?? english;
  return active.transform ? active.transform(words) : words;
}

/** Puts values into the {placeholders} of a text. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
}

const formats = new Map<string, Intl.NumberFormat>();

/** A number written the way the active language writes them (1,234.5 or 1.234,5). */
export function num(n: number, maxDigits = 0): string {
  const key = `${active.locale}|${maxDigits}`;
  let f = formats.get(key);
  if (!f) {
    f = new Intl.NumberFormat(active.locale, { maximumFractionDigits: maxDigits });
    formats.set(key, f);
  }
  return f.format(n);
}

/**
 * Placeholders a text uses, sorted: a translation must use the same ones as the English,
 * or a figure goes missing from the sentence.
 */
export const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

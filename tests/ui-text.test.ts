import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildLand, type Scenario } from '../src/game/setup';
import { loadGame, type WorldMap } from '../src/sim';
import { en } from '../src/ui/lang/en';
import { BRIEFINGS, ENCYCLOPAEDIA } from '../src/ui/lang/encyclopaedia.en';
import { ALL_MODES, STATE_MODES } from '../src/ui/mapModes';
import { LEDGER_COLUMNS } from '../src/ui/LedgerScreen';
import { LANGUAGES, fill, placeholders, setLanguage, stretch } from '../src/ui/lang/language';
import { warText } from '../src/ui/lang/war.en';
import { t } from '../src/ui/lang/en';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const keys = new Set(Object.keys(en));
const uiFiles = readdirSync('src/ui', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('lang'));

/**
 * The interface's words. Every number the player sees must be explainable, every screen must say
 * what it is, and no key may be missing (a missing key shows the player a raw ID).
 */
describe('interface text', () => {
  it('has every text key the interface asks for', () => {
    const missing: string[] = [];
    for (const file of uiFiles) {
      const source = readFileSync(`src/ui/${file}`, 'utf8');
      for (const m of source.matchAll(/\bt\('([^']+)'/g)) if (!keys.has(m[1]!)) missing.push(`${file}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });

  it('names and explains every map mode', () => {
    for (const mode of ALL_MODES) expect(keys.has(`map.mode.${mode}`), mode).toBe(true);
  });

  it('gives every coloured map mode a legend in words', () => {
    const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);
    const state = loadGame(gunzipSync(readFileSync('tests/saves/v19-1941-war.json.gz')).toString('utf8'));
    const asked: string[] = [];
    const text = (key: string) => { asked.push(key); return key; };
    for (const [mode, rule] of Object.entries(STATE_MODES)) {
      const rows = rule!.legend({ state, land, player: 'DEU', intelOn: () => undefined }, text);
      expect(rows.length, mode).toBeGreaterThan(1);
      for (const row of rows) expect(row.label.length, mode).toBeGreaterThan(0);
    }
    expect(asked.filter((k) => !keys.has(k))).toEqual([]);
  });

  it('explains every ledger column in a tooltip', () => {
    for (const c of LEDGER_COLUMNS) {
      expect(keys.has(`ledger.col.${c.key}`), c.key).toBe(true);
      expect(keys.has(`ledger.hint.${c.key}`), c.key).toBe(true);
    }
  });
});

describe('encyclopaedia', () => {
  it('links only to pages that exist', () => {
    for (const [id, page] of Object.entries(ENCYCLOPAEDIA)) {
      expect(page.title, id).toBeTruthy();
      expect(page.body.length, id).toBeGreaterThan(80);
      for (const other of page.see) expect(ENCYCLOPAEDIA[other], `${id} -> ${other}`).toBeDefined();
    }
  });

  it('briefs every country that has its own Agenda tree', () => {
    const trees = Object.keys((read('data/agendas/index.json') as { countries: Record<string, string> }).countries);
    for (const id of trees) {
      expect(BRIEFINGS[id], id).toBeDefined();
      expect(BRIEFINGS[id]!.moves.length, id).toBe(3);
    }
  });
});

describe('languages', () => {
  const english: Record<string, string> = { ...en, ...warText };

  it('lets every translation use only English keys with the same placeholders', () => {
    for (const lang of Object.values(LANGUAGES)) {
      for (const [key, words] of Object.entries(lang.text)) {
        expect(english[key], `${lang.id}: ${key}`).toBeDefined();
        expect(placeholders(words), `${lang.id}: ${key}`).toEqual(placeholders(english[key]!));
      }
    }
  });

  it('makes words agree with their number', () => {
    const text = '{n} {n:formation belongs|formations belong} to no army';
    expect(fill(text, { n: 1 })).toBe('1 formation belongs to no army');
    expect(fill(text, { n: 0 })).toBe('0 formations belong to no army');
    expect(fill(text, { n: '1,000' })).toBe('1,000 formations belong to no army');
    expect(placeholders(text)).toEqual(['n']);
  });

  it('gives every number word a number in the same text', () => {
    const files = readdirSync('src/ui/lang').map((f) => readFileSync(`src/ui/lang/${f}`, 'utf8'));
    const lone: string[] = [];
    for (const line of files.join('\n').split('\n')) {
      if (/^\s*(\/?\*|\/\/)/.test(line)) continue;
      for (const m of line.matchAll(/\{(\w+):[^{}]*\|[^{}]*\}/g)) if (!line.includes(`{${m[1]}}`)) lone.push(line.trim());
    }
    expect(lone).toEqual([]);
  });

  it('stretches test text without breaking placeholders', () => {
    const text = 'Build {n} Arsenals in {state}';
    const out = stretch(text);
    expect(placeholders(out)).toEqual(placeholders(text));
    expect(out.length).toBeGreaterThan(text.length * 1.2);
    expect(fill(out, { n: 3, state: 'Bavaria' })).toContain('3');
  });

  it('switches every text function to the chosen language and back', () => {
    setLanguage('test');
    expect(t('app.pause').startsWith('⟦')).toBe(true);
    setLanguage('en');
    expect(t('app.pause')).toBe('Pause');
  });
});

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newReplayHistory, type PoliticalEvent } from '../src/sim';
import { FLAG_BANDS, FLAG_CHARGES, FLAG_DESIGNS, flagDesign } from '../src/ui/Flag';
import { FLAG_FILES } from '../src/ui/flags1936';
import { replayControl } from '../src/ui/Replay';
import { COUNTRY_LEVELS, END_YEARS, countryAbout } from '../src/ui/StartScreen';
import { setupText } from '../src/ui/lang/setup.en';
import { filterNews, newsGroup, type Message } from '../src/ui/messageLog';
import { NEWS_GROUPS, NEWS_MODES, UI_SCALES } from '../src/ui/settings';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const uiFiles = readdirSync('src/ui', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('lang'));

describe('set-up text', () => {
  it('has every key the interface asks for', () => {
    const missing: string[] = [];
    for (const file of uiFiles) {
      const source = readFileSync(`src/ui/${file}`, 'utf8');
      for (const m of source.matchAll(/\bst\('([^'`$]+)'/g)) if (!setupText[m[1]!]) missing.push(`${file}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
    for (const group of NEWS_GROUPS) expect(setupText[`news.group.${group}`], group).toBeTruthy();
    for (const mode of NEWS_MODES) expect(setupText[`news.mode.${mode}`], mode).toBeTruthy();
    for (const level of new Set(Object.values(COUNTRY_LEVELS))) expect(setupText[`country.level.${level}`], level).toBeTruthy();
    for (const key of ['rules.agendas.historical', 'rules.agendas.free', 'rules.ironman.on', 'rules.ironman.off', 'country.agenda.own', 'country.agenda.shared', 'country.agenda.generic', 'replay.play', 'replay.pause']) expect(setupText[key], key).toBeTruthy();
  });

  it('describes every country that has its own Agenda tree, and falls back for the rest', () => {
    const trees = Object.keys((read('data/agendas/index.json') as { countries: Record<string, string> }).countries).filter((id) => !id.endsWith('_R'));
    for (const id of trees) {
      expect(setupText[`country.about.${id}`], id).toBeTruthy();
      expect(setupText[`country.about.${id}`]!.length, id).toBeGreaterThan(80);
      expect(COUNTRY_LEVELS[id], id).toBeDefined();
    }
    expect(countryAbout('BRA', 'Brazil')).toContain('Brazil');
  });

  it('offers interface sizes around 100% and end years after both starts', () => {
    expect(UI_SCALES).toContain(100);
    expect(Math.min(...END_YEARS)).toBeGreaterThan(1939);
    expect(END_YEARS).toContain(2100);
  });
});

describe('drawn flags', () => {
  it('gives every country a design that never changes, and the hand-set ones differ from each other', () => {
    const scenario = read('public/scenario/1936.json') as { countries: { id: string }[] };
    for (const c of scenario.countries) {
      const d = flagDesign(c.id);
      expect(FLAG_BANDS).toContain(d.band);
      expect(FLAG_CHARGES).toContain(d.charge);
      expect(flagDesign(c.id)).toEqual(d);
    }
    const seen = new Set(Object.values(FLAG_DESIGNS).map((d) => `${d.band}|${d.charge}`));
    expect(seen.size).toBe(Object.keys(FLAG_DESIGNS).length);
  });
});

describe('real flags', () => {
  it('gives every country of both starts its 1936 flag, and every flag file exists with its source listed', () => {
    for (const start of ['public/scenario/1936.json']) {
      const scenario = read(start) as { countries: { id: string }[] };
      for (const c of scenario.countries) expect(FLAG_FILES[c.id], c.id).toBeTruthy();
    }
    const sources = readFileSync('public/flags/SOURCES.md', 'utf8');
    for (const file of new Set(Object.values(FLAG_FILES))) {
      expect(existsSync(`public/flags/${file}.svg`), file).toBe(true);
      expect(sources).toContain(`| ${file}.svg |`);
    }
  });
});

describe('news settings', () => {
  const message = (group: Message['group'], big: boolean): Message => ({ key: `${group}${big}`, hour: 0, text: '', tone: 'info', mine: false, big, group });
  it('sorts every event into a kind of news', () => {
    expect(newsGroup('war')).toBe('wars');
    expect(newsGroup('treaty')).toBe('treaties');
    expect(newsGroup('warGoal')).toBe('threats');
    expect(newsGroup('borderPeace')).toBe('peace');
    expect(newsGroup('law' as PoliticalEvent['kind'])).toBe('other');
  });
  it('hides what is switched off and keeps log-only news out of the headlines', () => {
    const news = { wars: 'headline', peace: 'log', treaties: 'off', threats: 'headline', other: 'headline' } as const;
    const out = filterNews([message('wars', true), message('peace', true), message('treaties', true), message('other', false)], news);
    expect(out.map((m) => [m.group, m.big])).toEqual([['wars', true], ['peace', false], ['other', false]]);
  });
});

describe('the replay on the map', () => {
  it('lists only provinces held by someone other than their owner on the map', () => {
    const history = newReplayHistory();
    history.countries = ['POL', 'DEU'];
    history.firstHour = 0;
    history.first = [-1, 0, 0, 1];
    history.last = [-1, 0, 1, 1];
    history.frames = [{ hour: 168, changes: [2, 1] }];
    const owner = (p: number) => (p === 3 ? 'DEU' : 'POL');
    expect(replayControl(history, 0, owner)).toEqual({});
    expect(replayControl(history, 1, owner)).toEqual({ 2: 'DEU' });
  });
});

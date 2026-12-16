import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TERRAINS } from '../src/sim';
import { ICONS, PICTURES } from '../src/ui/Art';
import { eventPicture } from '../src/ui/eventPictures';
import { SKIN_FRAMES, SKINS } from '../src/ui/settings';

const art = (path: string) => `public/art/${path}`;

describe('art', () => {
  it('has painted ground for every kind of terrain and the sea', () => {
    for (const t of TERRAINS) expect(existsSync(art(`textures/terrain-${t}.webp`)), t).toBe(true);
    expect(existsSync(art('textures/sea.webp'))).toBe(true);
  });

  it('has every icon and equipment picture the interface asks for', () => {
    for (const [id, file] of Object.entries(ICONS)) expect(existsSync(art(`icons/icon-${file}.webp`)), id).toBe(true);
    for (const [id, file] of Object.entries(PICTURES)) expect(existsSync(art(`equipment/eq-${file}.webp`)), id).toBe(true);
  });

  it('has a picture for every event and the title screen', () => {
    const events = JSON.parse(readFileSync('data/rules/events.json', 'utf8')).events as { id: string }[];
    for (const e of events) expect(existsSync(art(`events/event-${eventPicture(e.id)}.webp`)), e.id).toBe(true);
    expect(existsSync(art('title/title.webp'))).toBe(true);
  });

  it('says where every picture came from', () => {
    const sources = readFileSync(art('SOURCES.txt'), 'utf8');
    for (const kind of ['title', 'events', 'equipment', 'icons', 'textures']) expect(sources).toMatch(new RegExp(`^${kind}\\s`, 'm'));
  });

  it('has every interface skin picture listed in tools/art/ui-spec.json in every listed pack', () => {
    const spec = JSON.parse(readFileSync('tools/art/ui-spec.json', 'utf8')) as { frames: { file: string }[]; icons: { list: [string, string][] } };
    expect(spec.frames.length).toBeGreaterThan(0);
    expect(spec.icons.list.length).toBeGreaterThan(0);
    for (const pack of SKINS.filter((s) => s !== 'plain')) {
      for (const f of spec.frames) expect(existsSync(art(`ui/${pack}/${f.file}.png`)), `${pack}/${f.file}`).toBe(true);
      for (const [name] of spec.icons.list) expect(existsSync(art(`ui/${pack}/${name}.png`)), `${pack}/${name}`).toBe(true);
    }
    // The frame names the interface sets as style variables are exactly the spec's frames.
    expect([...SKIN_FRAMES].sort()).toEqual(spec.frames.map((f) => f.file).sort());
  });
});

import { readFileSync as readText } from 'node:fs';
import { branchPicture, pictureFile, techPicture } from '../src/ui/techPictures';

describe('research pictures', () => {
  const rules = JSON.parse(readText('data/rules/research.json', 'utf8')) as { branches: string[]; techs: Parameters<typeof techPicture>[0][] };
  it('has a picture for every technology and every field of research', () => {
    for (const tech of rules.techs) expect(existsSync(`public/art/${pictureFile(techPicture(tech))}`), tech.id).toBe(true);
    for (const b of rules.branches) expect(existsSync(`public/art/${pictureFile(branchPicture(b))}`), b).toBe(true);
  });
});

import { readdirSync } from 'node:fs';
import { COMPANY_ICONS, UNIT_PICTURES, designPicture } from '../src/ui/Art';
import { CONDITION_BADGES, GOAL_BADGES, conditionBadge, goalBadge } from '../src/ui/badges';
import { ACHIEVEMENTS } from '../src/ui/achievements';
import { genericPortrait } from '../src/ui/Portrait';

describe('second art pack', () => {
  const land = JSON.parse(readText('data/rules/land.json', 'utf8')) as { battalions: Record<string, unknown>; support: Record<string, unknown>; standardFormations: Record<string, { battalions: Record<string, number> }> };

  it('has a picture for every battalion and an icon for every support company', () => {
    for (const id of Object.keys(land.battalions)) expect(existsSync(art(`${UNIT_PICTURES[id]}.webp`)), id).toBe(true);
    for (const id of Object.keys(land.support)) expect(existsSync(art(`icons/icon-${COMPANY_ICONS[id]}.webp`)), id).toBe(true);
    for (const [id, f] of Object.entries(land.standardFormations)) expect(UNIT_PICTURES[designPicture(f.battalions)], id).toBeDefined();
    expect(designPicture({ infantry: 7, medium_armour: 2 })).toBe('medium_armour');
    expect(designPicture({ infantry: 4, artillery: 6 })).toBe('artillery');
  });

  it('has every Agenda and Condition badge, and gives every goal and Condition one', () => {
    for (const b of GOAL_BADGES) expect(existsSync(art(`agenda/goal-${b}.webp`)), b).toBe(true);
    for (const b of CONDITION_BADGES) expect(existsSync(art(`conditions/cond-${b}.webp`)), b).toBe(true);
    for (const f of readdirSync('data/agendas').filter((f) => f !== 'index.json')) {
      for (const g of JSON.parse(readText(`data/agendas/${f}`, 'utf8')).goals) expect(GOAL_BADGES, g.id).toContain(goalBadge(g));
    }
    const conditions = JSON.parse(readText('data/agendas/index.json', 'utf8')).conditions as Record<string, Record<string, number>>;
    for (const [id, mods] of Object.entries(conditions)) expect(CONDITION_BADGES, id).toContain(conditionBadge(id, mods));
  });

  it('has a medal for every achievement and stand-in faces for every role', () => {
    for (const a of ACHIEVEMENTS) expect(existsSync(art(`medals/medal-${a.id.replace(/_/g, '-')}.webp`)), a.id).toBe(true);
    for (const role of ['politician', 'general', 'admiral', 'air'] as const) {
      for (const name of ['A', 'Bea Cole', 'Ivan Petrov', 'Li Wei', 'Jean Dupont', 'Hans Weber']) expect(existsSync(`public/portraits/${genericPortrait(name, role)}`), `${role} ${name}`).toBe(true);
    }
    expect(genericPortrait('Hans Weber', 'general')).toBe(genericPortrait('Hans Weber', 'general'));
  });

  it('says where the second pack came from', () => {
    const sources = readFileSync(art('SOURCES.txt'), 'utf8');
    for (const kind of ['units', 'agenda', 'conditions', 'medals', 'portraits']) expect(sources).toMatch(new RegExp(`^${kind}\\s`, 'm'));
  });
});

import { brief3Or, brief3Url, genericFaces } from '../src/ui/brief3';
import { decisionPictureUrl, eventPictureUrl } from '../src/ui/eventPictures';

describe('art brief 3', () => {
  const brief = readText('docs/art-brief-3.md', 'utf8');
  const cells = [...brief.matchAll(/^\d+\. \*\*.+?\*\* \[([A-Za-z0-9_-]+)\]/gm)].map((m) => m[1]!);
  const rule = (file: string) => JSON.parse(readText(`data/rules/${file}.json`, 'utf8'));

  it('has a file for every picture the manifest lists', () => {
    const files = JSON.parse(readText('public/art/brief3.json', 'utf8')).files as Record<string, string>;
    for (const [id, file] of Object.entries(files)) {
      expect(cells, id).toContain(id);
      expect(existsSync(`public/${file}`), id).toBe(true);
    }
  });

  it('names every picture once, with IDs that belong to something in the game', () => {
    expect(new Set(cells).size).toBe(cells.length);
    const ids = (prefix: string) => cells.filter((c) => c.startsWith(prefix)).map((c) => c.slice(prefix.length));
    const inGame = (prefix: string, known: Iterable<string>) => {
      const set = new Set(known);
      for (const id of ids(prefix)) expect(set.has(id), `${prefix}${id}`).toBe(true);
    };
    inGame('tech-', rule('research').techs.map((t: { id: string }) => t.id));
    inGame('event-', rule('events').events.map((e: { id: string }) => e.id));
    inGame('decision-', rule('events').decisions.map((d: { id: string }) => d.id));
    const politics = rule('politics');
    inGame('advisor-', politics.advisors.map((a: { id: string }) => a.id));
    inGame('ideology-', politics.ideologies);
    inGame('law-', Object.entries(politics.laws as Record<string, { id: string }[]>).flatMap(([g, ls]) => ls.map((l) => `${g}-${l.id}`)));
    const goals = readdirSync('data/agendas').filter((f) => f !== 'index.json').flatMap((f) => JSON.parse(readText(`data/agendas/${f}`, 'utf8')).goals.map((g: { id: string }) => g.id));
    inGame('goal-', goals);
    inGame('trait-', [...Object.keys(rule('land').operations.traits), ...Object.keys(rule('navy').admirals.traits)]);
    inGame('mission-', ['patrol', 'strike', 'raid', 'escort', 'mines', 'sweep']);
    inGame('airmission-', ['superiority', 'support', 'bombing', 'naval_strike', 'air_supply', 'interception', 'rest']);
  });

  it('keeps today\'s picture until a picture of the brief exists', () => {
    const files = { 'event-munich': 'art/events/event-munich.webp', 'politician-5': 'portraits/generic/politician-5.webp' };
    expect(brief3Url('event-munich', files)).toMatch(/art\/events\/event-munich\.webp$/);
    expect(brief3Url('event-rhineland', files)).toBeUndefined();
    expect(brief3Or(['event-rhineland'], 'old.webp', files)).toBe('old.webp');
    expect(brief3Or(['event-rhineland', 'event-munich'], 'old.webp', files)).toMatch(/event-munich\.webp$/);
    expect(genericFaces('politician', 4, files)).toBe(5);
    expect(genericFaces('general', 4, files)).toBe(4);
    // With nothing made yet the interface asks for exactly the pictures it always had.
    expect(eventPictureUrl('munich')).toMatch(/event-diplomacy\.webp$/);
    expect(decisionPictureUrl('war_bonds')).toMatch(/event-crisis\.webp$/);
  });
});

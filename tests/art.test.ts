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

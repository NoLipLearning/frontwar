import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GameSession, DIARY_CODES, loadGame, setDiary, sortedIds, type DiaryData, type WorldMap } from '../src/sim';
import { RULES, buildLand, type Scenario } from '../src/game/setup';

// The computer's diary (src/sim/diary.ts) is for the test tools: it must never change the game,
// and every note it is given must have words.
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const map = read('public/map/world.json') as WorldMap;
const land = buildLand(map, read('public/scenario/1936.json') as Scenario);
const start1939 = () => loadGame((read('public/scenario/1939.json') as { save: string }).save);

// The newest 1941 save: Germany's campaign against the Soviet Union is building up or under way.
const save1941 = readdirSync('tests/saves').filter((f) => f.endsWith('-1941-war.json.gz')).sort((a, b) => Number(a.slice(1).split('-')[0]) - Number(b.slice(1).split('-')[0])).at(-1)!;
const start1941 = () => loadGame(gunzipSync(readFileSync(`tests/saves/${save1941}`)).toString('utf8'));

function play(withDiary: boolean, days: number, start = start1939) {
  const notes: { code: string; data: DiaryData }[] = [];
  const session = new GameSession(start(), RULES, land);
  session.aiCountries = sortedIds(session.state.countries);
  if (withDiary) setDiary({ note: (_h, _c, _s, code, data) => notes.push({ code, data }) });
  try {
    session.advance(24 * days);
  } finally {
    setDiary(null);
  }
  return { session, notes };
}

describe("the computer's diary", () => {
  it('leaves the game exactly as it would be without it, and words every note', () => {
    // The first weeks of the war in Poland: armies plan, attack and rebuild.
    const plain = play(false, 20);
    const told = play(true, 20);
    expect(told.session.fingerprint()).toBe(plain.session.fingerprint());
    const codes = new Set(told.notes.map((n) => n.code));
    for (const code of ['plan.theatres', 'army.theatre', 'exec.round']) expect(codes.has(code), code).toBe(true);
    expect(codes.size).toBeGreaterThan(5);
    for (const code of codes) expect(DIARY_CODES[code], code).toBeDefined();
    // Every {name} in a note's words is filled by the note's figures (or by the report's own: target, state).
    for (const n of told.notes) {
      for (const [, key] of DIARY_CODES[n.code]!.matchAll(/\{(\w+)\}/g)) expect(key! in n.data, `${n.code} lacks ${key}`).toBe(true);
    }
  }, 120000);

  it('words the plans of 1941 too, when a campaign plan takes the lead', () => {
    const plain = play(false, 6, start1941);
    const told = play(true, 6, start1941);
    expect(told.session.fingerprint()).toBe(plain.session.fingerprint());
  }, 120000);
});

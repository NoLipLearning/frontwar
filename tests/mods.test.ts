import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASE_BOOKS, RULES } from '../src/game/setup';
import { applyMods, applyPatch, checkMod, type Mod } from '../src/game/mods';

const example = JSON.parse(readFileSync('mods/slow-build.json', 'utf8')) as Mod;

/** Data-only mods: checked against the game's own rule books, then laid over them. */
describe('mods', () => {
  it('passes the example mod that ships with the game', () => {
    expect(checkMod(example, BASE_BOOKS)).toEqual([]);
  });

  it('lays a mod over the rules without touching the game\'s own', () => {
    const { books, used, text } = applyMods(BASE_BOOKS, [example]);
    expect(used.map((m) => m.id)).toEqual(['slow-build']);
    const economy = books.economy as typeof RULES;
    expect(economy.buildings.workshop!.costMilli).toBe(13_500_000);
    expect(economy.buildings.workshop!.usesSlot).toBe(true);
    expect(RULES.buildings.workshop!.costMilli).toBe(9_000_000);
    expect(text['app.pause']).toBe('Pause');
  });

  it('merges objects, replaces lists and numbers, and removes with null', () => {
    expect(applyPatch({ a: { b: 1, c: 2 }, d: [1, 2], e: 3 }, { a: { b: 5 }, d: [9], e: null })).toEqual({ a: { b: 5, c: 2 }, d: [9] });
  });

  it('turns away a mod that would break the rules, and says why', () => {
    const bad = {
      id: 'Bad Mod',
      name: 'Bad',
      version: '1',
      changes: {
        economy: { maxQueueLength: 'lots', civilianNeedsMilli: 1.5, buildings: { bunker: { costMilli: 5 } } },
        weather: {},
      },
    };
    const problems = checkMod(bad, BASE_BOOKS).join('\n');
    expect(problems).toMatch(/^id:/m);
    expect(problems).toMatch(/maxQueueLength: should be a number/);
    expect(problems).toMatch(/civilianNeedsMilli: the game counts this in whole numbers/);
    expect(problems).toMatch(/bunker: a new entry needs "usesSlot"/);
    expect(problems).toMatch(/weather: no rule book/);
    expect(applyMods(BASE_BOOKS, [bad as unknown as Mod]).used).toEqual([]);
  });

  it('changes, adds and removes entries of a list by their id', () => {
    const base = [{ id: 'a', days: 10 }, { id: 'b', days: 20 }];
    expect(applyPatch(base, [{ id: 'a', days: 5 }, { id: 'c', days: 30 }, { id: 'b', remove: true }])).toEqual([{ id: 'a', days: 5 }, { id: 'c', days: 30 }]);
    const tech = (BASE_BOOKS.research as { techs: Record<string, unknown>[] }).techs[0]!;
    const quicker = { id: 'quicker', name: 'Quicker', version: '1', changes: { research: { techs: [{ id: tech.id, days: 40 }] } } };
    expect(checkMod(quicker, BASE_BOOKS)).toEqual([]);
    const half = { id: 'half', name: 'Half', version: '1', changes: { research: { techs: [{ id: 'new_thing', days: 40 }] } } };
    expect(checkMod(half, BASE_BOOKS).join()).toMatch(/new_thing\]: a new entry needs "branch"/);
  });

  it('lets a mod add a new entry shaped like its neighbours', () => {
    const mod = { id: 'bunkers', name: 'Bunkers', version: '1', changes: { economy: { buildings: { bunker: { costMilli: 500000, usesSlot: false, maxLevel: 3 } } } } };
    expect(checkMod(mod, BASE_BOOKS)).toEqual([]);
  });
});

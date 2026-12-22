import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLand, newGameState, type Scenario } from '../src/game/setup';
import { loadGame, type GameState, type WorldMap } from '../src/sim';
import { APART, COLOURS, controlKey, countryColour, holdingOf, ownersKey, patchNumbers } from '../src/ui/map/holding';
import { buildLabels } from '../src/ui/map/loadWorld';
import { nightIn } from '../src/ui/map/renderer';
import { ALL_MODES } from '../src/ui/mapModes';
import { mapNames } from '../src/ui/names';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);
const start1936 = () => newGameState(scenario);
const start1939 = loadGame((read('public/scenario/1939.json') as { save: string }).save);
const provincesOf = (country: string) => world.states.filter((s) => s.country === country).flatMap((s) => s.provinces);
const give = (state: GameState, from: string, to: string) => { for (const s of Object.values(state.states)) if (s.owner === from) s.owner = to; };
const labelled = (state: GameState) => new Set(buildLabels(world, holdingOf(state, land).owners).map((l) => l.id));
const far = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));

describe('who holds the map', () => {
  it('shows an annexed country as its new owner, on the map and in the names', () => {
    const state = start1936();
    expect(labelled(state).has('AUT')).toBe(true);
    const before = ownersKey(state);
    give(state, 'AUT', 'DEU');
    expect(ownersKey(state)).not.toBe(before);
    const { holders, owners } = holdingOf(state, land);
    for (const p of provincesOf('AUT')) expect([holders[p], owners[p]]).toEqual(['DEU', 'DEU']);
    expect(labelled(state).has('AUT')).toBe(false);
  });

  it('shows the 1939 start as it is, and countries the map file does not know', () => {
    const names = labelled(start1939), written = mapNames(start1939);
    for (const gone of ['AUT', 'ALB', 'CSK', 'ETH']) expect(names.has(gone), gone).toBe(false);
    for (const there of ['DEU', 'POL', 'XMC', 'XCC']) {
      expect(names.has(there), there).toBe(true);
      expect(written[there], there).toBeTruthy();
    }
  });

  it('keeps an occupied province apart from its owner, and changes only the key of what changed', () => {
    const state = start1936();
    const p = provincesOf('POL')[0]!;
    const owned = ownersKey(state), held = controlKey(state);
    state.control[p] = 'DEU';
    expect(ownersKey(state)).toBe(owned);
    expect(controlKey(state)).not.toBe(held);
    const { holders, owners } = holdingOf(state, land);
    expect([holders[p], owners[p]]).toEqual(['DEU', 'POL']);
  });
});

describe('the colours of the map', () => {
  it('gives land neighbours of 1936 and 1939 colours that can be told apart', () => {
    for (const [year, state] of [[1936, start1936()], [1939, start1939]] as const) {
      const { owners } = holdingOf(state, land);
      const close = new Set<string>();
      for (const p of world.provinces) for (const n of p.neighbours) {
        const a = owners[p.id]!, b = owners[n]!;
        if (a < b && far(countryColour(world, a), countryColour(world, b)) < APART) close.add(`${a}-${b}`);
      }
      expect([...close], String(year)).toEqual([]);
    }
  });

  it('tells the great powers from each other wherever they meet, and lists only real colours', () => {
    const powers = ['DEU', 'GBR', 'FRA', 'ITA', 'SUN', 'USA', 'JPN', 'CHN'];
    for (const a of powers) for (const b of powers) if (a < b) expect(far(COLOURS[a]!, COLOURS[b]!), `${a}-${b}`).toBeGreaterThanOrEqual(75);
    for (const [id, c] of Object.entries(COLOURS)) expect(c.length === 3 && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), id).toBe(true);
  });

  it('gives every rebel side a colour of its own, apart from its parent', () => {
    for (const c of world.countries) expect(far(countryColour(world, c.id), countryColour(world, `${c.id}_R`)), c.id).toBeGreaterThanOrEqual(APART);
  });

  it('never gives two touching states or provinces the same patch', () => {
    const at = new Map(world.states.map((s, i) => [s.id, i]));
    const states = world.states.map(() => new Set<number>());
    for (const p of world.provinces) for (const n of p.neighbours) states[at.get(p.state)!]!.add(at.get(world.provinces[n - 1]!.state)!);
    for (const around of [states.map((s) => [...s]), [[], ...world.provinces.map((p) => p.neighbours)]]) {
      const patch = patchNumbers(around);
      around.forEach((list, i) => { for (const n of list) if (n !== i) expect(patch[n]).not.toBe(patch[i]); });
    }
  });

  it('keeps the night look off every map mode with a legend', () => {
    expect(ALL_MODES.filter(nightIn)).toEqual(['political']);
  });
});

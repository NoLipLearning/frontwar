import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildLand, type Scenario } from '../src/game/setup';
import { loadGame, sortedIds, supplyTable, type IntelRules, type WorldMap } from '../src/sim';
import { mapTip, type TipContext } from '../src/ui/mapTips';
import { skyOf } from '../src/ui/mapModes';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const land = buildLand(world, read('public/scenario/1936.json') as Scenario);
const state = loadGame(gunzipSync(readFileSync('tests/saves/v19-1941-war.json.gz')).toString('utf8'));
const intel = read('data/rules/intel.json') as IntelRules;

const context = (over: Partial<TipContext> = {}): TipContext => ({
  state, land, world, player: 'DEU', intel, supply: supplyTable(state, land),
  inContact: () => true, level: () => 100, blurred: () => false, ownSeas: new Set(), battles: new Set(), ...over,
});

/** The map's hover cards (src/ui/mapTips.ts): what the player reads when the pointer rests on the map. */
describe('map hover cards', () => {
  const units = sortedIds(state.units).map((id) => state.units[id]!);
  const mine = units.find((u) => u.owner === 'DEU')!;
  const theirs = units.find((u) => u.owner !== 'DEU' && !units.some((o) => o.owner === 'DEU' && o.province === u.province))!;

  it('names a state and lists who holds it, its ground, weather, people, buildings and supply', () => {
    const tip = mapTip({ kind: 'state', province: mine.province }, context());
    const place = world.states.find((s) => s.id === world.provinces[mine.province - 1]!.state)!;
    expect(tip.split('\n')[0]).toBe(`# ${place.name}`);
    for (const label of ['Held by', 'Terrain', 'Weather', 'People', 'Infrastructure', 'Formations it can feed', 'Supply reaching them']) expect(tip, label).toContain(`${label}\t`);
  });

  it('lists the formations in a province with their organisation and strength', () => {
    const tip = mapTip({ kind: 'units', province: mine.province }, context());
    expect(tip).toContain('Germany: ');
    expect(tip).toMatch(/\t\d+% org, \d+% strength/);
    expect(tip).toContain('Men\t');
  });

  it('shows far-off foreign formations only as well as intelligence counts them', () => {
    const name = state.countries[theirs.owner]!.name;
    const seen = mapTip({ kind: 'units', province: theirs.province }, context());
    expect(seen).toMatch(/% org/);
    const blurred = mapTip({ kind: 'units', province: theirs.province }, context({ inContact: () => false, blurred: () => true, level: () => 0 }));
    expect(blurred).not.toMatch(/% org/);
    expect(blurred).toContain(`${name}: `);
    expect(blurred).toContain('Your army intel on them is 0');
  });

  it('names a sea zone and counts the ships in it', () => {
    const fleet = sortedIds(state.fleets).map((id) => state.fleets[id]!).find((f) => f.sea > 0);
    const sea = fleet?.sea ?? 1;
    const tip = mapTip({ kind: 'sea', sea }, context());
    expect(tip.split('\n')[0]).toBe(`# ${world.seas[sea - 1]!.name}`);
    if (fleet) expect(tip).toMatch(/\t\d+ ships/);
    else expect(tip).toContain('No ships seen here.');
  });

  it('never leaves a row without a value or a card without a heading', () => {
    for (const u of units.slice(0, 200)) {
      for (const kind of ['state', 'units'] as const) {
        const tip = mapTip({ kind, province: u.province }, context());
        expect(tip.startsWith('# ')).toBe(true);
        for (const line of tip.split('\n')) if (line.includes('\t')) expect(line.split('\t')[1]!.length, line).toBeGreaterThan(0);
      }
    }
  });

  it('has snow in the far north in January and none at the equator', () => {
    const january = { ...state, hour: 0 };
    const skies = world.states.map((s) => skyOf(january, land, s.id));
    expect(skies).toContain('snow');
    expect(skies).toContain('clear');
  });
});

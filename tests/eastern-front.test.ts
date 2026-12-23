import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answerEvent, loadGame, openWar, planOperations, runOperations, sortedIds, type ArmyState, type CampaignBook, type GameState, type LandData, type WorldMap } from '../src/sim';
import { newArmy } from '../src/sim/operations';
import { buildLand, RULES, type Scenario } from '../src/game/setup';
import { STRATEGIES } from '../src/game/strategyBook';

// The German attack on the Soviet Union in 1941: the roads and railways behind it, a Red Army caught
// unready, and how the computer's armies gather, share out the border and go on from goal to goal.
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);
const save = (read('public/scenario/1939.json') as { save: string }).save;
const event = (id: string) => land.events!.events.find((e) => e.id === id)!;

/** Germany holds western Poland, the Soviet Union the east, and nobody of Poland's is left. */
function divided(): GameState {
  const state = loadGame(save);
  for (const id in state.states) if (id.startsWith('POL-')) state.states[id]!.owner = ['POL-001', 'POL-002', 'POL-008', 'POL-010'].includes(id) ? 'SUN' : 'DEU';
  state.control = {};
  for (const id of Object.keys(state.units)) if (state.units[id]!.owner === 'POL') delete state.units[id];
  for (const id of Object.keys(state.armies)) if (!state.armies[id]!.units.every((u) => state.units[u])) delete state.armies[id];
  return state;
}

/** An army of `count` German formations standing in `at`, facing the Soviet Union. */
function army(state: GameState, id: string, at: number, count: number): ArmyState {
  const a = newArmy(id, 'DEU', Number(id.slice(1)), { name: '', skill: 1 });
  Object.assign(a, { plan: 'front', enemy: 'SUN' });
  const taken = new Set(Object.values(state.armies).flatMap((x) => x.units));
  a.units = sortedIds(state.units).filter((u) => state.units[u]!.owner === 'DEU' && !taken.has(u)).slice(0, count);
  for (const u of a.units) { Object.assign(state.units[u]!, { province: at, path: [], organisationMilli: 1000, strengthMilli: 1000 }); delete state.units[u]!.planned; }
  state.marching = state.marching.filter((u) => state.units[u]?.path.length);
  state.armies[id] = a;
  return a;
}
const first = (id: string) => land.provincesOfState[id]![0]!;

describe('the eastern railways', () => {
  it('raise infrastructure only in the named states Germany holds, and never past 5', () => {
    const state = divided();
    state.states['POL-007']!.infrastructure = 5;
    state.states['POL-009']!.owner = 'SUN';
    const before = Object.fromEntries(sortedIds(state.states).map((id) => [id, state.states[id]!.infrastructure]));
    answerEvent(state, land, event('otto_programme'), 0, RULES);
    expect(state.states['POL-005']!.infrastructure).toBe(before['POL-005']! + 1);
    expect(state.states['POL-007']!.infrastructure).toBe(5);
    expect(state.states['POL-009']!.infrastructure).toBe(before['POL-009']);
    expect(state.states['POL-001']!.infrastructure).toBe(before['POL-001']);
    answerEvent(state, land, event('otto_programme_done'), 0, RULES);
    expect(state.states['POL-005']!.infrastructure).toBe(Math.min(5, before['POL-005']! + 2));
  });
});

describe('the warnings from the border', () => {
  const unready = (state: GameState) => state.agendas.SUN?.conditions.find((c) => c.id === 'sun_caught_unready');
  it('leave the Red Army unready for a while when nothing is done', () => {
    const state = divided();
    answerEvent(state, land, event('warnings_from_the_border'), 0, RULES);
    expect(unready(state)?.modifiers).toEqual({ attackMilli: -250, defenceMilli: -300 });
    expect(unready(state)!.untilDay).toBe(Math.floor(state.hour / 24) + 190);
  });
  it('can be heeded, for a price', () => {
    const state = divided();
    const mandate = state.countries.SUN!.mandateMilli;
    answerEvent(state, land, event('warnings_from_the_border'), 1, RULES);
    expect(unready(state)).toBeUndefined();
    expect(state.countries.SUN!.mandateMilli).toBe(mandate - 50_000);
  });
});

describe('formations a front cannot feed', () => {
  const reserveWithin = (n: number | undefined): LandData => ({ ...land, rules: { ...land.rules, operations: { ...land.rules.operations!, reserveWithin: n } } });
  const leaving = (l: LandData) => {
    const state = divided();
    // The border is full of formations already; this army stands on the Rhine.
    army(state, 'A0000001', first('POL-009'), 24);
    army(state, 'A0000002', first('POL-006'), 24);
    for (const id in state.armies) if (state.armies[id]!.owner === 'DEU') state.armies[id]!.sector = [];
    const far = army(state, 'A0000003', first('DEU-001'), 24);
    far.sector = ['POL-009'];
    runOperations(state, l);
    return far.units.filter((u) => state.units[u]!.path.length > 0).length;
  };
  it('come up close behind it instead of staying where they are', () => {
    expect(leaving(reserveWithin(3))).toBe(24);
    expect(leaving(reserveWithin(undefined))).toBeLessThan(24);
  });
});

describe('an army that takes its target', () => {
  /** One German army at war on the Soviet border, a day after it took a target, at half organisation. */
  const scene = (tookHoursAgo: number | undefined) => {
    const state = divided();
    openWar(state, 'DEU', 'SUN');
    state.armies = {};
    const a = army(state, 'A0000001', first('POL-006'), 24);
    if (tookHoursAgo !== undefined) a.tookHour = state.hour - tookHoursAgo;
    for (const u of a.units) state.units[u]!.organisationMilli = 500;
    return planOperations(state, land, 'DEU', undefined, STRATEGIES.default);
  };
  const goes = (commands: ReturnType<typeof scene>) => commands.some((c) => c.type === 'army.execute' && c.army === 'A0000001' && c.on);

  it('remembers when', () => {
    const state = divided();
    openWar(state, 'DEU', 'SUN');
    const a = army(state, 'A0000001', first('POL-006'), 12);
    Object.assign(a, { target: first('POL-006'), executing: true });
    runOperations(state, land);
    expect(a.target).toBe(0);
    expect(a.executing).toBe(false);
    expect(a.tookHour).toBe(state.hour);
  });
  it('goes straight on to the next while it is in its stride', () => {
    expect(goes(scene(24))).toBe(true);
  });
  it('rests first when it took nothing lately', () => {
    expect(goes(scene(undefined))).toBe(false);
    expect(goes(scene(24 * 10))).toBe(false);
  });
});

describe('the armies of a campaign', () => {
  const book: CampaignBook = { list: [{ id: 'east', enemies: ['SUN'], axes: [['SUN-030'], ['SUN-004'], ['SUN-091']] }], buildUpMilli: 600, wholeFront: true, axisSectors: true };
  it('stand along the border in the order their objectives lie', () => {
    const state = divided();
    openWar(state, 'DEU', 'SUN');
    state.armies = {};
    // The army aimed at Kyiv happens to stand in the north, and the one aimed at Leningrad in the south.
    const kyiv = army(state, 'A0000001', first('POL-006'), 24);
    const minsk = army(state, 'A0000002', first('POL-005'), 24);
    const leningrad = army(state, 'A0000003', first('POL-009'), 24);
    kyiv.target = first('SUN-091');
    minsk.target = first('SUN-004');
    leningrad.target = first('SUN-030');
    for (const a of [kyiv, minsk, leningrad]) a.plan = 'none';
    const sectors = (b: CampaignBook) => Object.fromEntries(planOperations(state, land, 'DEU', undefined, STRATEGIES.default, undefined, b)
      .flatMap((c) => (c.type === 'army.front' ? [[c.army, c.sector]] : [])));
    const north = (ids: string[]) => Math.round(ids.reduce((n, id) => n + land.stateLat[land.stateIndex[id]!]!, 0) / ids.length);
    const got = sectors(book);
    expect(north(got.A0000003!)).toBeGreaterThan(north(got.A0000002!));
    expect(north(got.A0000002!)).toBeGreaterThan(north(got.A0000001!));
  });
});

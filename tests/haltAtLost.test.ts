import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hourlyMovement, loadGame, type GameState, type LandData, type WorldMap } from '../src/sim';
import { buildLand, type Scenario } from '../src/game/setup';

// A province falls while formations are on the way to it (`haltAtLost` in data/rules/land.json).
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);
const save = (read('public/scenario/1939.json') as { save: string }).save;

const inState = (p: number, country: string) => land.state[p]?.startsWith(`${country}-`) === true;
/** A German province between Germany and Poland, with nobody in it: Poland takes it, Germany is marching to it. */
const lost = Object.keys(land.state).map(Number).find((p) => inState(p, 'DEU') && land.neighbours[p]!.some((n) => inState(n, 'POL')) && land.neighbours[p]!.some((n) => inState(n, 'DEU')))!;
const polish = land.neighbours[lost]!.find((n) => inState(n, 'POL'))!;
const behind = land.neighbours[lost]!.find((n) => inState(n, 'DEU'))!;

/** Poland an hour from taking `lost`; a German formation marching to `goal` from the province behind it. */
function scene(goal: number, planned: boolean): { state: GameState; walker: () => GameState['units'][string] } {
  const state = loadGame(save);
  state.wars = [...new Set([...state.wars, 'DEU|POL'])].sort();
  for (const u of Object.values(state.units)) if (u.province === lost) u.province = behind;
  const of = (country: string) => Object.keys(state.units).sort().find((id) => state.units[id]!.owner === country && state.units[id]!.formation === 'infantry')!;
  const taker = state.units[of('POL')]!, walker = state.units[of('DEU')]!;
  Object.assign(taker, { province: polish, path: [lost], progressMilli: 100_000_000 });
  Object.assign(walker, { province: behind, path: [goal], progressMilli: 0 });
  if (planned) walker.planned = true;
  else delete walker.planned;
  state.marching = [taker.id, walker.id].sort();
  return { state, walker: () => state.units[walker.id]! };
}
const without = (): LandData => ({ ...land, rules: { ...land.rules, operations: { ...land.rules.operations!, haltAtLost: false } } });

describe('a province that falls while formations march to it', () => {
  it('halts those the plan sent, so the army weighs anew whether to attack', () => {
    const { state, walker } = scene(lost, true);
    hourlyMovement(state, land);
    expect(state.control[lost]).toBe('POL');
    expect(walker().path).toEqual([]);
    expect(walker().planned).toBeUndefined();
    expect(state.marching).not.toContain(walker().id);
  });

  it('lets them walk on into the enemy without the rule', () => {
    const { state, walker } = scene(lost, true);
    hourlyMovement(state, without());
    expect(state.control[lost]).toBe('POL');
    expect(walker().path).toEqual([lost]);
  });

  it('leaves a march ordered by hand alone', () => {
    const { state, walker } = scene(lost, false);
    hourlyMovement(state, land);
    expect(walker().path).toEqual([lost]);
  });

  it('leaves an attack alone on ground the enemy held already', () => {
    const { state, walker } = scene(lost, true);
    // It changes hands between two enemies of Germany's.
    state.wars = [...new Set([...state.wars, 'DEU|FRA', 'FRA|POL'])].sort();
    state.control[lost] = 'FRA';
    hourlyMovement(state, land);
    expect(state.control[lost]).toBe('POL');
    expect(walker().path).toEqual([lost]);
  });
});

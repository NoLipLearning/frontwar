import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, buildLandData, createInitialState, type EconomyRules, type LandRules, type TerrainRules, type WorldMap } from '../src/sim';
import { armyPick, fitIntoArmy, looseFormations, newArmyFrom, nextArmy, toggleGroup } from '../src/ui/selection';
import { normalise } from '../src/ui/settings';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const ops = land.rules.operations!;

describe('picking formations', () => {
  it('Shift and a click adds a stack, and takes it out again', () => {
    expect(toggleGroup(['a'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(toggleGroup(['a', 'b', 'c'], ['b', 'c'])).toEqual(['a']);
    // A stack partly picked joins in full.
    expect(toggleGroup(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(toggleGroup([], ['x'])).toEqual(['x']);
  });

  it('an army card picks its formations, the loose card the rest, and picked formations fit into an army', () => {
    const session = new GameSession(createInitialState({ seed: 3, countries: scenario.countries, states: scenario.states, units: scenario.units }), rules, land);
    const german = looseFormations(session.state, 'DEU');
    expect(german.length).toBeGreaterThan(ops.maxUnitsPerArmy);
    expect(session.issue({ type: 'army.create', country: 'DEU', units: german.slice(0, 3) }).ok).toBe(true);
    const army = Object.keys(session.state.armies).find((id) => session.state.armies[id]!.owner === 'DEU')!;
    expect(armyPick(session.state, army, 'DEU')).toEqual(german.slice(0, 3));
    expect(armyPick(session.state, army, 'POL')).toEqual([]);
    expect(looseFormations(session.state, 'DEU')).toEqual(german.slice(3));

    // Those already in the army are left out, and no more go in than it has room for.
    const fit = fitIntoArmy(session.state, land, army, german);
    expect(fit.units).toEqual(german.slice(3, ops.maxUnitsPerArmy));
    expect(fit.left).toBe(german.length - ops.maxUnitsPerArmy);
    expect(session.issue({ type: 'army.assign', country: 'DEU', army, units: fit.units }).ok).toBe(true);
    expect(fitIntoArmy(session.state, land, army, german).units).toEqual([]);
  });

  it('a second army from the same stack takes the rest and leaves the first army whole', () => {
    const session = new GameSession(createInitialState({ seed: 3, countries: scenario.countries, states: scenario.states, units: scenario.units }), rules, land);
    const stack = looseFormations(session.state, 'DEU');
    const max = ops.maxUnitsPerArmy;
    const first = newArmyFrom(session.state, stack, max);
    expect(first.units).toEqual(stack.slice(0, max));
    expect(first.left).toEqual(stack.slice(max));
    const one = nextArmy(session.state);
    expect(session.issue({ type: 'army.create', country: 'DEU', units: first.units }).ok).toBe(true);
    expect(session.state.armies[one]!.units).toEqual(first.units);
    // The whole stack is still picked: only those in no army join the second one.
    const second = newArmyFrom(session.state, stack, max);
    expect(second.units).toEqual(stack.slice(max, 2 * max));
    const two = nextArmy(session.state);
    expect(session.issue({ type: 'army.create', country: 'DEU', units: second.units }).ok).toBe(true);
    expect(session.state.armies[one]!.units).toHaveLength(max);
    expect(session.state.armies[two]!.units).toEqual(second.units);
    // Picked on purpose, all from one army: they move.
    expect(newArmyFrom(session.state, first.units.slice(0, 2), max)).toEqual({ units: first.units.slice(0, 2), left: [] });
  });
});

describe('the drag-to-box setting', () => {
  it('old settings take the new default once, then keep the player\'s choice', () => {
    expect(normalise({ dragSelects: false }).dragSelects).toBe(true);
    expect(normalise({ dragSelects: false, selectVersion: 1 }).dragSelects).toBe(false);
    expect(normalise({}).dragSelects).toBe(true);
  });
});

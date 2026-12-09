import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, buildLandData, createInitialState, planArmyOrders, type EconomyRules, type LandRules, type TerrainRules, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const start = () => createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units });

describe('the army AI', () => {
  it('gives no orders in peacetime', () => {
    expect(planArmyOrders(start(), land, 'DEU')).toEqual([]);
  });

  it('fights a war on its own: ground changes hands and formations are lost or worn down', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = ['DEU', 'POL'];
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    session.advance(24 * 120);
    const state = session.state;
    const polishStates = scenario.states.filter((s: { owner: string }) => s.owner === 'POL').map((s: { id: string }) => s.id);
    const lost = polishStates.filter((id: string) => state.states[id]!.owner === 'DEU').length + Object.values(state.control).filter((c) => c === 'DEU').length;
    expect(lost).toBeGreaterThan(0);
    const worn = Object.values(state.units).filter((u) => (u.owner === 'DEU' || u.owner === 'POL') && u.strengthMilli < 1000).length;
    expect(worn).toBeGreaterThan(0);
    // Only legal orders were given: every command in the record was accepted when issued.
    expect(session.commandHistory().length).toBeGreaterThan(10);
    // Four months of war for two armies: about 3 seconds locally, twice that on the shared build machines.
  }, 30000);

  it('leaves a record that replays to the same game without the AI running', () => {
    const first = new GameSession(start(), rules, land);
    first.aiCountries = ['POL', 'DEU'];
    first.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    first.advance(24 * 40);
    const replay = new GameSession(start(), rules, land);
    for (const command of first.commandHistory()) replay.schedule(command);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  }, 30000);
});

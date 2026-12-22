import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, controllerOf, type WorldMap } from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { facingAtWar, frontChoices, operationRoute, theatreOf } from '../src/ui/operationRoute';
import { looseFormations } from '../src/ui/selection';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);

/** Italy on 1 January 1936, already at war with Ethiopia, with one army of twelve formations from home. */
const italy = () => {
  const state = newGameState(scenario, 3);
  const session = new GameSession(state, RULES, land);
  expect(session.issue({ type: 'army.create', country: 'ITA', units: looseFormations(state, 'ITA').slice(0, 12) })).toEqual({ ok: true });
  const army = Object.values(state.armies).find((a) => a.owner === 'ITA')!;
  return { state, session, army };
};
const face = (session: GameSession, army: string, enemy: string) => expect(session.issue({ type: 'army.front', country: 'ITA', army, enemy, sector: [] })).toEqual({ ok: true });

describe('getting an army to its front', () => {
  it('Eritrea and Somaliland have a port each in 1936', () => {
    const owners = scenario.ports!.map((p) => scenario.states!.find((s) => s.id === land.state[p.province])!.owner);
    expect(owners).toContain('ERI');
    expect(owners).toContain('SOM');
  });

  it('offers Ethiopia to an Italian army from the first hour, ahead of the neighbours at peace', () => {
    const { state } = italy();
    const { enemies, neighbours } = frontChoices(state, theatreOf(state, land, 'ITA').contacts, 'ITA');
    expect(enemies).toEqual(['ETH']);
    expect(neighbours).toContain('FRA');
    expect(neighbours).not.toContain('ETH');
  });

  it('says the way to Ethiopia is by sea, and why there is none without a port or convoys', () => {
    const { state, session, army } = italy();
    face(session, army.id, 'ETH');
    expect(facingAtWar(state, army)).toBe(true);
    const route = operationRoute(state, land, army);
    expect(route.kind).toBe('sea');
    if (route.kind === 'sea') expect(['ERI', 'SOM']).toContain(controllerOf(state, land, route.to)!);
    const convoys = state.countries.ITA!.convoys;
    state.countries.ITA!.convoys = 0;
    expect(operationRoute(state, land, army).kind).toBe('noConvoys');
    state.countries.ITA!.convoys = convoys;
    // As the game was before Massawa and Mogadishu were ports: a border, but no way to it.
    state.ports = state.ports.filter((p) => !['ERI', 'SOM'].includes(controllerOf(state, land, p)!));
    expect(operationRoute(state, land, army).kind).toBe('noWay');
  });

  it('knows a neighbour at peace is reached on foot and not attacked, and a far country has no border', () => {
    const { state, session, army } = italy();
    face(session, army.id, 'FRA');
    expect(operationRoute(state, land, army).kind).toBe('land');
    expect(facingAtWar(state, army)).toBe(false);
    expect(operationRoute(state, land, { ...army, enemy: 'BRA' }).kind).toBe('noBorder');
    expect(operationRoute(state, land, { ...army, units: [] }).kind).toBe('empty');
  });

  it('an Italian offensive reaches Ethiopia by ship and takes ground there', () => {
    const { state, session, army } = italy();
    const ethiopian = land.state.map((_, p) => p).filter((p) => p > 0 && state.states[land.state[p]!]?.owner === 'ETH');
    const held = () => ethiopian.filter((p) => controllerOf(state, land, p) === 'ITA').length;
    face(session, army.id, 'ETH');
    // Province 1173 is Addis Ababa.
    expect(session.issue({ type: 'army.arrow', country: 'ITA', army: army.id, target: 1173, style: 'broad' })).toEqual({ ok: true });
    expect(session.issue({ type: 'army.execute', country: 'ITA', army: army.id, on: true })).toEqual({ ok: true });
    for (let day = 0; day < 60 && held() === 0; day++) session.advance(24);
    expect(held()).toBeGreaterThan(0);
  }, 60_000);
});

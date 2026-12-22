import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { GameSession, armyOfUnits, checkInvariants, loadGame, productionLedger, startingOrders, type WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
const fresh = () => new GameSession(newGameState(scenario), RULES, land);
const start = (country: string) => {
  const session = fresh();
  const orders = startingOrders(session.state, RULES, land, country);
  for (const order of orders) expect(session.issue(order), JSON.stringify(order).slice(0, 120)).toEqual({ ok: true });
  return { session, orders };
};

describe('a country a person takes over', () => {
  it('starts with every Arsenal at work, ships on the slips and its formations in a few armies', () => {
    for (const id of ['DEU', 'FRA', 'GBR', 'SUN', 'USA', 'ITA', 'JPN']) {
      const { session } = start(id);
      const { state } = session;
      const production = productionLedger(state, RULES, id);
      expect(production.idle, id).toBe(0);
      expect(production.lines.length, id).toBeGreaterThan(2);
      expect(production.lines.every((l) => l.arsenals > 0), id).toBe(true);
      expect(state.countries[id]!.shipQueue?.length ?? 0, id).toBeGreaterThan(0);
      const armies = Object.values(state.armies).filter((a) => a.owner === id);
      expect(armies.length, id).toBeGreaterThan(0);
      expect(armies.length, id).toBeLessThan(9);
      const inArmy = armyOfUnits(state);
      const units = Object.values(state.units).filter((u) => u.owner === id);
      expect(units.filter((u) => inArmy.has(u.id)).length * 2, id).toBeGreaterThan(units.length);
      expect(checkInvariants(state, RULES, land), id).toEqual([]);
    }
  });

  it('gets nothing it has no use for, nothing twice, and nothing once the game is running', () => {
    expect(startingOrders(fresh().state, RULES, land, 'ROU').some((o) => o.type === 'production.addLine' || o.type === 'shipyard.queue')).toBe(false);
    const { session } = start('DEU');
    expect(startingOrders(session.state, RULES, land, 'DEU')).toEqual([]);
    const later = fresh();
    later.advance(1);
    expect(startingOrders(later.state, RULES, land, 'DEU')).toEqual([]);
  });

  it('leaves every other country as it was, and replays to the same game', () => {
    const before = fresh().state;
    const { session } = start('FRA');
    for (const id in before.countries) if (id !== 'FRA') expect(session.state.countries[id], id).toEqual(before.countries[id]);
    session.advance(48);
    const again = new GameSession(loadGame(session.checkpoint.save), RULES, land);
    for (const c of session.commandHistory()) again.schedule(c);
    again.advance(48);
    expect(again.fingerprint()).toBe(session.fingerprint());
  });

  it('puts idle Arsenals on a new line, never more than there are', () => {
    const session = fresh();
    expect(session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'infantry_kit', arsenals: 5 }).ok).toBe(true);
    expect(session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'artillery', arsenals: 999 }).ok).toBe(true);
    const ledger = productionLedger(session.state, RULES, 'DEU');
    expect(ledger.lines[0]!.arsenals).toBe(5);
    expect(ledger.idle).toBe(0);
    expect(session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'artillery', arsenals: -1 }).ok).toBe(false);
  });
});

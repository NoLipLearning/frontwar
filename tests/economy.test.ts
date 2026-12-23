import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildBlock,
  createInitialState,
  economyLedger,
  freeSlots,
  loadGame,
  saveGame,
  STATE_VERSION,
  totalWorkshops,
  type EconomyRules,
  type GameState,
} from '../src/sim';

// The base arithmetic, without a country's peacetime slowdown (Germany has one from 1936).
const rules = { ...(JSON.parse(readFileSync('data/rules/economy.json', 'utf8')) as EconomyRules), peaceSlowdown: {} };

const newState = (): GameState =>
  createInitialState({
    seed: 7,
    countries: [
      { id: 'DEU', name: 'Germany' },
      { id: 'POL', name: 'Poland' },
    ],
    states: [
      { id: 'DEU-001', owner: 'DEU', workshops: 20, infrastructure: 4, slots: 22 },
      { id: 'DEU-002', owner: 'DEU', workshops: 10, infrastructure: 0, slots: 12 },
      { id: 'POL-001', owner: 'POL', workshops: 1, infrastructure: 2, slots: 4 },
    ],
  });

const days = (session: GameSession, n: number) => session.advance(n * 24);

describe('economy ledger', () => {
  it('splits Workshops into civilian needs and construction', () => {
    const ledger = economyLedger(newState(), rules, 'DEU');
    expect(ledger.workshops).toBe(30);
    expect(ledger.civilianNeeds).toBe(9);
    expect(ledger.available).toBe(21);
    expect(ledger.idle).toBe(21);
  });

  it('leaves a one-Workshop country nothing to build with', () => {
    expect(economyLedger(newState(), rules, 'POL').available).toBe(0);
  });

  it('gives the first project up to the limit and the rest to the next', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'workshop' });
    session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-002', building: 'infrastructure' });
    session.advance(1);
    const ledger = economyLedger(session.state, rules, 'DEU');
    expect(ledger.projects.map((p) => p.workshops)).toEqual([12, 9]);
    expect(ledger.idle).toBe(0);
    // 12 Workshops x 4 a day x (1 + 4 levels x 8%) = 63.36 a day.
    expect(ledger.projects[0]!.dailyMilli).toBe(63360);
    expect(ledger.projects[1]!.dailyMilli).toBe(36000);
  });
});

describe('construction', () => {
  it('finishes a Workshop after the expected number of days', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'workshop' });
    session.advance(1);
    const daysNeeded = economyLedger(session.state, rules, 'DEU').projects[0]!.daysLeft;
    expect(daysNeeded).toBe(Math.ceil(9000000 / 63360));
    days(session, daysNeeded - 1);
    expect(totalWorkshops(session.state, 'DEU')).toBe(30);
    days(session, 1);
    expect(totalWorkshops(session.state, 'DEU')).toBe(31);
    expect(session.state.countries.DEU!.construction).toEqual([]);
  });

  it('raises infrastructure and stops at the highest level', () => {
    const session = new GameSession(newState(), rules);
    const add = () => session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'infrastructure' });
    expect(add().ok).toBe(true);
    session.advance(1);
    expect(add().ok).toBe(false);
    days(session, 60);
    expect(session.state.states['DEU-001']!.infrastructure).toBe(5);
  });

  it('respects building slots, counting what is queued', () => {
    const session = new GameSession(newState(), rules);
    const add = () => session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'workshop' });
    expect(freeSlots(session.state, 'DEU-001')).toBe(2);
    expect(add().ok).toBe(true);
    session.advance(1);
    expect(add().ok).toBe(true);
    session.advance(1);
    expect(add()).toEqual({ ok: false, reason: 'No free building slots in that state' });
  });

  it('counts Shipyards in building slots', () => {
    const state = newState();
    state.states['DEU-001']!.shipyards = 2;
    expect(freeSlots(state, 'DEU-001')).toBe(0);
  });

  it('industry research adds building slots, at most as many again', () => {
    const state = newState();
    expect(freeSlots(state, 'DEU-001')).toBe(2);
    state.countries.DEU!.research = { ...(state.countries.DEU!.research ?? { active: [], done: [], bonus: {} }), bonus: { 'industry.slots': 400 } } as never;
    expect(freeSlots(state, 'DEU-001')).toBe(2 + Math.floor((22 * 400) / 1000));
    state.countries.DEU!.research!.bonus['industry.slots'] = 5000;
    expect(freeSlots(state, 'DEU-001')).toBe(22 * 2 - 20);
  });

  it('refuses to build in another country', () => {
    const session = new GameSession(newState(), rules);
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: 'POL-001', building: 'workshop' }).ok).toBe(false);
  });

  it('cancels and reorders building sites', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'workshop' });
    session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-002', building: 'workshop' });
    session.advance(1);
    session.issue({ type: 'construction.move', country: 'DEU', from: 1, to: 0 });
    session.advance(1);
    expect(session.state.countries.DEU!.construction.map((p) => p.state)).toEqual(['DEU-002', 'DEU-001']);
    session.issue({ type: 'construction.cancel', country: 'DEU', index: 0 });
    session.advance(1);
    expect(session.state.countries.DEU!.construction.map((p) => p.state)).toEqual(['DEU-001']);
  });

  it('moves production lines up and down the list', () => {
    const state = newState();
    const session = new GameSession(state, rules);
    session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'infantry_kit' });
    session.issue({ type: 'production.addLine', country: 'DEU', equipment: 'artillery' });
    session.advance(1);
    const before = session.state.countries.DEU!.production.map((l) => l.equipment);
    expect(before.length).toBeGreaterThanOrEqual(2);
    const last = before.length - 1;
    expect(session.issue({ type: 'production.move', country: 'DEU', from: last, to: 0 }).ok).toBe(true);
    session.advance(1);
    expect(session.state.countries.DEU!.production.map((l) => l.equipment)).toEqual([before[last], ...before.slice(0, last)]);
    expect(session.issue({ type: 'production.move', country: 'DEU', from: 0, to: 99 }).ok).toBe(false);
  });

  it('caps the queue so it cannot grow without bound', () => {
    const state = newState();
    state.states['DEU-001']!.slots = 1000;
    const session = new GameSession(state, rules);
    for (let i = 0; i < rules.maxQueueLength + 5; i++) {
      session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'workshop' });
      session.advance(1);
    }
    expect(session.state.countries.DEU!.construction.length).toBe(rules.maxQueueLength);
  });

  it('drops building sites in a state that changed hands', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-002', building: 'workshop' });
    session.advance(1);
    session.state.states['DEU-002']!.owner = 'POL';
    days(session, 1);
    expect(session.state.countries.DEU!.construction).toEqual([]);
  });

  it('survives saving and loading mid-build', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-001', building: 'workshop' });
    days(session, 10);
    const copy = new GameSession(loadGame(saveGame(session.state)), rules);
    days(session, 200);
    days(copy, 200);
    expect(copy.fingerprint()).toBe(session.fingerprint());
  });

  it('upgrades a save from before the economy existed', () => {
    const old = JSON.stringify({
      format: 'frontwar-save',
      version: 1,
      state: { version: 1, hour: 48, rngState: 5, countries: { DEU: { id: 'DEU', name: 'Germany', mandateMilli: 4000 } } },
    });
    const state = loadGame(old);
    expect(state.version).toBe(STATE_VERSION);
    expect(state.states).toEqual({});
    expect(state.countries.DEU!.construction).toEqual([]);
    expect(state.countries.DEU!.stockpile).toEqual({});
  });
});

describe('the real 1936 scenario', () => {
  const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8'));
  const start = () => createInitialState({ seed: 1936, countries: scenario.countries, states: scenario.states });

  it('gives the great powers industry in line with their 1936 economies', () => {
    const state = start();
    const w = (id: string) => totalWorkshops(state, id);
    expect(w('USA')).toBeGreaterThan(w('DEU') * 2);
    expect(w('DEU')).toBeGreaterThan(w('FRA'));
    expect(w('FRA')).toBeGreaterThan(w('ITA'));
    expect(w('ITA')).toBeGreaterThan(w('POL'));
    expect(Object.keys(state.states).length).toBeGreaterThan(600);
  });

  it('runs the whole world from 1936 to 2100 quickly, with every country building', () => {
    const session = new GameSession(start(), rules);
    for (const s of scenario.states) session.issue({ type: 'construction.add', country: s.owner, state: s.id, building: 'infrastructure' });
    const began = performance.now();
    session.advance(59901 * 24);
    // About 20 seconds on a laptop since trade, research and politics joined the daily rules. The limit
    // is loose because the shared build machines are slower and uneven (26 to 49 seconds for the same code).
    // The real speed budget is `npm run speed`; this only catches a runaway.
    expect(performance.now() - began).toBeLessThan(90000);
    expect(session.state.countries.DEU!.construction).toEqual([]);
  }, 120000);
});

describe('building only on land that is fully your own', () => {
  it('refuses another country\'s state, enemy-held land and unsettled land taken at a peace', () => {
    const state = newState();
    expect(buildBlock(state, undefined, 'DEU', 'DEU-001')).toBe('');
    expect(buildBlock(state, undefined, 'DEU', 'POL-001')).toMatch(/another country/);
    state.occupation['DEU-002'] = { occupier: 'POL', complianceMilli: 0, resistanceMilli: 0, yieldMilli: 500 };
    expect(buildBlock(state, undefined, 'DEU', 'DEU-002')).toMatch(/held by an enemy/);
    state.occupation['DEU-002'] = { occupier: 'DEU', complianceMilli: 300, resistanceMilli: 0, yieldMilli: 500, annexed: true };
    expect(buildBlock(state, undefined, 'DEU', 'DEU-002')).toMatch(/not settled/);
    const session = new GameSession(state, rules);
    expect(session.issue({ type: 'construction.add', country: 'DEU', state: 'DEU-002', building: 'workshop' }).ok).toBe(false);
  });
});

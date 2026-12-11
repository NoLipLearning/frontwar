import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  STATE_VERSION,
  availableTechs,
  createInitialState,
  economyLedger,
  equipmentCostMilli,
  fleetAttack,
  grantStartingResearch,
  hourOfYearStart,
  loadGame,
  planResearchOrders,
  researchPace,
  researchSlots,
  saveGame,
  techIndex,
  techStatus,
  type EconomyRules,
  type GameState,
  type NavyRules,
  type ResearchRules,
} from '../src/sim';

const research = JSON.parse(readFileSync('data/rules/research.json', 'utf8')) as ResearchRules;
const economy = JSON.parse(readFileSync('data/rules/economy.json', 'utf8')) as EconomyRules;
const navy = JSON.parse(readFileSync('data/rules/navy.json', 'utf8')) as NavyRules;
// Without peacetime slowdowns, so the arithmetic below is the plain one.
const rules: EconomyRules = { ...economy, research, peaceSlowdown: {} };

/** Germany with 40 factories (4 slots) and Luxembourg with 1 (2 slots). */
const newState = (): GameState => {
  const state = createInitialState({
    seed: 7,
    countries: [{ id: 'DEU', name: 'Germany' }, { id: 'LUX', name: 'Luxembourg' }],
    states: [
      { id: 'DEU-001', owner: 'DEU', workshops: 25, arsenals: 15, infrastructure: 3, slots: 50 },
      { id: 'LUX-001', owner: 'LUX', workshops: 1, infrastructure: 3, slots: 4 },
    ],
  });
  grantStartingResearch(state, research);
  return state;
};

const days = (session: GameSession, n: number) => session.advance(n * 24);
/** A session moved on to 1 January of a year. */
const at = (year: number) => {
  const session = new GameSession(newState(), rules);
  session.advance(hourOfYearStart(year));
  return session;
};

describe('the research rules', () => {
  it('are a sound tree: known IDs, prerequisites that exist and come no later, one path per group', () => {
    const index = techIndex(research);
    expect(index.size).toBe(research.techs.length);
    for (const tech of research.techs) {
      expect(research.branches).toContain(tech.branch);
      expect(tech.days).toBeGreaterThan(0);
      for (const r of tech.requires) {
        expect(index.has(r), `${tech.id} needs ${r}`).toBe(true);
        expect(index.get(r)!.year, `${tech.id} needs the later ${r}`).toBeLessThanOrEqual(tech.year);
      }
      if (tech.path) for (const r of tech.requires) {
        const p = index.get(r)!.path;
        if (p && p.group === tech.path.group) expect(p.name).toBe(tech.path.name);
      }
    }
    for (const id of [...research.start.all, ...Object.values(research.start.countries).flat()]) expect(index.has(id), id).toBe(true);
  });
});

describe('research', () => {
  it('starts every country with the 1936 basics and the great powers with more', () => {
    const state = newState();
    expect(state.countries.LUX!.research.done).toEqual([...research.start.all].sort());
    expect(state.countries.DEU!.research.done).toContain('fighter_2');
    // Germany's monoplane fighter already counts: +20% air attack for fighters.
    expect(state.countries.DEU!.research.bonus['air.fighter.airAttack']).toBe(200);
    expect(state.countries.LUX!.research.bonus['air.fighter.airAttack']).toBeUndefined();
  });

  it('gives slots by the size of industry', () => {
    const state = newState();
    expect(researchSlots(state, research, 'DEU')).toMatchObject({ factories: 40, total: 4, nextAt: 100 });
    expect(researchSlots(state, research, 'LUX')).toMatchObject({ factories: 1, total: 2, nextAt: 8 });
    const session = new GameSession(state, rules);
    expect(session.issue({ type: 'research.start', country: 'LUX', tech: 'construction_1' }).ok).toBe(true);
    expect(session.issue({ type: 'research.start', country: 'LUX', tech: 'assembly_lines_1' }).ok).toBe(true);
    expect(session.issue({ type: 'research.start', country: 'LUX', tech: 'mining_1' })).toEqual({ ok: false, reason: 'Every research slot is busy' });
  });

  it('refuses what is done, locked or unknown', () => {
    const session = new GameSession(newState(), rules);
    const start = (tech: string) => session.issue({ type: 'research.start', country: 'LUX', tech });
    expect(start('fighter_1')).toEqual({ ok: false, reason: 'Already researched' });
    expect(start('fighter_3')).toEqual({ ok: false, reason: 'Research what it builds on first' });
    expect(start('death_ray')).toEqual({ ok: false, reason: 'No such technology' });
    expect(start('fighter_2').ok).toBe(true);
    expect(start('fighter_2')).toEqual({ ok: false, reason: 'Already being researched' });
  });

  it('takes the listed days in its own year, and works out the finished bonus', () => {
    const session = at(1937);
    session.issue({ type: 'research.start', country: 'LUX', tech: 'mining_1' });
    // 110 days, a little less for the catch-up bonus that grows once the year has come.
    days(session, 100);
    expect(session.state.countries.LUX!.research.done).not.toContain('mining_1');
    days(session, 10);
    expect(session.state.countries.LUX!.research.done).toContain('mining_1');
    expect(session.state.countries.LUX!.research.active).toEqual([]);
    expect(session.state.countries.LUX!.research.bonus['industry.resource.coal']).toBe(100);
  });

  it('costs extra time ahead of the year and less behind it', () => {
    const tech = techIndex(research).get('mining_1')!;
    const state = newState();
    // A year early: twice the time.
    expect(researchPace(state, research, 'LUX', tech, hourOfYearStart(1937) - 365 * 24)).toMatchObject({ aheadMilli: 1000, dailyMilli: 500 });
    // Three years late: the catch-up bonus is capped at 40%.
    expect(researchPace(state, research, 'LUX', tech, hourOfYearStart(1940))).toMatchObject({ behindMilli: 400, dailyMilli: 1666 });
    // Far ahead the penalty stops at its cap.
    expect(researchPace(state, research, 'LUX', techIndex(research).get('jet_fighter')!, 0).aheadMilli).toBe(research.aheadMaxMilli);
  });

  it('keeps the work done when a project is swapped out, and picks it up again', () => {
    const session = at(1937);
    session.issue({ type: 'research.start', country: 'LUX', tech: 'mining_1' });
    days(session, 50);
    expect(session.issue({ type: 'research.start', country: 'LUX', tech: 'construction_1', slot: 0 }).ok).toBe(true);
    // 50 days, a little more for being past the year.
    const kept = session.state.countries.LUX!.research.partial.mining_1!;
    expect(kept).toBeGreaterThan(50000);
    expect(kept).toBeLessThan(52000);
    days(session, 1);
    expect(session.issue({ type: 'research.stop', country: 'LUX', tech: 'construction_1' }).ok).toBe(true);
    session.issue({ type: 'research.start', country: 'LUX', tech: 'mining_1' });
    expect(session.state.countries.LUX!.research.active).toEqual([{ tech: 'mining_1', progressMilli: kept }]);
    expect(session.state.countries.LUX!.research.partial).toEqual({ construction_1: expect.any(Number) });
  });

  it('closes the other doctrine paths once one is taken', () => {
    const session = new GameSession(newState(), rules);
    expect(session.issue({ type: 'research.start', country: 'DEU', tech: 'manoeuvre_1' }).ok).toBe(true);
    expect(techStatus(session.state, research, 'DEU', 'firepower_1')).toBe('closed');
    expect(session.issue({ type: 'research.start', country: 'DEU', tech: 'firepower_1' })).toEqual({ ok: false, reason: 'Your country has taken another path in this group' });
    // Other groups stay open.
    expect(techStatus(session.state, research, 'DEU', 'air_superiority_1')).toBe('available');
    // Stopping before any of it is finished opens the choice again.
    session.issue({ type: 'research.stop', country: 'DEU', tech: 'manoeuvre_1' });
    expect(techStatus(session.state, research, 'DEU', 'firepower_1')).toBe('available');
  });

  it('puts the last projects on hold when industry is lost', () => {
    const session = new GameSession(newState(), rules);
    for (const tech of ['construction_1', 'assembly_lines_1', 'mining_1', 'field_radio']) {
      expect(session.issue({ type: 'research.start', country: 'DEU', tech }).ok, tech).toBe(true);
    }
    days(session, 1);
    session.state.states['DEU-001']!.workshops = 5;
    session.state.states['DEU-001']!.arsenals = 0;
    days(session, 1);
    expect(session.state.countries.DEU!.research.active.map((p) => p.tech)).toEqual(['construction_1', 'assembly_lines_1']);
    expect(Object.keys(session.state.countries.DEU!.research.partial).sort()).toEqual(['field_radio', 'mining_1']);
  });
});

describe('research bonuses', () => {
  it('speeds up construction', () => {
    const state = newState();
    state.countries.DEU!.construction.push({ state: 'DEU-001', building: 'arsenal', progressMilli: 0 });
    const before = economyLedger(state, rules, 'DEU').projects[0]!.dailyMilli;
    state.countries.DEU!.research.bonus['industry.construction'] = 100;
    const after = economyLedger(state, rules, 'DEU').projects[0]!.dailyMilli;
    // Infrastructure 3 gives +24%; research adds 10 more points.
    expect(after * 1240).toBe(before * 1340);
  });

  it('makes newer equipment cost more to build', () => {
    const state = newState();
    expect(equipmentCostMilli(state, rules, 'DEU', 'fighter')).toBe(Math.floor(20000 * 1.15));
    expect(equipmentCostMilli(state, rules, 'LUX', 'fighter')).toBe(20000);
  });

  it('raises a fleet\'s attack', () => {
    const state = newState();
    const fleet = { id: 'F1', owner: 'DEU', base: 1, ships: { destroyer: 10 }, sea: 0, path: [], progressMilli: 0, dockAt: 0, damage: 0 } as never;
    expect(fleetAttack(navy, fleet, state)).toBe(40);
    state.countries.DEU!.research.bonus['navy.destroyer.attack'] = 150;
    state.countries.DEU!.research.bonus['navy.all.attack'] = 50;
    expect(fleetAttack(navy, fleet, state)).toBe(48);
  });
});

describe('research by the computer', () => {
  it('fills every free slot, keeping to the country\'s doctrine', () => {
    const session = new GameSession(newState(), rules);
    session.aiCountries = ['DEU', 'LUX'];
    days(session, 1);
    expect(session.state.countries.DEU!.research.active.length).toBe(4);
    expect(session.state.countries.LUX!.research.active.length).toBe(2);
    days(session, 3 * 365);
    for (const group of ['land_doctrine', 'naval_doctrine', 'air_doctrine']) {
      const taken = session.state.countries.DEU!.research.done.map((id) => techIndex(research).get(id)!.path).filter((p) => p?.group === group);
      for (const p of taken) expect(p!.name).toBe(research.ai.paths.DEU![group]);
    }
    expect(planResearchOrders(session.state, research, 'DEU')).toEqual([]);
  });

  const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8'));
  const world = () => {
    const state = createInitialState({ seed: 1936, countries: scenario.countries, states: scenario.states });
    grantStartingResearch(state, research);
    const session = new GameSession(state, rules);
    session.aiCountries = Object.keys(state.countries);
    return session;
  };

  it('works through the whole tree for every country from 1936 to 1966 quickly', () => {
    const session = world();
    const began = performance.now();
    session.advance(10958 * 24);
    // Thirty years: about 7 seconds on a laptop, most of it the economy; the shared build machines
    // are slower: they took 30.0 to 31.3 seconds on main in December 2026, so the limit here only
    // catches a run that has become several times slower. The speed budget itself is `npm run speed`;
    // the run to 2100 with every system on is the stress tool's job (npm run stress).
    expect(performance.now() - began).toBeLessThan(60000);
    expect(availableTechs(session.state, research, 'DEU')).toEqual([]);
    expect(session.state.countries.DEU!.research.active).toEqual([]);
  }, 120000);

  it('leaves a record that replays to the same game', () => {
    const a = world();
    a.checkpointEveryDays = 0; // keep the whole record, so the replay can start from 1936
    a.advance(4 * 365 * 24);
    const b = new GameSession(world().state, rules);
    for (const c of a.commandHistory()) b.schedule(c);
    b.advance(a.state.hour);
    expect(b.fingerprint()).toBe(a.fingerprint());
  }, 60000);
});

describe('research saves', () => {
  it('survives a save and load', () => {
    const session = new GameSession(newState(), rules);
    session.issue({ type: 'research.start', country: 'DEU', tech: 'radar_1' });
    days(session, 10);
    expect(loadGame(saveGame(session.state))).toEqual(session.state);
  });

  it('upgrades a save from before research', () => {
    const state = newState() as any;
    for (const id of Object.keys(state.countries)) delete state.countries[id].research;
    const old = JSON.stringify({ format: 'frontwar-save', version: 10, state: { ...state, version: 10 } });
    const loaded = loadGame(old);
    expect(loaded.version).toBe(STATE_VERSION);
    expect(loaded.countries.DEU!.research).toEqual({ active: [], done: [], partial: {}, bonus: {} });
  });
});

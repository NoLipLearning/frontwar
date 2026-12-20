import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  underTreaty,
  agendaOf,
  assembleAgendaBook,
  validatePick,
  buildLandData,
  checkAgendaBook,
  createInitialState,
  economyLedger,
  loadGame,
  modifierOf,
  MODIFIER_CAP_MILLI,
  planAgendaPick,
  saveGame,
  STATE_VERSION,
  type AgendaBook,
  type AgendaTree,
  type EconomyRules,
  type LandRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';
import { agendaEn } from '../src/ui/lang/agendas.en';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const book: AgendaBook = assembleAgendaBook(
  read('data/agendas/index.json'),
  ['DEU', 'FRA', 'POL', 'SUN', 'GBR', 'USA', 'JPN', 'CHN', 'ITA', 'ESP', 'TUR', 'YUG', 'ROU', 'BGR', 'GRC', 'HUN', 'dominion', 'generic'].map((id) => read(`data/agendas/${id}.json`) as AgendaTree),
  { fort: 5, coastalFort: 5, antiAir: 5, radar: 5, refinery: 3 },
);
const rules: EconomyRules = { ...(read('data/rules/economy.json') as EconomyRules), agendas: book };
const scenario = read('public/scenario/1936.json');
const world = read('public/map/world.json') as WorldMap;
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
const start = () =>
  createInitialState({ seed: 11, countries: scenario.countries, states: scenario.states, units: scenario.units });
const DAY = 24;

const days = (goal: string) => {
  for (const tree of Object.values(book.trees)) for (const g of tree.goals) if (g.id === goal) return g.days;
  throw new Error(goal);
};

describe('the Agenda data', () => {
  it('has no mistakes: every goal, Condition and state it names exists', () => {
    expect(checkAgendaBook(book, new Set(world.states.map((s) => s.id)))).toEqual([]);
  });

  it('gives the great powers, Spain, Turkey, the Balkans and the dominions their own trees, and everyone else the generic one', () => {
    expect(book.countries).toEqual({
      DEU: 'DEU', FRA: 'FRA', POL: 'POL', SUN: 'SUN', GBR: 'GBR', USA: 'USA', JPN: 'JPN', CHN: 'CHN', ITA: 'ITA',
      ESP: 'ESP', ESP_R: 'ESP', TUR: 'TUR', YUG: 'YUG', ROU: 'ROU', BGR: 'BGR', GRC: 'GRC', HUN: 'HUN',
      CAN: 'dominion', AUS: 'dominion', NZL: 'dominion', ZAF: 'dominion',
    });
    for (const id of ['ESP', 'TUR', 'dominion']) expect(book.trees[id]!.goals.length, id).toBeGreaterThanOrEqual(15);
    for (const id of ['YUG', 'ROU', 'BGR', 'GRC', 'HUN']) expect(book.trees[id]!.goals.length, id).toBeGreaterThanOrEqual(10);
    for (const id of ['GBR', 'USA', 'JPN', 'CHN', 'ITA']) expect(book.trees[id]!.goals.length, id).toBeGreaterThanOrEqual(20);
    expect(book.trees['generic']!.goals.length).toBeGreaterThan(10);
  });

  it('has a name and description for every goal and a name for every Condition', () => {
    const missing: string[] = [];
    for (const tree of Object.values(book.trees)) for (const g of tree.goals) for (const key of [`goal.${g.id}`, `goal.${g.id}.desc`]) if (!agendaEn[key]) missing.push(key);
    for (const id of Object.keys(book.conditions)) if (!agendaEn[`condition.${id}`]) missing.push(`condition.${id}`);
    expect(missing).toEqual([]);
  });

  it('catches a broken tree', () => {
    const broken = assembleAgendaBook(read('data/agendas/index.json'), [
      { id: 'generic', goals: [{ id: 'a', x: 0, y: 0, days: 3, effects: [], ai: 1, requires: [['b']], exclusive: ['c'] }, { id: 'c', x: 0, y: 0, days: 7, effects: [], ai: 1 }] },
    ]);
    const problems = checkAgendaBook(broken);
    expect(problems.some((p) => p.includes('at least 7'))).toBe(true);
    expect(problems.some((p) => p.includes('unknown goal b'))).toBe(true);
    expect(problems.some((p) => p.includes('must name each other'))).toBe(true);
    expect(problems.some((p) => p.includes('share a place'))).toBe(true);
  });
});

describe('Conditions', () => {
  it('add up to at most half either way, with Mandate left alone', () => {
    const state = start();
    const agenda = (state.agendas.DEU = agendaOf(state, 'DEU'));
    agenda.conditions.push({ id: 'a', modifiers: { attackMilli: 400, dailyMandateMilli: 600, civilianNeedsMilli: -300 } } as never);
    agenda.conditions.push({ id: 'b', modifiers: { attackMilli: 400, dailyMandateMilli: 600, civilianNeedsMilli: -300 } } as never);
    expect(modifierOf(state, 'DEU', 'attackMilli')).toBe(MODIFIER_CAP_MILLI);
    expect(modifierOf(state, 'DEU', 'civilianNeedsMilli')).toBe(-MODIFIER_CAP_MILLI);
    expect(modifierOf(state, 'DEU', 'dailyMandateMilli')).toBe(1200);
  });
});

describe('working through an Agenda', () => {
  it('starts a goal, completes it after its days and pays out', () => {
    const session = new GameSession(start(), rules, land);
    const before = session.state.states['DEU-004']!;
    const { slots, resources } = { slots: before.slots, resources: { ...before.resources } };
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_four_year_plan' }).ok).toBe(true);
    expect(agendaOf(session.state, 'DEU').current).toBe('deu_four_year_plan');
    session.advance(DAY * days('deu_four_year_plan'));
    const agenda = agendaOf(session.state, 'DEU');
    expect(agenda.done).toEqual(['deu_four_year_plan']);
    expect(agenda.current).toBe('');
    expect(modifierOf(session.state, 'DEU', 'constructionSpeedMilli')).toBe(100);

    session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_state_steelworks' });
    session.advance(DAY * days('deu_state_steelworks'));
    const after = session.state.states['DEU-004']!;
    expect(after.slots).toBe(slots + 2);
    expect(after.resources['steel']).toBe((resources['steel'] ?? 0) + 1000);
  });

  it('refuses goals whose parents are not done or queued, and rivals of a chosen goal', () => {
    const session = new GameSession(start(), rules, land);
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_synthetic_fuel' }).ok).toBe(false);
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_revise_by_force' }).ok).toBe(true);
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_generals_restoration' }).ok).toBe(false);
    // Another country's goal is not in Germany's tree.
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'fra_popular_front' }).ok).toBe(false);
    // Countries without a tree of their own use the generic one.
    expect(session.issue({ type: 'agenda.pick', country: 'BEL', goal: 'gen_industrial_investment' }).ok).toBe(true);
  });

  it('queues goals behind the one under way, children included, and starts the next the day one ends', () => {
    const session = new GameSession(start(), rules, land);
    session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_four_year_plan' });
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_synthetic_fuel' }).ok).toBe(true);
    expect(agendaOf(session.state, 'DEU').queue).toEqual(['deu_synthetic_fuel']);
    session.advance(DAY * days('deu_four_year_plan'));
    expect(agendaOf(session.state, 'DEU').current).toBe('deu_synthetic_fuel');
  });

  it('dropping a goal drops the queued goals that needed it', () => {
    const session = new GameSession(start(), rules, land);
    session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_four_year_plan' });
    session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_synthetic_fuel' });
    session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_rhineland' });
    expect(session.issue({ type: 'agenda.drop', country: 'DEU', index: -1 }).ok).toBe(true);
    // The fuel works needed the plan, so only the Rhineland is left, and it starts at once.
    const agenda = agendaOf(session.state, 'DEU');
    expect(agenda.current).toBe('deu_rhineland');
    expect(agenda.queue).toEqual([]);
  });

  it('holds goals to their dates and conditions', () => {
    const session = new GameSession(start(), rules, land);
    session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_revise_by_force' });
    session.advance(DAY * days('deu_revise_by_force'));
    // Union with Austria waits for 1938.
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_union_with_austria' }).ok).toBe(false);
    // A wartime goal needs a war.
    expect(session.issue({ type: 'agenda.pick', country: 'POL', goal: 'pol_defence_fund' }).ok).toBe(true);
    session.advance(DAY * days('pol_defence_fund'));
    session.issue({ type: 'agenda.pick', country: 'POL', goal: 'pol_six_year_plan' });
    session.advance(DAY * days('pol_six_year_plan'));
    expect(session.issue({ type: 'agenda.pick', country: 'POL', goal: 'pol_mobilisation' }).ok).toBe(false);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    expect(session.issue({ type: 'agenda.pick', country: 'POL', goal: 'pol_mobilisation' }).ok).toBe(true);
  });

  it('a goal can demand a whole country, which may give way', () => {
    const state = start();
    state.hour = DAY * 365 * 2 + DAY; // 1938
    state.agendas['DEU'] = { current: '', daysDone: 0, queue: [], done: ['deu_revise_by_force'], conditions: [] };
    const session = new GameSession(state, rules, land);
    const austrianUnits = Object.values(state.units).filter((u) => u.owner === 'AUT').length;
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_union_with_austria' }).ok).toBe(true);
    session.advance(DAY * days('deu_union_with_austria'));
    // The goal puts a demand to Austria, which gives way.
    expect(session.state.events!.pending.map((p) => p.event)).toContain('demand.DEU');
    expect(austrianUnits).toBeGreaterThan(0);
    expect(session.issue({ type: 'event.answer', country: 'AUT', event: 'demand.DEU', option: 0 }).ok).toBe(true);
    expect(session.state.states['AUT-001']!.owner).toBe('DEU');
    expect(session.state.states['AUT-002']!.owner).toBe('DEU');
    expect(Object.values(session.state.units).filter((u) => u.owner === 'AUT').length).toBe(0);
  });

  it('skips a goal history has already settled, with no reward', () => {
    const state = start();
    state.hour = DAY * 365 * 3 + DAY; // 1939
    state.states['LTU-002']!.owner = 'DEU';
    state.agendas['DEU'] = { current: '', daysDone: 0, queue: [], done: ['deu_revise_by_force', 'deu_union_with_austria'], conditions: [] };
    const session = new GameSession(state, rules, land);
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: 'deu_memel_return' }).ok).toBe(true);
    expect(agendaOf(session.state, 'DEU').done).toContain('deu_memel_return');
    expect(agendaOf(session.state, 'DEU').current).toBe('');
  });
});

describe('the great powers outside Europe\'s heartland', () => {
  it('goals build shipyards, radar and refineries, never past what a state can hold', () => {
    const session = new GameSession(start(), rules, land);
    session.issue({ type: 'agenda.pick', country: 'GBR', goal: 'gbr_naval_rearmament' });
    session.issue({ type: 'agenda.pick', country: 'JPN', goal: 'jpn_heavy_industry_plan' });
    session.issue({ type: 'agenda.pick', country: 'JPN', goal: 'jpn_synthetic_oil' });
    const yards = (session.state.states['GBR-009']!.shipyards ?? 0) + (session.state.states['GBR-006']!.shipyards ?? 0);
    const refineries = session.state.states['JPN-001']!.refineries ?? 0;
    session.advance(DAY * 150);
    expect((session.state.states['GBR-009']!.shipyards ?? 0) + (session.state.states['GBR-006']!.shipyards ?? 0)).toBe(yards + 2);
    expect(session.state.states['JPN-001']!.refineries ?? 0).toBe(Math.min(3, refineries + 2));
    for (const id of Object.keys(session.state.states)) expect(session.state.states[id]!.refineries ?? 0).toBeLessThanOrEqual(3);
  });

  it('a political choice moves stability and war support, and shuts out its rival', () => {
    const state = start();
    state.politics['USA'] = { ...state.politics['USA']!, stabilityBaseMilli: 700, warSupportBaseMilli: 100 } as never;
    const session = new GameSession(state, rules, land);
    session.issue({ type: 'agenda.pick', country: 'USA', goal: 'usa_quarantine' });
    session.advance(DAY * 36);
    expect(session.state.politics['USA']!.warSupportBaseMilli).toBe(200);
    expect(session.state.politics['USA']!.stabilityBaseMilli).toBe(650);
    expect(validatePick(session.state, book, 'USA', 'usa_neutrality_acts').ok).toBe(false);
  });

  it('the computer follows history: Italy takes Ethiopia, Britain seeks a settlement, America stays neutral', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = ['GBR', 'USA', 'JPN', 'CHN', 'ITA'];
    session.advance(DAY * 365 * 2);
    for (const id of ['GBR', 'USA', 'JPN', 'CHN', 'ITA']) expect(agendaOf(session.state, id).done.length, id).toBeGreaterThanOrEqual(8);
    expect(session.state.states['ETH-001']!.owner).toBe('ITA');
    expect(agendaOf(session.state, 'GBR').done).toContain('gbr_appeasement');
    expect(agendaOf(session.state, 'USA').done).toContain('usa_neutrality_acts');
    expect(agendaOf(session.state, 'JPN').done).toContain('jpn_army_in_command');
    expect(agendaOf(session.state, 'ITA').done).not.toContain('ita_stresa');
  }, 60000);

  it('the smaller powers play their own trees: Turkey builds, the Balkans make treaties, the dominions dig their own steel', () => {
    const smaller = ['TUR', 'YUG', 'ROU', 'BGR', 'GRC', 'HUN', 'CAN', 'AUS', 'NZL', 'ZAF'];
    const session = new GameSession(start(), rules, land);
    session.aiCountries = smaller;
    session.advance(DAY * 365 * 2);
    for (const id of smaller) expect(agendaOf(session.state, id).done.length, id).toBeGreaterThanOrEqual(4);
    expect(agendaOf(session.state, 'TUR').done).toContain('tur_reforms');
    expect(agendaOf(session.state, 'CAN').done).toContain('dom_northern_nickel');
    expect(agendaOf(session.state, 'AUS').done).toContain('dom_newcastle_steel');
    // A dominion never takes another dominion's goal.
    expect(agendaOf(session.state, 'AUS').done).not.toContain('dom_northern_nickel');
    expect(underTreaty(session.state, 'TUR', 'GRC') || underTreaty(session.state, 'YUG', 'GRC')).toBe(true);
  }, 60000);
});

describe('Conditions', () => {
  it('change construction, production, civilian needs and Mandate, and expire on time', () => {
    const state = start();
    const before = economyLedger(state, rules, 'FRA');
    state.agendas['FRA'] = { current: '', daysDone: 0, queue: [], done: [], conditions: [{ id: 'fra_recovery_decrees', untilDay: 10, modifiers: { constructionSpeedMilli: 75, civilianNeedsMilli: -40, dailyMandateMilli: 1000 } }] };
    const after = economyLedger(state, rules, 'FRA');
    expect(after.civilianNeeds).toBeLessThan(before.civilianNeeds);
    expect(after.conditionSpeedMilli).toBe(75);
    const session = new GameSession(state, rules, land);
    const mandate = state.countries['FRA']!.mandateMilli;
    session.advance(DAY);
    expect(session.state.countries['FRA']!.mandateMilli - mandate).toBe(2000 + 1000);
    session.advance(DAY * 10);
    expect(agendaOf(session.state, 'FRA').conditions).toEqual([]);
  });
});

describe('the computer and its Agenda', () => {
  it('follows the historical path and keeps working through goals', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = ['DEU', 'FRA', 'POL', 'SUN', 'BEL'];
    session.advance(DAY * 365);
    for (const id of ['DEU', 'FRA', 'POL', 'SUN', 'BEL']) expect(agendaOf(session.state, id).done.length, id).toBeGreaterThanOrEqual(4);
    expect(agendaOf(session.state, 'DEU').done).toContain('deu_rhineland');
    expect(agendaOf(session.state, 'FRA').done).toContain('fra_popular_front');
    expect(agendaOf(session.state, 'DEU').done).not.toContain('deu_generals_restoration');
  }, 30000);

  it('takes Austria in 1938 when left to itself', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = ['DEU'];
    session.advance(DAY * (365 * 2 + 200));
    expect(session.state.states['AUT-002']!.owner).toBe('DEU');
  }, 30000);

  it('picks nothing without a book', () => {
    expect(planAgendaPick(start(), undefined, 'DEU')).toBe('');
  });

  it('leaves a record that replays to the same game', () => {
    const first = new GameSession(start(), rules, land);
    first.aiCountries = ['DEU', 'SUN', 'POL'];
    first.advance(DAY * 200);
    const replay = new GameSession(start(), rules, land);
    for (const command of first.commandHistory()) replay.schedule(command);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  }, 30000);
});

describe('saves', () => {
  it('keep Agenda progress, and old saves load with none', () => {
    const session = new GameSession(start(), rules, land);
    session.issue({ type: 'agenda.pick', country: 'POL', goal: 'pol_central_district' });
    session.advance(DAY * 3);
    const loaded = loadGame(saveGame(session.state));
    expect(loaded.agendas['POL']!.daysDone).toBe(3);
    const old = JSON.parse(saveGame(start()));
    old.version = 10;
    delete old.state.agendas;
    old.state.version = 10;
    const upgraded = loadGame(JSON.stringify(old));
    expect(upgraded.version).toBe(STATE_VERSION);
    expect(upgraded.agendas).toEqual({});
  });
});

describe('the long run', () => {
  // Thirty years with every country on its Agenda. The whole-world run to 2100 lives in the economy tests;
  // Agendas add only a weekly pick and a daily step there, but this keeps their cost in view.
  it('runs every country on its Agenda for thirty years quickly, and nothing grows without bound', () => {
    const session = new GameSession(createInitialState({ seed: 3, countries: scenario.countries, states: scenario.states }), rules);
    session.aiCountries = scenario.countries.map((c: { id: string }) => c.id);
    const began = performance.now();
    session.advance(365 * 30 * 24);
    // About 20 s on its own (2026-12, with Arsenals alone burning coal and steel the world economy grows
    // more); the bound leaves room for a shared CI runner busy with the other test files.
    expect(performance.now() - began).toBeLessThan(40000);
    // Everything the trees hold is bounded: done lists never outgrow their tree.
    for (const [id, agenda] of Object.entries(session.state.agendas)) {
      const size = (book.trees[book.countries[id] ?? 'generic']!).goals.length;
      expect(agenda.done.length, id).toBeLessThanOrEqual(size);
    }
  }, 60000);
});

describe('factory rewards', () => {
  it('a goal that gives Workshops and Arsenals adds each once, and never again', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    const totals = () => {
      let w = 0, a = 0;
      for (const s of Object.values(state.states)) if (s.owner === 'DEU') { w += s.workshops; a += s.arsenals; }
      return { w, a };
    };
    const before = totals();
    const ledgerBefore = economyLedger(state, rules, 'DEU').workshops;
    const agenda = (state.agendas.DEU ??= agendaOf(state, 'DEU'));
    agenda.current = 'deu_industrial_buildup';
    agenda.daysDone = days('deu_industrial_buildup') - 1;
    session.advance(DAY);
    expect(agenda.done).toContain('deu_industrial_buildup');
    expect(totals()).toEqual({ w: before.w + 3, a: before.a + 2 });
    expect(economyLedger(state, rules, 'DEU').workshops).toBe(ledgerBefore + 3);
    session.advance(DAY * 60);
    expect(totals()).toEqual({ w: before.w + 3, a: before.a + 2 });
  });
});

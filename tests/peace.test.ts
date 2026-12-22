import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  buildLandData,
  createInitialState,
  dailyPeace,
  dateFromHour,
  hourOfYear,
  loadGame,
  planPeaceOrders,
  saveGame,
  startWar,
  standings,
  surrenderLine,
  surrenderTable,
  warSupportOf,
  warsWithGroundHeld,
  workshopTotals,
  type AirRules,
  type EconomyRules,
  type GameState,
  type LandRules,
  type NavyRules,
  type PeaceRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const peace = read('data/rules/peace.json') as PeaceRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules, { peace });

/** The 1936 world, with only the formations of the countries named. */
const setup = (armies: string[] = [], endYear?: number) => {
  const state = createInitialState({ seed: 4, countries: scenario.countries, states: scenario.states, units: scenario.units.filter((u: { owner: string }) => armies.includes(u.owner)), endYear });
  return { state, session: new GameSession(state, rules, land) };
};
const statesOf = (state: GameState, c: string) => Object.keys(state.states).filter((id) => state.states[id]!.owner === c).sort();
/** Puts every province of a country's states in the hands of another. */
const overrun = (state: GameState, victim: string, by: string, only?: string[]) => {
  for (const id of only ?? statesOf(state, victim)) for (const p of land.provincesOfState[id]!) state.control[p] = by;
};
const day = 24;
const week = 7 * day;

describe('calendar', () => {
  it('knows when each year begins, out to 2100', () => {
    expect(hourOfYear(1936)).toBe(0);
    expect(hourOfYear(2100)).toBe(1437624);
    expect(dateFromHour(hourOfYear(2100))).toEqual({ year: 2100, month: 1, day: 1, hour: 0 });
    expect(dateFromHour(hourOfYear(1937) - 1)).toEqual({ year: 1936, month: 12, day: 31, hour: 23 });
    expect(setup().state.endHour).toBe(hourOfYear(2100));
  });
});

describe('surrender', () => {
  it('a country gives up once enough of it is held, and its forces lay down their arms', () => {
    const { state, session } = setup(['DEU', 'AUT']);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'AUT' });
    // Nobody gives up in the first week of a war.
    overrun(state, 'AUT', 'DEU');
    session.advance(day);
    expect(state.conferences).toHaveLength(0);
    for (const p of Object.keys(state.control)) delete state.control[Number(p)];
    session.advance(week);
    const [big] = statesOf(state, 'AUT').sort((a, b) => state.states[b]!.workshops - state.states[a]!.workshops);
    overrun(state, 'AUT', 'DEU', [big!]);
    const line = surrenderTable(state, land, peace).get('AUT')!;
    expect(line.lostMilli).toBeGreaterThan(0);
    if (line.pressureMilli < peace.surrender.surrenderAtMilli) {
      session.advance(day);
      expect(state.conferences).toHaveLength(0);
      overrun(state, 'AUT', 'DEU');
    }
    session.advance(day);
    expect(state.wars).toHaveLength(0);
    expect(Object.values(state.units).some((u) => u.owner === 'AUT')).toBe(false);
    expect(state.conferences).toHaveLength(1);
    expect(state.conferences[0]!.loser).toBe('AUT');
    expect(state.conferences[0]!.seats.map((s) => s.country)).toEqual(['DEU']);
    // The land is still Austria's until the peace.
    expect(statesOf(state, 'AUT').length).toBe(2);
  });

  it('a country that gives up is occupied in full until the peace, so its ground does not turn neutral', () => {
    const { state, session } = setup([]);
    startWar(state, undefined, 'DEU', 'POL');
    startWar(state, undefined, 'DEU', 'FRA');
    session.advance(week + day);
    // Germany takes Poland's capital and all but three of its states.
    const polish = statesOf(state, 'POL');
    const capital = land.state[state.countries.POL!.capital]!;
    const rest = polish.filter((id) => id !== capital);
    overrun(state, 'POL', 'DEU', [capital, ...rest.slice(0, -3)]);
    session.advance(day);
    expect(state.wars.some((w) => w.split('|').includes('POL'))).toBe(false);
    expect(state.conferences.some((c) => c.loser === 'POL')).toBe(true);
    // The three states nobody reached are Germany's to hold too, while it fights France.
    for (const id of rest.slice(-3)) for (const p of land.provincesOfState[id]!) expect(state.control[p]).toBe('DEU');
  });

  it('a border war ends at the table: the defender cedes what is held and keeps its capital', () => {
    const { state, session } = setup([]);
    startWar(state, undefined, 'SUN', 'FIN', { limited: true });
    const capital = land.state[state.countries.FIN!.capital]!;
    // Take Finland's states one by one, never the capital's, until it is halfway to giving up.
    const others = statesOf(state, 'FIN').filter((id) => id !== capital).sort((a, b) => state.states[b]!.workshops - state.states[a]!.workshops || (a < b ? -1 : 1));
    const taken: string[] = [];
    for (const id of others) {
      if (surrenderTable(state, land, peace).get('FIN')!.pressureMilli * 1000 >= surrenderTable(state, land, peace).get('FIN')!.limitMilli * peace.borderWar!.settleAtLineShareMilli) break;
      overrun(state, 'FIN', 'SUN', [id]);
      taken.push(id);
    }
    // Not in the first month.
    session.advance(day);
    expect(state.wars).toEqual(['FIN|SUN']);
    session.advance(peace.borderWar!.minDays * day);
    expect(state.wars).toEqual([]);
    expect(state.conferences).toHaveLength(0);
    for (const id of taken) expect(state.states[id]!.owner).toBe('SUN');
    expect(state.states[capital]!.owner).toBe('FIN');
    expect(state.diplomacy.events.some((e) => e.kind === 'borderPeace' && e.a === 'SUN' && e.b === 'FIN')).toBe(true);
  });

  it('the surrender line moves with war support', () => {
    const by = peace.surrender.byWarSupport!;
    expect(surrenderLine(peace, undefined)).toBe(peace.surrender.surrenderAtMilli);
    expect(surrenderLine(peace, 0)).toBe(by.lineLowMilli);
    expect(surrenderLine(peace, 1000)).toBe(by.lineHighMilli);
    expect(surrenderLine(peace, (by.supportLowMilli + by.supportHighMilli) / 2)).toBe((by.lineLowMilli + by.lineHighMilli) / 2);
  });

  it('losing the capital adds to the pressure', () => {
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    const before = surrenderTable(state, land, peace).get('FRA')!.pressureMilli;
    state.control[state.countries.FRA!.capital] = 'DEU';
    const after = surrenderTable(state, land, peace).get('FRA')!;
    expect(after.capitalLost).toBe(true);
    expect(after.pressureMilli).toBeGreaterThanOrEqual(before + peace.surrender.capitalLostMilli);
  });
});

describe('war weariness', () => {
  it('lost land and a lost capital lower the surrender line, never for the sides of a civil war', () => {
    // The game keeps its weariness in war support now (lostGroundMilli); the surrender rule's own is tested here with set values.
    const tired = { perShareLostMilli: 1000, capitalMilli: 300 };
    const rules = { ...peace, surrender: { ...peace.surrender, weariness: tired } };
    const withPolitics = { ...land, politicsRules: { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') } };
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    const fresh = surrenderTable(state, withPolitics, rules).get('FRA')!;
    expect(fresh.warSupportMilli).toBeDefined();
    expect(fresh.limitMilli).toBe(surrenderLine(rules, fresh.warSupportMilli));
    // Half of France and Paris taken: the line is read from war support worn down by both.
    const half = statesOf(state, 'FRA').slice(0, Math.ceil(statesOf(state, 'FRA').length / 2));
    overrun(state, 'FRA', 'DEU', half);
    state.control[state.countries.FRA!.capital] = 'DEU';
    const beaten = surrenderTable(state, withPolitics, rules).get('FRA')!;
    const lostShare = Math.floor(beaten.lostMilli / beaten.worth);
    expect(lostShare).toBeGreaterThan(0);
    const worn = Math.max(0, beaten.warSupportMilli! - Math.floor((lostShare * tired.perShareLostMilli) / 1000) - tired.capitalMilli);
    expect(beaten.limitMilli).toBe(surrenderLine(rules, worn));
    expect(beaten.limitMilli).toBeLessThan(surrenderLine(rules, beaten.warSupportMilli));
    // Without the rule the line reads war support as it is.
    const plain = { ...rules, surrender: { ...rules.surrender, weariness: undefined } };
    expect(surrenderTable(state, withPolitics, plain).get('FRA')!.limitMilli).toBe(surrenderLine(rules, beaten.warSupportMilli));
    // A side in a civil war keeps its own rule.
    state.civilWars = [...(state.civilWars ?? []), { parent: 'FRA', rebel: 'FRA_R' } as never];
    const civil = surrenderTable(state, withPolitics, rules).get('FRA')!;
    expect(civil.limitMilli).toBe(surrenderLine(rules, civil.warSupportMilli));
  });
});

describe('war weariness in war support', () => {
  it('land in enemy hands lowers war support, and the tooltip names it', () => {
    const politicsRules = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') };
    const withPolitics = { ...land, politicsRules };
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    session.advance(day);
    const before = warSupportOf(state, politicsRules, 'FRA').totalMilli;
    overrun(state, 'FRA', 'DEU', statesOf(state, 'FRA').slice(0, 4));
    dailyPeace(state, withPolitics);
    expect(state.politics.FRA!.lostShareMilli).toBeGreaterThan(0);
    const after = warSupportOf(state, politicsRules, 'FRA');
    const part = after.parts.find((x) => x.key === 'lostGround');
    expect(part!.milli).toBe(-Math.floor((state.politics.FRA!.lostShareMilli! * politicsRules.warSupport.lostGroundMilli) / 1000));
    expect(after.totalMilli).toBeLessThan(before);
  });
});

describe('peace conference', () => {
  const beaten = (loser: string, winner: string, held?: string[]) => {
    const game = setup();
    game.session.issue({ type: 'diplomacy.declareWar', country: winner, target: loser });
    game.session.advance(week);
    overrun(game.state, loser, winner, held);
    if (held) game.state.control[game.state.countries[loser]!.capital] = winner;
    game.session.advance(day);
    return game;
  };

  it('the computer annexes a country it has overrun', () => {
    const { state, session } = beaten('AUT', 'DEU');
    session.aiCountries = ['DEU'];
    session.advance(2 * day);
    expect(statesOf(state, 'AUT')).toEqual([]);
    expect(state.conferences).toHaveLength(0);
    expect(state.peaceLog.at(-1)!.loser).toBe('AUT');
    expect(state.peaceLog.at(-1)!.results[0]!.demand.kind).toBe('annex');
    expect(Object.keys(state.control).filter((p) => land.state[Number(p)]!.startsWith('AUT'))).toEqual([]);
  });

  it('a player can take one state and make the rest a puppet', () => {
    const { state, session } = beaten('AUT', 'DEU');
    const [first, second] = statesOf(state, 'AUT');
    expect(session.issue({ type: 'peace.submit', country: 'FRA', loser: 'AUT', demands: [] }).ok).toBe(false);
    expect(session.issue({ type: 'peace.submit', country: 'DEU', loser: 'AUT', demands: [{ kind: 'take', state: first! }, { kind: 'puppet' }] }).ok).toBe(true);
    session.advance(day);
    expect(state.states[first!]!.owner).toBe('DEU');
    expect(state.states[second!]!.owner).toBe('AUT');
    expect(state.countries.AUT!.overlord).toBe('DEU');
    // The state taken is foreign land: it stays unsettled under its new owner. Nothing else is occupied.
    expect(Object.keys(state.occupation)).toEqual([first]);
    expect(state.occupation[first!]).toMatchObject({ occupier: 'DEU', annexed: true });
    expect(Object.keys(state.control)).toEqual([]);
    // The capital moves when its state is lost.
    expect(land.state[state.countries.AUT!.capital]).toBe(second);
    // A puppet goes to war with its overlord and cannot start one of its own.
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'AUT', target: 'ITA' }).ok).toBe(false);
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'AUT' }).ok).toBe(false);
    session.issue({ type: 'diplomacy.declareWar', country: 'FRA', target: 'AUT' });
    expect(state.wars).toEqual(['AUT|FRA', 'DEU|FRA']);
    expect(session.issue({ type: 'diplomacy.makePeace', country: 'AUT', target: 'FRA' }).ok).toBe(false);
    session.issue({ type: 'diplomacy.makePeace', country: 'DEU', target: 'FRA' });
    expect(state.wars).toEqual([]);
  });

  it('a puppet that surrenders on its own is cut loose and carved up', () => {
    const { state, session } = beaten('AUT', 'DEU');
    session.issue({ type: 'peace.submit', country: 'DEU', loser: 'AUT', demands: [{ kind: 'puppet' }] });
    session.advance(day);
    session.issue({ type: 'diplomacy.declareWar', country: 'ITA', target: 'AUT' });
    expect(state.wars).toEqual(['AUT|ITA', 'DEU|ITA']);
    session.advance(week);
    overrun(state, 'AUT', 'ITA');
    session.advance(day);
    expect(state.countries.AUT!.overlord).toBe('');
    expect(state.wars).toEqual(['DEU|ITA']);
    session.issue({ type: 'peace.submit', country: 'ITA', loser: 'AUT', demands: [{ kind: 'annex' }] });
    session.advance(day);
    expect(statesOf(state, 'AUT')).toEqual([]);
  });

  it('nobody gets what it cannot pay for, and what nobody takes goes back', () => {
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    session.issue({ type: 'diplomacy.declareWar', country: 'SUN', target: 'POL' });
    session.advance(week);
    const [west, ...east] = statesOf(state, 'POL');
    overrun(state, 'POL', 'DEU', [west!]);
    overrun(state, 'POL', 'SUN', east);
    session.advance(day);
    const seats = state.conferences[0]!.seats;
    expect(seats.find((s) => s.country === 'SUN')!.pointsMilli).toBeGreaterThan(seats.find((s) => s.country === 'DEU')!.pointsMilli);
    session.issue({ type: 'peace.submit', country: 'DEU', loser: 'POL', demands: [{ kind: 'annex' }, { kind: 'take', state: west! }] });
    session.issue({ type: 'peace.submit', country: 'SUN', loser: 'POL', demands: [] });
    session.advance(day);
    expect(state.peaceLog.at(-1)!.results.map((r) => r.demand.kind)).toEqual(['take']);
    expect(state.states[west!]!.owner).toBe('DEU');
    expect(statesOf(state, 'POL')).toEqual(east);
    expect(east.some((id) => land.provincesOfState[id]!.some((p) => state.control[p] !== undefined))).toBe(false);
  });

  it('a demand too dear at first is tried again, one that stays too dear is reported, and nobody leaves with nothing by mistake', () => {
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    session.issue({ type: 'diplomacy.declareWar', country: 'SUN', target: 'POL' });
    session.advance(week);
    const [west, ...east] = statesOf(state, 'POL');
    overrun(state, 'POL', 'DEU', [west!]);
    overrun(state, 'POL', 'SUN', east);
    session.advance(day);
    // Only an annexation it cannot pay for: the advisers take what Germany holds, and the record says why.
    session.issue({ type: 'peace.submit', country: 'DEU', loser: 'POL', demands: [{ kind: 'annex' }] });
    session.issue({ type: 'peace.submit', country: 'SUN', loser: 'POL', demands: [] });
    session.advance(day);
    const record = state.peaceLog.at(-1)!;
    expect(state.states[west!]!.owner).toBe('DEU');
    expect(record.refused).toEqual([{ country: 'DEU', demand: { kind: 'annex' }, why: 'cost' }]);
    expect(record.advised).toEqual(['DEU']);
    const seat = record.seats!.find((x) => x.country === 'DEU')!;
    expect(seat.spentMilli).toBeGreaterThan(0);
    expect(seat.spentMilli).toBeLessThanOrEqual(seat.pointsMilli);
  });

  it('a puppet made by one winner waits for what the others can still pay for', () => {
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    session.issue({ type: 'diplomacy.declareWar', country: 'SUN', target: 'POL' });
    session.advance(week);
    const [west, ...east] = statesOf(state, 'POL');
    overrun(state, 'POL', 'DEU', [west!]);
    overrun(state, 'POL', 'SUN', east);
    session.advance(day);
    session.issue({ type: 'peace.submit', country: 'SUN', loser: 'POL', demands: [{ kind: 'puppet' }] });
    session.issue({ type: 'peace.submit', country: 'DEU', loser: 'POL', demands: [{ kind: 'take', state: west! }] });
    session.advance(day);
    expect(state.states[west!]!.owner).toBe('DEU');
    expect(state.countries.POL!.overlord).toBe('SUN');
  });

  it('subjects leave the war with their overlord, answer to whoever takes it over, and have no seat of their own', () => {
    for (const [demand, lord] of [['annex', 'DEU'], ['puppet', 'DEU'], ['none', 'DNK']] as const) {
      const { state, session } = setup();
      state.countries.GRL!.overlord = 'DNK';
      state.countries.FRO!.overlord = 'DNK';
      state.countries.TWN!.overlord = 'DEU';
      startWar(state, undefined, 'DEU', 'DNK');
      expect(state.wars).toContain('DEU|GRL');
      expect(state.wars).toContain('GRL|TWN');
      session.advance(week);
      overrun(state, 'DNK', 'DEU');
      session.advance(day);
      expect(state.wars).toEqual([]);
      expect(state.conferences[0]!.seats.map((x) => x.country)).toEqual(['DEU']);
      session.issue({ type: 'peace.submit', country: 'DEU', loser: 'DNK', demands: demand === 'none' ? [] : [{ kind: demand }] });
      session.advance(day);
      expect(state.countries.GRL!.overlord).toBe(lord);
      expect(state.countries.FRO!.overlord).toBe(lord);
      expect(state.peaceLog.at(-1)!.passed?.map((x) => x.country)).toEqual(demand === 'none' ? undefined : ['FRO', 'GRL']);
    }
  });

  it('settles at the deadline with the advisers choosing for winners who did not', () => {
    const { state, session } = beaten('LUX', 'BEL');
    session.advance(peace.conference.deadlineDays * day + day);
    expect(state.conferences).toHaveLength(0);
    expect(state.states['LUX-001']!.owner).toBe('BEL');
  });

  it('a later peace can liberate a country that was annexed', () => {
    const { state, session } = beaten('AUT', 'DEU');
    session.issue({ type: 'peace.submit', country: 'DEU', loser: 'AUT', demands: [{ kind: 'annex' }] });
    session.advance(day);
    expect(statesOf(state, 'AUT')).toEqual([]);
    session.issue({ type: 'diplomacy.declareWar', country: 'FRA', target: 'DEU' });
    session.advance(week);
    overrun(state, 'DEU', 'FRA');
    session.advance(day);
    expect(state.conferences[0]!.loser).toBe('DEU');
    session.issue({ type: 'peace.submit', country: 'FRA', loser: 'DEU', demands: [{ kind: 'liberate', country: 'AUT' }] });
    session.advance(day);
    expect(statesOf(state, 'AUT')).toEqual(['AUT-001', 'AUT-002']);
    expect(land.state[state.countries.AUT!.capital]).toMatch(/^AUT-/);
    expect(statesOf(state, 'DEU').length).toBe(11);
  });
});

describe('occupation', () => {
  it('a state held in full works for the occupier, poorly at first', () => {
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    const target = statesOf(state, 'FRA').sort((a, b) => state.states[b]!.workshops - state.states[a]!.workshops)[0]!;
    const before = workshopTotals(state);
    overrun(state, 'FRA', 'DEU', [target]);
    session.advance(day);
    const occ = state.occupation[target]!;
    expect(occ.occupier).toBe('DEU');
    expect(occ.yieldMilli).toBeLessThan(peace.occupation.yieldMaxMilli);
    const after = workshopTotals(state);
    expect(after.FRA).toBe(before.FRA! - state.states[target]!.workshops);
    expect(after.DEU).toBe(before.DEU! + Math.floor((state.states[target]!.workshops * occ.yieldMilli) / 1000));
  });

  it('resistance grows without a garrison until the people rise, and troops hold it down', () => {
    const quiet = setup();
    const loud = setup();
    for (const game of [quiet, loud]) {
      game.session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
      overrun(game.state, 'FRA', 'DEU', ['FRA-003']);
    }
    const p = land.provincesOfState['FRA-003']![0]!;
    for (let i = 0; i < 3; i++) quiet.state.units[`G${i}`] = { id: `G${i}`, owner: 'DEU', formation: 'infantry', province: p, strengthMilli: 1000, organisationMilli: 1000, lastCombatHour: -1, path: [], progressMilli: 0 };
    // No men to spare for a garrison: resistance heads for the top.
    loud.state.countries.DEU!.manpower = 0;
    quiet.state.countries.DEU!.manpower = 1_000_000;
    quiet.session.advance(60 * day);
    loud.session.advance(60 * day);
    expect(quiet.state.occupation['FRA-003']!.resistanceMilli).toBeLessThan(peace.occupation.calmMilli);
    expect(quiet.state.occupation['FRA-003']!.complianceMilli).toBeGreaterThan(0);
    expect(loud.state.occupation['FRA-003']!.resistanceMilli).toBeGreaterThan(quiet.state.occupation['FRA-003']!.resistanceMilli);
    for (let i = 0; i < 200; i++) {
      loud.state.countries.DEU!.manpower = 0;
      delete loud.state.countries.DEU!.garrison;
      loud.session.advance(day);
    }
    // The partisans freed a province, so the state is no longer held in full.
    expect(loud.state.control[land.provincesOfState['FRA-003']![0]!]).toBeUndefined();
    // The uprising only eases resistance: retaking the state starts from what it left.
    const unrest = loud.state.states['FRA-003']!.unrestMilli!;
    expect(unrest).toBeGreaterThan(peace.occupation.startResistanceMilli);
    overrun(loud.state, 'FRA', 'DEU', ['FRA-003']);
    loud.session.advance(day);
    expect(loud.state.occupation['FRA-003']!.resistanceMilli).toBeGreaterThanOrEqual(unrest);
    expect(loud.state.states['FRA-003']!.unrestMilli).toBeUndefined();
  });

  it('a white peace hands occupied ground back', () => {
    const { state, session } = setup();
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    overrun(state, 'FRA', 'DEU', ['FRA-003']);
    session.advance(day);
    session.issue({ type: 'diplomacy.makePeace', country: 'FRA', target: 'DEU' });
    expect(Object.keys(state.control)).toEqual([]);
    expect(state.states['FRA-003']!.owner).toBe('FRA');
    session.advance(day);
    expect(state.occupation).toEqual({});
  });
});

describe('the end of the game', () => {
  it('names the largest country when the end year comes, and play goes on', () => {
    const { state, session } = setup([], 1936);
    session.advance(day);
    expect(state.outcome).toEqual({ hour: day, kind: 'date', country: standings(state, land, peace)[0]!.country });
    session.advance(day);
    expect(state.outcome!.hour).toBe(day);
  });

  it('a country owning most of the world wins at once', () => {
    const { state, session } = setup();
    const ids = Object.keys(state.states).sort();
    for (const id of ids.slice(0, Math.ceil(ids.length * 0.9))) state.states[id]!.owner = 'POL';
    // Land only changes hands at a peace, so the full count runs after a treaty and at each new year.
    session.advance(hourOfYear(1937));
    expect(state.outcome).toEqual({ hour: hourOfYear(1937), kind: 'domination', country: 'POL' });
  });

  it('keeping watch for a winner costs little over 164 years', () => {
    const { state } = setup();
    const began = performance.now();
    for (let d = 0; d < 59901; d++) {
      state.hour += day;
      dailyPeace(state, land);
    }
    expect(state.outcome?.kind).toBe('date');
    expect(performance.now() - began).toBeLessThan(5000);
  });
});

describe('saves', () => {
  it('upgrades a version 10 save', () => {
    const { state } = setup();
    const old = JSON.parse(saveGame(state));
    old.version = 10;
    old.state.version = 10;
    for (const key of ['occupation', 'conferences', 'peaceLog', 'endHour', 'outcome']) delete old.state[key];
    for (const id of Object.keys(old.state.countries)) delete old.state.countries[id].overlord;
    for (const id of Object.keys(old.state.states)) delete old.state.states[id].core;
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded.endHour).toBe(hourOfYear(2100));
    expect(loaded.states['AUT-001']!.core).toBe('AUT');
    // Manpower in an old save is a guess from the size of the army; everything else must match.
    for (const id of Object.keys(loaded.countries)) Object.assign(loaded.countries[id]!, { manpower: state.countries[id]!.manpower, recruitable: state.countries[id]!.recruitable });
    // Countries that fielded medium tanks in 1936 are given the first medium tank by the version 22 step.
    for (const id of Object.keys(loaded.countries)) loaded.countries[id]!.research.done = state.countries[id]!.research.done;
    // An old save has no census either: its states come back empty. Nor does it know whose a state
    // rightly is where that is not its owner (Manchuria in 1936): it takes the owner.
    for (const id of Object.keys(loaded.states)) Object.assign(loaded.states[id]!, { core: state.states[id]!.core, population: state.states[id]!.population, births: state.states[id]!.births, deaths: state.states[id]!.deaths });
    expect(saveGame(loaded)).toBe(saveGame(state));
  });

  it('a war to the finish plays out the same twice', () => {
    const run = () => {
      const { state, session } = setup(['DEU', 'AUT']);
      session.aiCountries = ['AUT', 'DEU'];
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'AUT' });
      session.advance(120 * day);
      return { print: session.fingerprint(), state };
    };
    const a = run(), b = run();
    expect(a.state.peaceLog.map((l) => l.loser)).toEqual(['AUT']);
    expect(a.print).toBe(b.print);
  });
});

describe('the computer and wars that go nowhere', () => {
  const everyone = new Set<string>(scenario.countries.map((c: { id: string }) => c.id));
  const offer = [{ type: 'diplomacy.makePeace', country: 'DEU', target: 'GBR' }];

  it('ends a war that has lasted the stalemate time with no ground taken, and no other', () => {
    const { state } = setup();
    const days = peace.stalemate!.days;
    state.wars = ['DEU|GBR'];
    state.diplomacy.warSince = { 'DEU|GBR': 0 };
    state.hour = (days - 1) * day;
    expect(planPeaceOrders(state, land, 'DEU', everyone, warsWithGroundHeld(state, land))).toEqual([]);
    state.hour = days * day;
    expect(planPeaceOrders(state, land, 'DEU', everyone, warsWithGroundHeld(state, land))).toEqual(offer);
    // One offer for each war: the second-named country leaves it to the first.
    expect(planPeaceOrders(state, land, 'GBR', everyone, warsWithGroundHeld(state, land))).toEqual([]);
    // Never with a player.
    expect(planPeaceOrders(state, land, 'DEU', new Set(['DEU']), warsWithGroundHeld(state, land))).toEqual([]);
    // Not while one side stands on the other's land.
    state.control[land.provincesOfState[statesOf(state, 'GBR')[0]!]![0]!] = 'DEU';
    expect(planPeaceOrders(state, land, 'DEU', everyone, warsWithGroundHeld(state, land))).toEqual([]);
  });

  it('no such peace inside a wider war whose other members still hold ground', () => {
    const { state } = setup();
    state.hour = peace.stalemate!.days * day;
    state.conflicts = [{ id: 1, attackers: ['DEU', 'ITA'], defenders: ['FRA', 'GBR'], attackerLeader: 'DEU', defenderLeader: 'FRA', sinceDay: 0, joined: { DEU: 0, ITA: 0, FRA: 0, GBR: 0 }, why: {} } as never];
    state.wars = ['DEU|FRA', 'DEU|GBR', 'FRA|ITA', 'GBR|ITA'];
    state.diplomacy.warSince = { 'DEU|FRA': 0, 'DEU|GBR': 0, 'FRA|ITA': 0, 'GBR|ITA': 0 };
    const italy = [{ type: 'diplomacy.makePeace', country: 'GBR', target: 'ITA' }];
    expect(planPeaceOrders(state, land, 'GBR', everyone, warsWithGroundHeld(state, land))).toEqual(italy);
    // Germany stands in France: Britain and Italy fight on.
    state.control[land.provincesOfState[statesOf(state, 'FRA')[0]!]![0]!] = 'DEU';
    expect(planPeaceOrders(state, land, 'GBR', everyone, warsWithGroundHeld(state, land))).toEqual([]);
  });

  it('a peace is followed by a truce: no new war between the two until it runs out', () => {
    const { state, session } = setup();
    state.wars = ['DEU|GBR'];
    expect(session.issue({ type: 'diplomacy.makePeace', country: 'DEU', target: 'GBR' })).toEqual({ ok: true });
    session.advance(day);
    expect(state.wars).toEqual([]);
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' })).toEqual({ ok: false, reason: 'A truce holds with that country' });
    state.hour += peace.truceDays! * day;
    expect(session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' })).toEqual({ ok: true });
  });

  it('makes that peace in a game the computer plays', () => {
    const { state, session } = setup();
    session.aiCountries = [...everyone].sort();
    state.wars = ['BOL|PRY'];
    state.diplomacy.warSince = { 'BOL|PRY': -peace.stalemate!.days };
    session.advance(31 * day);
    expect(state.wars).toEqual([]);
  });
});

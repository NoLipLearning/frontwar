import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  formationRule,
  GameSession,
  aiLuck,
  aiRound,
  applyCommand,
  estimatePower,
  planBorderWatchOrders,
  planConstructionOrders,
  planCounterIntelOrders,
  planResearchOrders,
  planTradeOrders,
  planTrainingOrders,
  strategyOf,
  threatAtPeace,
  validateCommand,
  workshopTotals,
  type WorldMap,
} from '../src/sim';
import { RESEARCH_RULES, RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { STRATEGIES } from '../src/game/strategyBook';

// The computer opponent's smaller habits: luck, research by posture, counter-intelligence,
// border watch, threat-sized armies, anti-tank guns, clean building orders and its difficulty.

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);
const habits = strategyOf(STRATEGIES, 'DEU').habits!;

describe('the computer opponent habits', () => {
  it('has luck that is fixed for a seed and differs between seeds', () => {
    const a = newGameState(scenario, 1), b = newGameState(scenario, 1), c = newGameState(scenario, 2);
    const draws = (s: typeof a) => Array.from({ length: 20 }, (_, i) => aiLuck(s, 'DEU', `k${i}`, 1000));
    expect(draws(a)).toEqual(draws(b));
    expect(draws(a)).not.toEqual(draws(c));
    for (const v of draws(a)) expect(v >= 0 && v < 1000).toBe(true);
    delete a.aiSeed;
    expect(aiLuck(a, 'DEU', 'k', 1000)).toBe(0);
  });

  it('researches industry first in peace and weapons first in war', () => {
    const first = (posture: 'build' | 'war') => {
      const state = newGameState(scenario, 3);
      state.countries['DEU']!.research.active = [];
      state.strategy = { DEU: { posture, rival: '', since: 0 } };
      const picks = planResearchOrders(state, RESEARCH_RULES, 'DEU', undefined, habits);
      return picks.map((c) => (c.type === 'research.start' ? RESEARCH_RULES.techs.find((t) => t.id === c.tech)!.branch : ''));
    };
    const peace = first('build'), war = first('war');
    expect(peace.length).toBeGreaterThan(0);
    expect(peace.filter((b) => b === 'industry').length).toBeGreaterThan(war.filter((b) => b === 'industry').length);
    expect(war.filter((b) => b === 'land' || b === 'doctrine').length).toBeGreaterThan(peace.filter((b) => b === 'land' || b === 'doctrine').length);
  });

  it('raises counter-intelligence against a stronger bureau when it has Mandate to spare', () => {
    const state = newGameState(scenario, 3);
    state.strategy = { POL: { posture: 'prepare', rival: 'SUN', since: 0 } };
    const pol = state.countries['POL']!;
    pol.intelCounter = 1;
    state.countries['SUN']!.intelBureau = 4;
    pol.mandateMilli = 200_000;
    expect(planCounterIntelOrders(state, land, 'POL', habits)).toEqual([{ type: 'intel.budget', country: 'POL', bureau: pol.intelBureau, counter: 2 }]);
    pol.mandateMilli = 10_000;
    expect(planCounterIntelOrders(state, land, 'POL', habits)).toEqual([]);
    pol.mandateMilli = 200_000;
    pol.intelCounter = 4;
    expect(planCounterIntelOrders(state, land, 'POL', habits)).toEqual([]);
  });

  it('watches the border of a neighbour that holds a war goal on it, and trains for the threat', () => {
    const state = newGameState(scenario, 3);
    // Without its watch on strong rivals (tested below), Poland at peace and unthreatened keeps no armies on a border.
    const own = strategyOf(STRATEGIES, 'POL');
    const s = { ...own, habits: { ...own.habits!, rivalWatchMilli: 0 } };
    expect(planBorderWatchOrders(state, land, 'POL', aiRound(state, land), s)).toEqual([]);
    expect(threatAtPeace(state, 'POL', habits)).toBe(0);
    state.politics['DEU']!.warGoals.push({ target: 'POL', untilDay: 9999 });
    const orders = planBorderWatchOrders(state, land, 'POL', aiRound(state, land), s);
    expect(orders.some((c) => c.type === 'army.create')).toBe(true);
    for (const c of orders) expect(validateCommand(state, c, RULES, land).ok, JSON.stringify(c)).toBe(true);
    // Once the army stands, the next week it is turned to face the neighbour.
    for (const c of orders) applyCommand(state, c, RULES, land);
    const next = planBorderWatchOrders(state, land, 'POL', aiRound(state, land), s);
    expect(next.some((c) => c.type === 'army.front' && c.enemy === 'DEU')).toBe(true);
    const german = Object.values(state.units).filter((u) => u.owner === 'DEU').length;
    expect(threatAtPeace(state, 'POL', habits)).toBe(Math.floor((german * habits.threatShareMilli) / 1000));
    // Threatened, it trains even while the world is calm.
    state.diplomacy.alarmMilli = 0;
    const pol = state.countries['POL']!;
    pol.manpower = 2_000_000;
    pol.recruitable = 4_000_000;
    for (const kind of ['infantry_kit', 'artillery', 'support_kit']) pol.stockpile[kind] = 100_000;
    expect(planTrainingOrders(state, land, 'POL', { factories: 0, army: 0, habits }).length).toBeGreaterThan(0);
    expect(planTrainingOrders(state, land, 'POL', { factories: 0, army: 0 }).length).toBe(0);
  });

  it('at peace, watches the border of a strong rival, but not while a campaign gathers its armies', () => {
    const state = newGameState(scenario, 3);
    const s = strategyOf(STRATEGIES, 'FRA');
    expect(s.attitudes.DEU! <= (s.habits!.rivalWatchAttitude ?? -50)).toBe(true);
    const orders = planBorderWatchOrders(state, land, 'FRA', aiRound(state, land), s);
    expect(orders.some((c) => c.type === 'army.create')).toBe(true);
    for (const c of orders) applyCommand(state, c, RULES, land);
    const next = planBorderWatchOrders(state, land, 'FRA', aiRound(state, land), s);
    expect(next.some((c) => c.type === 'army.front' && c.enemy === 'DEU')).toBe(true);
    // No watch on rivals at all when the habit is off.
    const fresh = newGameState(scenario, 3);
    expect(planBorderWatchOrders(fresh, land, 'FRA', aiRound(fresh, land), { ...s, habits: { ...s.habits!, rivalWatchMilli: 0 } })).toEqual([]);
    // A campaign building up owns the armies: the watch leaves them alone.
    const gathering = [{ id: 'test', enemies: ['DEU'], buildUp: '1936-01-01' }];
    expect(planBorderWatchOrders(fresh, land, 'FRA', aiRound(fresh, land), s, gathering)).toEqual([]);
  });

  it('raises armoured and motorised formations first when the tanks and lorries are in store', () => {
    const state = newGameState(scenario, 3);
    state.politics['DEU']!.warGoals.push({ target: 'POL', untilDay: 9999 });
    const pol = state.countries['POL']!;
    pol.manpower = 2_000_000;
    pol.recruitable = 4_000_000;
    for (const kind of ['infantry_kit', 'artillery', 'support_kit']) pol.stockpile[kind] = 100_000;
    const templates = () => planTrainingOrders(state, land, 'POL', { factories: 100, army: 0, habits }).map((c) => (c.type === 'training.add' ? `${c.template}x${c.count}` : ''));
    // No tanks or lorries: infantry only.
    pol.stockpile.light_tank = 0;
    pol.stockpile.motor_transport = 0;
    expect(templates().every((t) => t.startsWith('infantry'))).toBe(true);
    // Enough tanks to start one armoured formation and no more (the rest of its kit arrives while it trains).
    const armour = formationRule(state, land, 'armour')!;
    pol.stockpile.light_tank = Math.floor((armour.equipment.light_tank! * (land.rules.training.ai!.mobileKeyShareMilli ?? 1000)) / 1000);
    pol.stockpile.motor_transport = armour.equipment.motor_transport!;
    expect(templates()[0]).toBe('armourx1');
    expect(templates().some((t) => t.startsWith('infantry'))).toBe(true);
    // Lorries to spare: motorised infantry too, at most the monthly number of each.
    pol.stockpile.light_tank = 100_000;
    pol.stockpile.motor_transport = 100_000;
    const per = land.rules.training.ai!.mobilePerMonth!;
    const both = templates();
    expect(both[0]).toBe(`armourx${per}`);
    expect(both[1]!.startsWith('motorisedx')).toBe(true);
  });

  it('trains some infantry with anti-tank guns once a threat has armour and it has the guns', () => {
    const state = newGameState(scenario, 3);
    state.politics['DEU']!.warGoals.push({ target: 'POL', untilDay: 9999 });
    const pol = state.countries['POL']!;
    pol.manpower = 2_000_000;
    pol.recruitable = 4_000_000;
    for (const kind of ['infantry_kit', 'artillery', 'support_kit']) pol.stockpile[kind] = 100_000;
    const templates = () => planTrainingOrders(state, land, 'POL', { factories: 100, army: 0, habits }).map((c) => (c.type === 'training.add' ? `${c.template}x${c.count}` : ''));
    expect(templates().every((t) => t.startsWith('infantry'))).toBe(true);
    expect(templates().some((t) => t.startsWith('infantry_at'))).toBe(false);
    pol.research.done.push('anti_tank_guns');
    const hasArmour = Object.values(state.units).some((u) => u.owner === 'DEU' && u.formation === 'armour');
    if (!hasArmour) {
      const german = Object.values(state.units).find((u) => u.owner === 'DEU')!;
      german.formation = 'armour';
    }
    expect(templates().some((t) => t.startsWith('infantry_at'))).toBe(true);
  });

  it('never gives a building order the rules would turn down', () => {
    const state = newGameState(scenario, 3);
    const totals = workshopTotals(state);
    for (const country of ['DEU', 'GBR', 'FRA', 'SUN', 'USA', 'ITA', 'JPN', 'POL', 'CHN']) {
      const orders = planConstructionOrders(state, RULES, country, totals, { land, plan: { strategy: strategyOf(STRATEGIES, country), posture: 'prepare' } });
      for (const c of orders) {
        expect(validateCommand(state, c, RULES, land).ok, `${country} ${JSON.stringify(c)}`).toBe(true);
        applyCommand(state, c, RULES, land);
      }
    }
  });

  it('goes on building at home while land won at a peace is not settled yet', () => {
    const state = newGameState(scenario, 3);
    // The Soviet Union takes Finland: good roads and free slots, but nothing may be built there yet.
    for (const id of Object.keys(state.states).filter((s) => s.startsWith('FIN-'))) {
      state.states[id]!.owner = 'SUN';
      state.states[id]!.infrastructure = 5;
      state.occupation[id] = { occupier: 'SUN', complianceMilli: 0, resistanceMilli: 0, yieldMilli: 250, annexed: true } as (typeof state.occupation)[string];
    }
    const orders = planConstructionOrders(state, RULES, 'SUN', workshopTotals(state), { land, plan: { strategy: strategyOf(STRATEGIES, 'SUN'), posture: 'prepare' } });
    expect(orders.length).toBeGreaterThan(0);
    for (const c of orders) expect(c.type === 'construction.add' && c.state.startsWith('SUN-'), JSON.stringify(c)).toBe(true);
  });

  it('lays roads, and nothing else, on land won at a peace that is not settled yet', () => {
    const state = newGameState(scenario, 3);
    const id = Object.keys(state.states).find((s) => s.startsWith('FIN-'))!;
    Object.assign(state.states[id]!, { owner: 'SUN', infrastructure: 2, slots: 20 });
    state.occupation[id] = { occupier: 'SUN', complianceMilli: 0, resistanceMilli: 0, yieldMilli: 250, annexed: true } as (typeof state.occupation)[string];
    const may = (building: 'infrastructure' | 'workshop' | 'fort') => validateCommand(state, { type: 'construction.add', country: 'SUN', state: id, building }, RULES, land).ok;
    expect([may('infrastructure'), may('workshop'), may('fort')]).toEqual([true, false, false]);
    // Not while an enemy stands on it.
    delete (state.occupation[id] as { annexed?: boolean }).annexed;
    expect(may('infrastructure')).toBe(false);
  });

  it('lays roads where its army goes hungry, and on the border of its next campaign from the day the plan names', () => {
    const state = newGameState(scenario, 3);
    const strategy = strategyOf(STRATEGIES, 'DEU');
    const roads = (campaigns?: Parameters<typeof planConstructionOrders>[4]) => planConstructionOrders(state, RULES, 'DEU', workshopTotals(state), { land, plan: { strategy, posture: 'prepare' }, ...campaigns })
      .flatMap((c) => (c.type === 'construction.add' && c.building === 'infrastructure' ? [c.state] : []));
    state.countries['DEU']!.construction = [];
    const german = Object.keys(state.states).filter((s) => state.states[s]!.owner === 'DEU');
    for (const id in state.units) if (state.units[id]!.owner === 'DEU') delete state.units[id];
    const facing = german.filter((s) => land.provincesOfState[s]!.some((p) => land.neighbours[p]!.some((n) => state.states[land.state[n]!]?.owner === 'POL')));
    for (const s of facing) state.states[s]!.infrastructure = 2;
    expect(roads()).toEqual([]);
    const plan = (day: string) => roads({ campaigns: [{ id: 'east', enemies: ['POL'], roads: day }] });
    expect(plan('1936-02-01')).toEqual([]);
    const ordered = plan('1936-01-01');
    expect(ordered.length).toBeGreaterThan(0);
    expect(ordered.length).toBeLessThanOrEqual(strategy.habits!.armyRoads!.atOnce);
    expect(ordered.every((s) => facing.includes(s))).toBe(true);
  });

  it('can make the computer stronger for the great powers it plays', () => {
    const state = newGameState(scenario, 3);
    const session = new GameSession(state, RULES, land);
    expect(session.issue({ type: 'game.setDifficulty', country: 'DEU', level: 'hard', computer: true }).ok).toBe(true);
    expect(state.handicaps?.['DEU']?.modifiers).toEqual(RULES.difficulty!.computer!['hard']);
    expect(RULES.difficulty!.computer!['hard']!.productionOutputMilli).toBeGreaterThan(0);
    expect(session.issue({ type: 'game.setDifficulty', country: 'DEU', level: 'nonsense', computer: true }).ok).toBe(false);
  });
  it('weighs a crowd of defenders and an attack from several sides as the battle does', () => {
    const state = newGameState(scenario, 1);
    const base = Object.values(state.units).find((u) => u.owner === 'DEU' && u.formation === 'infantry')!;
    const plains = Object.keys(land.terrain).map(Number).find((p) => land.terrain[p] === 'plains')!;
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...base, id: `T${i}`, province: plains }));
    const none = new Map();
    // Twenty men's worth crowded into one province defend worse than the few that fit, uncrowded.
    expect(estimatePower(state, land, many(20), plains, false, none)).toBeLessThan(estimatePower(state, land, many(6), plains, false, none));
    // Twelve attacking from three sides bring more to bear than from one.
    expect(estimatePower(state, land, many(12), plains, true, none, 3)).toBeGreaterThan(estimatePower(state, land, many(12), plains, true, none, 1));
  });
});

describe('the computer lays in ores before a war', () => {
  const setup = (posture: 'build' | 'prepare', chromium: number) => {
    const state = newGameState(scenario);
    const de = state.countries.DEU!;
    de.production = [{ equipment: 'medium_tank', arsenals: 2, efficiencyMilli: 500, progressMilli: 0 }];
    de.trades = [];
    de.resourceStock = { ...de.resourceStock, chromium };
    state.strategy = { ...(state.strategy ?? {}), DEU: { ...(state.strategy?.DEU ?? {}), posture } as never };
    return state;
  };
  const bought = (state: ReturnType<typeof setup>) => planTradeOrders(state, RULES, 'DEU').filter((c) => c.type === 'trade.buy' && c.resource === 'chromium').reduce((n, c) => n + (c as { tonnesDaily: number }).tonnesDaily, 0);
  it('buys beyond the daily shortfall while preparing, and only the shortfall otherwise', () => {
    const calm = bought(setup('build', 0));
    expect(calm).toBeGreaterThan(0);
    expect(bought(setup('prepare', 0))).toBeGreaterThan(calm);
  });
  it('ends the extra deal once the store is full', () => {
    const state = setup('prepare', 10_000_000);
    state.countries.DEU!.trades = [{ resource: 'chromium', seller: 'TUR', tonnesDaily: 100000 }];
    const orders = planTradeOrders(state, RULES, 'DEU');
    expect(orders.some((c) => c.type === 'trade.cancel' && c.index === 0)).toBe(true);
  });
});

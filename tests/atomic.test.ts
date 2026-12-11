import { describe, expect, it } from 'vitest';
import airJson from '../data/rules/air.json';
import economyJson from '../data/rules/economy.json';
import landJson from '../data/rules/land.json';
import researchJson from '../data/rules/research.json';
import terrainJson from '../data/rules/terrain.json';
import { researchText } from '../src/ui/lang/research.en';
import {
  GameSession, STATE_VERSION, atomicInterceptMilli, buildLandData, checkAtomicStrike, createInitialState, loadGame, planAtomicOrders, planEconomyOrders,
  planResearchOrders, saveGame,
  type AirRules, type EconomyRules, type GameState, type LandRules, type ResearchRules, type TerrainRules, type WorldMap,
} from '../src/sim';

const AIR = airJson as unknown as AirRules;
const RESEARCH = researchJson as unknown as ResearchRules;
const RULES = { ...(economyJson as unknown as EconomyRules), research: RESEARCH };

/** Three states in a row, each one province: A (west), B (middle, 214 km off), C (far east, 2,000 km off). */
function world(): WorldMap {
  const province = (id: number, state: string, neighbours: number[]) => ({ id, state, x: id * 10, y: 10, area: 10, coastal: false, neighbours, terrain: 'plains' as const, rivers: [], km: neighbours.map(() => 100), sea: 0 });
  return {
    note: '', borders: '', width: 100, height: 100, projection: { type: 'miller', latTop: 84 },
    countries: [{ id: 'AAA', name: 'A', colour: [1, 2, 3] }, { id: 'BBB', name: 'B', colour: [4, 5, 6] }],
    states: [
      { id: 'A-1', name: 'West', country: 'AAA', provinces: [1], builtUp: 0, lon: 1000, lat: 5000 },
      { id: 'B-1', name: 'Middle', country: 'BBB', provinces: [2], builtUp: 0, lon: 1300, lat: 5000 },
      { id: 'B-2', name: 'Far', country: 'BBB', provinces: [3], builtUp: 0, lon: 4000, lat: 5000 },
    ],
    provinces: [province(1, 'A-1', [2]), province(2, 'B-1', [1, 3]), province(3, 'B-2', [2])],
    seas: [],
  } as unknown as WorldMap;
}

function setup(wings: { owner: string; type: string; planes: number; base: string }[], air: AirRules = AIR) {
  const land = buildLandData(world(), landJson as unknown as LandRules, terrainJson as unknown as TerrainRules, undefined, air);
  const state = createInitialState({
    seed: 3,
    countries: [{ id: 'AAA', name: 'A' }, { id: 'BBB', name: 'B' }],
    states: [
      { id: 'A-1', owner: 'AAA', workshops: 10, arsenals: 30, infrastructure: 5, slots: 50 },
      { id: 'B-1', owner: 'BBB', workshops: 10, arsenals: 4, infrastructure: 5, slots: 20 },
      { id: 'B-2', owner: 'BBB', workshops: 20, arsenals: 20, infrastructure: 5, slots: 50 },
    ],
    units: [{ owner: 'BBB', formation: 'infantry', province: 2 }],
    airfields: [{ state: 'A-1', level: 5 }, { state: 'B-1', level: 5 }],
    wings,
  });
  return { land, state, session: new GameSession(state, RULES, land) };
}

const wingsOf = (state: GameState, owner: string, type: string) => Object.keys(state.wings).sort().filter((id) => state.wings[id]!.owner === owner && state.wings[id]!.type === type);

describe('research to 1950', () => {
  it('runs from 1934 to 1950 and no further, with 164 technologies', () => {
    expect(RESEARCH.techs.length).toBe(164);
    expect(Math.max(...RESEARCH.techs.map((t) => t.year))).toBe(1950 - 1);
    expect(RESEARCH.techs.filter((t) => t.year >= 1944 && ['atomic_bomb', 'jet_fighter_2', 'jet_bomber', 'light_tank_7', 'transistors'].includes(t.id)).length).toBe(5);
  });

  it('gives every technology a name on screen', () => {
    for (const tech of RESEARCH.techs) expect(researchText[`tech.${tech.id}`], tech.id).toBeTruthy();
  });

  it('has the United States put the atomic bomb first once it can start it', () => {
    const { state } = setup([]);
    state.countries.AAA!.id = 'USA';
    state.countries.USA = state.countries.AAA!;
    const research = state.countries.USA.research;
    research.done = RESEARCH.techs.filter((t) => t.year <= 1943 && !t.path).map((t) => t.id).concat(['nuclear_physics']).sort();
    const picks = planResearchOrders(state, RESEARCH, 'USA', { USA: 100 });
    expect(picks[0]).toMatchObject({ type: 'research.start', tech: 'atomic_research' });
  });
});

describe('building atomic bombs', () => {
  it('is refused until the atomic bomb is researched', () => {
    const { session, state } = setup([]);
    expect(session.issue({ type: 'production.addLine', country: 'AAA', equipment: 'atomic_bomb' })).toEqual({ ok: false, reason: 'Research it first, or make it under licence' });
    state.countries.AAA!.research.done.push('atomic_bomb');
    expect(session.issue({ type: 'production.addLine', country: 'AAA', equipment: 'atomic_bomb' }).ok).toBe(true);
  });

  it('takes a long time: one bomb is the work of about 44 bombers', () => {
    expect(RULES.equipment.atomic_bomb!.costMilli).toBe(1_500_000);
    expect(Math.round(RULES.equipment.atomic_bomb!.costMilli / RULES.equipment.bomber!.costMilli)).toBe(44);
  });

  it('has the computer spare a tenth of its Arsenals for bombs once it can, and not before', () => {
    const { session, state } = setup([]);
    for (const c of planEconomyOrders(state, 'AAA', undefined, RULES)) session.issue(c);
    expect(state.countries.AAA!.production.map((l) => [l.equipment, l.arsenals])).toEqual([['infantry_kit', 20], ['artillery', 7], ['support_kit', 3]]);
    expect(planEconomyOrders(state, 'AAA', undefined, RULES)).toEqual([]);
    state.countries.AAA!.research.done.push('atomic_bomb');
    for (const c of planEconomyOrders(state, 'AAA', undefined, RULES)) expect(session.issue(c).ok).toBe(true);
    expect(state.countries.AAA!.production.map((l) => [l.equipment, l.arsenals])).toEqual([['infantry_kit', 17], ['artillery', 7], ['support_kit', 3], ['atomic_bomb', 3]]);
    expect(planEconomyOrders(state, 'AAA', undefined, RULES)).toEqual([]);
  });
});

describe('atomic strikes', () => {
  const armed = () => {
    const s = setup([{ owner: 'AAA', type: 'bomber', planes: 100, base: 'A-1' }, { owner: 'AAA', type: 'fighter', planes: 100, base: 'A-1' }, { owner: 'BBB', type: 'fighter', planes: 50, base: 'B-1' }]);
    s.state.countries.AAA!.stockpile.atomic_bomb = 2;
    return s;
  };

  it('needs a war, a bomb, a big enough bomber wing and a target in range', () => {
    const { state, land, session } = armed();
    const [bomber] = wingsOf(state, 'AAA', 'bomber') as [string];
    const [fighter] = wingsOf(state, 'AAA', 'fighter') as [string];
    expect(checkAtomicStrike(state, land, 'AAA', bomber, 'B-1')).toMatch(/at war/);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    expect(checkAtomicStrike(state, land, 'AAA', bomber, 'B-1')).toBe('');
    expect(checkAtomicStrike(state, land, 'AAA', fighter, 'B-1')).toMatch(/cannot carry/);
    expect(checkAtomicStrike(state, land, 'AAA', bomber, 'B-2')).toMatch(/out of range/);
    expect(checkAtomicStrike(state, land, 'AAA', bomber, 'A-1')).toMatch(/at war/);
    expect(checkAtomicStrike(state, land, 'BBB', bomber, 'B-1')).toMatch(/No such air wing/);
    state.wings[bomber]!.planes = 9;
    expect(checkAtomicStrike(state, land, 'AAA', bomber, 'B-1')).toMatch(/at least 10/);
    state.wings[bomber]!.planes = 100;
    state.countries.AAA!.stockpile.atomic_bomb = 0;
    expect(session.issue({ type: 'wing.atomicStrike', country: 'AAA', wing: bomber, target: 'B-1' })).toEqual({ ok: false, reason: 'There is no atomic bomb in store' });
  });

  it('wrecks half the industry, aircraft and army in the state when it gets through', () => {
    const { state, session } = armed();
    const [bomber] = wingsOf(state, 'AAA', 'bomber') as [string];
    const [defender] = wingsOf(state, 'BBB', 'fighter') as [string];
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    state.states['B-1']!.population = 1_000_000;
    // No enemy aircraft fly over B-1, so nothing can stop it.
    expect(session.issue({ type: 'wing.atomicStrike', country: 'AAA', wing: bomber, target: 'B-1' }).ok).toBe(true);
    expect(state.countries.AAA!.stockpile.atomic_bomb).toBe(1);
    // A tenth of the people of the state are killed.
    expect(state.states['B-1']!.population).toBe(900_000);
    expect(state.states['B-1']).toMatchObject({ workshops: 5, arsenals: 2, infrastructure: 3 });
    expect(state.airfields['B-1']).toBe(2);
    expect(state.wings[defender]!.planes).toBe(25);
    const unit = Object.values(state.units)[0]!;
    expect(unit.strengthMilli).toBe(500);
    expect(unit.organisationMilli).toBe(0);
    expect(state.states['B-2']).toMatchObject({ workshops: 20, arsenals: 20, infrastructure: 5 });
    expect(state.atomicStrikes).toEqual([{ hour: 0, country: 'AAA', victim: 'BBB', state: 'B-1', hit: true }]);
  });

  it('can be stopped by enemy aircraft over the target, at most 60% of the time, and then costs the bomb and bombers', () => {
    const { state, land, session } = armed();
    const [bomber] = wingsOf(state, 'AAA', 'bomber') as [string];
    const [defender] = wingsOf(state, 'BBB', 'fighter') as [string];
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    expect(atomicInterceptMilli(state, land, 'AAA', state.wings[bomber]!, 'B-1')).toBe(0);
    session.issue({ type: 'wing.mission', country: 'BBB', wing: defender, mission: 'superiority', target: 'B-1' });
    // 50 fighters (air attack 500) against 100 bombers (air attack 200): 714 thousandths, capped at 600.
    expect(atomicInterceptMilli(state, land, 'AAA', state.wings[bomber]!, 'B-1')).toBe(600);
    let stopped = 0, hit = 0;
    for (let i = 0; i < 40; i++) {
      state.countries.AAA!.stockpile.atomic_bomb = 1;
      state.wings[bomber]!.planes = 100;
      state.wings[defender]!.planes = 50;
      state.states['B-1']!.workshops = 10;
      session.issue({ type: 'wing.atomicStrike', country: 'AAA', wing: bomber, target: 'B-1' });
      const last = state.atomicStrikes[state.atomicStrikes.length - 1]!;
      if (last.hit) { hit++; expect(state.states['B-1']!.workshops).toBe(5); }
      else { stopped++; expect(state.states['B-1']!.workshops).toBe(10); expect(state.wings[bomber]!.planes).toBe(70); }
      expect(state.countries.AAA!.stockpile.atomic_bomb).toBe(0);
    }
    expect(stopped).toBeGreaterThan(10);
    expect(hit).toBeGreaterThan(5);
    // Only the latest strikes are kept.
    expect(state.atomicStrikes.length).toBe(AIR.atomic!.maxRecord);
  });

  it('is aimed by the computer at the most industrial enemy state in reach', () => {
    const { state, land, session } = armed();
    expect(planAtomicOrders(state, land, 'AAA')).toEqual([]);
    session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
    const [bomber] = wingsOf(state, 'AAA', 'bomber') as [string];
    // B-2 has more industry but is out of reach.
    expect(planAtomicOrders(state, land, 'AAA')).toEqual([{ type: 'wing.atomicStrike', country: 'AAA', wing: bomber, target: 'B-1' }]);
    state.countries.AAA!.stockpile.atomic_bomb = 0;
    expect(planAtomicOrders(state, land, 'AAA')).toEqual([]);
  });

  it('replays to the same game and survives a save', () => {
    const play = () => {
      const s = armed();
      s.session.aiCountries = ['AAA', 'BBB'];
      s.session.issue({ type: 'diplomacy.declareWar', country: 'AAA', target: 'BBB' });
      s.session.advance(24 * 3);
      return s;
    };
    const a = play(), b = play();
    expect(a.state.atomicStrikes.length).toBeGreaterThan(0);
    expect(a.session.fingerprint()).toBe(b.session.fingerprint());
    expect(loadGame(saveGame(a.state))).toEqual(a.state);
  });

  it('gives a save from before atomic strikes an empty record', () => {
    const { state } = setup([]);
    const old = JSON.parse(saveGame(state));
    old.version = 11;
    old.state.version = 11;
    delete old.state.atomicStrikes;
    const loaded = loadGame(JSON.stringify(old));
    expect(loaded.version).toBe(STATE_VERSION);
    expect(loaded.atomicStrikes).toEqual([]);
  });
});

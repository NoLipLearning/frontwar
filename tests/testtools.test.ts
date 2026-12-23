import { describe, expect, it } from 'vitest';
import { RULES } from '../src/game/setup';
import { checkInvariants, currentBattles, saveGame, stepHour } from '../src/sim';
import { parseSide, vary } from '../tools/battle';
import { fightMany, fightOnce, findGround, setUpBattle, type LabResult, type LabScenario } from '../tools/lib/battle-lab';
import { senseChecks, type LabBook } from '../tools/lib/battle-report';
import { pinpointAlarm } from '../tools/lib/game-run';
import { MetricsRecorder } from '../tools/lib/metrics';
import { percentile, shareRange, toCsv } from '../tools/lib/numbers';
import { runJobs } from '../tools/lib/parallel';
import { compareFigures, figuresFromRows } from '../tools/lib/summary';
import { computerGame, loadWorld, readJson } from '../tools/lib/world';

const world = loadWorld();
const book = readJson('data/lab/battles.json') as LabBook;
const battle = (id: string) => book.battles.find((b) => b.id === id)!;

describe('battle lab', () => {
  it('finds ground for every standard battle and knows every design in it', () => {
    const ids = new Set<string>();
    for (const s of book.battles) {
      expect(ids.has(s.id), `battle ID ${s.id} is used twice`).toBe(false);
      ids.add(s.id);
      const ground = findGround(world, s);
      expect(world.land.terrain[ground.target]).toBe(s.terrain);
      expect(ground.from.length).toBe(s.attackFrom ?? 1);
      const { attackers, defenders } = setUpBattle(world, s, ground, 1);
      expect(attackers.every((u) => u.path[0] === ground.target), `${s.id}: the attack was not ordered`).toBe(true);
      expect(defenders.length).toBeGreaterThan(0);
    }
    for (const s of book.battles) for (const other of [s.harderThan, s.easierThan]) if (other) expect(ids.has(other), `${s.id} is compared with unknown battle ${other}`).toBe(true);
  });

  it('the side that loses a battle takes the heavier losses, and both sides draw their fortunes', () => {
    const s = battle('inf-3v1-plains');
    const ground = findGround(world, s);
    for (const seed of [1, 2, 3]) {
      const run = fightOnce(world, s, ground, seed);
      expect(run.winner).toBe('attacker');
      expect(run.defenderLoss).toBeGreaterThan(run.attackerLoss * 2);
    }
    const { state } = setUpBattle(world, s, ground, 5);
    let seen: [number, number, number] | undefined;
    for (let h = 0; h < 24 * 20 && !seen; h++) {
      stepHour(state, [], RULES, world.land);
      seen = state.fortunes?.[ground.target];
    }
    const most = world.land.rules.combat.fortune!.milli;
    expect(seen).toBeDefined();
    expect(Math.abs(seen![1])).toBeLessThanOrEqual(most);
    expect(Math.abs(seen![2])).toBeLessThanOrEqual(most);
    expect(seen![0]).toBe(state.hour - 1 + world.land.rules.combat.fortune!.hours);
    expect(currentBattles(state, world.land).find((b) => b.province === ground.target)?.attackers.fortuneMilli).toBe(seen![1]);
    // When the fighting is over the fortunes are forgotten.
    for (let h = 0; h < 24 * 40; h++) stepHour(state, [], RULES, world.land);
    expect(state.fortunes).toBeUndefined();
    expect(checkInvariants(state, RULES, world.land)).toEqual([]);
  });

  it('an even match can go either way', () => {
    const s = battle('even-match');
    const result = fightMany(world, s, 40);
    expect(result.winShare).toBeGreaterThan(0.1);
    expect(result.winShare).toBeLessThan(0.9);
  });

  it('fights the same battle the same way from the same seed, and differently from another', () => {
    const s = battle('inf-2v1-plains');
    const ground = findGround(world, s);
    expect(fightOnce(world, s, ground, 7)).toEqual(fightOnce(world, s, ground, 7));
    const hours = new Set(Array.from({ length: 12 }, (_, i) => fightOnce(world, s, ground, i + 1).hours));
    expect(hours.size).toBeGreaterThan(1);
  });

  it('measures what the rules say: numbers win, and a river makes it harder', () => {
    const one = fightMany(world, battle('inf-1v1-plains'), 10);
    const three = fightMany(world, battle('inf-3v1-plains'), 10);
    const river = fightMany(world, battle('inf-3v1-river'), 10);
    expect(one.winShare).toBe(0);
    expect(three.winShare).toBe(1);
    expect(three.margin).toBeGreaterThan(one.margin);
    expect(river.margin).toBeLessThan(three.margin);
    expect(river.opening!.attackers.lines[0]!.riverMilli).toBeLessThan(0);
    expect(three.attackerWins + three.defenderWins + three.draws).toBe(10);
  });

  it('lists a sense check that does not hold', () => {
    const result = (id: string, margin: number): LabResult => ({ ...fightMany(world, battle(id), 1), margin });
    const checks = senseChecks(book, [result('inf-3v1-plains', 0.2), result('inf-3v1-river', 0.6)]);
    expect(checks.find((c) => c.id === 'inf-3v1-river')!.holds).toBe(false);
    expect(checks.find((c) => c.id === 'inf-3v1-plains')!.holds).toBe(true);
  });

  it('reads a side and a sweep from the command line', () => {
    expect(parseSide('DEU:infantry=3,armour:experience=80:tech=1940')).toEqual({ country: 'DEU', formations: { infantry: 3, armour: 1 }, experiencePercent: 80, techYear: 1940 });
    expect(() => parseSide('DEU')).toThrow();
    const base: LabScenario = battle('inf-3v1-plains');
    expect(vary(base, 'attackers', '5').attacker.formations).toEqual({ infantry: 5 });
    expect(vary(base, 'forts', '2').forts).toBe(2);
    expect(() => vary(base, 'colour', 'red')).toThrow();
  });
});

describe('numbers for reports', () => {
  it('gives a range for a share that stays sensible at none and at all', () => {
    const none = shareRange(0, 30);
    expect(none.low).toBe(0);
    expect(none.high).toBeGreaterThan(0.08);
    expect(none.high).toBeLessThan(0.15);
    expect(shareRange(30, 30).high).toBe(1);
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
  });

  it('writes CSV with awkward text quoted', () => {
    expect(toCsv([{ a: 1, b: 'x,y' }, { a: 2, b: 'say "hi"' }])).toBe('a,b\n1,"x,y"\n2,"say ""hi"""\n');
  });

  it('lists only figures that really moved', () => {
    const changes = compareFigures({ a: 100, b: 100, c: 3, d: 5 }, { a: 105, b: 150, c: 4, e: 1 });
    expect(changes.map((c) => c.key).sort()).toEqual(['b', 'd', 'e']);
  });

  it('sums flows over a year and takes stocks from its last month', () => {
    const row = (date: string, formations: number, made: number) => ({ seed: 1, date, country: 'DEU', formations, equipmentMade: made });
    const figures = figuresFromRows([row('1939-11-30', 10, 5), row('1939-12-30', 12, 7), row('1940-01-29', 20, 1)], ['DEU']);
    expect(figures['DEU.1939.formations']).toBe(12);
    expect(figures['DEU.1939.equipmentMade']).toBe(12);
    expect(figures['DEU.1940.formations']).toBe(20);
  });
});

describe('watching a game', () => {
  it('counts what is made and lost without changing the game', () => {
    // A week: Poland may fall within two weeks in some games (five in 1939), and a fallen country has no row.
    const plain = computerGame(world, 5, '1939');
    plain.advance(7 * 24);
    const session = computerGame(world, 5, '1939');
    const recorder = new MetricsRecorder(session, world.land, 5, { countries: ['DEU', 'POL'] });
    recorder.start();
    session.advance(7 * 24);
    recorder.sample();
    recorder.stop();
    expect(session.fingerprint()).toBe(plain.fingerprint());
    const germany = recorder.rows.find((r) => r.country === 'DEU')!;
    expect(germany.equipmentMade).toBeGreaterThan(0);
    expect(germany.battleHours).toBeGreaterThan(0);
    expect(germany.orders).toBeGreaterThan(0);
    expect(recorder.rows.map((r) => r.country).sort()).toEqual(['DEU', 'POL']);
    expect(Object.keys(recorder.detail.DEU!).length).toBe(1);
  }, 120_000);

  it('passes every sanity alarm every day of the first weeks of the war', () => {
    const session = computerGame(world, 2, '1939');
    for (let day = 0; day < 21; day++) {
      session.advance(24);
      expect(checkInvariants(session.state, RULES, world.land), `day ${day + 1}`).toEqual([]);
    }
  }, 120_000);

  it('finds the day a sanity alarm first rings', () => {
    const session = computerGame(world, 1, '1936');
    const wing = Object.values(session.state.wings)[0]!;
    wing.planes = wing.size + 5;
    const found = pinpointAlarm(world, saveGame(session.state), 'over-strength', 3);
    expect(found?.day).toBe('1936-01-01');
    expect(found?.detail).toContain(wing.id);
    expect(pinpointAlarm(world, saveGame(computerGame(world, 1, '1936').state), 'over-strength', 2)).toBeNull();
  }, 60_000);

  it('raises the new alarms for broken bookkeeping', () => {
    const state = computerGame(world, 1, '1936').state;
    const [first, second] = Object.keys(state.units);
    state.marching = [second!, first!];
    const owned = Object.keys(state.states)[0]!;
    state.control[world.land.provincesOfState[owned]![0]!] = state.states[owned]!.owner;
    state.countries.DEU!.research.done.reverse();
    const support = state.politics.FRA!.popularity;
    support[Object.keys(support)[0]!]! += 7;
    const codes = new Set(checkInvariants(state, RULES, world.land).map((a) => a.code));
    for (const code of ['out-of-order', 'stale-control', 'bad-politics']) expect(codes).toContain(code);
  });
});

describe('parallel games', () => {
  it('runs jobs in their own processes and returns results in order', async () => {
    const scenario = (id: string) => ({ kind: 'battles', label: id, params: { scenarios: [battle(id)], runs: 2, seed: 1 } });
    const results = await runJobs<LabResult[]>([scenario('inf-1v1-plains'), scenario('inf-3v1-plains')], 2, () => {});
    expect(results.map((r) => r[0]!.scenario.id)).toEqual(['inf-1v1-plains', 'inf-3v1-plains']);
    expect(results[1]![0]!.winShare).toBe(1);
    expect(results[1]![0]!.winShare).toBe(fightMany(world, battle('inf-3v1-plains'), 2).winShare);
  }, 120_000);
});

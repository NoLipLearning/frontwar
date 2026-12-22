import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, HOURS_PER_DAY, constructionSpeed, decisionCheck, economyLedger, enemyHeld, freeSlots, mandateFlow, resourceFlows, startCondition, takeDecision } from '../src/sim';
import { INTEL_RULES, LAND_RULES, POLITICS_RULES, RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { en } from '../src/ui/lang/en';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(read('public/map/world.json'), scenario);
const start = () => new GameSession(newGameState(scenario, 5), RULES, land);

describe('the figures the screens give', () => {
  it('the Mandate a day, cause by cause, is what the day really brings', () => {
    const session = start();
    const state = session.state;
    state.countries.DEU!.intelBureau = 2;
    state.countries.DEU!.mandateMilli = 50_000;
    startCondition(state, 'DEU', 'test', { dailyMandateMilli: 300 }, -1, 10);
    const flow = mandateFlow(state, POLITICS_RULES, INTEL_RULES, 'DEU');
    expect(flow.parts.map((p) => p.key)).toEqual(expect.arrayContaining(['base', 'condition', 'intel']));
    session.advance(HOURS_PER_DAY);
    expect(state.countries.DEU!.mandateMilli - 50_000).toBe(flow.totalMilli);
  });

  it('raw materials count what is bought and sold', () => {
    const session = start();
    const state = session.state;
    state.countries.ITA!.trades = [{ resource: 'coal', seller: 'GBR', tonnesDaily: 3000 }];
    const coal = (id: string) => resourceFlows(state, RULES, id, land).find((r) => r.resource === 'coal')!;
    expect(coal('ITA').boughtDaily).toBe(3000);
    expect(coal('GBR').soldDaily).toBe(3000);
    expect(coal('ITA').netDaily).toBe(coal('ITA').outputDaily + 3000 - coal('ITA').needDaily);
  });

  it('construction speed includes the peacetime slowdown', () => {
    const state = start().state;
    expect(constructionSpeed(state, RULES, 'DEU').peaceSlowMilli).toBeLessThan(0);
    expect(economyLedger(state, RULES, 'DEU').peaceSlowMilli).toBe(constructionSpeed(state, RULES, 'DEU').peaceSlowMilli);
  });

  it('a Shipyard decision builds on a coast, and never takes Mandate for nothing', () => {
    const state = start().state;
    state.countries.DEU!.mandateMilli = 500_000;
    const check = decisionCheck(state, land, 'DEU', 'expand_shipyards');
    expect(check.ok).toBe(true);
    const coastal = (id: string) => (land.provincesOfState[id] ?? []).some((p) => land.seaOf[p]! > 0);
    const before = Object.fromEntries(Object.entries(state.states).map(([id, s]) => [id, s.shipyards ?? 0]));
    takeDecision(state, land, 'DEU', (check as { ok: true; rule: never }).rule);
    const grew = Object.keys(state.states).filter((id) => (state.states[id]!.shipyards ?? 0) > before[id]!);
    expect(grew).toHaveLength(1);
    expect(coastal(grew[0]!)).toBe(true);
    // No room on any coast: refused, so nothing is paid.
    delete state.events;
    for (const id in state.states) if (state.states[id]!.owner === 'DEU' && coastal(id) && !enemyHeld(state, id)) state.states[id]!.workshops += Math.max(0, freeSlots(state, id));
    expect(decisionCheck(state, land, 'DEU', 'expand_shipyards')).toMatchObject({ ok: false, reason: 'No coastal state of yours has room for it' });
  });

  it('a queued goal that cannot start is recorded as dropped', () => {
    const session = start();
    const book = RULES.agendas!;
    const tree = book.trees[book.countries.DEU ?? 'generic']!;
    const first = tree.goals.find((g) => !g.requires && !g.available && !g.exclusive)!;
    const waits = tree.goals.find((g) => !g.requires && g.id !== first.id && g.available?.some((c) => c.type === 'fromYear' && c.year > 1937));
    if (!waits) throw new Error('no goal that must wait');
    session.issue({ type: 'agenda.pick', country: 'DEU', goal: first.id });
    expect(session.issue({ type: 'agenda.pick', country: 'DEU', goal: waits.id })).toEqual({ ok: true });
    session.advance(HOURS_PER_DAY * (first.days + 1));
    expect(session.state.agendas.DEU!.skipped?.map((s) => s.goal)).toContain(waits.id);
  });

  it('every battalion and company has a name', () => {
    for (const id of [...Object.keys(LAND_RULES.battalions), ...Object.keys(LAND_RULES.support)]) expect(en, id).toHaveProperty([`part.${id}`]);
  });
});

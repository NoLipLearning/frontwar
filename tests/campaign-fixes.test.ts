import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import { applyWorldEffect } from '../src/sim/effects';
import { applyTreatyCommand, dailyTreaties, validateTreatyCommand } from '../src/sim/treaties';
import { validatePoliticsCommand } from '../src/sim/politics';
import { dailyIntel, intelCostMilli } from '../src/sim/intel';
import { dailyPolitics } from '../src/sim/politics';
import { dailyEvents, hourOfDate, openWar, syncWars, type WorldMap } from '../src/sim';
import { mergeNews } from '../src/ui/mergeNews';
import { shownTree } from '../src/ui/AgendaPanel';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(read('public/map/world.json') as WorldMap, scenario);
const start = () => newGameState(scenario);
const day = 24;

describe('a guarantee in a person\'s name', () => {
  const effect = { type: 'guarantee' as const, by: 'GBR', of: 'POL' };
  const ask = () => {
    const state = start();
    state.players = ['GBR'];
    applyWorldEffect(state, { rules: RULES }, 'POL', effect);
    return state;
  };

  it('is only asked for, and given when they accept', () => {
    const state = ask();
    expect(state.diplomacy.guarantees).not.toContain('GBR>POL');
    const answer = { type: 'treaty.answerGuarantee' as const, country: 'GBR', from: 'POL', accept: true };
    expect(validateTreatyCommand(state, RULES.politics, answer)).toEqual({ ok: true });
    applyTreatyCommand(state, RULES.politics!, answer);
    expect(state.diplomacy.guarantees).toContain('GBR>POL');
    expect(state.diplomacy.guaranteeOffers).toBeUndefined();
  });

  it('lapses with no guarantee when left unanswered', () => {
    const state = ask();
    state.hour += 31 * day;
    dailyTreaties(state);
    expect(state.diplomacy.guaranteeOffers).toBeUndefined();
    expect(state.diplomacy.guarantees).not.toContain('GBR>POL');
  });

  it('is given at once when the person chose it, or nobody plays the guarantor', () => {
    const chosen = start();
    chosen.players = ['GBR'];
    applyWorldEffect(chosen, { rules: RULES }, 'GBR', effect);
    expect(chosen.diplomacy.guarantees).toContain('GBR>POL');
    const computer = start();
    applyWorldEffect(computer, { rules: RULES }, 'POL', effect);
    expect(computer.diplomacy.guarantees).toContain('GBR>POL');
    expect(computer.diplomacy.guaranteeOffers).toBeUndefined();
  });
});

describe('story events', () => {
  const fired = (date: string, set: (s: ReturnType<typeof start>) => void) => {
    const state = start();
    state.hour = hourOfDate(date);
    set(state);
    dailyEvents(state, land, RULES);
    return state.events!.pending.map((p) => p.event);
  };
  const war = (s: ReturnType<typeof start>, a: string, b: string) => { openWar(s, a, b, 'leader', true); syncWars(s); };

  it('do not replace a Prime Minister who is no longer there', () => {
    const atWar = (s: ReturnType<typeof start>) => { war(s, 'DEU', 'GBR'); s.politics.GBR!.headOfGovernment = 'Neville Chamberlain'; };
    expect(fired('1940-05-10', atWar)).toContain('churchill');
    expect(fired('1940-05-10', (s) => { atWar(s); s.politics.GBR!.headOfGovernment = 'Oswald Mosley'; })).not.toContain('churchill');
  });

  it('wait for France to be out before Britain is alone', () => {
    const set = (s: ReturnType<typeof start>) => { war(s, 'CHN', 'JPN'); war(s, 'DEU', 'GBR'); };
    expect(fired('1940-07-18', (s) => { set(s); war(s, 'DEU', 'FRA'); })).not.toContain('burma_road');
    expect(fired('1940-07-18', set)).toContain('burma_road');
  });

  it('call out the little ships only for an army in an invaded France', () => {
    expect(fired('1940-05-26', (s) => { war(s, 'DEU', 'GBR'); war(s, 'DEU', 'FRA'); })).not.toContain('little_ships');
  });
});

describe('intelligence upkeep', () => {
  it('is paid out of the day\'s Mandate, so an empty store does not close the bureau', () => {
    const state = start();
    const c = state.countries.GBR!;
    Object.assign(c, { mandateMilli: 0, intelBureau: 5, intelCounter: 5 });
    // The order of the daily round (tick.ts): politics pays the Mandate, then intelligence charges it.
    dailyPolitics(state, RULES.politics!);
    expect(c.mandateMilli).toBeGreaterThanOrEqual(intelCostMilli(land.intel!, 5, 5));
    dailyIntel(state, land.intel!);
    expect([c.intelBureau, c.intelCounter]).toEqual([5, 5]);
  });
});

describe('asking to join a faction', () => {
  it('is closed to a conquered country unless it governs from exile', () => {
    const state = start();
    state.diplomacy.factions.F1 = { id: 'F1', name: 'Allies', leader: 'GBR', members: ['GBR'] };
    for (const id in state.states) if (state.states[id]!.owner === 'POL') state.states[id]!.owner = 'DEU';
    for (const id in state.units) if (state.units[id]!.owner === 'POL') delete state.units[id];
    const ask = () => validatePoliticsCommand(state, RULES.politics, { type: 'diplomacy.askToJoin', country: 'POL', faction: 'F1' });
    expect(ask()).toEqual({ ok: false, reason: 'A conquered country with no land or army cannot join a faction' });
    state.diplomacy.exiles = { POL: 'GBR' };
    expect(ask()).toEqual({ ok: true });
  });
});

describe('news of joining a war', () => {
  it('is one line a day however many wars were joined', () => {
    const e = { day: 1, kind: 'joinedWar' as const, a: 'JPN', b: 'DEU' };
    expect(mergeNews([{ ...e, detail: 'GBR' }, { ...e, detail: 'FRA' }, { ...e, day: 2, detail: 'FRA' }]).map((x) => x.detail)).toEqual(['GBR,FRA', 'FRA']);
  });
});

describe('the shared dominion Agenda', () => {
  it('shows each country only the goals for its own ground', () => {
    const state = start();
    const ids = shownTree(RULES.agendas!.trees.dominion!, state, 'AUS').goals.map((g) => g.id);
    expect(ids).toContain('dom_newcastle_steel');
    expect(ids).not.toContain('dom_prairie_oil');
    expect(ids).not.toContain('dom_dairy');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  conflictsOf,
  joinWar,
  openWar,
  makePeaceBetween,
  buildLandData,
  createInitialState,
  hourOfDate,
  shareLost,
  capitalHeld,
  surrenderTable,
  askedFirst,
  type EconomyRules,
  type PeaceRules,
  type EventsData,
  type LandRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';
import { hasEventText } from '../src/ui/lang/events.en';
import { factionOf, neutral, planWarEntries } from '../src/sim/politics';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const events = read('data/rules/events.json') as EventsData;
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules);
land.events = events;
land.politicsRules = { ...read('data/rules/politics.json'), ai: read('data/rules/diplomacy-ai.json') };
const start = () => createInitialState({ seed: 9, countries: scenario.countries, states: scenario.states, units: scenario.units });
const ownerOf = (state: ReturnType<typeof start>, id: string) => state.states[id]!.owner;
const day = (date: string) => hourOfDate(date);

describe('events', () => {
  it('counts dates in whole hours from 1 January 1936', () => {
    expect(hourOfDate('1936-01-01')).toBe(0);
    expect(hourOfDate('1936-03-07')).toBe(66 * 24);
    expect(hourOfDate('1937-01-01')).toBe(366 * 24);
  });

  it('have text for every event, option and decision, and only known countries and states', () => {
    const known = (c: string) => c === '@' || scenario.countries.some((x: { id: string }) => x.id === c.replace(/_R$/, ''));
    const missing: string[] = [];
    const need = (key: string) => { if (!hasEventText(key)) missing.push(key); };
    for (const e of events.events) {
      need(`event.${e.id}.title`);
      need(`event.${e.id}.text`);
      for (const o of e.options) need(`event.${e.id}.${o.id}`);
      for (const c of [e.country, ...(e.exists ?? []), ...(e.atWar ?? []).flat(), ...(e.atPeace ?? []).flat()]) expect(known(c), `${e.id}: ${c}`).toBe(true);
      for (const s of e.owns ?? []) expect(scenario.states.some((x: { id: string; owner: string }) => x.id === s && x.owner === e.country), `${e.id}: ${s}`).toBe(true);
      for (const [s, c] of e.ownedBy ?? []) expect(scenario.states.some((x: { id: string }) => x.id === s) && known(c), `${e.id}: ${s}`).toBe(true);
      expect(e.historical).toBeLessThan(e.options.length);
      for (const o of e.options) for (const f of o.effects) {
        for (const k of ['to', 'from', 'by', 'of', 'on', 'a', 'b', 'attacker', 'target', 'country'] as const) {
          const v = (f as Record<string, unknown>)[k];
          if (typeof v === 'string') expect(known(v), `${e.id}: ${k}=${v}`).toBe(true);
        }
        for (const s of (f as { states?: string[] }).states ?? []) expect(scenario.states.some((x: { id: string }) => x.id === s), `${e.id}: ${s}`).toBe(true);
        if (f.type === 'condition') expect(events.conditions?.[f.condition], `${e.id}: ${f.condition}`).toBeTruthy();
      }
    }
    for (const d of events.decisions) {
      need(`decision.${d.id}.title`);
      need(`decision.${d.id}.text`);
      for (const f of d.effects) if (f.type === 'condition') expect(events.conditions?.[f.condition], `${d.id}: ${f.condition}`).toBeTruthy();
    }
    for (const c of Object.keys(events.conditions ?? {})) need(`condition.${c}`);
    expect(missing).toEqual([]);
    expect(events.events.length).toBeGreaterThanOrEqual(80);
    expect(events.decisions.length).toBeGreaterThanOrEqual(30);
    expect(new Set(events.events.map((e) => e.id)).size).toBe(events.events.length);
  });

  it('puts the Rhineland to France on its date and waits for an answer', () => {
    const session = new GameSession(start(), rules, land);
    session.advance(day('1936-03-07') - 1);
    expect((session.state.events?.pending ?? []).filter((p) => p.event === 'rhineland')).toEqual([]);
    session.advance(1);
    expect(session.state.events!.pending.filter((p) => p.event === 'rhineland')).toEqual([{ event: 'rhineland', country: 'FRA', hour: day('1936-03-07') }]);
    expect(session.issue({ type: 'event.answer', country: 'DEU', event: 'rhineland', option: 1 }).ok).toBe(false);
    expect(session.issue({ type: 'event.answer', country: 'FRA', event: 'rhineland', option: 1 }).ok).toBe(true);
    expect(session.state.wars).toContain('DEU|FRA');
    expect(session.state.events!.done).toContain('rhineland:march');
    // It never fires twice.
    session.advance(24 * 40);
    expect(session.state.events!.pending.some((p) => p.event === 'rhineland')).toBe(false);
  });

  it('takes the historical answer for anyone who lets it wait', () => {
    const session = new GameSession(start(), rules, land);
    session.advance(day('1936-03-07') + 24 * (events.answerDays + 2));
    expect(session.state.events!.done).toContain('rhineland:protest');
    expect(session.state.wars).toEqual([]);
  });

  it('hands land over, annexes, or goes to war, and the computer follows history', () => {
    const session = new GameSession(start(), rules, land);
    session.aiCountries = scenario.countries.map((c: { id: string }) => c.id).filter((c: string) => c !== 'DEU');
    session.advance(day('1939-04-12'));
    expect(ownerOf(session.state, 'CSK-001')).toBe('DEU');
    expect(session.state.events!.done).toEqual(expect.arrayContaining(['rhineland:protest', 'munich:accept', 'albania:resist']));
    expect(session.state.wars).toContain('ALB|ITA');
    // Annexation: the whole country goes and its forces with it.
    session.advance(day('1940-06-20') - session.state.hour);
    expect(ownerOf(session.state, 'EST-001')).toBe('SUN');
    expect(Object.values(session.state.units).some((u) => u.owner === 'EST')).toBe(false);
  }, 90_000);

  it('replays identically', () => {
    const first = new GameSession(start(), rules, land);
    first.advance(day('1936-03-08') + 24);
    first.issue({ type: 'event.answer', country: 'FRA', event: 'rhineland', option: 1 });
    first.advance(24 * 5);
    const replay = new GameSession(start(), rules, land);
    for (const c of first.commandHistory()) replay.schedule(c);
    replay.advance(first.state.hour);
    expect(replay.fingerprint()).toBe(first.fingerprint());
  });
});

describe('decisions', () => {
  it('cost Mandate, wait before they can be taken again, and do what they say', () => {
    const session = new GameSession(start(), rules, land);
    const fra = session.state.countries.FRA!;
    fra.mandateMilli = 200_000;
    expect(session.issue({ type: 'decision.take', country: 'FRA', decision: 'call_up_reserves' }).ok).toBe(false);
    const capitalState = session.state.states[land.state[fra.capital]!]!;
    const level = capitalState.infrastructure;
    expect(session.issue({ type: 'decision.take', country: 'FRA', decision: 'public_works' })).toEqual({ ok: true });
    expect(capitalState.infrastructure).toBe(Math.min(5, level + 1));
    expect(fra.mandateMilli).toBe(155_000);
    expect(session.issue({ type: 'decision.take', country: 'FRA', decision: 'public_works' }).ok).toBe(false);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'FRA' });
    const before = Object.values(session.state.units).filter((u) => u.owner === 'FRA').length;
    expect(session.issue({ type: 'decision.take', country: 'FRA', decision: 'call_up_reserves' })).toEqual({ ok: true });
    expect(Object.values(session.state.units).filter((u) => u.owner === 'FRA').length).toBe(before + 2);
  });
});

describe('a line of forts', () => {
  it('goes into the border states it names, not the capital', () => {
    const session = new GameSession(start(), rules, land);
    const fra = session.state.countries.FRA!;
    fra.mandateMilli = 200_000;
    const forts = (id: string) => session.state.states[id]!.forts ?? 0;
    const capital = land.state[fra.capital]!;
    const before = { capital: forts(capital), marne: forts('FRA-007'), calais: forts('FRA-012') };
    expect(session.issue({ type: 'decision.take', country: 'FRA', decision: 'maginot_extension' })).toEqual({ ok: true });
    expect(forts('FRA-007')).toBe(before.marne + 1);
    expect(forts('FRA-012')).toBe(before.calais + 1);
    if (capital !== 'FRA-007' && capital !== 'FRA-012') expect(forts(capital)).toBe(before.capital);
  });
});

describe('the United States enters the war', () => {
  it('Japan strikes, Germany declares war, and America joins Britain and its wars', () => {
    const state = start();
    const session = new GameSession(state, { ...rules, politics: land.politicsRules }, land);
    state.diplomacy.factions['1'] = { id: '1', name: 'Allies', leader: 'GBR', members: ['FRA', 'GBR'] };
    openWar(state, 'JPN', 'CHN');
    const europe = openWar(state, 'DEU', 'GBR');
    joinWar(state, europe, 'FRA', 'defenders', 'faction');
    state.hour = day('1941-12-06');
    state.events = { pending: [], done: ['pact:sign', 'barbarossa:hold', 'china_incident:resist', 'italy_enters:wait'], decisions: {} };
    session.advance(24 * 2);
    expect(session.issue({ type: 'event.answer', country: 'JPN', event: 'pearl_harbor', option: 0 }).ok).toBe(true);
    expect(state.wars).toContain('JPN|USA');
    session.advance(24 * 4);
    expect(session.issue({ type: 'event.answer', country: 'DEU', event: 'germany_usa', option: 0 }).ok).toBe(true);
    expect(state.wars).toContain('DEU|USA');
    expect(state.diplomacy.factions['1']!.members).toContain('USA');
    // Britain's wars are America's now, and Britain is called to America's war with Japan.
    expect(conflictsOf(state, 'USA').map((c) => c.id)).toContain(europe);
    const call = state.diplomacy.offers.find((o) => o.kind === 'callToArms' && o.to === 'GBR')!;
    expect(call).toBeDefined();
    expect(session.issue({ type: 'diplomacy.answer', country: 'GBR', offer: call.id, accept: true }).ok).toBe(true);
    expect(state.wars).toContain('GBR|JPN');
  });

  it('Italy asks for an armistice only once the enemy holds Italian ground', () => {
    const state = start();
    const session = new GameSession(state, { ...rules, politics: land.politicsRules }, land);
    state.diplomacy.factions['1'] = { id: '1', name: 'Axis', leader: 'DEU', members: ['DEU', 'ITA'] };
    openWar(state, 'ITA', 'GBR');
    state.hour = day('1943-07-01');
    state.events = { pending: [], done: [], decisions: {} };
    session.advance(24);
    expect(state.events!.pending.some((p) => p.event === 'italy_armistice')).toBe(false);
    // Britain lands: a tenth of Italy's provinces in British hands.
    const italian: number[] = [];
    for (let p = 1; p < land.state.length; p++) if (state.states[land.state[p]!]?.owner === 'ITA') italian.push(p);
    for (const p of italian.slice(0, Math.ceil(italian.length / 10))) state.control[p] = 'GBR';
    expect(shareLost(state, land, 'ITA')).toBeGreaterThanOrEqual(100);
    session.advance(24);
    expect(state.events!.pending.some((p) => p.event === 'italy_armistice')).toBe(true);
    expect(session.issue({ type: 'event.answer', country: 'ITA', event: 'italy_armistice', option: 0 }).ok).toBe(true);
    expect(state.wars.some((w) => w.split('|').includes('ITA'))).toBe(false);
    expect(state.diplomacy.factions['1']!.members).not.toContain('ITA');
  });

  it('France asks for terms once the enemy holds Paris, and gives up sooner', () => {
    const state = start();
    const session = new GameSession(state, { ...rules, politics: land.politicsRules }, land);
    openWar(state, 'DEU', 'FRA');
    state.hour = day('1940-06-01');
    state.events = { pending: [], done: [], decisions: {} };
    session.advance(24);
    expect(state.events!.pending.some((p) => p.event === 'fra_armistice')).toBe(false);
    state.diplomacy.factions.allies = { id: 'allies', name: 'Allies', leader: 'GBR', members: ['FRA', 'GBR'] };
    state.diplomacy.guarantees.push('FRA>GRC');
    const drawn = planWarEntries(state, 'ITA', 'GRC');
    expect([...drawn.joins, ...drawn.calls].some((e) => e.country === 'FRA')).toBe(true);
    const paris = state.countries.FRA!.capital;
    state.control[paris] = 'DEU';
    expect(capitalHeld(state, 'FRA')).toBe(true);
    const peace = read('data/rules/peace.json') as PeaceRules;
    const before = surrenderTable(state, land, peace).get('FRA')!.limitMilli;
    session.advance(24);
    expect(state.events!.pending.some((p) => p.event === 'fra_armistice')).toBe(true);
    expect(session.issue({ type: 'event.answer', country: 'FRA', event: 'fra_armistice', option: 0 }).ok).toBe(true);
    expect(surrenderTable(state, land, peace).get('FRA')!.limitMilli).toBe(before - 300);
    // The armistice government leaves its faction and is drawn into no new war (Vichy stayed neutral).
    expect(factionOf(state, 'FRA')).toBeUndefined();
    expect(neutral(state, 'FRA')).toBe(true);
    const sides = planWarEntries(state, 'ITA', 'GRC');
    expect([...sides.joins, ...sides.calls].some((e) => e.country === 'FRA')).toBe(false);
  });

  it('Germany turns on the Soviet Union only once its war with France is over', () => {
    const state = start();
    const session = new GameSession(state, { ...rules, politics: land.politicsRules }, land);
    openWar(state, 'DEU', 'FRA');
    state.hour = day('1941-06-22');
    state.events = { pending: [], done: ['pact:sign'], decisions: {} };
    session.advance(24);
    expect(state.events!.pending.some((p) => p.event === 'barbarossa')).toBe(false);
    makePeaceBetween(state, new Set(['DEU']), new Set(['FRA']));
    session.advance(24);
    expect(state.events!.pending.some((p) => p.event === 'barbarossa')).toBe(true);
  });

  it('or once France is beaten, holding out or not', () => {
    const state = start();
    const session = new GameSession(state, { ...rules, politics: land.politicsRules }, land);
    openWar(state, 'DEU', 'FRA');
    state.hour = day('1941-06-22');
    state.events = { pending: [], done: ['pact:sign'], decisions: {} };
    // Germany stands on half of France.
    const french: number[] = [];
    for (const id of Object.keys(state.states).sort()) if (state.states[id]!.owner === 'FRA') french.push(...land.provincesOfState[id]!);
    for (const p of french.slice(0, Math.ceil(french.length / 2))) state.control[p] = 'DEU';
    session.advance(24);
    expect(state.events!.pending.some((p) => p.event === 'barbarossa')).toBe(true);
  });
});

describe('the aggressor is asked before a war is started in its name', () => {
  // The eve of Danzig, without playing the years before it.
  const eve = (humans: string[]) => {
    const state = start();
    state.hour = day('1939-08-30');
    state.events = { pending: [], done: events.events.filter((e) => e.date < '1939-08-31').map((e) => `${e.id}:${e.options[e.historical]!.id}`), decisions: {} };
    const session = new GameSession(state, rules, land);
    session.aiCountries = Object.keys(state.countries).filter((id) => !humans.includes(id));
    return session;
  };
  const waiting = (s: GameSession) => (s.state.events?.pending ?? []).map((p) => `${p.event}>${p.country}`);
  const atWar = (s: GameSession) => s.state.wars.includes('DEU|POL');

  it('goes as in history on the day when the computer plays both', () => {
    const session = eve([]);
    session.advance(day('1939-08-31') - session.state.hour);
    expect(atWar(session)).toBe(false);
    session.advance(1);
    expect(atWar(session)).toBe(true);
    expect(session.state.events!.done).toContain('danzig:refuse');
  });

  it('asks a human Germany first: no war without its word, and holding back ends the matter', () => {
    const session = eve(['DEU']);
    session.advance(day('1939-09-10') - session.state.hour);
    expect(waiting(session)).toContain('first.danzig>DEU');
    expect(waiting(session)).not.toContain('danzig>POL');
    expect(atWar(session)).toBe(false);
    expect(session.issue({ type: 'event.answer', country: 'DEU', event: 'first.danzig', option: 1 })).toEqual({ ok: true });
    session.advance(20 * 24);
    expect(waiting(session).filter((w) => w.includes('danzig'))).toEqual([]);
    expect(atWar(session)).toBe(false);
  });

  it('puts the demand to Poland once Germany sends it, or goes straight to war', () => {
    const sent = eve(['DEU']);
    sent.advance(day('1939-08-31') - sent.state.hour);
    sent.issue({ type: 'event.answer', country: 'DEU', event: 'first.danzig', option: 0 });
    expect(waiting(sent)).toContain('danzig>POL');
    sent.advance(1);
    expect(atWar(sent)).toBe(true);
    const struck = eve(['DEU']);
    struck.advance(day('1939-08-31') - struck.state.hour);
    struck.issue({ type: 'event.answer', country: 'DEU', event: 'first.danzig', option: 2 });
    expect(atWar(struck)).toBe(true);
  });

  it('asks Germany first in a saved game that already had Poland waiting (the 1939 start)', () => {
    const state = start();
    state.hour = day('1939-08-31');
    state.events = { pending: [{ event: 'danzig', country: 'POL', hour: state.hour }], done: [], decisions: {} };
    const session = new GameSession(state, rules, land);
    expect(waiting(session)).toEqual(['first.danzig>DEU']);
  });

  it('leaves no event that takes a country to war without asking it', () => {
    for (const e of events.events) {
      const attackers = e.options.flatMap((o) => o.effects).flatMap((f) => (f.type === 'war' && f.attacker !== '@' && f.attacker !== e.country ? [[f.attacker, f.target]] : []));
      for (const [by, target] of attackers) expect([askedFirst(e), target], e.id).toEqual([by, '@']);
    }
  });
});

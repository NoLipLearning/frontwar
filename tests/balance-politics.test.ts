import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  MODIFIER_CAP_MILLI,
  allyResearchMilli,
  checkInvariants,
  economyLedger,
  factionOf,
  modifierOf,
  productionLedger,
  researchPace,
  techBonus,
  techIndex,
  underTreaty,
  type Command,
  type GameState,
} from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import type { WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);
const start = () => new GameSession(newGameState(scenario), RULES, land);
const DAY = 24;
const rules = RULES.politics!;
const research = RULES.research!;

describe('politics and economy balance', () => {
  describe('treaties', () => {
    it('run five years, and cannot be broken in the first twelve months', () => {
      const session = start();
      const s = session.state;
      s.countries.DEU!.mandateMilli = 500_000;
      session.issue({ type: 'treaty.offer', country: 'DEU', target: 'POL' });
      session.issue({ type: 'treaty.answer', country: 'POL', from: 'DEU', accept: true });
      const signed = Math.floor(s.hour / DAY);
      expect(s.diplomacy.treaties!['DEU|POL']).toBe(signed + 1825);
      expect(s.diplomacy.treatySigned!['DEU|POL']).toBe(signed);
      const early = session.issue({ type: 'treaty.break', country: 'DEU', target: 'POL' });
      expect(early.ok).toBe(false);
      session.advance(DAY * 364);
      expect(session.issue({ type: 'treaty.break', country: 'DEU', target: 'POL' }).ok).toBe(false);
      session.advance(DAY * 2);
      s.countries.DEU!.mandateMilli = 500_000;
      expect(session.issue({ type: 'treaty.break', country: 'DEU', target: 'POL' })).toEqual({ ok: true });
      // Nothing is left behind once a treaty is gone.
      expect(s.diplomacy.treatySigned?.['DEU|POL']).toBeUndefined();
      expect(underTreaty(s, 'DEU', 'POL')).toBe(false);
    });

    it('end with their term and take their signing date with them', () => {
      const session = start();
      const s = session.state;
      s.countries.FRA!.mandateMilli = 500_000;
      session.issue({ type: 'treaty.offer', country: 'FRA', target: 'ITA' });
      session.issue({ type: 'treaty.answer', country: 'ITA', from: 'FRA', accept: true });
      session.advance(DAY * 1826);
      expect(underTreaty(s, 'FRA', 'ITA')).toBe(false);
      expect(s.diplomacy.treatySigned?.['FRA|ITA']).toBeUndefined();
      expect(checkInvariants(s, RULES, land)).toEqual([]);
    }, 30000); // five game years: too long for the default five seconds on the build machines
  });

  describe('factions', () => {
    it('make a country wait 90 days after leaving one before it joins another', () => {
      const session = start();
      const s = session.state;
      s.diplomacy.alarmMilli = 800;
      for (const id of ['BEL', 'NLD']) expect(factionOf(s, id), id).toBeUndefined();
      s.countries.BEL!.mandateMilli = 500_000;
      s.countries.NLD!.mandateMilli = 500_000;
      const issue = (c: Command) => session.issue(c);
      expect(issue({ type: 'diplomacy.createFaction', country: 'BEL', name: 'North' })).toEqual({ ok: true });
      const first = factionOf(s, 'BEL')!;
      expect(issue({ type: 'diplomacy.invite', country: 'BEL', target: 'NLD' })).toEqual({ ok: true });
      const offer = s.diplomacy.offers.find((o) => o.to === 'NLD')!;
      expect(issue({ type: 'diplomacy.answer', country: 'NLD', offer: offer.id, accept: true })).toEqual({ ok: true });
      expect(factionOf(s, 'NLD')).toBe(s.diplomacy.factions[first.id]);
      expect(issue({ type: 'diplomacy.leaveFaction', country: 'NLD' })).toEqual({ ok: true });
      const again = issue({ type: 'diplomacy.invite', country: 'BEL', target: 'NLD' });
      expect(again.ok).toBe(false);
      expect(again.ok === false && again.reason).toMatch(/90|days/);
      session.advance(DAY * 91);
      s.countries.BEL!.mandateMilli = 500_000;
      expect(issue({ type: 'diplomacy.invite', country: 'BEL', target: 'NLD' })).toEqual({ ok: true });
      expect(s.diplomacy.leftFaction).toBeUndefined();
    });
  });

  describe('volunteers', () => {
    it('need a country with at least 20 formations of its own', () => {
      const session = start();
      const s = session.state;
      const mine = (c: string) => Object.keys(s.units).filter((id) => s.units[id]!.owner === c).sort();
      const small = Object.keys(s.countries).sort().find((c) => mine(c).length > 0 && mine(c).length < 20 && !Object.values(s.wars).includes(c));
      expect(small).toBeDefined();
      // Pretend a war somewhere to send them to.
      const target = Object.keys(s.countries).sort().find((c) => c !== small && mine(c).length > 0)!;
      const foe = Object.keys(s.countries).sort().find((c) => c !== small && c !== target)!;
      s.wars.push(target < foe ? `${target}|${foe}` : `${foe}|${target}`);
      const result = session.issue({ type: 'volunteers.send', country: small!, target, units: mine(small!).slice(0, 1) });
      expect(result.ok).toBe(false);
      expect(result.ok === false && result.reason).toMatch(/20 formations|more formations/);
    });
  });

  describe('Conditions', () => {
    it('add up to at most 50% either way, on top of which difficulty counts', () => {
      const state: GameState = newGameState(scenario);
      state.agendas['FRA'] = {
        current: '', daysDone: 0, queue: [], done: [],
        conditions: [
          { id: 'a', untilDay: -1, modifiers: { productionOutputMilli: 400, constructionSpeedMilli: -400, dailyMandateMilli: 900 } },
          { id: 'b', untilDay: -1, modifiers: { productionOutputMilli: 400, constructionSpeedMilli: -400 } },
        ],
      };
      expect(modifierOf(state, 'FRA', 'productionOutputMilli')).toBe(MODIFIER_CAP_MILLI);
      expect(modifierOf(state, 'FRA', 'constructionSpeedMilli')).toBe(-MODIFIER_CAP_MILLI);
      // Extra Mandate is a flat amount, not a share, so it has no cap.
      expect(modifierOf(state, 'FRA', 'dailyMandateMilli')).toBe(900);
      state.handicaps = { FRA: { level: 'x', modifiers: { productionOutputMilli: -100 } } };
      expect(modifierOf(state, 'FRA', 'productionOutputMilli')).toBe(MODIFIER_CAP_MILLI - 100);
    });
  });

  describe('conscription', () => {
    it('costs Arsenal output: 10% for extended, 25% for total levy', () => {
      const state = newGameState(scenario);
      state.countries.DEU!.production = [{ equipment: 'infantry_kit', arsenals: 5, efficiencyMilli: 500, progressMilli: 0 }];
      // Laws also move stability, which moves output; leave that out here (tested in economy-depth.test.ts).
      const rules = { ...RULES, politics: { ...RULES.politics!, effects: undefined } };
      const at = (law: string) => {
        state.politics.DEU!.laws.conscription = law;
        return productionLedger(state, rules, 'DEU');
      };
      const base = at('volunteer');
      expect(base.bonusMilli).toBe(0);
      const extended = at('extended');
      expect(extended.bonusMilli).toBe(-100);
      expect(extended.lines[0]!.dailyMilli).toBe(Math.floor((base.lines[0]!.dailyMilli * 900) / 1000));
      const total = at('total_levy');
      expect(total.bonusMilli).toBe(-250);
      expect(total.lines[0]!.dailyMilli).toBe(Math.floor((base.lines[0]!.dailyMilli * 750) / 1000));
    });
  });

  describe('the economy', () => {
    it('keeps more Workshops on civilian needs in peacetime than before', () => {
      const state = newGameState(scenario);
      const needs = (c: string) => economyLedger(state, RULES, c).needsMilli;
      expect(needs('FRA')).toBeGreaterThanOrEqual(400);
    });

    it('slows the United States before it is at war, and not once it is', () => {
      const state = newGameState(scenario);
      expect(economyLedger(state, RULES, 'USA').peaceSlowMilli).toBeLessThan(0);
      expect(economyLedger(state, RULES, 'GBR').peaceSlowMilli).toBe(0);
      state.wars.push('JPN|USA');
      expect(economyLedger(state, RULES, 'USA').peaceSlowMilli).toBe(0);
    });

    it('slows Germany in 1936 so its free Workshops build like about 16, with the reason in the tooltip', () => {
      const state = newGameState(scenario);
      const ledger = economyLedger(state, RULES, 'DEU');
      expect(ledger.available).toBe(25);
      expect(ledger.peaceSlowReason).toBe('rawMaterials');
      const effective = Math.floor((ledger.available * (1000 + ledger.peaceSlowMilli)) / 1000);
      expect(effective).toBeGreaterThanOrEqual(14);
      expect(effective).toBeLessThanOrEqual(18);
    });
  });

  describe('decisions', () => {
    it('cost 25 to 75 Mandate and come back after 90 to 365 days', () => {
      const decisions = read('data/rules/events.json').decisions as { id: string; costMilli: number; cooldownDays: number }[];
      for (const d of decisions) {
        expect(d.costMilli, d.id).toBeGreaterThanOrEqual(25_000);
        expect(d.costMilli, d.id).toBeLessThanOrEqual(75_000);
        if (d.cooldownDays > 0) {
          expect(d.cooldownDays, d.id).toBeGreaterThanOrEqual(90);
          expect(d.cooldownDays, d.id).toBeLessThanOrEqual(365);
        }
      }
    });
  });

  describe('the high command', () => {
    it('charges 10 command power for an order and 25 for a field marshal', () => {
      const cmd = land.rules.operations!.command!;
      expect(cmd.promoteCostMilli).toBe(25_000);
      for (const o of Object.values(cmd.orders)) expect(o.costMilli).toBe(10_000);
    });
  });

  describe('research', () => {
    const finishFor = (state: GameState, country: string, tech: string) => {
      const c = state.countries[country]!;
      c.research.active = [{ tech, progressMilli: techIndex(research).get(tech)!.days * 1000 - 1 }];
    };

    it('builds the effects of a new technology up over 90 days', () => {
      const session = start();
      const s = session.state;
      const candidate = research.techs.find((t) => !s.countries.USA!.research.done.includes(t.id) && t.requires.every((r) => s.countries.USA!.research.done.includes(r)) && (t.effects['industry.construction'] ?? 0) > 0 && !t.path);
      expect(candidate, 'a construction technology USA can take').toBeDefined();
      const full = candidate!.effects['industry.construction']!;
      const before = techBonus(s, 'USA', 'industry.construction');
      finishFor(s, 'USA', candidate!.id);
      session.advance(DAY * 2);
      expect(s.countries.USA!.research.done).toContain(candidate!.id);
      const now = techBonus(s, 'USA', 'industry.construction');
      expect(now).toBeGreaterThanOrEqual(before);
      expect(now).toBeLessThan(before + full);
      session.advance(DAY * 45);
      const half = techBonus(s, 'USA', 'industry.construction');
      expect(half).toBeGreaterThan(now);
      expect(half).toBeLessThan(before + full);
      session.advance(DAY * 50);
      expect(techBonus(s, 'USA', 'industry.construction')).toBe(before + full);
      expect(s.countries.USA!.research.phase).toBeUndefined();
    });

    it('gives 10% more research speed for each other member of the faction, at most 30%', () => {
      const session = start();
      const s = session.state;
      const f = Object.values(s.diplomacy.factions).sort((a, b) => b.members.length - a.members.length)[0];
      const tech = research.techs[0]!;
      if (f) {
        const expected = Math.min(300, (f.members.length - 1) * 100);
        expect(allyResearchMilli(s, research, f.leader)).toBe(expected);
        const withAllies = researchPace(s, research, f.leader, tech).dailyMilli;
        s.diplomacy.factions = {};
        expect(allyResearchMilli(s, research, f.leader)).toBe(0);
        expect(withAllies).toBeGreaterThanOrEqual(researchPace(s, research, f.leader, tech).dailyMilli);
      }
      // Four friends is still only 30%.
      s.diplomacy.factions = { F1: { id: 'F1', name: 'T', leader: 'FRA', members: ['BEL', 'FRA', 'GBR', 'NLD', 'POL'] } };
      expect(allyResearchMilli(s, research, 'FRA')).toBe(300);
      s.diplomacy.factions.F1!.members = ['FRA', 'GBR'];
      expect(allyResearchMilli(s, research, 'FRA')).toBe(100);
    });
  });

  it('keeps the world sane while all this runs', () => {
    const session = start();
    session.aiCountries = ['DEU', 'FRA', 'POL', 'SUN', 'GBR', 'ITA', 'USA'];
    session.advance(DAY * 365);
    expect(checkInvariants(session.state, RULES, land)).toEqual([]);
  }, 120000);
});

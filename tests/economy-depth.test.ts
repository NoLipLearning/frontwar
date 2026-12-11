import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addResearchBoost,
  applyCommand,
  checkInvariants,
  dailyConstruction,
  dailyResearch,
  moraleEffect,
  navalBaseSite,
  productionLedger,
  researchSlots,
  stabilityEffect,
  startResearch,
  stopResearch,
  switchedEfficiency,
  validateCommand,
  warSupportEffect,
  type Command,
  type GameState,
} from '../src/sim';
import { RULES, buildLand, newGameState, type Scenario } from '../src/game/setup';
import type { WorldMap } from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json') as Scenario;
const land = buildLand(world, scenario);
const politics = RULES.politics!;
const research = RULES.research!;

const run = (state: GameState, command: Command) => {
  const check = validateCommand(state, command, RULES, land);
  if (!check.ok) return check;
  return applyCommand(state, command, RULES, land);
};

describe('stability and war support', () => {
  const scale = politics.effects!.stability!;

  it('slide in a straight line either side of the pivot', () => {
    expect(moraleEffect(scale, 500, 'outputMilli')).toBe(0);
    expect(moraleEffect(scale, 0, 'outputMilli')).toBe(scale.atZero.outputMilli);
    expect(moraleEffect(scale, 250, 'outputMilli')).toBe(Math.trunc(scale.atZero.outputMilli! / 2));
    expect(moraleEffect(scale, 1000, 'outputMilli')).toBe(scale.atFull.outputMilli);
    expect(moraleEffect(undefined, 0, 'outputMilli')).toBe(0);
  });

  it('a restless country makes less in its Arsenals than a settled one', () => {
    const state = newGameState(scenario);
    state.countries.DEU!.production = [{ equipment: 'infantry_kit', arsenals: 10, efficiencyMilli: 500, progressMilli: 0 }];
    state.politics.DEU!.stabilityBaseMilli = 0;
    const low = productionLedger(state, RULES, 'DEU');
    state.politics.DEU!.stabilityBaseMilli = 1000;
    const high = productionLedger(state, RULES, 'DEU');
    expect(low.stabilityMilli).toBeLessThan(0);
    expect(high.stabilityMilli).toBeGreaterThan(0);
    expect(low.lines[0]!.dailyMilli).toBeLessThan(high.lines[0]!.dailyMilli);
    expect(stabilityEffect(state, politics, 'DEU', 'outputMilli')).toBe(high.stabilityMilli);
  });

  it('war support speeds up recovery and command power, and its lack slows them', () => {
    const state = newGameState(scenario);
    state.politics.FRA!.warSupportBaseMilli = 0;
    state.diplomacy.alarmMilli = 0;
    expect(warSupportEffect(state, politics, 'FRA', 'orgRecoveryMilli')).toBeLessThan(0);
    expect(warSupportEffect(state, politics, 'FRA', 'commandMilli')).toBeLessThan(0);
    state.politics.FRA!.warSupportBaseMilli = 1000;
    expect(warSupportEffect(state, politics, 'FRA', 'orgRecoveryMilli')).toBeGreaterThan(0);
    expect(warSupportEffect(state, politics, 'FRA', 'commandMilli')).toBeGreaterThan(0);
  });
});

describe('switching a production line', () => {
  it('keeps more efficiency within a family than across families', () => {
    const line = { equipment: 'light_tank', arsenals: 5, efficiencyMilli: 500, progressMilli: 0 };
    const near = switchedEfficiency(RULES, line, 'medium_tank');
    const far = switchedEfficiency(RULES, line, 'fighter');
    expect(near.sameFamily).toBe(true);
    expect(far.sameFamily).toBe(false);
    expect(near.efficiencyMilli).toBe(Math.floor((500 * RULES.lineSwitch!.familyKeepMilli) / 1000));
    expect(far.efficiencyMilli).toBe(Math.max(RULES.lineEfficiencyStartMilli, Math.floor((500 * RULES.lineSwitch!.keepMilli) / 1000)));
    // Never below a fresh line.
    expect(switchedEfficiency(RULES, { ...line, efficiencyMilli: RULES.lineEfficiencyStartMilli }, 'fighter').efficiencyMilli).toBe(RULES.lineEfficiencyStartMilli);
  });

  it('is a command: the Arsenals stay, the half-made item is lost', () => {
    const state = newGameState(scenario);
    state.countries.DEU!.production = [{ equipment: 'infantry_kit', arsenals: 7, efficiencyMilli: 500, progressMilli: 1234 }];
    expect(run(state, { type: 'production.switchLine', country: 'DEU', index: 0, equipment: 'infantry_kit' }).ok).toBe(false);
    expect(run(state, { type: 'production.switchLine', country: 'DEU', index: 3, equipment: 'artillery' }).ok).toBe(false);
    expect(run(state, { type: 'production.switchLine', country: 'DEU', index: 0, equipment: 'support_kit' })).toEqual({ ok: true });
    expect(state.countries.DEU!.production[0]).toEqual({ equipment: 'support_kit', arsenals: 7, efficiencyMilli: 350, progressMilli: 0 });
  });
});

describe('airfields and naval bases', () => {
  const finish = (state: GameState, country: string) => {
    for (const p of state.countries[country]!.construction) p.progressMilli = RULES.buildings[p.building].costMilli - 1;
    dailyConstruction(state, RULES, [country]);
  };
  const owned = (state: GameState, country: string) => Object.keys(state.states).filter((id) => state.states[id]!.owner === country).sort();

  it('an airfield is built level by level, up to the most a state holds', () => {
    const state = newGameState(scenario);
    const target = owned(state, 'DEU')[0]!;
    const before = state.airfields[target] ?? 0;
    expect(run(state, { type: 'construction.add', country: 'DEU', state: target, building: 'airfield' })).toEqual({ ok: true });
    finish(state, 'DEU');
    expect(state.airfields[target]).toBe(before + 1);
    state.airfields[target] = RULES.buildings.airfield.maxLevel;
    expect(run(state, { type: 'construction.add', country: 'DEU', state: target, building: 'airfield' }).ok).toBe(false);
    expect(checkInvariants(state, RULES, land)).toEqual([]);
  });

  it('a naval base goes on the coast, and a new one makes a port', () => {
    const state = newGameState(scenario);
    const states = owned(state, 'DEU');
    const inland = states.find((id) => navalBaseSite(state, land, id) < 0)!;
    expect(run(state, { type: 'construction.add', country: 'DEU', state: inland, building: 'navalBase' }).ok).toBe(false);
    const fresh = states.find((id) => { const p = navalBaseSite(state, land, id); return p >= 0 && state.navalBases[p] === undefined && !state.ports.includes(p); });
    const coast = fresh ?? states.find((id) => navalBaseSite(state, land, id) >= 0)!;
    const site = navalBaseSite(state, land, coast);
    const before = state.navalBases[site] ?? 0;
    expect(run(state, { type: 'construction.add', country: 'DEU', state: coast, building: 'navalBase' })).toEqual({ ok: true });
    expect(state.countries.DEU!.construction.at(-1)!.province).toBe(site);
    finish(state, 'DEU');
    expect(state.navalBases[site]).toBe(before + 1);
    expect(state.ports).toContain(site);
    expect([...state.ports]).toEqual([...state.ports].sort((a, b) => a - b));
  });
});

describe('research rewards from Agendas', () => {
  it('a bonus is taken by the next technology of its branch and comes back if it is stopped', () => {
    const state = newGameState(scenario);
    const country = state.countries.DEU!.research;
    addResearchBoost(country, 'industry', 500, 1);
    const tech = research.techs.find((t) => t.branch === 'industry' && !country.done.includes(t.id) && t.requires.every((r) => country.done.includes(r)))!;
    startResearch(state, research, 'DEU', tech.id, 0);
    expect(country.active.find((p) => p.tech === tech.id)!.boost).toEqual({ branch: 'industry', milli: 500 });
    expect(country.boosts).toBeUndefined();
    stopResearch(state, 'DEU', tech.id);
    expect(country.boosts).toEqual([{ branch: 'industry', milli: 500, uses: 1 }]);
  });

  it('a boosted project moves faster', () => {
    const a = newGameState(scenario), b = newGameState(scenario);
    const tech = research.techs.find((t) => t.branch === 'land' && t.requires.every((r) => a.countries.DEU!.research.done.includes(r)) && !a.countries.DEU!.research.done.includes(t.id))!;
    addResearchBoost(b.countries.DEU!.research, 'land', 500, 2);
    for (const s of [a, b]) {
      s.countries.DEU!.research.active = [];
      startResearch(s, research, 'DEU', tech.id, 0);
      dailyResearch(s, research, ['DEU']);
    }
    const done = (s: GameState) => s.countries.DEU!.research.active[0]?.progressMilli ?? Infinity;
    expect(done(b)).toBeGreaterThan(done(a));
    expect(b.countries.DEU!.research.boosts).toEqual([{ branch: 'land', milli: 500, uses: 1 }]);
  });

  it('a research slot from a goal comes on top of industry', () => {
    const state = newGameState(scenario);
    const before = researchSlots(state, research, 'POL').total;
    state.countries.POL!.research.extraSlots = 1;
    expect(researchSlots(state, research, 'POL')).toMatchObject({ fromAgenda: 1, total: before + 1 });
  });

  it('major Agenda trees hand out research bonuses and a slot', () => {
    const book = RULES.agendas!;
    for (const tree of ['DEU', 'GBR', 'USA', 'JPN', 'SUN', 'FRA', 'ITA', 'generic']) {
      const effects = book.trees[tree]!.goals.flatMap((g) => g.effects);
      expect(effects.some((e) => e.type === 'researchBonus' && research.branches.includes(e.branch)), tree).toBe(true);
      expect(effects.some((e) => e.type === 'researchSlot'), tree).toBe(true);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { AIR_RULES, INTEL_RULES, LAND_RULES, NAVY_RULES, PEACE_RULES, TERRAIN_RULES } from '../src/game/setup';
import { checkPaths } from '../tools/lib/sweep';
import { buildCatalog, buildUsageIndex, labelAndUnit, lookupRule, noiseOf, runContext, suggestRange } from '../tools/lib/sweep-context';
import type { SweepPlan, SweepRecord } from '../tools/lib/sweep-types';
import type { World } from '../tools/lib/world';

const catalog = buildCatalog();
const byPath = new Map(catalog.map((e) => [e.path, e]));

describe('rule catalog', () => {
  it('lists the known numbers with their value and file', () => {
    const bt = byPath.get('land.rules.combat.breakthrough.maxCutMilli');
    expect(bt?.value).toBe(LAND_RULES.combat.breakthrough!.maxCutMilli);
    expect(bt?.file).toBe('data/rules/land.json');
    expect(bt?.unit).toBe('thousandths');
    const deu = byPath.get('rules.strategy.countries.DEU.offensive.oddsMilli');
    expect(deu?.value).toBe(lookupRule('rules.strategy.default.offensive.oddsMilli'));
    expect(deu?.file).toBe('data/ai/DEU.json');
    expect(deu?.inherited).toBe(true);
    const hold = byPath.get('rules.strategy.default.offensive.holdMilli');
    expect(hold?.file).toBe('data/ai/default.json');
    expect(hold?.note).toContain('DEU');
    // Germany's own hold value is in its own file, not inherited.
    const deuHold = byPath.get('rules.strategy.countries.DEU.offensive.holdMilli');
    expect(deuHold?.inherited).toBeUndefined();
    expect(deuHold?.value).toBe(350);
  });

  it('is a useful size with unique paths and sensible ranges', () => {
    expect(catalog.length).toBeGreaterThan(300);
    expect(catalog.length).toBeLessThan(2500);
    expect(new Set(catalog.map((e) => e.path)).size).toBe(catalog.length);
    for (const e of catalog) {
      expect(e.label.length).toBeGreaterThan(0);
      expect(e.group.length).toBeGreaterThan(0);
      if (typeof e.value === 'number') {
        expect(e.min).toBeLessThanOrEqual(Math.min(e.value, e.max!));
        expect(e.max).toBeGreaterThanOrEqual(e.value);
      }
    }
    expect(catalog.some((e) => e.path.startsWith('land.navy.'))).toBe(true);
    expect(catalog.some((e) => e.path.startsWith('land.air.'))).toBe(true);
    expect(catalog.some((e) => e.path.startsWith('rules.research.techs'))).toBe(false);
  });

  it('every path resolves the way sweeps set it', () => {
    for (const e of catalog) expect(lookupRule(e.path), e.path).toBe(e.value);
    const land = { rules: LAND_RULES, terrainRules: TERRAIN_RULES, navy: NAVY_RULES, air: AIR_RULES, intel: INTEL_RULES, peace: PEACE_RULES };
    const plan: SweepPlan = { name: 'all', test: { kind: 'war', war: 'france' }, repeats: 1, settings: Object.fromEntries(catalog.map((e) => [e.path, [e.value]])) };
    expect(checkPaths(plan, { land } as unknown as World)).toEqual([]);
  });

  it('carries notes and where the code reads a number', () => {
    expect(catalog.filter((e) => e.note).length).toBeGreaterThan(catalog.length / 2);
    expect(byPath.get('land.rules.combat.breakthrough.maxCutMilli')?.usedIn?.[0]).toMatch(/^src\/sim\/\w[\w-]*\.ts:\d+$/);
    const index = buildUsageIndex(process.cwd(), catalog.filter((e) => e.path === 'land.rules.combat.breakthrough.maxCutMilli'));
    expect(index['land.rules.combat.breakthrough.maxCutMilli']?.[0]).toMatch(/^src\/sim\/land\.ts:\d+$/);
  });

  it('names and ranges from keys', () => {
    expect(labelAndUnit('maxCutMilli', 'breakthrough', 250)).toMatchObject({ label: 'Max cut', unit: 'thousandths' });
    expect(labelAndUnit('cooldownDays', 'offensive', 30)).toMatchObject({ label: 'Cooldown', unit: 'days' });
    expect(labelAndUnit('war', 'arsenalShareMilli', 800)).toMatchObject({ label: 'Arsenal share: war', unit: 'thousandths' });
    expect(suggestRange(700, 'thousandths', true)).toEqual({ min: 350, max: 1000 });
    expect(suggestRange(1500, 'thousandths', true)).toEqual({ min: 750, max: 3000 });
    expect(suggestRange(-60, 'number', false)).toEqual({ min: -120, max: -30 });
  });
});

const rec = (combo: number, rep: number, outcomes: Record<string, number | null>, values: Record<string, unknown> = {}): SweepRecord => ({ run: `${combo}#${rep}`, combo, values, rep, seed: 1 + rep, outcomes, seconds: 1 });

describe('run context', () => {
  const plan: SweepPlan = {
    name: 'odds', description: 'Germany attacks sooner?', test: { kind: 'war', war: 'france' }, repeats: 8,
    settings: { 'rules.strategy.countries.DEU.offensive.oddsMilli': [250, 450], 'land.rules.combat.breakthrough.maxCutMilli': { min: 100, max: 400 } },
    design: { random: 4 },
  };
  const fell = [100, 110, 95, null, 120, 105, 90, 115];
  const records: SweepRecord[] = [];
  fell.forEach((f, rep) => records.push(rec(0, rep, { fellDays: f, inWindow: f === null ? 0 : 1, held3: 40 + rep, held6: 60 })));
  fell.forEach((f, rep) => records.push(rec(1, rep, { fellDays: f === null ? null : f - 10, inWindow: f === null ? 0 : 1, held3: 45 + rep, held6: 62 }, { 'rules.strategy.countries.DEU.offensive.oddsMilli': 250 })));

  it('writes every section with sane noise', () => {
    const { json, markdown } = runContext(plan, records, { version: { game: '9.9.9', commit: 'abc123', built: '2026-12-19' }, catalog, worlds: 9 });
    for (const h of ['## What was tested and how', '## Yardsticks', '## Settings tried', '## Noise', '## Version', '## How to read this export', '## What to ask Claude']) expect(markdown).toContain(h);
    expect(markdown).toContain('1940-06-14');
    expect(markdown).toContain('rules.strategy.countries.DEU.offensive.oddsMilli');
    expect(markdown).toContain('abc123');
    expect(markdown.split('\n').length).toBeLessThanOrEqual(250);
    const noise = (json.noise as { outcomes: ReturnType<typeof noiseOf>[] }).outcomes;
    const fd = noise.find((n) => n.outcome === 'fellDays')!;
    expect(fd.games).toBe(8);
    expect(fd.happened).toBe(7);
    expect(fd.missingShare).toBeCloseTo(0.125, 3);
    expect(fd.mean).toBeCloseTo(105, 0);
    expect(fd.sd).toBeGreaterThan(5);
    expect(fd.sd).toBeLessThan(20);
    expect(fd.margin90).toBeGreaterThan(0);
    expect(fd.repeatsNeeded).toBeGreaterThan(1);
    const iw = noise.find((n) => n.outcome === 'inWindow')!;
    expect(iw.change).toBe(0.2);
    expect(json.comparison).toBeNull();
    expect((json.version as { catalogFingerprint: string }).catalogFingerprint).toMatch(/^[0-9a-f]{16}$/);
  });

  it('a soviet test warns that Moscow held', () => {
    const { markdown } = runContext({ ...plan, test: { kind: 'war', war: 'soviet' } }, records, { catalog });
    expect(markdown).toContain('Moscow never fell');
    expect(markdown).toContain('1941-06-22');
  });

  it('a game test lists the league milestones', () => {
    const game: SweepPlan = { name: 'g', test: { kind: 'game', years: 4, start: '1939' }, repeats: 2, settings: {} };
    const { markdown, json } = runContext(game, [rec(0, 0, { score: 60, 'ms.paris': 1 }), rec(0, 1, { score: 70, 'ms.paris': 0 })], { catalog });
    expect(markdown).toContain('paris');
    expect(markdown).toContain('Paris falls');
    expect((json.yardsticks as { milestones: unknown[] }).milestones.length).toBeGreaterThan(10);
    expect(markdown.split('\n').length).toBeLessThanOrEqual(250);
  });

  it('flags drift when the baseline moved, not when it did not', () => {
    const same = runContext(plan, records, { catalog, previous: { plan, records, id: 'before' } });
    const sc = same.json.comparison as { baselineDrift: { flagged: boolean }[]; sameDice: { compared: number; differing: number }; settingsOverlap: unknown[] };
    expect(sc.baselineDrift.some((d) => d.flagged)).toBe(false);
    expect(sc.sameDice).toEqual({ compared: 8, differing: 0 });
    expect(sc.settingsOverlap.length).toBe(2);
    expect(same.markdown).toContain('stayed within noise');

    const moved = records.map((r) => (r.combo === 0 ? { ...r, outcomes: { ...r.outcomes, fellDays: r.outcomes.fellDays === null ? null : r.outcomes.fellDays! + 60 } } : r));
    const changed = runContext(plan, moved, { catalog, previous: { plan, records, id: 'before' } });
    const cc = changed.json.comparison as { baselineDrift: { outcome: string; flagged: boolean }[]; sameDice: { differing: number } };
    expect(cc.baselineDrift.find((d) => d.outcome === 'fellDays')?.flagged).toBe(true);
    expect(cc.sameDice.differing).toBe(7);
    expect(changed.markdown).toContain('moved beyond noise');
  });
});

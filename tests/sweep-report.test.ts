import { describe, expect, it } from 'vitest';
import { sweepReport } from '../tools/lib/sweep-report';
import type { OutcomeInfo, SweepPlan, SweepRecord } from '../tools/lib/sweep-types';

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const outcomes: Record<string, OutcomeInfo> = {
  fellDays: { label: 'Days until Paris fell', unit: 'days' },
  losses: { label: 'German losses', unit: 'men' },
  moscowFell: { label: 'Day Moscow fell', unit: 'days', note: 'Empty when it never fell' },
};

/** strong (3 values) moves fellDays by 20 per step; weak (2 values) does nothing. */
function fakeSweep(repeats = 20) {
  const plan: SweepPlan = {
    name: 'fake',
    description: 'A made-up sweep.',
    test: { kind: 'war', war: 'france' },
    settings: { 'rules.combat.strong': [0, 1, 2], 'rules.combat.weak': ['a', 'b'] },
    repeats,
    goals: { fellDays: { target: 40, tolerance: 8 }, losses: { better: 'lower', weight: 0.5 } },
  };
  const combos: Record<string, unknown>[] = [{}];
  for (const s of [0, 1, 2]) for (const w of ['a', 'b']) combos.push({ 'rules.combat.strong': s, 'rules.combat.weak': w });
  const rand = lcg(7);
  const noise: number[] = [];
  for (let r = 0; r < repeats; r++) noise.push((rand() - 0.5) * 12);
  const records: SweepRecord[] = [];
  combos.forEach((values, combo) => {
    for (let rep = 0; rep < repeats; rep++) {
      const s = (values['rules.combat.strong'] as number | undefined) ?? 0;
      records.push({
        run: `${combo}#${rep}`,
        combo,
        values,
        rep,
        seed: rep + 1,
        outcomes: {
          fellDays: 80 - 20 * s + noise[rep]! + (rand() - 0.5) * 4,
          losses: 1000 + rand() * 100,
          moscowFell: rand() < 0.6 ? null : 100 + rand() * 50,
        },
        seconds: 2,
      });
    }
  });
  return { plan, records };
}

describe('sweep report', () => {
  it('names the strong setting first and measures how much it explains', () => {
    const { plan, records } = fakeSweep();
    const { summary, csv } = sweepReport(plan, outcomes, records);
    const effects = summary.slice(summary.indexOf('## Effect of each setting'));
    expect(effects.indexOf('### rules.combat.strong')).toBeGreaterThan(-1);
    expect(effects.indexOf('### rules.combat.strong')).toBeLessThan(effects.indexOf('### rules.combat.weak'));
    // Between-group spread: levels at 80/60/40 -> var 266.7; noise var about 12+1.3 -> eta² about 0.95.
    const m = /- fellDays: .* share (\d+)%/.exec(effects);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThan(88);
    expect(summary).toMatch(/luck\/dice/);
    expect(summary).toContain('(baseline)');
    expect(summary).toContain('## Next steps');
    expect(summary.split('\n').length).toBeLessThan(250);
    // strong=2 lands fellDays on target (40); strong=0 is the baseline's value, so strong=2 beats it.
    expect(summary).toContain('▲');
    expect(summary).toMatch(/paired t-test/);
    expect(csv.split('\n')[0]).toBe('run,combo,rep,seed,rules.combat.strong,rules.combat.weak,fellDays,losses,moscowFell,seconds,error');
    expect(csv.trim().split('\n').length).toBe(records.length + 1);
    expect(summary).toContain('Outcomes that often never happened');
  });

  it('is deterministic and embeds the data in a self-contained page', () => {
    const { plan, records } = fakeSweep(6);
    const a = sweepReport(plan, outcomes, records, { links: [{ label: 'game 1', path: 'games/1.md' }], notes: ['look'] });
    const b = sweepReport(plan, outcomes, [...records].reverse(), { links: [{ label: 'game 1', path: 'games/1.md' }], notes: ['look'] });
    expect(a).toEqual(b);
    expect(a.html).toContain('<script id="sweep-data" type="application/json">');
    expect(a.html).toContain('"fellDays"');
    expect(a.html).not.toMatch(/<script[^>]+src=/);
    expect(a.html).not.toMatch(/<link[^>]+href=["']?http/);
    expect(a.summary).toContain('## Look closer');
    expect(a.summary).toContain('[game 1](games/1.md)');
  });

  it('groups a range setting into bins and names its best region', () => {
    const rand = lcg(3);
    const plan: SweepPlan = {
      name: 'ranges',
      test: { kind: 'war', war: 'france' },
      settings: { 'rules.attack': { min: 0, max: 100 }, 'rules.flag': [true, false] },
      design: { random: 40 },
      repeats: 4,
      goals: { fellDays: { target: 10, tolerance: 10 } },
    };
    const records: SweepRecord[] = [];
    for (let combo = 0; combo <= 40; combo++) {
      const values: Record<string, unknown> = combo === 0 ? {} : { 'rules.attack': rand() * 100, 'rules.flag': rand() < 0.5 };
      for (let rep = 0; rep < 4; rep++) {
        const a = (values['rules.attack'] as number | undefined) ?? 50;
        records.push({ run: `${combo}#${rep}`, combo, values, rep, seed: rep + 1, outcomes: { fellDays: a + rand() * 5 }, seconds: 1 });
      }
    }
    const { summary, html } = sweepReport(plan, outcomes, records);
    expect(summary).toMatch(/rules\.attack \(range [\d.]+–[\d.]+, grouped into 5 bins/);
    // Low attack lands on the target, so the lowest bin is the best region.
    const m = /### rules\.attack[^\n]*\nBest region: ([\d.]+)–/.exec(summary);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThan(10);
    expect(summary).toMatch(/rules\.attack: the best region is .*narrow the range/);
    expect(html).toContain('"binned":true');
    const luck = /- (\d+)% of the spread in fellDays is luck/.exec(summary);
    expect(Number(luck![1])).toBeLessThan(10);
  });

  it('copes with odd sweeps', () => {
    const base = { name: 'odd', test: { kind: 'game', years: 1 } as const, repeats: 1 };
    const cases: [SweepPlan, SweepRecord[]][] = [
      [{ ...base, settings: {} }, []],
      [{ ...base, settings: {} }, [{ run: '0#0', combo: 0, values: {}, rep: 0, seed: 1, outcomes: { fellDays: 3 }, seconds: 1 }]],
      [
        { ...base, settings: { 'rules.x': [true, false] }, goals: { fellDays: { target: 1 } } },
        [
          { run: '0#0', combo: 0, values: { 'rules.x': true }, rep: 0, seed: 1, outcomes: { fellDays: null }, seconds: 1 },
          { run: '1#0', combo: 1, values: { 'rules.x': false }, rep: 0, seed: 1, outcomes: {}, seconds: 1, error: 'boom' },
        ],
      ],
      [
        { ...base, settings: { 'rules.y': ['p', 'q'] }, goals: { losses: { better: 'higher' } } },
        [{ run: '0#0', combo: 0, values: {}, rep: 0, seed: 1, outcomes: {}, seconds: 1, error: 'crash\nstack' }],
      ],
    ];
    for (const [plan, records] of cases) {
      const r = sweepReport(plan, outcomes, records);
      expect(r.summary).toContain('# Sweep: odd');
      expect(r.html).toContain('</html>');
      expect(r.csv.split('\n')[0]).toContain('run,combo');
    }
  });

  it('shows how often each decision check passed, worst first', () => {
    const { plan, records } = fakeSweep(4);
    for (const r of records) {
      r.outcomes['dec.DEU.mainEffort.FRA'] = r.rep === 0 ? 0 : 1;
      r.outcomes['dec.DEU.mainEffort.FRA.value'] = 700;
      r.outcomes['dec.GBR.idle'] = 0;
    }
    const labels: Record<string, OutcomeInfo> = { ...outcomes, 'dec.DEU.mainEffort.FRA': { label: 'DEU: Main effort where history put it (against FRA)', unit: 'yes=1' }, 'dec.GBR.idle': { label: 'GBR: Nobody idle at war', unit: 'yes=1' } };
    const { summary } = sweepReport(plan, labels, records);
    const part = summary.slice(summary.indexOf('## Decisions the computer made'));
    expect(part).toMatch(/\| GBR: Nobody idle at war \| 0(\.0)?% \|/);
    expect(part).toMatch(/\| DEU: Main effort where history put it \(against FRA\) \| 75(\.0)?% \|/);
    expect(part.indexOf('GBR: Nobody idle')).toBeLessThan(part.indexOf('DEU: Main effort'));
    expect(part.split('\n## ')[0]).not.toContain('.value');
  });
});

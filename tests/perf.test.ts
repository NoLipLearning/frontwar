import { describe, expect, it } from 'vitest';
import { count, lastTook, note, perfReport, timed } from '../src/ui/perf';

describe('interface stopwatch', () => {
  it('counts timings per name and keeps the latest', () => {
    perfReport(true);
    note('screens', 10);
    note('screens', 30);
    count('map ground');
    expect(timed('sum', () => 2 + 2)).toBe(4);
    expect(lastTook('screens')).toBe(30);
    expect(lastTook('nothing yet')).toBe(0);
    const report = perfReport(true);
    expect(report.parts.screens!.worstMs).toBe(30);
    expect(report.parts['map ground']).toBeDefined();
    expect(report.parts.sum).toBeDefined();
    expect(Object.keys(perfReport().parts)).toEqual([]);
  });
});

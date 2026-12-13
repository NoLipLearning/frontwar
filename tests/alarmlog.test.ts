import { describe, expect, it } from 'vitest';
import { ALARM_CAP, ALARM_RECENT_DAYS, alarmChanges, alarmDue, newAlarmLog, recordAlarm } from '../src/sim/alarmlog';

describe('alarm log', () => {
  it('records one entry per day and ignores a day already noted', () => {
    const log = newAlarmLog();
    recordAlarm(log, 1, 100);
    recordAlarm(log, 1, 900);
    recordAlarm(log, 2, 120);
    expect(log.recent).toEqual([{ day: 1, milli: 100 }, { day: 2, milli: 120 }]);
  });

  it('keeps only the last 120 days in the recent list', () => {
    const log = newAlarmLog();
    for (let d = 0; d < 500; d++) recordAlarm(log, d, d % 1000);
    expect(log.recent.length).toBe(ALARM_RECENT_DAYS);
    expect(log.recent[0]!.day).toBe(500 - ALARM_RECENT_DAYS);
    expect(log.recent[log.recent.length - 1]!.day).toBe(499);
  });

  it('thins the long series and stays under the cap until 2100', () => {
    const log = newAlarmLog();
    const days = 164 * 365;
    for (let d = 0; d < days; d++) recordAlarm(log, d, (d * 7) % 1000);
    expect(log.days.length).toBeLessThanOrEqual(ALARM_CAP);
    expect(log.days.length).toBe(log.milli.length);
    expect(log.days[0]).toBe(0);
    expect(log.gapDays).toBeGreaterThan(3);
    for (let i = 1; i < log.days.length; i++) expect(log.days[i]!).toBeGreaterThan(log.days[i - 1]!);
    expect(days - log.days[log.days.length - 1]!).toBeLessThanOrEqual(log.gapDays);
    expect(Number.isInteger(log.gapDays)).toBe(true);
  });

  it('lists days that moved by at least half a point, newest first', () => {
    const log = newAlarmLog();
    [[1, 100], [2, 104], [3, 154], [4, 154], [5, 100], [6, 95]].forEach(([d, m]) => recordAlarm(log, d!, m!));
    const changes = alarmChanges(log);
    expect(changes.map((c) => [c.day, c.delta])).toEqual([[6, -5], [5, -54], [3, 50]]);
    expect(alarmChanges(log, 5, 2).length).toBe(2);
  });

  it('is due on the first hour of a day, or when empty', () => {
    const log = newAlarmLog();
    expect(alarmDue(log, 5)).toBe(true);
    recordAlarm(log, 0, 0);
    expect(alarmDue(log, 5)).toBe(false);
    expect(alarmDue(log, 24)).toBe(true);
  });
});

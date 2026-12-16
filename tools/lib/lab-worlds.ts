// The offline lab's saved worlds: the 1936 start played on by the computer (one history per seed)
// and saved at the dates the lab's scenarios start from. Also writes, for each history, the day each
// historical milestone first held before the March 1940 save (the lab's "continuation" score needs it).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import leagueBook from '../../data/ai/league.json';
import { HOURS_PER_DAY, dayFromText, saveGame } from '../../src/sim';
import { milestoneContext, milestoneHolds, type Milestone } from '../league';
import { computerGame, type World } from './world';

export const LAB_DATES = ['1939-09-01', '1940-03-01', '1941-06-01'];
export const LAB_HISTORIES = 9;

export interface LabWorldParams { seed: number; dir: string }
export interface LabWorldResult { seed: number; seen: Record<string, number | null>; seconds: number }

export function makeLabWorld(world: World, p: LabWorldParams, log: (line: string) => void = () => {}): LabWorldResult {
  const t0 = Date.now();
  const session = computerGame(world, p.seed, '1936');
  const s = session.state;
  const milestones = (leagueBook as { milestones: Milestone[] }).milestones;
  const ctx = milestoneContext(s, world.land);
  for (const c of world.scenario.countries) ctx.capitals[c.id] = (c as unknown as { capital: number }).capital;
  const seen: Record<string, number | null> = {};
  for (const m of milestones) seen[m.id] = null;
  mkdirSync(p.dir, { recursive: true });
  const cutForMarch = dayFromText('1940-03-01');
  for (const date of LAB_DATES) {
    const target = dayFromText(date);
    while (s.hour / HOURS_PER_DAY < target) {
      const day = s.hour / HOURS_PER_DAY;
      const next = Math.min(target, (Math.floor(day / 30) + 1) * 30);
      session.advance((next - day) * HOURS_PER_DAY);
      const d = s.hour / HOURS_PER_DAY;
      if (d % 30 === 0 && d <= cutForMarch) for (const m of milestones) if (seen[m.id] === null && milestoneHolds(s, m.test, ctx)) seen[m.id] = d;
    }
    writeFileSync(join(p.dir, `${p.seed}-${date}.gz`), gzipSync(saveGame(s), { level: 9 }));
    log(`world ${p.seed} saved ${date}`);
  }
  return { seed: p.seed, seen, seconds: Math.round((Date.now() - t0) / 100) / 10 };
}

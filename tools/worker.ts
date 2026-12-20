// One job of a parallel run (see tools/lib/parallel.ts): reads the job from a file, does it, and
// writes the result to another file. Not run by hand.
import { readFileSync, writeFileSync } from 'node:fs';
import type { Job } from './lib/parallel';
import { loadWorld } from './lib/world';
import { playWatchedGame, type WatchedGameParams } from './lib/game-run';
import { fightMany, type LabScenario } from './lib/battle-lab';
import { play } from './observe';
import { playQuick, type QuickParams } from './lib/quick';
import { makeLabWorld, type LabWorldParams } from './lib/lab-worlds';
import { keepGame, playSweepGame, warSave, type SweepGame } from './lib/sweep';
import type { SweepPlan } from './lib/sweep-types';
import { playWhy, type WhyParams } from './lib/why';
import { playDecisionGame, type DecisionGameParams } from './lib/decisions';

export async function main(args: string[]): Promise<number> {
  const [input, output] = args;
  if (!input || !output) throw new Error('The worker is started by the other tools, not by hand.');
  const job = JSON.parse(readFileSync(input, 'utf8')) as Job;
  const world = loadWorld();
  let result: unknown;
  if (job.kind === 'game') result = playWatchedGame(world, job.params as WatchedGameParams, console.log);
  else if (job.kind === 'soak') {
    const p = job.params as { seed: number; years: number };
    result = play(world, p.seed, p.years, 5, console.log);
  } else if (job.kind === 'quick') {
    result = playQuick(world, job.params as QuickParams);
  } else if (job.kind === 'why') {
    result = playWhy(world, job.params as WhyParams);
  } else if (job.kind === 'decisions') {
    result = playDecisionGame(world, job.params as DecisionGameParams, console.log);
  } else if (job.kind === 'labworld') {
    result = makeLabWorld(world, job.params as LabWorldParams, console.log);
  } else if (job.kind === 'battles') {
    const p = job.params as { scenarios: LabScenario[]; runs: number; seed: number };
    result = p.scenarios.map((s) => { const r = fightMany(world, s, p.runs, p.seed); return { ...r, runs: [] }; });
  } else if (job.kind === 'sweep-save') {
    const p = job.params as { plan: SweepPlan; rep: number; fresh: boolean };
    warSave(world, p.plan, p.rep, p.fresh);
    result = true;
  } else if (job.kind === 'sweep') {
    // A game that crashes is recorded as such and the sweep goes on.
    const p = job.params as { plan: SweepPlan; game: SweepGame; dir: string; resultsFile: string };
    try {
      const played = playSweepGame(world, p.plan, p.game);
      keepGame(p.dir, p.resultsFile, played);
      result = played.record;
    } catch (error) {
      const g = p.game;
      const record = { run: g.run, combo: g.combo, values: g.values, rep: g.rep, seed: g.seed, outcomes: {}, seconds: 0, error: String((error as Error)?.stack ?? error).slice(0, 2000) };
      keepGame(p.dir, p.resultsFile, { record, story: null, digest: `# Game ${g.run} crashed\n\n${record.error}\n` });
      result = record;
    }
    console.log(`@done ${p.game.run}${(result as { error?: string }).error ? ' CRASHED' : ''} ${(result as { seconds: number }).seconds}s`);
  } else throw new Error(`Unknown kind of job "${job.kind}"`);
  writeFileSync(output, JSON.stringify(result));
  return 0;
}

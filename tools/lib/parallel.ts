// Plays several test games at once, each in its own process, so a set of games takes about as
// long as the slowest one instead of the sum of them all. Each game is still played by one
// processor from its own seed, so its result is the same whether it runs alone or beside others.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Job {
  /** Which kind of work (see tools/worker.ts). */
  kind: string;
  /** A short name for progress lines, such as "seed 3". */
  label: string;
  params: unknown;
}

/** How many games to play at once when not told: one per processor, leaving one free on bigger machines. */
export function defaultJobs(): number {
  const cores = availableParallelism();
  return Math.max(1, cores > 4 ? cores - 1 : cores);
}

/** Runs the jobs, at most `atOnce` at a time, and returns their results in the order of the jobs. */
export async function runJobs<T>(jobs: Job[], atOnce: number, log: (line: string) => void = console.log): Promise<T[]> {
  const dir = mkdtempSync(join(tmpdir(), 'frontwar-jobs-'));
  const results = new Array<T>(jobs.length);
  let next = 0;
  let failed: Error | null = null;
  const runOne = (index: number) =>
    new Promise<void>((resolve) => {
      const job = jobs[index]!;
      const input = join(dir, `job-${index}.json`), output = join(dir, `result-${index}.json`);
      writeFileSync(input, JSON.stringify(job));
      const child = spawn(process.execPath, ['tools/run-ts.mjs', 'tools/worker.ts', input, output], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
      let tail = '';
      const forward = (chunk: Buffer) => {
        tail += chunk.toString();
        const lines = tail.split('\n');
        tail = lines.pop() ?? '';
        for (const line of lines) if (line.trim()) log(`  [${job.label}] ${line.trim()}`);
      };
      child.stdout.on('data', forward);
      child.stderr.on('data', forward);
      child.on('close', (code) => {
        try {
          if (code !== 0) throw new Error(`${job.label} stopped with code ${code}${tail ? `: ${tail}` : ''}`);
          results[index] = JSON.parse(readFileSync(output, 'utf8')) as T;
        } catch (error) {
          failed ??= error as Error;
        }
        resolve();
      });
    });
  const lane = async () => {
    while (next < jobs.length && !failed) await runOne(next++);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(atOnce, jobs.length)) }, lane));
  rmSync(dir, { recursive: true, force: true });
  if (failed) throw failed;
  return results;
}

#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { built } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const rl = createInterface({ input, output });
const ask = async (label, fallback) => {
  const answer = (await rl.question(`${label} [${fallback}]: `)).trim();
  return answer || String(fallback);
};
const positiveInt = async (label, fallback, min = 1, max = 100000) => {
  while (true) {
    const raw = await ask(label, fallback);
    const value = Number(raw);
    if (Number.isSafeInteger(value) && value >= min && value <= max) return value;
    console.log(`Enter a whole number from ${min} to ${max}.`);
  }
};
const choose = async (label, choices, fallback) => {
  const allowed = choices.map((x) => x.toLowerCase());
  while (true) {
    const value = (await ask(label, fallback)).toLowerCase();
    if (allowed.includes(value)) return value;
    console.log(`Choose one of: ${choices.join(', ')}.`);
  }
};

function launch(args) {
  console.log(`\nRunning: node run.mjs ${args.join(' ')}`);
  console.log('Results and progress are saved under output/. Reuse the same arguments to resume.\n');
  const result = spawnSync(process.execPath, ['run.mjs', ...args], {
    cwd: here,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) {
    console.error(`Could not start Node: ${result.error.message}`);
    return 1;
  }
  if (result.signal) {
    console.error(`Runner stopped by signal ${result.signal}.`);
    return 1;
  }
  return result.status ?? 1;
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    console.error('This runner needs Node.js 22 or 24. Install one of those versions, then launch this wizard again.');
    return 1;
  }
  if (!existsSync(resolve(here, 'run.mjs'))) {
    console.error('The runner file run.mjs is missing from this folder.');
    return 1;
  }

  console.log('\nFrontWar offline runner');
  console.log(`Game ${built.game} · commit ${built.commit} · built ${built.date}\n`);
  console.log('1) Demo: re-read the OLD saved study and predict 1,000 candidates (no game simulation)');
  console.log('2) Battle balance');
  console.log('3) Parameter matrix');
  console.log('4) Scenario game (west, east, winter, China, continuation or campaign)');
  console.log('5) Historical timing sweep: 10 configurations, March 1940–1942');
  console.log('6) Run a custom plan.json');
  console.log('\nFull campaigns can take a long time. Choose a short scenario to get results sooner.');
  console.log('Node 22 or 24 is required. Results go in output/. Reuse identical arguments to resume.\n');

  const action = await choose('Choose 1–6', ['1','2','3','4','5','6'], '1');
  if (action === '1') return launch(['demo']);
  if (action === '2') {
    const count = await positiveInt('Battle rolls', 1000, 1, 1000000);
    const jobs = await positiveInt('Workers', 2, 1, 64);
    return launch(['run', 'battle', '--count', String(count), '--jobs', String(jobs)]);
  }
  if (action === '3') {
    const count = await positiveInt('Runs per parameter cell', 250, 1, 100000);
    const jobs = await positiveInt('Workers', 2, 1, 64);
    return launch(['run', 'matrix', '--count', String(count), '--jobs', String(jobs)]);
  }
  if (action === '4') {
    const mode = await choose('Scenario (west/east/campaign/winter/china/continuation)', ['west','east','campaign','winter','china','continuation'], 'west');
    const suggested = mode === 'campaign' ? 1 : 3;
    const count = await positiveInt(`Games (${mode === 'campaign' ? 'full campaigns are slow' : 'small scenario batch'})`, suggested, 1, 10000);
    const jobs = await positiveInt('Workers', 2, 1, 64);
    const seed = await positiveInt('Starting seed', 1, 1, 4294867295);
    return launch(['run', mode, '--count', String(count), '--jobs', String(jobs), '--seed', String(seed)]);
  }
  if (action === '5') {
    console.log('This checks 10 configurations across the March 1940–1942 timing window.');
    const count = await positiveInt('Runs per configuration', 8, 1, 10000);
    const jobs = await positiveInt('Workers', 2, 1, 64);
    return launch(['run', 'sweep', '--count', String(count), '--jobs', String(jobs)]);
  }

  const plan = (await ask('Plan file path', 'plan.json')).trim();
  const jobs = await positiveInt('Workers', 2, 1, 64);
  return launch(['run', plan, '--jobs', String(jobs)]);
}

try {
  const status = await main();
  if (status !== 0) process.exitCode = status;
} catch (error) {
  console.error(`\nWizard error: ${error?.message ?? error}`);
  process.exitCode = 1;
} finally {
  rl.close();
}

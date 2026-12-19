# Tuning Lab app: the contract between its parts

The Tuning Lab is a program the owner runs on his own computer (Mac first; Windows/Linux too) with
only Node.js installed: a small local web server (`tools/lab/app/server.mjs`) that opens a page in
his browser (`tools/lab/app/index.html`). It plans, runs, watches, browses and exports tuning sweeps
(see tools/lib/sweep-types.ts, tools/lib/sweep.ts, tools/lib/sweep-report.ts, tools/lib/telemetry.ts).
No internet, no Claude, no repository needed: it ships inside the offline lab download
(`npm run lab:pack` → reports/lab/FrontWar-Lab.zip), and runs from the repository with
`npm run tuning-lab`.

## Parts and owners

- `tools/lib/tuning-engine.ts` — the bundle entry (Vite bundles it with the whole game into
  `tuning-engine.mjs`). Exports (all synchronous unless noted):
  - `tests(): TestInfo[]` — the tests the app offers (France 1940, Russia 1941, whole game from 1939, whole game from 1936), with label, plain description, outcome infos, default goals, minutes per game estimate.
  - `catalog(): RuleEntry[]` — every number the owner can vary (from tools/lib/sweep-context.ts).
  - `checkPlan(plan): string[]` — problems (empty = fine), including unknown paths.
  - `listGames(plan): SweepGame[]`.
  - `playGame(plan, game, worldsDir): PlayedGame` — one game; war tests start from the lab's saved worlds `worldsDir/<seed>-<date>.gz` (tools/lib/lab-worlds.ts; history seed = 1 + rep % 9), not reports/quick. Rule changes are global, so the server plays each game in a fresh worker thread.
  - `writeReport(dir)` — summary.md, dashboard.html, results.csv, context.json, CONTEXT.md for a run folder.
- `tools/lib/sweep-context.ts` — context the games don't carry (rule catalog, history yardsticks, noise, comparison with an earlier run, version). Exports `buildCatalog()`, `runContext(plan, records, previous?) → { json, markdown }`.
- `tools/lab/app/server.mjs` + `tools/lab/app/play-worker.mjs` — the server (plain node:http, binds 127.0.0.1 only, port 4317 or the next free one), the queue (N worker threads, one game each), runs on disk, export zip writer, opens the browser.
- `tools/lab/app/index.html` — the page (one self-contained file: inline CSS + JS, no CDN).
- `tools/lab/app/Tuning-Lab.command` (Mac), `Tuning-Lab.cmd` (Windows), `tuning-lab.sh` (Linux) — double-click starters.

## Runs on disk

`<lab folder>/runs/<run id>/` where run id = `YYYYMMDD-HHMMSS-<plan name>`:
plan.json, meta.json ({ id, name, created, version, commit, jobs, status: queued|running|stopped|done|failed, done, total, failed, started, finished, secondsPerGame }),
results.jsonl (one SweepRecord per line), stories/<combo>-r<rep>.md and .json.gz, summary.md, dashboard.html, results.csv, context.json, CONTEXT.md.
In the repository the lab folder is `reports/tuning-lab/`.

## HTTP API (JSON unless said)

- `GET /` → index.html.
- `GET /api/info` → `{ version, commit, built, cores, defaultJobs, tests: TestInfo[] }`.
- `GET /api/catalog` → `RuleEntry[]`: `{ path, value, file, group, label, unit, note?, min?, max?, usedIn?: string[] }` (path as in plans: `rules.…` or `land.…`).
- `POST /api/check` body `SweepPlan` → `{ problems: string[], games: number, combinations: number, minutes: number }` (estimated minutes with the default jobs).
- `POST /api/runs` body `{ plan: SweepPlan, jobs?: number }` → `{ id }` and starts it (one run at a time; later ones queue).
- `GET /api/runs` → `Meta[]`, newest first.
- `GET /api/runs/:id` → `{ meta, plan, recent: SweepRecord[] (last 20), progress: { done, total, failed, etaMinutes } , outcomes: Record<string, OutcomeInfo> }`.
- `GET /api/runs/:id/records` → all SweepRecords (for live charts).
- `POST /api/runs/:id/stop` → stops after the games under way (status stopped). `POST /api/runs/:id/resume` → continues (skips games already recorded). `POST /api/runs/:id/report` → rewrites the report files now (also done automatically at the end and every ~25 games).
- `GET /api/runs/:id/file/<name>` → a file of the run (summary.md, dashboard.html, results.csv, CONTEXT.md, context.json, stories/...), with the right content type.
- `GET /api/runs/:id/export` → `application/zip`, `FrontWar-<run id>.zip` with the whole run folder (README-FIRST.md on top saying what each file is and to hand the zip to Claude).
- `DELETE /api/runs/:id` → removes a stopped/done run.

## Studies: hundreds of different simulations in one click (added)

A study is a named set of runs queued together and exported together, for Claude to analyse later.
The built-in study "Study for Claude" queues, for example: France 1940 and Russia 1941 each with ~40 random mixes of
the ~6–10 most influential numbers for that war (from the catalog, ranges = catalog min/max) × 4 games, plus whole games
from 1939 (4 years) with ~12 mixes × 3 games, plus the rules as they are in each — a few hundred games in all, a few hours
on a laptop. Its size is chosen by a "games budget" (default 400) the engine spreads over the runs.

- Engine: `studies(): StudyInfo[]` → `{ id, label, description, runs: { name, plan: SweepPlan }[] }` built for a budget (`studyPlans(id, budget): SweepPlan[]`).
- `GET /api/studies` → `StudyInfo[]` (with the default budget). `POST /api/studies` body `{ id, budget?, jobs? }` → `{ studyId, runIds: string[] }`; the runs queue one after another; each run's meta.json gets `study: studyId`.
- `GET /api/studies/:studyId` → `{ studyId, label, runIds, progress: { done, total, failed, etaMinutes } }`. `GET /api/studies` also lists started studies under `started`.
- `GET /api/studies/:studyId/export` → one zip: every run folder under `runs/`, plus a top-level `STUDY.md` (what was run, each run's one-paragraph result from its summary, links to each run's summary.md/CONTEXT.md, what to ask Claude).

## As built (server.mjs + tuning-engine.ts): details and additions

- Errors are JSON `{ error: string }` with a 4xx/5xx status; `POST /api/runs` with a bad plan answers 400 `{ error, problems: string[] }`.
- `GET /api/info` also has `maxJobs` (cores, capped at about 1.25 GB of memory per game) and `worlds` (how many saved histories the war tests cycle through).
- `TestInfo` = `{ id: 'france'|'soviet'|'game1939'|'game1936', label, description, test: SweepTest, outcomes: Record<string, OutcomeInfo>, goals: Record<string, SweepGoal>, minutesPerGame }`. War tests record `capitalHeld` (1 = the defender's capital never fell); Russia 1941's goals reward Moscow holding (`capitalHeld` target 1, weight 2; `held6` higher), France 1940's reward Paris falling near history (`inWindow` target 1, weight 2; `fellDays` target 105 ± 30).
- `POST /api/runs/:id/stop` answers `{ ok, status }` where status is `stopping` while the games under way finish, or `stopped` (a queued run stops at once). Resume of a done run does nothing new.
- `DELETE /api/runs/:id` answers 409 while the run is playing; a queued run is taken off the queue and deleted.
- `GET /api/studies` → `{ studies: StudyInfo[], started: Study[] }` (`?budget=N` builds `studies` for another budget). `StudyInfo` = `{ id, label, description, budget, games, coreHours, runs: { name, test, plan }[] }`; studies offered: `claude` (France, Russia, whole game from 1939) and `wars` (France and Russia only). A budget under 60 uses 2 games per mix (1 for whole games, which then last 1 year) so a tiny study is a quick smoke test.
- `Study` (started) = `{ studyId, id, label, description, budget, games, runIds, created, progress: { done, total, failed, etaMinutes, status: queued|running|stopped|done }, runs: Meta[] }`; `GET /api/studies/:studyId` answers the same. Started studies are kept in `<lab>/studies/<studyId>.json`; study ids look like `YYYYMMDD-HHMMSS-study-<id>`.
- `POST /api/studies/:studyId/stop` and `/resume` stop or resume all its runs.
- A lab restart turns runs left `running` or `queued` into `stopped`; Resume (or the study's resume) carries on, skipping games already recorded.
- Engine extras: `VERSION`, `DEFAULT_BUDGET`, `testOf(plan)`, `minutesPerGame(plan)`, `combinations(plan)`, `histories(worldsDir, date)`, `warWorldFile(worldsDir, plan, rep)`, `outcomes(plan, records)`, `crashedGame(game, error)`, `readResults(dir)`, `keepGame(dir, played)`, `ruleValue(path)`; `writeReport(dir, previous?, { version, worlds })`.
- War tests use the lab worlds `worlds/<h>-<cut>.gz` (cut 1940-03-01 for France, 1941-06-01 for Russia); repeat r uses the r-th saved history mod how many there are (with nine: history 1 + r % 9), or mod the plan's `test.saves` if smaller. The whole game from 1939 starts from the bundled 1939 start, as `npm run sweep` does.
- Exports are written by `zip.mjs` (deflate + CRC-32, no zip64: under 4 GB and 65,535 files each).

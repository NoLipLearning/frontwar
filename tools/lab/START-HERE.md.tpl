# FrontWar Offline Lab

**Built from game {{game}} · commit {{commit}} · {{date}}.** Every merge into the game rebuilds this lab from the latest code, so what you test here is what the game does now. Download the newest zip from {{link}}.

**Run something first** (steps below). Each run writes its own results page. `Saved-Results-OLD-STUDY.html` is a frozen study from an older version of the game (56 measured continuations): useful to see what a results page looks like, not as a picture of the game today.

## New: the Tuning Lab app

Double-click `Tuning-Lab.command` (Mac), `Tuning-Lab.cmd` (Windows) or `tuning-lab.sh` (Linux). A page opens in your browser where you can start a **Study for Claude** with one click, or pick any rule numbers and ranges yourself, watch the results come in, and press **Export** to get one zip to give Claude.

## Run on your computer

1. Extract the entire ZIP to a writable folder. Keep the 27 files in `worlds` together.
2. Install [Node.js](https://nodejs.org/) 22 or 24 if needed. After installation every test runs locally, without npm setup, credentials or a server.
3. Open `Start-Windows.cmd`, `Start-Mac.command` or `Start-Linux.sh`. If a launcher will not open, run `node menu.mjs` in the extracted folder.
4. Pick **1** for a quick model demo or **2** for 1,000 simulated battles. Start with two to four workers. At the end, open the printed path to `index.html`. Each experiment has its own folder under `output`.

To design your own test, open **Plan-Builder.html** in your browser. Choose a scenario and one or more rules, then download the JSON. Pick **6** and enter the file path without quotation marks. You can also move it beside `run.mjs` and enter just its filename. Keep the original plan for repeatability. Check the total game count before starting. Random draws within a small range can repeat.

## Choose the right test

| Menu or preset | What it measures | Cost per setting |
|---|---|---|
| 1 · demo | Fits a model to archived observations and scores 1,000 combinations | Zero new games |
| 2 · battle | Two German armour divisions vs three French infantry on open plains by default | One roll per seed |
| 3 · matrix | Plains, forest and hills with fort levels zero and two | Six groups of 250 by default |
| 4 · west | March 1, 1940 to Paris loss or December 1, 1940 | Up to nine months |
| 4 · east | June 1, 1941 to Moscow loss or March 1, 1942 | Up to nine months |
| 4 · winter | September 1, 1939 to June 1, 1940, measuring Helsinki survival | Nine months |
| 4 · continuation | March 1, 1940 to January 1, 1942, measuring both fronts and inherited history | 22 months |
| 4 · china | Fresh 1936 start to August 1, 1938 | 31 months |
| 4 · campaign | Fresh 1936 start to January 1, 1942 | Six years |
| 5 · sweep | Control plus nine single changes in continuation mode | 80 games at eight seeds per setting |
| 6 · custom | Choose a saved JSON, including the provided plan.json or battle.json | Count × number of settings |

**To test a thousand real games**, first time a small batch of the same mode. Multiply its elapsed time by 1,000 divided by the number completed, keeping worker count fixed. Full campaigns can take a long time. The command with `--dry-run` below only validates the plan. Remove that flag to execute it.

```sh
node run.mjs check
node run.mjs demo
node run.mjs run battle --count 1000 --jobs 4
node run.mjs run matrix --count 250 --jobs 4
node run.mjs run west --count 8 --jobs 4
node run.mjs run plan.json --dry-run
node run.mjs run campaign --count 1000 --jobs 4 --dry-run
node run.mjs run output/demo/verify.json --jobs 4 --dry-run
```

Run commands individually from this folder. Use `--seed 1` to specify the first seed. The number after `--count` applies to **each** setting. Worker count is capped by available CPUs and estimated RAM. Use Ctrl+C to pause. Rerun with the same plan, count and seed to resume. Changing only the worker count is fine. A completed game or batch of up to 50 battle rolls stays on disk. Interrupted work inside a batch or game restarts. Run one copy of a given experiment at a time.

## Read the results

- **For an engineer or Claude**, share `Engineer-brief.md`, `groups.csv`, `runs.csv` and `plan.json` from the result folder. Include `summary.json` for dashboard data. For the demo the source is `sample.json`. Raw game logs are in `raw/*.json.gz` for new experiments.
- **For debugging**, inspect the first rear assignment excess, first low supply and first stalled army markers, plus sampled orders, stockpiles and posture in the raw logs. These flags identify observations to investigate. The saved study lacks some newer diagnostics. Blank or unrelated fields carry no evidence about other scenarios.
- **For prediction**, the runner fits a ridge regression when at least three distinct complete settings have clean observations. It averages repeated seeds by setting before fitting and ranks up to 1,000 candidates inside the ranges tested. See `training.csv`, `predictions.csv` and `predictions.json`. The generated `verify.json` pairs a new control with up to five candidates for eight seeds each. The demo verification plan would run 48 real continuations. No tuning is applied to the game.
- **For comparison**, keep mode and seeds fixed for each control and treatment. A new plan uses only its own observations. A suggested workflow is to compare a control against several single changes, check prediction error against the mean, then verify the best candidates in fresh campaigns where supported.

The demo (menu 1) uses 40 of the 56 observations of the old frozen study, from five configurations on the same eight seeds. The model missed held-out configuration means by 6.16 points on average, compared with 6.88 using each training set's mean. Five comparisons are a weak basis for prediction. The model cannot learn interactions or nonlinear changes. It has no evidence for untested parameters.

## Scoring and limits

The target score is distinct from the original league history percentage. Continuations award 50 points each for a German capture of Paris in May–August 1940 with positive manpower and a German unit within 200 map km of Moscow in October–December 1941, including the January 1 boundary, while both capitals hold. The proximity column alone counts distance. Campaigns weight those two tests equally with five more goals of Warsaw lost in September–October 1939, Helsinki held, Spain ending in 1939 and direct Japanese control of both the Beijing proxy (Tientsin, province 840) and Nanking (740) in 1937, one point per city before normalization. Short scenarios score their own objectives. Battle scores are attacker win rates.

Saved scenarios use nine histories per start date. Seed 10 reuses world 1 with a different random state and AI seed, and so on. A city already lost at the checkpoint can show the start date. Change earlier outcomes with a fresh start or an earlier checkpoint. The France and Soviet overrides require March 1940 starts. The saved worlds are made fresh from the 1936 start by the computer every time the lab is rebuilt, so they match the current rules. The first nine historical saves are shared across tests, so additional branches cannot establish independent differences in earlier history.

**Version** · Built from FrontWar {{game}}, commit {{commit}}, on {{date}}. The engine file `engine.mjs` is the game's own simulation, bundled; it is rebuilt by `npm run lab:pack` in the repository (or downloaded fresh from the link at the top). No repository checkout is needed to run it. The runner writes only to its local output directory. `node run.mjs check` confirms the 27 saved worlds load and open on the right date. Windows and macOS launchers are included; the zip is built on Linux, so tell the project if a launcher misbehaves.

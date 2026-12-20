# Testing and balance tools

FrontWar is tested by letting the computer play it. Every tool here runs from the command line,
plays by the game's own rules from the same setup the game uses, and writes a report to the
`reports/` folder (not kept in the repository). All of them can also be started by hand on GitHub:
Actions, Test games, Run workflow.

Read a report top down: the first lines say whether anything is wrong; the tables are there to
find out why.

## Which tool for which question

| Question | Command | Takes |
|---|---|---|
| Did my change break anything? | `npm test` | about a minute |
| What did my change do to the game? | `npm run balance -- --quick` | under a minute |
| Is the game balanced and believable overall? | `npm run balance` | about three minutes |
| Who wins this battle, and why? | `npm run battle` | seconds |
| Where does a country's strength come from, month by month? | `npm run metrics` | a few minutes |
| Does the computer follow history? | `npm run league` | several minutes |
| Does one war come out right (Paris, Moscow)? | `npm run quick -- --war france --seeds 8` | 35 seconds for 4 seeds |
| Which of several rule numbers works best, over many games? | `npm run sweep -- sweeps/example-france.json` | tens of minutes to hours; GitHub can split it |
| **Why** did a war go wrong? What was each army doing, and why? | `npm run why -- --war soviet --seeds 2` | about a minute |
| Did the computer **decide** the right things (main effort, army at the border, objectives, landings, wars on time)? | `npm run decisions -- --games 4` | about 10 minutes for whole 1939-45 games |
| Do long games stay sane? | `npm run soak` | long |
| Is the game still the same on every machine? | `npm run determinism` | minutes |
| Is it fast enough? | `npm run speed` | minutes |
| I want to run experiments on my own computer, without the repository | the offline lab (below) | download, then your choice |

Games are played several at once, one per processor (`--jobs 4` sets how many; `--jobs 1` plays
them one after another). A game's result never depends on what runs beside it.

## The balance report: `npm run balance`

One file, `reports/balance.md`, with everything below in it:

- **In short**: sanity alarms, battle sense checks, the history score, and how many figures moved.
- **What moved**: every figure that changed since the kept result, biggest change first. This is
  how to see what a rule change did. Keep a result with `npm run balance -- --keep` (or
  `-- --quick --keep`) BEFORE changing a rule, change it, and run again.
- **Worth a look**: figures that look odd (an air force wiped out in a month, armies with no
  supply, a country that cannot replace its losses). Hints, not verdicts.
- **Battle lab**, **the league**, **the great powers year by year**, **what the computer ordered**.

`--quick` plays two games from the 1939 start to 1941; the full pass plays four from 1936 to 1942
and adds the league and the how-many-it-takes table. The kept results live in
`docs/balance-baseline.json`, one for each kind. A comparison is only made like for like.

Two games from the same rules differ like two playthroughs. Trust a move that shows in many
figures or in every game; doubt a move in one country in one year.

## The battle lab: `npm run battle`

Fights one battle for one province many times with different dice. The battle is fought by the
real rules on real ground chosen from the map to fit (terrain, river, weather), with nothing else
in the world. The standard battles are in `data/lab/battles.json`.

```
npm run battle
npm run battle -- --only inf-3v1-river,inf-3v1-plains --runs 500
npm run battle -- --attacker DEU:armour=2,infantry=4 --defender FRA:infantry=3 --terrain hills --river 1 --forts 2
npm run battle -- --attacker DEU:infantry=1 --defender FRA:infantry=1 --sweep attackers=1,2,3,4,5,6
npm run battle -- --matrix --terrain forest
```

- A side is `COUNTRY:design=count,design=count` and may add `:strength=50`, `:experience=80`,
  `:tech=1940` (every land technology up to that year).
- Ground options: `--terrain`, `--river 0|1|2`, `--forts`, `--weather mud|snow`, `--dug` (days dug
  in), `--from` (provinces attacked from), `--infrastructure`.
- `--sweep` changes one thing over a list of values and shows the battles side by side.
- `--matrix` shows the fewest formations of each design needed to beat one of each.

What the columns mean:

- **Attackers win**: their share of wins, and the range the true share most likely lies in.
- **Margin**: +60% means the attackers won with 60% of their organisation left; -60% that the
  defenders held with 60% left; near zero was a close thing. This is the figure to watch when
  tuning: it moves before the winner changes.
- **Why**: each side's strength in the first hour with its causes (ground, river, forts, dug in,
  crowding, supply, the general).

**Sense checks** are not balance targets. Each says which way a rule must push: a river never
helps the attacker, veterans never fight worse than recruits. Add one with `"harderThan"`,
`"easierThan"`, `"expect": { "winner": ... }` or `"expect": { "contested": true }` (either side
must win between 15% and 85% of the fights: a near-even battle should be decided by the dice)
in the battles file.

## Metrics: `npm run metrics`

For every great power and every game month (`--all` for every country): what it has and what it
made, lost and ordered that month. `reports/metrics-*.csv` opens in a spreadsheet; the `.json`
has the flows by kind of equipment and ship and the computer's orders by kind; the `.md` has
yearly tables and explains every column.

Stocks (industry, formations, supply, aircraft) are read from the game state. Flows (equipment
made, strength lost in battle, aircraft lost, ships sunk) are counted by the simulation's ledger
(`src/sim/ledger.ts`): a counter the rules report to, that they can never read back, so a counted
game plays out exactly like an uncounted one. When a new system makes or destroys something, add a
`tally(...)` line there and a key to `LEDGER_KEYS`.

## Sanity alarms

`checkInvariants` (`src/sim/invariants.ts`) lists everything that must be true of any game:
whole numbers only, nothing negative, nobody off the map, lists in order and bounded. Every tool
that plays games runs it once a game month, and `npm test` runs it every day of the first weeks
of the war. When an alarm rings, the balance and metrics tools replay that month a day at a time
and report **the day it began and what the countries involved were ordered to do that day**.

A sanity alarm is always a bug. When a new system adds state, add its checks.

## Adding to the tools

- A new standard battle: one entry in `data/lab/battles.json`.
- A new yardstick from history: one entry in `data/ai/league.json`.
- A new column in the metrics: `STOCK_COLUMNS` or `FLOW_COLUMNS` in `tools/lib/metrics.ts`.
- Shared code for the tools is in `tools/lib/`; `tests/testtools.test.ts` checks the tools themselves.

## The quick war test

`npm run quick -- --war france|soviet --seeds N [--set path=value ...] [--until YYYY-MM-DD] [--fresh]` plays one war from a saved world just before it (France from 1 March 1940, the Soviet war from 1 June 1941), one seed per processor, and stops when the capital falls or the window ends. It prints, per seed, when the capital fell, how many provinces the attacker held three and six months in, and the formation counts. `--set` changes a rule after the save (paths start with `rules.`, for example `rules.strategy.countries.DEU.offensive.oddsMilli=250`, or `land.`), so a number can be tried without replaying 1936. The first run of a seed builds its save from the 1939 start (about a minute and a half) and keeps it in `reports/quick/`; use `--fresh` after changing any rule that matters before the cut date. It is a way to compare settings quickly; confirm a change with `npm run league` before merging.

## Tuning Lab: `npm run tuning-lab`

A local app over the sweep (`tools/lab/app/`: `server.mjs` on 127.0.0.1:4317, `index.html`, one game per worker thread through the bundled `tools/lib/tuning-engine.ts`). It picks numbers from the rule catalog (`tools/lib/sweep-context.ts`, notes in `tools/lab/rule-notes.json`), runs and resumes plans, shows live charts and exports a zip per run (`README-FIRST.md`, `CONTEXT.md` with history yardsticks, noise and the comparison with the previous run) or per study (`STUDY.md`). "Study for Claude" splits a games budget over France 1940, Russia 1941, the whole game from 1939 and the road to war 1936-39 (`peace1936`: a game from 1 January 1936 stopped on 1 September 1939 by the test's `until` date, judged on the pre-war yardsticks, recording each great power's arsenals, workshops and formations and the world's Alarm on the last day; about 45 seconds a game) with random mixes of each test's key numbers. The HTTP API is in `tools/lab/app/API.md`; `npm run lab:pack` puts the app in the Offline Lab download (`Tuning-Lab.command`/`.cmd`). Runs live in `reports/tuning-lab/` in the repository.

## Tuning sweeps: `npm run sweep`

A sweep tries many rule numbers at once. A plan file in `sweeps/` (shape: `SweepPlan` in `tools/lib/sweep-types.ts`) names a test (one war from its saved world, as in the quick war test, or whole games from a start scored against `data/ai/league.json`), the rule paths and values to try (paths as for `--set`), how many games each combination plays and what a good result is (`goals`). Game number r uses the same dice in every combination, so differences come from the rules, not luck. The rules as they are always play too, as the baseline.

`npm run sweep -- sweeps/<plan>.json [--jobs N] [--limit N] [--fresh]` plays the games one process each and appends one line per game to `reports/sweeps/<plan>/results.jsonl`; running it again continues where it stopped. At the end it writes, in the same folder, `summary.md` (the combinations ranked against the goals, with the spread over the games: read this first), `dashboard.html` (charts, opens in any browser) and `results.csv`. Each game also leaves a short story of what happened; only a selection is kept. `--prepare` only builds the saved worlds of a war test (`--fresh` rebuilds them after a change before the cut date). `--shard K/N` plays one share of the games into `results-shard-K.jsonl`, and `npm run sweep -- --report DIR` merges every results file in a folder into one report. On GitHub, Actions, Tuning sweep, Run workflow splits a plan over up to 20 runners and leaves the merged report as the `sweep-results` artifact.

A sweep only tunes numbers. In a war test the settings act from the cut date, so they cannot show what a rule does to the years before; a game test can. It cannot fix the computer's logic, only show where it breaks. Confirm the best combination with `npm run balance` and `npm run league` before changing the data files. On a Mac, double-clicking `sweeps/run-sweep.command` does all of this from a menu. `sweeps/README.md` is the guide in plain language.

## Why a game went wrong: `npm run why`

Outcome numbers (the league, the quick war test) say *that* something went wrong; this says *why*. The computer tells a diary (`src/sim/diary.ts`) its reason at each decision: which theatre is the main effort and why, what each army aims at, whether it goes, waits (odds, plan, not touching the enemy) or holds (short of men, resting, not the main effort), what its formations did when ordered to attack (started an attack, still attacking, held back by odds, crowded out, marching on own ground, behind the spearhead, no enemy toward the target), when its front was redrawn, what held rebuilding back (men, supply, which equipment) and which factory lines lacked which raw material. Like the ledger, the diary never changes the game (`tests/diary.test.ts`).

`npm run why -- --war france|soviet [--seed N | --seeds N] [--fresh] [--through] [--set path=value]` plays the quick war with the diary open; `npm run why -- --start 1936 --attacker JPN --defender CHN --objective CHN-017 --until 1938-07-01` plays a whole game to one objective (a state ID; the defender's capital when left out). Each game writes `reports/why/<war>-<attacker>-<defender>-seed<N>.md`:

- **The chain**: at war, formations at the border when the war began (within two provinces of the defender's ground, and where the rest stood), own ground clear of enemy formations, main effort on the defender, armies facing it, those armies attacking, formations going in when ordered, beaten defenders destroyed (how often the defender's broken formations fell back, were cut off and surrendered, or were routed; how often the same formation broke again within a day, three days or a week; the most ever cut off in pockets at once), fronts staying put, formations at strength, factories with their materials. The first broken link is where to look; the console prints it per seed. Other tools can make the same report from a game they already run: `whyOfSession(world, session, { attacker, defender, objective, until })` in `tools/lib/why.ts` plays the session on with the diary open and returns the Markdown. The monthly forces table also counts the defender's formations in pockets (cut off from their capital), and **Pockets to be had** lists, each month, the best single drive up to six provinces into the defender's ground and how many of its formations taking it would cut off from their capital: a measure of the chances the attacker had, not something the computer plans by.
- **The war plan** of each side over time (theatres, their strength, which is the main effort and why).
- **Each army, day by day**: its reasons as spans of days (`1941-07-08 to 1941-09-05 (60 d): Waits: plan 0.23 of 0.24 built ...`).
- **Forces, monthly**: formations on each side, the attacker's average strength, the objective, and the defender's will to fight: its war support (with whatever lowers it) and its surrender pressure against its surrender line. With `--through` the game plays on after the objective falls, until the defender gives up (leaves the war) or the window ends, to see why a beaten country fights on.

Add a note wherever the computer decides something new: a code and its words in `DIARY_CODES`, then `if (noting()) note(...)` at the decision, with every `{name}` of the words among its figures (the test checks this).

## Decision checks: `npm run decisions`

The league asks what happened; this asks what the computer decided, so a failed outcome points at the first decision that went wrong. `tools/lib/decisions.ts` (`DecisionWatch`) listens to the diary, watches the computer's orders and looks at the map daily, and scores the checks in `data/ai/decisions.json` (the bars are data, beside the yardsticks in `data/ai/league.json`): main effort on the enemy history named in each window; planned wars starting in their window; the attacker's army within three provinces of the enemy on the war's first day; each objective chain (Kyiv, Leningrad, Moscow; Beijing, Nanking) aimed at by its day; plans staying put (main-effort changes, fronts redrawn, releases per month at war); formations idle far from any enemy; armies attacking when told to go; landings ordered for the overseas wars; no stalemate peace between great powers before May 1945. Dated checks are for Historical play. Defence, fighting power and air are not measured yet: each comes with its build step.

`npm run decisions -- --games 4 --seed 1 --start 1939|1936 --until 1945-05-01` writes `reports/decisions/summary.md` (how often each check passed), `seed-N.md` (each game's scorecard with its figures) and `results.json`. Another tool can score its own games: make a `DecisionWatch(land)`, call `begin(session)`, hand it to the simulation as the diary (or forward notes to it), pass `GameSession.onCommand` to `command`, call `day(session)` after each game day and `finish(state)` at the end; `values` are plain numbers (`dec.<C>.<check>[.<enemy>]` = 1 or 0, `.value` the figure, `dec.<check>.threshold` the bar).

## The offline lab: `npm run lab:pack`

The lab is a folder anyone can run with only Node.js 22 or 24 installed: no repository, no `npm install`, no server. A menu (or `node run.mjs ...`) runs 1,000 battles, the West test (France 1940), the East test (Russia 1941), the Winter War, a China run, a whole campaign or a continuation from saved worlds, with a handful of rule numbers changed per setting (attack, breakthrough, fort strength, organisation recovery, manpower refill, German attack odds, and a few more). It writes a results page, CSV tables and a short brief, and fits a simple model that suggests the next numbers to try. `Plan-Builder.html` makes a plan file in the browser.

It stays current because it is built from the repository, never edited by hand:

- `tools/lib/lab-engine.ts` is the lab's `simulate` function (the settings and the scenarios) over the real simulation.
- `tools/lib/lab-worlds.ts` plays nine histories from 1936 and saves each at 1 September 1939, 1 March 1940 and 1 June 1941 (these are the lab's starting points).
- `tools/lab-pack.ts` (`npm run lab:pack`, about ten minutes) makes the saved worlds, bundles the engine with Vite into `engine.mjs`, copies the runner files from `tools/lab/static/`, fills in the guide (`tools/lab/START-HERE.md.tpl`) and the version, runs the lab's own opening check and writes `reports/lab/FrontWar-Lab.zip`. `-- --reuse-worlds` skips the worlds when only the runner files changed.
- `.github/workflows/lab.yml` runs this after every merge to `main` and replaces the one download at https://github.com/noliplearning/frontwar/releases/tag/lab-latest. The game version, commit and build date are printed in the menu, in `START-HERE.md` and in every report.
- A new setting for the lab: add it to `knobs` in `lab-engine.ts` and to `ranges` in `tools/lab/static/config.mjs` and `specs` in `Plan-Builder.html`.
- `sample.json` and `Saved-Results-OLD-STUDY.html` are a frozen study from an older version, kept only so the demo (menu 1) has something to show.

# Tuning sweeps

A sweep is the game's test bench. You choose a few rule numbers and a few values for each, and the
computer plays the game over and over with every combination, all by itself, with nobody watching.
Each combination plays the same set of dice, so when the results differ it is because of the rules,
not luck. At the end it writes a report with charts that you can open, and a summary that Claude
reads to suggest the next change.

It is like a wind tunnel: you don't play, you set up the experiment and read the results.
It runs on your own Mac, using all its processor cores but one, with no internet needed once it is
installed.

## The easy way: the Tuning Lab app

The Tuning Lab is a small program with its own page in your browser. Nothing goes on the internet:
it runs games on your own processor cores and keeps every run in a folder on your computer.

- **Start it:** in the downloaded Offline Lab folder, double-click `Tuning-Lab.command` (Mac),
  `Tuning-Lab.cmd` (Windows) or `tuning-lab.sh` (Linux). From the game's own folder,
  `npm run tuning-lab` does the same. Your browser opens the lab page.
- **Study for Claude** (top of the page): pick how many games (400 is a good start, about an hour
  and a half on 3 cores), press Start, leave it. It plays France 1940, Russia 1941 and whole games
  from 1939, each with the numbers that matter most mixed at random, plus the rules as they are.
  When it is done press **Export study for Claude** and give Claude the zip.
- **Make your own test:** choose a war, search for any of the 2,000+ rule numbers, give each a
  range or a list, say how many mixes and games, and what a good result is. Start, and watch the
  charts fill in as the games finish.
- **Stop and Resume** any time; closing the window stops the lab and Resume carries on later
  without replaying finished games.
- **Export for analysis** gives one zip with every result, a story of every game, the black box of
  the first games, the summary and `CONTEXT.md`: the history yardsticks, where each number lives
  and what it does, how much luck moves each result, and what changed since the previous run.

The rest of this page is the older command-line way, which still works.

## Running it on your Mac: double-click

### Once: get ready

1. **Install Node.js.** Go to https://nodejs.org, download the version marked **LTS**, and install it
   like any Mac app.
2. **Get the game onto your Mac.** Either:
   - with **GitHub Desktop** (https://desktop.github.com): File, Clone repository, choose
     `noliplearning/frontwar`; or
   - in Terminal (Applications, Utilities, Terminal):
     ```
     cd ~
     git clone https://github.com/noliplearning/frontwar
     ```

### Every time

1. **Get the latest version**: in GitHub Desktop click **Fetch origin**, then **Pull origin**; or in
   Terminal: `cd ~/frontwar` and then `git pull`.
2. In Finder, open the `frontwar` folder, then the `sweeps` folder, and double-click
   **run-sweep.command**.
   - **The very first time**, macOS will refuse to open it because it was downloaded. Right-click
     it (or Control-click), choose **Open**, then click **Open** again in the box that appears.
     After that, a normal double-click works.
3. A Terminal window opens. The first time it installs the game's tools by itself (about a minute).
4. It lists the plans in the `sweeps` folder by number. Type the number of the one you want and
   press Return (just Return picks the first).
5. It asks whether to do a smoke test with only 4 games first. Type `y` the first time you try a
   new plan, to check it works in a few minutes; otherwise just press Return.
6. It plays. The first time for a war test it also builds the saved worlds the war starts from,
   which takes a few extra minutes.
7. When it is done, the dashboard opens in your browser by itself, and a Finder window shows
   **summary.md**, the summary to give Claude.

**To stop**, simply close the Terminal window. **To carry on**, double-click
**run-sweep.command** again and pick the same plan: games already played are kept and not played
again, so it carries on where it stopped. The same is true after a smoke test: running the plan
fully afterwards only plays the games still missing.

**How long:** the France example is 120 games and takes very roughly 20 to 40 minutes on a recent
Mac. The Barbarossa example takes about an hour. The whole-game example takes a few hours. Your Mac
will be busy (and its fan may spin) while it runs.

The results stay in the game's folder under `reports/sweeps/<plan name>/`: **dashboard.html**
(double-click it to see the charts again), **summary.md** and **results.csv** (opens in Numbers or
Excel).

## What a plan file looks like

Each plan is one small file in this folder. Here is `example-france.json`, explained:

```json
{
  "name": "example-france",
  "description": "What is being tried and why, in a sentence or two.",
  "test": { "kind": "war", "war": "france" },
  "settings": {
    "rules.strategy.countries.DEU.offensive.holdMilli": [250, 350, 450],
    "land.rules.combat.breakthrough.maxCutMilli": [150, 250, 350]
  },
  "repeats": 12,
  "goals": {
    "inWindow": { "target": 1, "weight": 2 },
    "fellDays": { "target": 60, "tolerance": 45 }
  }
}
```

- **name**: the name of the experiment (results go in a folder of that name).
- **test**: what each game plays.
  - `{ "kind": "war", "war": "france" }` plays Germany against France from 1 March 1940;
    `"war": "soviet"` plays Germany against the Soviet Union from 1 June 1941. Fast: about a minute
    a game.
  - `{ "kind": "game", "years": 4, "start": "1939" }` plays whole games from the 1939 start (or
    `"1936"`) for that many years, scored against the history yardsticks. Slow: several minutes a
    game.
- **settings**: the rule numbers to try, and the values for each. A rule number is named by its
  path in the rule files (`rules.` for the rule books and the computer's strategy files,
  `land.rules.` for the army rules in `data/rules/land.json`). Claude can find the right path for
  any number you want to try. Most numbers end in `Milli`: they are thousandths, so 350 means 35%.
- **repeats**: how many games each combination plays. More games give surer answers; 8 to 12 is
  a good start.
- **Random numbers from a range**: instead of a list, give a low and a high, such as
  `{ "min": 200, "max": 500 }`. Every combination then draws its own number from that range
  (whole numbers; add `"whole": false` for decimals). Ranges need a random design (below).
- **design** (optional): `"grid"` plays every combination of the listed values (the default).
  `{ "random": 40 }` plays 40 random mixes instead. The draws are spread evenly, so every part of
  every range gets tried (statisticians call this a Latin hypercube), and the same plan always
  draws the same numbers, so a stopped sweep carries on with the same mixes. Add `"seed": 2` to
  draw a different set. The report groups the numbers into five bands and says which band did
  best, so the next sweep can narrow the range around it.
- **goals**: what a good result is, so the report can rank the combinations. `target` is the
  value to aim for, `tolerance` how close counts as on target, `better` is `"higher"` or
  `"lower"`, and `weight` says how much that goal counts.

The rules as they are now are always played as well, as the baseline to compare against.

What a war test measures:

| Name | Means |
|---|---|
| `fellDays` | days from the start until the capital fell (empty if it held) |
| `inWindow` | 1 if the capital fell when it did in history, 0 if not |
| `held3`, `held6` | the defender's provinces the attacker held after three and six months |
| `lost` | the attacker's provinces the defender held at the end |
| `attackerFormations`, `defenderFormations` | divisions each side had at the end |

What a whole-game test measures: `score` (how closely the game followed history, 0 to 100),
`ms.<yardstick>` (1 if that historical event happened, such as Paris falling), `DEU.states` and
the same for every great power (states owned at the end), `majorsAlive`, `alarms` (sanity
problems found), and figures such as `DEU.formations`.

The examples here:

- `random-france.json`: 40 random mixes of four German attack numbers, each drawn from a range,
  × 6 games each (246 games with the baseline). The one to start with for "try lots of numbers".

- `example-france.json`: a fixed grid of how many troops Germany leaves on quiet fronts, and how far armour's
  breakthrough keeps an attack going. Does Paris fall in summer 1940? 10 combinations × 12 games.
- `example-barbarossa.json`: the size of the main effort, supply deep in enemy land and winter losses in
  Russia. 12 of 27 combinations picked at random, plus the baseline, × 8 games.
- `example-history.json`: armour breakthrough and how bold the computer is everywhere, over whole
  games from 1939 to 1943. 10 combinations × 6 games.

## The same from Terminal (if you prefer)

```
cd ~/frontwar
git pull
npm ci
npm run sweep -- sweeps/example-france.json
```

Add `--limit 4` at the end for a 4-game smoke test, or `--jobs 2` to use only two cores. Control-C
stops it; the same command carries on later. Then `open reports/sweeps/example-france` shows the
results folder.

## Optional: running it on GitHub (no need to keep your Mac busy)

GitHub can split a sweep over up to 20 computers at once, so even big sweeps finish in an hour or
two.

1. On the repository page on GitHub, click the **Actions** tab.
2. On the left, click **Tuning sweep**.
3. Click **Run workflow** (on the right). Fill in:
   - **plan**: the plan file, such as `sweeps/example-france.json` (it must be in the repository,
     so commit a new plan first, or ask Claude to);
   - **shards**: how many computers share the work (10 is a good default);
   - **jobs-per-runner**: leave at 4.
4. Click the green **Run workflow** button. It appears in the list; click it to watch.
5. When it is finished (a green tick), the summary is shown on the run's page. Scroll down to
   **Artifacts** and download **sweep-results**. Unzip it and double-click **dashboard.html**.
   GitHub keeps it for 30 days.

## Handing the results to Claude

Any of these works:

- Upload **summary.md** to the conversation (the Finder window that opens at the end shows it);
  add **results.csv** if Claude asks for more detail.
- If Claude is working on your Mac: tell it the folder, for example "read the sweep results in
  reports/sweeps/example-france".
- To keep a result with the game, copy summary.md into `sweeps/results/` (renamed after the plan)
  and commit it, or ask Claude to.

Then ask something like "which setting should we use, and what should we try next?". Claude can
also write the next plan file for you.

## What a sweep can and cannot do

- It only tunes numbers that already exist in the rule files. It cannot fix the computer's logic,
  such as an army that never moves; it can show that it happens, so Claude can fix it in the code.
- In a war test the settings only start at the date the war test begins (March 1940 or June 1941).
  It cannot show what a change does to the years before, such as how much Germany builds in 1937.
  Use a whole-game test for that.
- A good result in a sweep is a strong hint, not proof. Before a number is changed for good, Claude
  checks it with the balance report and the history league.

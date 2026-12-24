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
| **Does each system behave sensibly on its own?** Start here before any history game. | `npm run sense` | seconds |
| **Do armies move, hold a front and fight sensibly**, with no history to blame? Before tuning any country. | `npm run twin` | about a minute for 4 seeds |
| What value does a setting really have, for each country? | `npm run knob -- offensive.oddsMilli` | seconds |
| What did my change do to the game? | `npm run balance -- --quick` | under a minute |
| Is the game balanced and believable overall? | `npm run balance` | about three minutes |
| Who wins this battle, and why? | `npm run battle` | seconds |
| Where does a country's strength come from, month by month? | `npm run metrics` | a few minutes |
| Does the computer follow history? | `npm run league` | several minutes |
| Does one war come out right (Paris, Moscow)? | `npm run quick -- --war france --seeds 8` | 35 seconds for 4 seeds |
| Can a well-played attack win (May 1940)? | `npm run breakthrough -- --seeds 4` | longer than the quick war |
| **Why** did a war go wrong? What was each army doing, and why? | `npm run why -- --war soviet --seeds 2` | about a minute |
| Did the computer **decide** the right things (main effort, army at the border, objectives, landings, wars on time)? | `npm run decisions -- --games 4` | about 10 minutes for whole 1939-45 games |
| Do long games stay sane? | `npm run soak` | long |
| Is the game still the same on every machine? | `npm run determinism` | minutes |
| Is it fast enough? | `npm run speed` | minutes |
| I want to run experiments on my own computer, without the repository | the offline lab (below) | download, then your choice |

Games are played several at once, one per processor (`--jobs 4` sets how many; `--jobs 1` plays
them one after another). A game's result never depends on what runs beside it.

## Sense checks: `npm run sense`

Judge a rule by the system it belongs to, not by whether Paris fell in 1940. Each sense check builds
the smallest situation that answers one question (a pure function for surrender and air losses, a
hand-made state for war support, the battle lab for land battles) and states which way a sound rule
must push: "a beaten army is badly hurt", "losing land lowers war support", "the stronger air force
loses a smaller share". A failing check names the rule to look at. The checks are in
`tools/lib/sense.ts`; add one beside any new rule.

- `npm run sense` runs all of them (about 8 seconds) and writes `reports/sense.md`.
- `-- --only surrender` runs one system or check; `-- --runs 100` fights more battles per check.
- `-- --set land.rules.combat.fortune.milli=600` tries a number; run before and after a rule change.

What the checks cover today: battles (the stronger side wins, no cliff between a near-even and a
lopsided fight, the loser bleeds more, a beaten line is destroyed when pursued, waves of fresh
formations break a dug-in line, forts count in mountains), destroying armies (a ringed stack starves or
surrenders, a formation with no way back is destroyed, armour drives deep through a gap), surrender (will to fight moves the
breaking point, the capital matters but is not everything, no instant collapse), war support (lost
land wears it down), manpower (the fallen do not come forward again), air losses (the bigger air force loses a smaller share), the map (links both
ways, Gibraltar and the Turkish Straits are great-river crossings) and the 1939 start (great powers at
peace man their strong rivals' borders). Checks that still fail are open problems, listed in the report
with where to look.

## Map edits by hand

The map is built from Natural Earth by `tools/build-map.mjs`; three small data files change it where the
fighting needs it, each applied by the build and by its own script on the shipped map without a rebuild:

- `data/map/province-splits.json`: provinces cut smaller (Belgium, the Netherlands and northeast France,
  where 1940 was fought), `node tools/split-provinces.mjs`. Old IDs stay on one part; new parts get new
  IDs at the end; `splitDone` in `world.json` stops a split from running twice.
- `data/map/terrain-fixes.json`: a province's terrain set by hand (the Ardennes as forest).
- `data/map/strait-crossings.json`: land links across a strait marked as great rivers,
  `node tools/apply-straits.mjs`.

After any of them rebuild the 1939 start (`npm run build-1939`) and play quick wars with `--fresh`.

## Settings that do what they say

Every tool's `--set path=value` (quick, why, sense, knob) now stops with a message when the path is
not a number the rules have (with near names suggested), or when the value changes type, and prints
`old -> new` for each setting. `path?=value` creates an optional rule on purpose (one left out of the
data, such as `land.rules.combat.rout`). The computer's strategy is the default file with each
country's own file on top, so `rules.strategy.default.X` does nothing for a country whose file sets X:
the tool warns and names them, and `rules.strategy.*.X=value` sets the default and every such country.
`npm run knob -- offensive.oddsMilli` lists the value each country really plays with and where it comes
from; `npm run knob -- land.rules.combat.fortune` prints any rule.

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

## The small war: `npm run twin`

`npm run twin -- --seeds 4 --days 180 [--west 2000] [--plains] [--infantry N] [--armour N] [--infrastructure N] [--set path=value ...]` plays a war between two made-up countries that are equal in everything (`tools/lib/twin-war.ts`): the same map turned half round, the same armies, no history, events, Agendas or campaign plans. Whatever goes wrong here is a fault of the rules of movement and battle, not of a country's plan or numbers, so look here first and tune a country only once this behaves. `--west 2000` makes the western army twice as large (it should win).

It prints the share of formation-days spent marching, attacking and in battle, how many stood at the front, how many were hungry, how often armies were given another front, how much of a sector changed a day (thousandths; "jumps" is the part taken while the enemy still stood there), how long battles took and how many the attackers won, and what the formations of attacking armies were doing at each round of orders. With `--save FILE --sides DEU,SUN --days 30` it takes the same measures of a real war from a saved game. Results of one seed vary a great deal (ground gained in June 1941 ran from -3 to +10 provinces over ten games with the same rules), so compare rules over ten games or more.

## The quick war test

`npm run quick -- --war france|soviet --seeds N [--set path=value ...] [--until YYYY-MM-DD] [--fresh] [--force]` plays one war from a saved world just before it (France from 1 March 1940, the Soviet war from 1 June 1941), one seed per processor, and stops when the capital falls or the window ends. It prints, per seed, when the capital fell, how many provinces the attacker held three and six months in, and the formation counts. `--set` changes a rule after the save (paths start with `rules.`, for example `rules.strategy.countries.DEU.offensive.oddsMilli=250`, or `land.`), so a number can be tried without replaying 1936. The first run of a seed builds its save from the 1939 start (about a minute and a half) and keeps it in `reports/quick/`; use `--fresh` after changing any rule that matters before the cut date. `--force` starts the war on its historical day (10 May 1940, 22 June 1941) when the computer has not begun it by then (Barbarossa waits for France to fall), so the war itself can be measured; such a game is no longer one the computer would have played. It is a way to compare settings quickly; confirm a change with `npm run league` before merging.

## The scripted breakthrough: `npm run breakthrough`

`npm run breakthrough -- --seeds 4 [--seed N] [--set path=value ...] [--until YYYY-MM-DD] [--fresh] [--short]` plays May 1940 with Germany's armies following a hand-written attack (`tools/lib/breakthrough.ts`) and the computer playing everyone else. It asks whether the rules let a well-played attack win, apart from whether the computer can find one. Pass mark: 30 or more Allied formations destroyed within 60 days and France out of the war by 10 August 1940, in most seeds. It prints, per seed, when the Channel and Paris were reached, when France left the war and how many formations each side lost. It uses the same saved worlds as `npm run quick` (`--fresh` makes them again).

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

## Multiplayer over a real server: `npm run net-soak`

`npm run net-soak` starts the real relay, joins several players over real connections, plays on with drops, returns and a late joiner, and fails when any two games differ. Run it after changing `server/relay.ts`, `src/net/` or `GameSession`; the options are at the top of `tools/net-soak.ts`. `tests/multiplayer.test.ts` holds the quick checks.

## The offline lab: `npm run lab:pack`

The lab is a folder anyone can run with only Node.js 22 or 24 installed: no repository, no `npm install`, no server. A menu (or `node run.mjs ...`) runs 1,000 battles, the West test (France 1940), the East test (Russia 1941), the Winter War, a China run, a whole campaign or a continuation from saved worlds, with a handful of rule numbers changed per setting (attack, breakthrough, fort strength, organisation recovery, manpower refill, German attack odds, and a few more). It writes a results page, CSV tables and a short brief, and fits a simple model that suggests the next numbers to try. `Plan-Builder.html` makes a plan file in the browser.

It stays current because it is built from the repository, never edited by hand:

- `tools/lib/lab-engine.ts` is the lab's `simulate` function (the settings and the scenarios) over the real simulation.
- `tools/lib/lab-worlds.ts` plays nine histories from 1936 and saves each at 1 September 1939, 1 March 1940 and 1 June 1941 (these are the lab's starting points).
- `tools/lab-pack.ts` (`npm run lab:pack`, about ten minutes) makes the saved worlds, bundles the engine with Vite into `engine.mjs`, copies the runner files from `tools/lab/static/`, fills in the guide (`tools/lab/START-HERE.md.tpl`) and the version, runs the lab's own opening check and writes `reports/lab/FrontWar-Lab.zip`. `-- --reuse-worlds` skips the worlds when only the runner files changed.
- `.github/workflows/lab.yml` runs this after every merge to `main` and replaces the one download at https://github.com/noliplearning/frontwar/releases/tag/lab-latest. The game version, commit and build date are printed in the menu, in `START-HERE.md` and in every report.
- A new setting for the lab: add it to `knobs` in `lab-engine.ts` and to `ranges` in `tools/lab/static/config.mjs` and `specs` in `Plan-Builder.html`.
- `sample.json` and `Saved-Results-OLD-STUDY.html` are a frozen study from an older version, kept only so the demo (menu 1) has something to show.

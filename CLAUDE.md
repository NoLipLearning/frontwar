# FrontWar

An original real-time-with-pause grand strategy game on the real world map, starting in 1936.
Browser first (TypeScript), desktop wrapper later, multiplayer for friends.

The design doc is the source of truth for design: https://claude.ai/artifact/6k7ofrdpnhhe3cGC46LUSy
When a design decision changes, update the doc first, then the code.

## Who you are working with

The project owner directs the design and reviews by playing the game, not by reading code.
Explain changes in plain language, describe what can be seen and tried in the game, and give
exact steps whenever something has to be done by hand.

## Commands

- `npm run dev` starts the game locally
- `npm test` runs all tests (fast; run after every change)
- `npm run typecheck` checks types
- `npm run build` type-checks and builds the web game into `dist/`
- `npm run soak` plays computer-only games with every rule on and writes a report with sanity alarms to `reports/` (options after `--`: `--games 3 --years 15 --seed 1`). `npm run stress` plays one game to 2100 and times each decade. `npm run determinism` runs the same game twice, replays it from its record and continues it from a save. The same three can be started by hand on GitHub: Actions, Test games, Run workflow.
- `npm run speed` times every part of the game per game day, a year of peace from 1936 and a year of world war from the 1939 start, against the speed budget in `data/rules/speed.json` and the kept result in `docs/speed-baseline.json` (`-- --keep` makes this run the new kept result). It also runs weekly on GitHub (Actions, Weekly speed report). Parts of the simulation are marked with `begin`/`end` from `src/sim/profile.ts`; mark any new daily or hourly system the same way.
- `npm run league` plays several computer-only games from 1936 (options after `--`: `--games 3 --years 6 --seed 1`) and scores them against the historical yardsticks in `data/ai/league.json` and on how each great power fared; report in `reports/`. Run it after changing the computer's play or its strategy files.
- `npm run balance` writes the balance report (`reports/balance.md`): sanity alarms, the battle lab, the league, each great power year by year and what the computer ordered, with every figure that moved since the kept result in `docs/balance-baseline.json` (`-- --quick` for under a minute from the 1939 start; `-- --keep` keeps this run). Run `-- --quick --keep` before a rule change and `-- --quick` after it to see what the change did.
- `npm run battle` is the battle lab: chosen formations on chosen ground, fought many times with different dice by the real rules (standard battles and their sense checks in `data/lab/battles.json`; `-- --attacker DEU:armour=2 --defender FRA:infantry=3 --terrain hills --river 1`, `-- --sweep forts=0,1,2,3`, `-- --matrix`). `npm run metrics` writes what every great power has, made, lost and ordered each game month as CSV and JSON. `docs/testing.md` explains every tool and how to read its report.
- The test tools share `tools/lib/` and play several games at once, one per processor (`--jobs N`). The simulation reports what it makes and loses to an optional ledger (`tally` in `src/sim/ledger.ts`, never read back by the rules): add a `tally` line to any new system that makes or destroys something. `GameSession.onCommand` lets a tool watch orders.
- `npm run save-library` adds this save format's saves (1936 start, 1939 start, 1941 at war) to `tests/saves/`; `tests/saves.test.ts` loads every one and plays it on. Run it whenever `STATE_VERSION` goes up, and never change or delete an old file there.

## Layout

- `src/sim/` the simulation: all game rules and state. Pure TypeScript, no browser, no rendering.
- `src/ui/` the interface: React panels now, the map renderer from milestone 1.
- `tests/` Vitest tests. `tests/architecture.test.ts` enforces the rules below.
- `tools/build-map.mjs` builds the world map (`public/map/`) from Natural Earth public-domain data. Run `node tools/build-map.mjs` to rebuild.
- `public/art/` the game's pictures (title, event pictures, equipment, icons, map textures; `SOURCES.txt` says where each came from) and `public/portraits/` real leaders' archive photos (`tools/art/portraits.py`, credits in `docs/picture-credits.md`). `src/ui/Art.tsx` and `src/ui/eventPictures.ts` say which picture goes where; `tests/art.test.ts` fails when one is missing. The map paints each terrain's texture under the country colours (`loadTextures` in `src/ui/map/renderer.ts`): a new terrain needs `public/art/textures/terrain-<id>.webp`.
- `src/ui/map/` the map renderer. `src/ui/lang/` all player-facing text.
- `docs/ui-style.md` the interface style: colours, shared panel classes, map art, sound. Follow it for every new panel.
- `src/ui/Hud.tsx` and `src/ui/hud.css` the game screen around the map (resource strip, screen buttons and their keys in `SCREEN_BUTTONS`, alerts, docked screens, army bar, map tools); the layout rules are in `docs/ui-style.md`, "The game screen". Screens open one at a time on the left through `screen` in `src/ui/App.tsx`.
- `src/ui/screens.css` the insides of the screens; `src/ui/HoverCard.tsx` turns every `title` into a game-styled hover card; `src/ui/techPictures.ts` gives each technology its picture. Rules in `docs/ui-style.md`, "Inside a screen".
- `src/ui/TopBar.tsx` the top bar and game clock. `src/ui/audio/sound.ts` sound effects (synthesised in code) and music (`public/audio/music/tracks.json`; licensed or own music only).
- `tools/build-scenario.mjs` turns the historical figures in `data/history/` into the 1936 start (`public/scenario/1936.json`). The conversion rules are documented at the top of that file.
- `src/sim/land.ts` armies: formations, marching, route finding. The map as armies see it (`LandData`) is built once from `world.json` and passed to `GameSession`; it is not part of `GameState`.
- `src/sim/navy.ts` fleets (ship counts by class), naval bases, convoys, sailing between sea zones and sea battles. Sea zones are built by `tools/build-map.mjs` into `world.json` (`seas`) and `public/map/seas.png`; in the interface a sea zone is a negative map ID. Rules in `data/rules/navy.json`; the 1936 fleets come from `data/history/navy_1936.csv`, `merchant_fleet_1936.csv` and `naval_bases_1936.csv`.
- Supply link and convoys live in `src/sim/land.ts` (`supplyTable`, `dailyConvoys`): a state must reach the capital overland or by sea between ports. Capitals and ports come from `data/history/capitals_1936.csv` and `commercial_ports_1936.csv`. A formation on a coast its country reached by sea is on a beachhead (supplied at the no-port rate while the country has convoys), not in a pocket; a commercial port adds supply capacity to its state (`supplyPortCapacity`); attrition only bites countries at war and stops at `attritionFloorMilli`.
- Battle fortunes: each battle draws one swing for each side every `combat.fortune.hours` (`GameState.fortunes`, by province, forgotten when the battle ends), on top of the hourly dice, so near-even battles can go either way. Strength loss follows organisation loss, so the loser bleeds more. Air losses have a daily ceiling per wing (`maxDailyLossMilli` in `data/rules/air.json`); a fleet that is running for port takes `breakOffMilli` of the hits (`data/rules/navy.json`). The computer rests worn wings, keeps a beaten fleet in port and trains armoured and motorised formations when the equipment is in store (`habits` in `data/ai/default.json`, `training.ai` in `data/rules/land.json`). A civil war side gives up at `civilWar.surrenderAtMilli` once the war is `surrenderAfterDays` old.
- `src/sim/air.ts` air wings (aircraft of one type at an airfield), airfields by state, missions over a state within range, daily air combat and support for land battles. Rules in `data/rules/air.json`. Flying distances use each state's centre (`lon`, `lat` in `world.json`, hundredths of a degree) and a cosine table, so no trigonometry runs in the simulation.
- `src/sim/intel.ts` intelligence at the scale of nations: each country's bureau and counter-intelligence (0 to 5, paid in Mandate daily), focus, code-breaking and codes read. Intel levels (0 to 100 in army, navy, air, industry) are never stored: `intelReport` works them out from their causes. `estimate` turns a true figure into what the player sees (unknown, a range that shifts weekly, or exact). Rules in `data/rules/intel.json`; starting bureaus in `data/history/intelligence_1936.csv`. The interface blurs foreign counts on the map and in panels with these; the simulation itself never hides anything.
- `src/sim/research.ts` research: slots by size of industry, the technology tree in `data/rules/research.json` (whole-item equipment generations, industry, electronics, doctrines with exclusive paths), ahead-of-year penalty and catch-up bonus. Finished technologies' effects are summed into `country.research.bonus`; rules elsewhere read them with `techBonus(state, country, key)` and `withBonus`. A finished technology's effects build up over `phaseInDays` (`research.phase`, read by `techBonus`), and each other member of a country's faction adds research speed (`allyResearchMilli`). Research rules travel as `EconomyRules.research`; without them nobody researches. Research text lives in `src/ui/lang/research.en.ts`.
- `src/sim/peace.ts` how wars and the game end: surrender (share of a country's worth held by enemies), peace conferences (winners spend points on take / annex / puppet / liberate demands, most points first), occupation (land stays its owner's until a peace; a state held in full works for the occupier by compliance and resistance), puppets, standings and the winner. Rules in `data/rules/peace.json`. Each state's `core` is its 1936 owner, which is what liberation gives back.
- `src/sim/resistance.ts` resistance and collaboration beside the daily occupation rules in `peace.ts`: resistance in an occupied state moves towards a level that is the sum of its causes (`resistanceTarget`), sabotages and rises (`dailyOccupation`); land taken at a peace conference stays unsettled (`Occupation.annexed`: its owner rules it as occupied land until compliance is full; use `enemyHeld` from `state.ts` when you mean land an enemy holds); collaboration governments (`occupation.collaborate`, `GameState.diplomacy.collaboration`); `occupationReport` explains one state for tooltips; and the computer's monthly choice of occupation law, collaboration and volunteers (`planOccupationOrders`, `planVolunteerOrders`). Rules in `data/rules/peace.json` (`occupation`) and `data/rules/land.json` (`wartime.volunteers.ai`). A general's traits may be bound to ground or to a kind of formation (`TraitRule.ground`, `unitTypes` in `operations.ts`): they are earned and count only there.
- `src/sim/politics.ts` governments, Mandate, stability, war support, laws, advisors, Alarm, war goals, factions, pacts, guarantees and declaring war with allies (`GameState.politics`, `GameState.diplomacy`). Treaties last five years and cannot be broken in the first year (`diplomacy.treatySigned`); a country that leaves a faction waits 90 days (`diplomacy.leftFaction`); the conscription law can cost Arsenal output (`outputMilli`). Rules in `data/rules/politics.json`, passed as `EconomyRules.politics`; without them the old flat rules apply (instant war, 2 Mandate a day). 1936 governments and treaties come from `data/history/politics_1936.csv` and `treaties_1936.csv`.
- `src/sim/wars.ts` wars as records (`GameState.conflicts`): two sides, a leader for each, when and why each member joined. `state.wars`, `diplomacy.warStarters` and `diplomacy.warSince` are lookups rebuilt from them by `syncWars`: never write them directly; open, join, leave and end wars with the functions there. Calls to arms are offers (`kind: 'callToArms'`) that a country may turn down; `startWar` in `politics.ts` works out who is bound and who is called.
- `src/sim/politics-ai.ts` the computer's politics: laws, advisors, factions, guarantees and its historical ambitions (`data/rules/diplomacy-ai.json`). Monthly, plus daily answers to faction offers.
- `src/sim/agenda.ts` Agendas (national goal trees): picking and queueing goals, daily progress, rewards, Conditions (lasting modifiers read by the economy and combat through `modifierOf`), and the computer's weekly pick. The trees are data in `data/agendas/` (`index.json` says which country uses which tree: Germany, France, Poland, the Soviet Union, the United Kingdom, the United States, Japan, China, Italy, Spain (both sides of its civil war, with branches by ideology), Turkey, Yugoslavia, Romania, Bulgaria, Greece and Hungary have their own; Canada, Australia, New Zealand and South Africa share `dominion.json`, whose resource goals are gated by owning a state; everyone else uses `generic.json`; a new tree file must also be listed in `src/game/agendaBook.ts`), handed to the simulation as `EconomyRules.agendas`. Goal text lives in `src/ui/lang/agendas.en.ts`; `checkAgendaBook` and `tests/agenda.test.ts` catch broken trees and missing text.
- `src/sim/operations.ts` armies, generals and Operations (battle plans): fronts against a country (optionally a sector of states that grows as the army advances), defensive lines, offensive arrows (broad or spearhead), aggression, planning bonus. `runOperations` gives the army's formations their orders every `executeEveryHours` as a game rule; players and the AI only change plans by `army.*` commands. Rules in `data/rules/land.json` (`operations`); generals from `data/history/commanders_1936.csv` (passed in as `LandData.commanders`).
- `src/sim/formations.ts` Formation designs (battalions and support companies from `data/rules/land.json`; a design's numbers are worked out from its parts, never stored), manpower, the training queue, and linking a formation on the map to another design (`refit`). Standard designs (`standardFormations`, IDs like `infantry`) are shared by all countries; a country's own designs live in `GameState.templates`. Always get a formation's numbers with `formationRule(state, land, unit.formation)`, never from `land.rules.formations` directly.
- `src/sim/population.ts` people: each state's population and its own birth and death rates (grow every 1 January, drifting to long-run rates), manpower drawn from owned people (conquered people serve at a tenth), and `stateWorth`, which the army AI uses to head for the richest enemy ground. Rules in `data/rules/population.json` (passed as `EconomyRules.population`; absent = nobody is born or dies). 1936 people come from `data/history/population_regions.csv` and `vital_rates_1936.csv`; coal and oil sites from `resource_sites_1936.csv`.
- `src/sim/civilwar.ts` civil wars: an unstable country with a strong rival ideology splits (the rebels are a new country with the ID `<country>_R`, always played by the computer), and is made whole again under the winner's ideology when one side would surrender. Rules in `data/rules/peace.json` (`civilWar`, with the historical risings such as Spain in July 1936). New countries are made with `newCountry` in `state.ts`.
- `src/sim/wartime.ts` the high command and wartime diplomacy: command power, field marshals, army orders and general traits (`army.promote`, `army.order`, `army.trait`), volunteers, military access, governments in exile, and difficulty (`GameState.handicaps`, read through `modifierOf`). Rules in `data/rules/land.json` (`operations.command`, `wartime`) and `data/rules/difficulty.json`. Occupation laws and garrisons are in `src/sim/peace.ts` (`occupation.laws` in `data/rules/peace.json`).
- `src/sim/battlelog.ts` the battle log for the interface (`GameSession.battles`), kept beside the state like the statistics.
- `tools/build-1939.ts` (`npm run build-1939`) makes the 1939 start (`public/scenario/1939.json`): the 1936 start played forward by the computer to 31 August 1939 with the historical events, saved as a normal save. Run it again after rule changes that matter; `tests/start1939.test.ts` checks it. `data/history/holders_1936.csv` lists ground held in 1936 by someone other than its rightful country (Manchuria).
- `tools/build-relief.mjs` builds `public/map/relief.png` (real elevation, drawing only) from the open Terrain Tiles dataset; credits in `data/map/RELIEF-SOURCE.md`.
- Saves carry a stamp (`SaveStamp` in `src/sim/save.ts`: game version and rules fingerprint, from `src/game/version.ts`) beside the state, never inside it. The interface keeps saves in the browser's database (`src/ui/saveStore.ts`: named saves, three rolling autosaves, a copy from before each update) and lists them in `src/ui/SavesPanel.tsx`. Raise `version` in package.json for every build given to players.
- `src/ui/WarRoomPanel.tsx` the War room (alerts from `src/ui/alerts.ts`, high command, occupation, volunteers, access, battle log, achievements from `src/ui/achievements.ts`). `src/ui/SettingsPanel.tsx` and `src/ui/settings.ts` hold key bindings, autosave and pause-on-event, kept in the browser. War room text lives in `src/ui/lang/war.en.ts`.
- `src/ui/lang/language.ts` the interface language (translations fall back to English key by key; a stretched test language for checking screens) and number formats; `src/ui/settings.ts` also holds text size, high contrast and less motion. Rules for both in `docs/ui-style.md`.
- `src/ui/mapModes.ts` map modes coloured by state (colour and legend per mode; colour-blind safe colours); `ALL_MODES` is the order in the top bar and the M key. `src/ui/LedgerScreen.tsx` (every country side by side through intelligence), `src/ui/Outliner.tsx`, `src/ui/SearchBox.tsx`, `src/ui/Encyclopaedia.tsx` (pages and opening briefings in `src/ui/lang/encyclopaedia.en.ts`). `tests/ui-text.test.ts` fails when a text key, a map mode legend, a ledger tooltip, an encyclopaedia link or a briefing is missing.
- `src/game/mods.ts` data-only mods (one JSON file each, laid over the rule books by `applyMods` in `setup.ts`, checked by `checkMod`), kept in the browser and shown in `src/ui/ModsPanel.tsx`; the guide is `docs/modding.md` and `mods/slow-build.json` is the example. The game's own books go through the same step, so outside a browser (tests, tools) no mods apply.
- `src/game/setup.ts` the whole game put together: every rule book and how a new game starts from the scenario. The interface and the test tools both start games from here. `src/game/agendaBook.ts` assembles the Agenda trees.
- `src/sim/invariants.ts` sanity alarms (`checkInvariants`): things that must be true of any game (whole numbers only, nothing negative, nobody off the map, bounded lists). When a new system adds state, add its checks here; `tools/observe.ts` runs them every game month in computer-only games.
- `src/sim/strategy.ts` the computer's strategy: each country's strategy file (`data/ai/<ID>.json` over `data/ai/default.json`, assembled in `src/game/strategyBook.ts`, passed as `EconomyRules.strategy`) gives its production and ship mix, Arsenal share by posture, rivals and friends, and the treaties it seeks. Once a month the computer sets each country's posture (build, prepare, war, defend) and rival with an `ai.plan` command, stored in `GameState.strategy`; production, building, shipyards, treaty offers and decisions follow it.
- `src/sim/ai.ts` the computer's play. It only produces `Command`s, issued once a day by `GameSession` for the countries in `aiCountries`. Never let it change state directly. Its smaller habits (border watch, threat-sized army, counter-intelligence, research by posture, anti-tank share, rush odds, luck) are tuned in `habits` of `data/ai/default.json` (`Habits` in `strategy.ts`); the computer's luck comes from `aiLuck` (worked out from `GameState.aiSeed`), never from the simulation's generator. The computer's own strength (`computer` in `data/rules/difficulty.json`) is a handicap on each great power it plays.
- `src/net/` multiplayer: `protocol.ts` (messages and how lockstep works), `client.ts` (`NetClient`, one player's connection; schedules every player's commands in the local `GameSession` at the hour the server gave them).
- `server/relay.ts` the multiplayer relay (`npm run server`; `npm run host` builds and serves the game too). It keeps rooms, the lobby, the clock and the order of commands, and compares daily fingerprints. It never runs the simulation. Runs directly on Node (type stripping), so it imports `.ts` files with their extension and uses no TypeScript-only syntax such as enums.
- `GameSession` keeps commands only since its last checkpoint (`checkpoint`, every `checkpointEveryDays`); replay from `checkpoint.save`. Within an hour: scheduled commands, then the computer's orders (`AI_SEQ_BASE`), then `stepHour`. The computer players run on every machine; never send their orders over the network.
- `src/sim/stats.ts` country statistics over time for the Charts screen (`src/ui/ChartsScreen.tsx`). The history lives in `GameSession.stats`, beside the state and not in it, so it never changes the fingerprint or the save version. It thins itself (every other sample dropped, gap doubled) to stay under `STATS_CAP` samples until 2100.
- Cheats are `cheat.*` commands in `src/sim/commands.ts`, typed in the test console (`src/ui/console.ts` parses a line, `src/ui/Console.tsx` shows it; open with the ` key). They go through the queue like any command, so replays work. `GameSession.allowCheats` must be false on every machine in multiplayer.
- `data/rules/` balance numbers. `data/history/` real 1936 figures with sources. `data/map/` 1936 border mapping.

## Architecture rules (do not break these)

They make saves, replays, AI-versus-AI testing and multiplayer work. Breaking one causes
bugs that only show up weeks later as multiplayer games falling out of sync.

1. **Simulation and presentation are separate.** `src/sim` imports nothing outside itself.
   The interface reads state and sends commands. It never changes state directly.
2. **One state object.** The whole game is the plain, serialisable `GameState`. No classes,
   functions, Maps, Sets or Dates inside it.
3. **Commands are the only input.** Every player or AI action is a `Command` applied at a
   specific game hour through `GameSession`. Single player uses the same queue multiplayer will.
4. **Fixed ticks.** One tick is one game hour (`stepHour`). Daily rules run when a day completes.
5. **Seeded randomness owned by the simulation.** Use `src/sim/rng.ts`. Never `Math.random`.
6. **Whole numbers in the rules.** Store fractions as thousandths (`MILLI`). No `Math.sin`,
   `Math.sqrt`, `Math.pow` and similar in `src/sim`. No `Date` or wall-clock time.
7. **Stable ordering.** Loop over game objects in sorted ID order (`sortedIds`). Give every
   sort a tie-break by ID.
8. **Fingerprints and replays.** `fingerprint(state)` must be identical for identical games.
   The replay test in `tests/sim.test.ts` must keep passing.
9. **Nothing grows without a bound.** The game must run from 1936 to 2100. Cap or compress
   any history kept in state.

## Other standing rules

- **IDs are forever.** A province, state, country or equipment ID never changes once it ships.
- **Saves are versioned.** When `GameState` changes shape, bump `STATE_VERSION` and add a
  migration step in `src/sim/save.ts`. Never edit an old migration.
- **Content is data.** Numbers for balance live in data files, not scattered through code.
- **Starting values come from history.** Country data for 1936 (population, industry,
  resources, armed forces) is derived from cited historical sources. Record the source of
  each dataset next to the data.
- **All player-facing text goes through language files** (from milestone 1).
- **Own content only.** No names, text, art, map files, focus trees or data from any existing
  game. General genre mechanics are fine. Game vocabulary: Agenda (focus tree), Mandate
  (political power), Alarm (world tension), Workshop / Arsenal / Shipyard (civilian / military
  factory / dockyard), Formation (division template), Operation (battle plan), Conditions
  (national spirits).
- **Simple equipment.** Whole-item generations only. No part-by-part designers.
- **Every number the player sees must be explainable** in a tooltip listing its causes.

## Workflow

- One feature per branch and pull request. CI must pass.
- For each feature: rules and tests in `src/sim` first, then commands, then interface, then AI.
- Pull request descriptions say in plain language what the player can now do.

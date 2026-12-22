# FrontWar interface style

One look for every screen, so new panels feel like part of the same game. Our own style:
dark field-grey steel panels, brass for what is chosen, paper and ink for map symbols, a
serif for names on the map and for headings of places, a plain sans-serif for figures.

## Colours

Use the variables at the top of `src/ui/style.css`, never new hex colours in a panel.

| Variable | Use |
| --- | --- |
| `--panel`, `--panel-glass` | Panel backgrounds (`.panel` already sets this) |
| `--raised`, `--raised-hover` | Buttons, selects, list rows |
| `--line`, `--line-soft` | Borders and table rules |
| `--text`, `--muted` | Main text, labels and hints |
| `--accent` | The one accent: the chosen tab, the active speed, section headings |
| `--good`, `--bad` | Figures that help or hurt (`.good`, `.bad`) |
| `--danger` | Actions that start wars or destroy things (`button.danger`) |
| `--paper` | Map symbols and notices |

## Building blocks

- A panel is a `<section className="panel">`. Its title is an `h1` (place or thing) or `h2`
  (section heading: small capitals in brass).
- Tabs inside a panel: `<div className="tabs">` with buttons; the open one has `active`.
- Number tables: `<table className="ledger">`, numbers in `td.num`. Every number gets a
  tooltip (`title`) that lists its causes.
- Progress: `<div className="bar"><div style={{ width }} /></div>`.
- Side panels go in the dock (see "The game screen"), never in a new corner of their own.

## The game screen

`src/ui/Hud.tsx` holds the pieces, `src/ui/hud.css` places them, `src/ui/App.tsx` puts them together.
The map fills the screen and everything else sits on its edges, each thing always in the same place:

- **Top left**: the player's flag, then the resource strip (`ResourceStrip`: Mandate, stability, war
  support, manpower, Workshops, Arsenals, Shipyards, resource balances; each opens its screen and
  explains itself in its tooltip), then the row of screen buttons (`ScreenButtons`, listed in
  `SCREEN_BUTTONS`).
- **Top middle**: alerts (`AlertRow`), one square each; red and pulsing when urgent; a click goes to
  the screen that fixes it.
- **Top right**: Alarm, the clock, and the utilities (ledger, charts, outliner, help, multiplayer,
  sound, settings, Menu). Saving, loading, a new game, the console and the test controls live in Menu.
- **Left**: one screen at a time, docked (`.dock-screen`). A screen button or its key opens it, the
  same again or Escape closes it. A screen gets its title, close button and sub-tabs from
  `<ScreenHead>`; it never draws its own. Beside it (`.dock-inspect`) is whatever is picked on the
  map: the state card, formations, a fleet. Research, the Agenda, the Ledger, Charts and the Encyclopaedia are wide screens: they open in the same left dock under the same banner (`ScreenHead`), take the width given in `WIDE_SCREENS` in `Hud.tsx`, and hide the right dock and the army bar while open. Nothing opens as an overlay over the whole map any more. The Supply screen is a tab of High command (`SupplyScreen.tsx`): one card per state where the player has formations, worst supplied first, and every figure's hover lists what feeds it.
- **Right**: the outliner. **Bottom middle**: one card per army with its general (`ArmyBar`).
  **Bottom right**: legend, find, zoom and map modes (`MapTools`).

Screen keys follow the row from left to right: Q government, W research, E diplomacy, R trade,
T construction, Y production, U recruit, I high command, then A agenda, N navy, F air,
G intelligence, D decisions. They can be changed in Settings; L, O, H, C, M and Space are fixed.
A new screen means a new entry in `SCREEN_BUTTONS`, a key in `KEY_ACTIONS`, its texts
(`hud.screen.<id>`, `hud.screen.<id>.why`, `key.<action>`) and an icon; `tests/hud.test.ts` checks
them. Sizes are in rem and step up once on screens 1600 pixels wide or more. The plain skin
spells the buttons out in words and lays the bar out as a grid; both skins must stay usable at
1366 by 768.

## Inside a screen

`src/ui/screens.css`. A screen shows the game's art wherever it names a thing: equipment and
technologies with their picture (`EquipmentPicture`, `techPicture` in `src/ui/techPictures.ts`),
buildings and resources with their icon (`ArtIcon`). A list of things is rows or cards with the
picture on the left, the name, then its figures; never a bare table of words where a picture exists.

Research (`src/ui/ResearchScreen.tsx`) is the model for a tree: fields down the left, years across
the top, one line of development per row, compact cards (picture, name, state, days). Everything
else about a card is in its hover card (`.tech-tip`): every bonus under "Bonuses", every penalty
under "Drawbacks", what it needs, what it leads to, the choice it closes and why it takes the time
it does. Cards keep to this; do not put effect lists back on the cards.

Hover cards: write a plain `title` on anything that needs explaining. `src/ui/HoverCard.tsx`
(mounted once in App) shows it as a card in the game's look in place of the browser's hint: one
sentence or line per row, figures picked out, and a line of the form `Cause: +2%` gets its figure
on the right in green (adds) or red (takes away). So write cause lists one cause per line.

Other screens follow the same parts: big figures at the top (`.figures`), cards with a picture
(`.line-card`), a pip per factory on the job (`.pips`), and a grid of pictures to choose from
(`.palette`). Construction's palette arms a build tool: every click on the map then queues that
building in the clicked state, until Escape.

## Loading and errors

The loading screen is in `index.html` and uses the same colours written out (no style sheet has arrived
yet). It names the step it is at, shows a tip, and never leaves a blank page: a failure says in one plain
sentence what is wrong and what to do, with Try again; the technical reason is behind "Details". An error in
a screen shows a panel in that screen's place with Try again, and the map and clock carry on. Only when the
game itself cannot be drawn does the crash screen take over, and its first button saves the game.

## The clock

`src/ui/TopBar.tsx`. Space pauses and resumes, keys 1 to 5 pick a speed, plus and minus step
it. When paused, the play button pulses in brass and the clock says PAUSED, so it is never
unclear whether time is running.

### Screen layouts (PR 108, from the HoI4 tab comparison)

Each screen follows the same layout idea as its counterpart in the 2018-2020 genre, drawn with our own art and words:

- **Government** (`PoliticsPanel.tsx`): leader portrait on a name plate at the top left; beside it the Agenda slot (badge, goal, progress), Conditions badges and the faction button; then the ideology box with a pie of party popularity; then round law seats (a click opens the picker) and advisor seats (empty seats show what can be hired).
- **Agenda**: each goal is a round badge sitting on a name plate; the plate colour says done (gold), open (green), in progress (amber glow) or queued (dashed).
- **Production** (`ProductionScreen.tsx`): a resource strip on top, then one two-row block per line: rank, name, efficiency bar, − count + ✕ on the top row; picture, rate, stock, one square per Arsenal, material icons and +5/+10 below.
- **Trade** (`TradeScreen.tsx`): one column per raw material with rows Made, Bought, Sold, Used, Net, In store; a click on a column head lists who sells it (flag, spare, opinion, Buy). Small amounts show as `<0.1`, never 0.
- **High command, Armies tab** (`FormationOverview.tsx`): every formation in a sortable table with strength and organisation bars and what it is doing; a click finds it on the map.
- **Diplomacy, your faction**: a card with each member's flag, a crown on the leader and a bar for its share of the faction's factories; the leader's hand-over and throw-out buttons sit on each row.
- **War room, officer corps**: three experience dials (army, navy, air), then a portrait card for every general and admiral in post (stars for skill, a crown for a field marshal).
- **Navy and Air**: ship classes and aircraft types as a compact roster of small picture tiles.
- **Research**: years run down the side and each line of development is a column; Doctrines is its own page with one framed panel per doctrine group (land, naval, air), its paths side by side and the chosen path outlined.
- **Alarm history**: a click on the Alarm dial opens a window with a chart of Alarm over the game and the recent days it moved, each with that day's world news (`AlarmHistory.tsx`; the history is `GameSession.alarmLog`, beside the state and not saved).
- **Decisions**: grouped under National / War / Peacetime / Political headings, each with a round picture, a Mandate cost and a bar while it waits to be taken again.

## Map art

`src/ui/map/renderer.ts`. One shader paints, per screen pixel: the ground of the province's
terrain (colour and shaded relief from noise, stronger in hills and mountains), the map
mode's colour over it (countries let the ground show through), borders, rivers drawn as
smooth strokes, coasts and a shallow shelf at sea. All of it is made from our public-domain
Natural Earth map and code; no image from any other game.

Who holds what comes from the game, never from the map file, which only knows 1936
(`src/ui/map/holding.ts`): `holdingOf` gives every province's holder and owner, `countryColour` a colour
for any country (Manchukuo, civil-war rebels), apart from its neighbours'. Occupied ground is the
holder's colour striped with the owner's. Country names sit on the land each country owns today and are
placed again (`buildLabels`) only when a state changes owner.

Unit counters (`MapCanvas.tsx`): a plate in the country's colour, a paper box with the
military symbol (crossed lines infantry, oval armour, crossed lines with a bar motorised),
the number of formations, and bars underneath for organisation (green) and strength (pale).

What the map tells the player without a click (`MapCanvas.tsx`, words in `src/ui/mapTips.ts`):

- **Hover cards.** Resting the pointer on the map shows a card (`HoverCardBox`): a state (who holds it,
  ground, weather and what it does, people, buildings, raw materials, supply for the player's
  formations), the formations in a province (each with organisation and strength, their army and
  general, supply, where they march), or the ships in a sea zone. Foreign numbers go through
  `estimate`, the same as the counters. In a card's text, `# ` starts a heading and a tab puts the
  value on the right.
- **State names** appear from zoom 2.6 (`STATE_NAMES_FROM`), in italics under the counters, larger
  states first; a snow star or mud strokes beside a name is today's weather there. The Weather map
  mode (`weather` in `mapModes.ts`) colours every state by it.
- **Box select.** Shift and drag draws a box; every formation of the player's inside it is picked
  (`picked` in `App.tsx`), Ctrl adds to what is picked, and a right-click then sends them all.
  The setting "Dragging on the map boxes formations" swaps the two: a plain drag boxes, the middle
  button moves the map. The arrow keys always move the map; letter keys belong to the screens.
- **Clicks on the map, as in the genre.** A left click on your own counters picks the formations
  there; a left click anywhere else lets them go. A double click picks the whole army of the
  counter (or every formation there when it has no army). A right click gives the order; a right
  drag moves the map. Ctrl and drag adds a box to what is picked. A click or right click on
  another country's land with nothing picked opens Diplomacy with that country in hand. Page Up
  and Page Down zoom (+ and - are the game speed); Ctrl+F or / goes to the Find box; Escape lets go
  of everything open or picked, and on a clear map opens the game menu.
- **Building** only shows on land fully your own: not another country's, not land an enemy holds
  any part of, and not land won at a peace until it fully complies (`buildBlock` in `commands.ts`,
  which `construction.add` checks too).
- **Diplomacy actions** are one list, each row with a green tick or a red cross and its reason in
  the hover card, under the country's flag, leader, stability and war support.

## Sound

`src/ui/audio/sound.ts`. Call `sound.play(cue)` for a short effect: `click` (any button),
`select` (picking a formation or fleet), `order` (an order given), `error`, `build`,
`confirm`, `war`, `peace`, `battle`. Every effect is synthesised in code, so we own it.

Music plays the files listed in `public/audio/music/tracks.json`, chosen by the mood of the
game (`src/ui/audio/playlist.ts`): `menu` before a game starts, `peace`, `tension` (Alarm at 50%
or more), `war` (the player at war) and `end` (a peace conference seat or the end of the game).
A change of mood fades the playing track out over three seconds. The soundtrack is "The Atlas
Room", twelve pieces made for FrontWar (`tools/music/README.md`). Only add music made for
FrontWar or under a licence that allows use in a game (CC0, or CC BY with the credit written in
the `licence` field). With an empty list the game plays its own score (`score.ts`).
Players change volumes with the speaker button; settings are kept in the browser.

## Reading, seeing and languages

- Sizes of text are in `rem`, never `px`, so the Text size setting (85% to 200%, on `<html>`) reaches them. Boxes that hold text should grow with it rather than cut it off.
- High contrast (`html.contrast`) only changes the colour variables at the top of `style.css`. Use the variables, not raw colours, so it reaches new panels.
- Less motion (`html.calm`, also when the computer asks for reduced motion) switches off animations and transitions. Nothing may depend on an animation to be understood.
- Every control can be reached with the keyboard and shows a brass outline when focused (`:focus-visible`). Never remove that outline.
- Never tell things apart by colour alone: map modes come with a legend in words, and new colour sets come from the colour-blind safe ones in `src/ui/mapModes.ts`.
- All words go through a text function (`t`, `wt`, `rt`, `at`, `et`), which `src/ui/lang/language.ts` routes to the chosen language. Write whole sentences with `{placeholders}`; never glue pieces of sentences together in code, because other languages order words differently. Write numbers with `num()` or `toLocaleString(locale())`.
- Check a new screen with the language set to "Stretched test text": any word shown without ⟦ ⟧ is not going through a text file, and a ⟧ cut off means the box is too small for longer languages.

## Pictures

- All pictures live in `public/art/` as WebP; `SOURCES.txt` records which tool made each category (Eric's picks, December 2026: Grok title; ChatGPT event pictures, equipment and icons, the icons with a pale halo and dark outline added so they read at 32 px; map textures made in code by `tools/art/textures.py`).
- Keep one source per category: styles clash inside a category.
- No real flags, emblems or recognisable real people in made pictures. Real leaders appear only as licensed archive photos (`public/portraits/`).
- Event cards show the picture for the event's kind (`src/ui/eventPictures.ts`); an unlisted event shows the crisis picture.

## Interface skins

The flat look above is the "Plain" skin. Players can switch Settings, Interface skin, to a pack of
pictures (`public/art/ui/<pack>/`, chosen with `?skin=` in the address too). `src/ui/skin.css` lays the
pictures over the shared classes with CSS `border-image`, so new panels that use `.panel`, `.tabs`,
buttons, `.bar` and `h2` get the skin for free. Every piece, its size and its 9-slice margins are
listed in `tools/art/ui-spec.json`; `tools/art/ui.py` and `tools/art/ui_icons.py` draw Claude's pack,
`tools/art/ui_import.py` brings an outside pack to the exact sizes, and `tools/art/ui_sheet.py` makes
contact and comparison sheets. Toolbar buttons show an icon through `<SkinIcon>` and keep their words
as the button's name.

The default skin is ChatGPT's pack (`public/art/ui/chatgpt/`, imported with `ui_import.py`); Claude's
drawn pack stays as the second choice. `tests/art.test.ts` checks every pack in `SKINS` against the spec.

With a picture skin the game screen is laid out as a command post (`hud.css`, the block after the plain
rules): a thin top bar laid out as a grid (flag over two rows; figures on `ui-resource-cell` along row 1;
small screen buttons and the alerts on row 2; the clock on `ui-clock-plate` with the Alarm as a needle
on `ui-clock-dial` at the right), screens in a dark column on the left whose `h2` sits on
`ui-section-bar`, the leader in `ui-portrait-frame`, chips on `ui-slot-*`, and the armies as
`ui-general-card-*` cards in the `ui-army-strip` tray. Titles use Oswald (`--font-title`, OFL, in
`public/fonts/oswald/`, loaded by `src/ui/fonts.ts` from the page's base so it works under /frontwar/).

Map with a picture skin (`MapCanvas.tsx`): country names in Oswald, spaced and bent along each country's
long axis (`shapeOf` in `loadWorld.ts`); formations as small plates in a pale tint of the owner's colour
with the pack's `ui-sym-*` symbol, an organisation gauge on the left and the count, stacked plates
behind for more than one; bases only from zoom 1.6. Settings, Night map (on by default) cools the
colours a little in the shader (`setNight`) and lights towns by their people (glows from zoom 0.7, 150k people),
in the political map only (`nightIn`): every other map mode keeps its legend's colours.

## Headlines, the message log and battle odds

- `src/ui/Messages.tsx` shows a headline across the top of the map (with a sound) for a war, a surrender, a peace, and any news that touches the player; everything else goes only to the message log (the "Messages" button above the map tools, last 80 lines). `src/ui/messageLog.ts` works both out by comparing two looks at the state: it stores nothing in the game.
- New kinds of news need a `news.<kind>` text; give them a tone in `TONES` there (red for war, amber for a warning, green for peace and good news).
- An alert (`src/ui/alerts.ts`) is for something the player can put right now; give it an icon in `ALERT_ICON` and a place to go in `onAlert` (`App.tsx`).
- On the map, a battle the player is in is a round plate with their share of the organisation left on the field (green from 50, red below); other battles stay a red burst.

## How a screen opens

- A screen is a full-height panel flush with the left edge, under the top bar. `ScreenHead` (`Hud.tsx`) gives it a banner that stays put while the screen scrolls: the screen's icon, its name, one line on what it is for, its key and a close button, then its tabs.
- Lead with pictures and figures, not tables: the leader's portrait on Government (`.leader-card`), `.figures` tiles for the vital numbers, one `.line-card` per thing with its picture (formation designs and training on Recruit, raw materials on Trade, air wings on Air). Long reference lists fold away in a `<details className="fold">`.
- A card carries its own action (Train, Buy) so the player never has to pick from a drop-down first.


## Setting up a game, flags and replay

- The start screen has two columns: who to play (the great powers with their flags, then every other country) and the rules of the game (difficulty, the computer's strength, historical or free Agendas, the last year, ironman). A picked country shows a card with its flag, its government, its figures and two or three lines about it (`country.about.<ID>` in `src/ui/lang/setup.en.ts`; add one for every country that gets its own Agenda tree).
- Every country of the 1936 start shows its real 1936 flag (`public/flags/`, made by `tools/art/flags.py`: unchanged flags from the MIT flag set flag-icons, changed ones drawn from their descriptions with simplified arms; colonies fly their ruler's flag; sources in `public/flags/SOURCES.md`; Eric's choice, December 2026, including Germany's 1935 national flag). `src/ui/Flag.tsx` shows it through `realFlag`; a country without one (a rebel side other than Spain's Nationalists, a country made in play) gets a drawn flag from its map colour, worked out from its ID. A new country in the scenario needs a line in `COUNTRY` in `flags.py`; `tests/setup-ui.test.ts` fails without it.
- The rules of a running game are read-only (Menu, Game rules). In multiplayer the host sets them in the lobby.
- The replay (Menu, Replay, and on the end screen) paints the map as it stood week by week from `GameSession.replay`; `ReplayBar` sits at the bottom of the map and nothing in the game moves while it is open.
- Interface size is one setting (`uiScale`, 80 to 150%) applied as a zoom on the whole screen; the map is zoomed back so it stays sharp. Size new things in the usual units and they follow.
- The colour-blind setting (`html.colour-blind`) swaps green and red for blue and orange in `--good`, `--bad` and the supply colours. Never tell two things apart by green against red alone.
- Every kind of news belongs to a group (`newsGroup` in `messageLog.ts`); the player sets each group to headline, log only or off in Settings or in the message log.

## Refused orders and buttons that cannot be pressed

- Send every order through the `issue` a screen is given. A refusal then always shows the player a short notice with a red edge and one low sound, whatever the screen does with the answer; a burst of the same refusal sounds once. The reason in the result is already in plain words, so show it as it is.
- The simulation's reasons are turned into plain words by `src/ui/refusals.ts` from `src/ui/lang/refusals.en.ts`. A new reason in `src/sim` needs its words there, and a new kind of order a fallback in `orderText`; `tests/refusals.test.ts` names what is missing.
- To know beforehand whether an order would work, use `checkOrder`, never `validateCommand`. Put the reasons of other checks through `plainReason`, once only.
- A button that can be disabled has a `title` that says why while it is, before what it does: `title={tipFor(reason, what)}`. Use `''` for no reason, never `undefined`, or the hover card keeps the old words. Short reasons live in `war.en.ts` under `why.`.
- A click that can lead nowhere (ships sent on land, a place already reached) says so too, under `refuse.`.

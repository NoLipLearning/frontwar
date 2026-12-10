# Making a FrontWar mod

A mod changes the game's numbers and words: what things cost, how fast they go, technologies,
Agenda goals, events, the text on screen. It cannot change how the game works, so a mod can never
break a save, crash the game or cheat in multiplayer.

## The file

A mod is one `.json` file. `mods/slow-build.json` is a working example to copy:

```json
{
  "id": "slow-build",
  "name": "A slower build-up",
  "version": "1.0",
  "description": "Workshops and Arsenals cost half as much again to build.",
  "changes": {
    "economy": {
      "buildings": {
        "workshop": { "costMilli": 13500000 },
        "arsenal": { "costMilli": 9750000 }
      }
    }
  }
}
```

- `id`: 2 to 40 lower case letters, digits, `-` or `_`. Never change it once people use the mod.
- `name`, `version`, `description`: shown on the Mods screen.
- `changes`: by rule book. The books are the files in `data/rules/` (`economy`, `air`, `intel`,
  `land`, `events`, `population`, `difficulty`, `navy`, `research`, `peace`, `terrain`,
  `politics`, `diplomacy-ai`) and `agendas` (all the Agenda trees together, as `data/agendas/`).
  Open the book's file to see what is in it.
- `text`: words shown on screen, by text key, from `src/ui/lang/`. Use it to rename things or to
  give new goals and technologies their names.

## How changes are laid over the game

- Objects merge key by key: write only what you change.
- A list of entries that each have an `"id"` (technologies, for one) changes entry by entry: an
  entry with a known id changes that one, a new id is added, and `{"id": "x", "remove": true}`
  takes one out.
- Any other list, number or text replaces what was there. `null` removes a key.
- Mods lower in the list on the Mods screen are laid over those above.

## What the game checks

Before using a mod the game checks it against its own rule books and lists any problem beside it.
A mod with a problem stays off. It checks that:

- a number stays a number, text stays text, a list stays a list;
- numbers the game keeps whole stay whole. Fractions are written in thousandths: a field ending in
  `Milli` holds 1000 for 1, so 1.5 is 1500;
- a new entry (a new building, technology or goal) has every field its neighbours have.

## Trying it

In the game: **Settings**, **Mods...**, **Add a mod file**, tick it, **Reload with these mods**.
Save first: reloading leaves the game on screen. Saves remember the mods they were played with,
and a multiplayer room only lets in players whose mods match the host's.

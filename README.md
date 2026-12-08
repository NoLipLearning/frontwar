# FrontWar

An original grand strategy game on the real world map, starting in 1936. You steer a nation's
agenda, build its industry in detail, run production lines, design formations, draw front lines
and operations, and fight the war, alone or with friends.

Status: **Milestone 0, foundations.** The simulation core, saves, replays and tests are in place.
The world map arrives in milestone 1.

- Design doc and roadmap: https://claude.ai/artifact/6k7ofrdpnhhe3cGC46LUSy
- Rules for working in this codebase: [CLAUDE.md](CLAUDE.md)

## Running it

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

## Checks

```
npm test          # game rule tests
npm run build     # type-check and build
```

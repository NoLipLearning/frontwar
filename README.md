# FrontWar

An original grand strategy game on the real world map, starting in 1936. You steer a nation's
agenda, build its industry in detail, run production lines, design formations, draw front lines
and operations, and fight the war, alone or with friends.

Status: **Milestone 0, foundations.** The simulation core, saves, replays and tests are in place.
The world map arrives in milestone 1.

- Design doc and roadmap: https://claude.ai/artifact/6k7ofrdpnhhe3cGC46LUSy
- Rules for working in this codebase: [CLAUDE.md](CLAUDE.md)

## Running it

You need [Node.js](https://nodejs.org) 22.18 or newer (24 LTS is fine).

```
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

## Playing with friends

One person hosts. On the host's computer:

```
npm install
npm run host
```

This builds the game and starts the multiplayer server on http://localhost:8080. Open that
address, click **Multiplayer**, type your name and click **Host a game**. You get a four-letter
room code. Pick your country, and when everyone is in, click **Start the game**. To continue a
saved game together, click **Load** before you start.

Friends open the host's address, click **Multiplayer**, type the room code and click **Join**,
then pick a country. Someone who joins late, or whose connection drops, can join again with the
same name and gets their country back; while they are away the computer plays it.

The host's address must be reachable by friends:
- on the same home network, use the host computer's local address, for example http://192.168.1.20:8080;
- over the internet, run a free tunnel such as `cloudflared tunnel --url http://localhost:8080` and
  share the https address it prints. No account is needed for a quick tunnel.

How it works (for the curious): every computer runs the whole game; only orders travel over the
network. The server is the clock: it gives every order an exact game hour, keeps everyone at the
same hour, slows down for the slowest computer, and once a game day compares a fingerprint of
every computer's game. If one differs, it is replaced with the host's game automatically.

## Checks

```
npm test          # game rule tests
npm run build     # type-check and build
```

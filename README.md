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
room code. Choose the start (January 1936 or August 1939), pick your country, and when everyone is in, click **Start the game**. To continue a
saved game together, click **Load** before you start.

Friends open the host's address, click **Multiplayer**, type the room code and click **Join**,
then pick a country. A friend can join a game that is already running and take over any country
the computer is playing; whoever leaves hands their country back to the computer.

- **Password:** type one before **Host a game** and friends must type the same one to join. Leave it
  empty for an open room.
- **Same game for everyone:** the room only lets in players with the same game version and the same
  rules as the host, and says which version to get. A different version would make the games drift apart.
- **Dropped connection:** the game keeps trying to get back in for half an hour, to the same place and
  country. A reload of the page in the same browser also gets the same place back. While someone is
  away the computer plays their country. The room itself lives on for half an hour after the last
  player has gone, so nobody loses the game when the host's browser closes.
- **Saves:** every player's browser keeps autosaves of the shared game, so any of you can host it again.
- **A slow player:** the game slows to the slowest computer, and the Multiplayer panel says who it is waiting for.
- **Out of step:** if one computer's game ever differs from the host's, it is replaced with the host's
  automatically, and that player can download a report of it to send with a bug report.

The host's address must be reachable by friends:
- on the same home network, use the host computer's local address, for example http://192.168.1.20:8080
  (`npm run host` prints it when it starts);
- over the internet, the simplest is a free Cloudflare quick tunnel: install `cloudflared`, run
  `cloudflared tunnel --url http://localhost:8080` and share the https address it prints. No account
  is needed. The address changes every time, it is meant for playing rather than running all the
  time, and it takes at most 200 requests at once, which is plenty for a group of friends. Set a
  room password, because anyone with the address and code could otherwise join;
- with an account, Tailscale Funnel (`tailscale funnel 8080`) or a router port forward to 8080 also work.

How it works (for the curious): every computer runs the whole game; only orders travel over the
network. The server is the clock: it gives every order an exact game hour, keeps everyone at the
same hour, slows down for the slowest computer, and once a game day compares a fingerprint of
every computer's game. If one differs, it is replaced with the host's game automatically.

## Checks

```
npm test                      # game rule tests
npm run build                 # type-check and build
npm run balance -- --quick    # what the game does when the computer plays it, and what changed (under a minute)
npm run battle                # the battle lab: who wins which battle, and why
```

Every test and balance tool is explained in [docs/testing.md](docs/testing.md).

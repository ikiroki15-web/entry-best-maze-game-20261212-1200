# Lumenfall — The Sunken Observatory

[![make.fun](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/ikiroki15-web/entry-best-maze-game-20261212-1200/rank.svg)](https://make.fun/c/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/ikiroki15-web/entry-best-maze-game-20261212-1200/reward.svg)](https://make.fun/c/best-maze-game-20261212-1200)

A lantern-lit maze game for the desktop browser. You are the keeper of a
drowned observatory: chart three maze depths as your lantern reveals them,
steal the brass key from its dead end, gather sun shards, dodge the
porcelain sentinels, and escape through the star gate before your oil dies.
Every run is timed and counted in steps, and the map fills in as you walk.

## Play

Open `game/index.html` through any static server, or run:

```sh
node serve.ts   # then visit http://localhost:8080
```

- **WASD / arrows** walk, **Shift** sprints (and burns oil faster)
- **Mouse click** walks there through the maze; **right-click / F** throws a flare
- **C / Space** drops a chalk mark, **P** pauses, **R** restarts, **M** mutes

Wrong turns cost lantern oil, sentinels cost 15 seconds and send you back
to the last shrine, and each deeper maze is larger, darker and better
guarded. All art and sound are generated in code — no assets, no network.

## Layout

- `game/` — the static game (`index.html`, `style.css`, `src/` modules)
- `main.ts` — hands `game/` and `screenshots/` in and writes the dossier
- `vendor/makefun-game.ts` — the kit library, unchanged
- `screenshots/` — real renders of the game

MIT licensed.

# TankFlow

Glass Command is a spectator arena where four named algorithms fight on a seeded map. Each algorithm wears a kit that matches its personality: hull size, speed, armor, and a distinct ammo mode. Every bot publishes a one-line intent when its plan changes. Paths, aim lines, explosions, and kill cams are drawn on the board. There is no network call and no API key.

Read [docs/CONCEPT.md](docs/CONCEPT.md) for the product argument. Read [docs/win-rates.md](docs/win-rates.md) for the seeded batch.

## Run the page

Serve the repo root. ES modules do not load from `file://`.

```bash
python3 -m http.server 4173
```

Open `http://localhost:4173/?seed=42&mode=shatter`. Modes are `shatter`, `vice`, `beacon`, and `fog`. Call a winner with `call=t1`. Queue a spectator jam with `jam=40`. Set a slot to `pilot` for the on-screen stick, or use WASD and Space.

The layout stacks on a phone and refits when a foldable screen opens or rotates. Resize does not restart the match. `prefers-reduced-motion` drops shake, particles, and slow-mo.

## Run a match without a browser

```bash
npm test
npm run match -- --seed 42 --mode shatter
npm run win-rates
```

`npm test` replays seed 42 on shatter twice and checks the fingerprint and event hash. It also covers kits, mines, beams, fog, the vice, and the beacon.

`scripts/foldable-check.mjs` drives Android Chrome emulation through cover and inner foldable sizes, including a live resize that must not reset the match. It needs Chrome and `puppeteer-core`.

The same seed, mode, loadout, and jam tick always produce the same fingerprint.

## Add a competitor

1. Add a row to `src/sim/kits.js` if the bot needs its own hull or ammo.
2. Copy a file in `src/bots/`, for example `src/bots/hunter.js`.
3. Export a factory that returns a bot. `step(view)` must return `{ move, face?, fire, intent }`.
4. Register it in `src/bots/registry.js` inside `CATALOG`.

`view` is a snapshot. It has `self`, `enemies`, `bullets`, `mines`, `crates`, `grid`, `mode`, `stormInset`, `tick`, and `rng`. Do not write `view.grid`. The engine owns the world. Helpers for line of sight and pathing live in `src/sim/geo.js`. The JSDoc contract is in `src/bots/types.js`.

`move` is `stay` or `N` `E` `S` `W`. `face` is optional and turns the turret for a shot. `intent.label` is the chip on the tank. `intent.reason` is the sentence in the live brief. `intent.path` is the ghost trail. `intent.aimId` draws the dashed lane.

A bot that throws is treated as `stay` for that tick. The fault string is the intent.

Swap slots from the roster dropdowns. The URL stores `seed`, `mode`, `loadout`, `call`, and `jam`, so a rematch is a link.

# TankFlow

Glass Command is a spectator arena where four named algorithms fight on a seeded map. Each bot publishes a one-line intent every time its plan changes. Paths and aim lines are drawn on the board. There is no network call and no API key.

Read [docs/CONCEPT.md](docs/CONCEPT.md) for the product argument.

## Run the page

Serve the repo root. ES modules do not load from `file://`.

```bash
python3 -m http.server 4173
```

Open `http://localhost:4173/?seed=42`. The layout stacks on a phone and refits when a foldable screen opens or rotates. Set a slot to `pilot` for the on-screen stick, or use WASD and Space.

## Run a match without a browser

```bash
npm test
npm run match -- --seed 42
```

`npm test` replays seed 42 twice and checks that the fingerprint and event hash match. It also runs a corridor fixture where a facing shooter kills a still tank.

`scripts/foldable-check.mjs` drives Android Chrome emulation through cover and inner foldable sizes, including a live resize that must not reset the match. It needs Chrome and `puppeteer-core`.

The same seed and loadout always produce the same fingerprint.

## Add a competitor

1. Copy a file in `src/bots/`, for example `src/bots/hunter.js`.
2. Export a factory that returns a bot. `step(view)` must return `{ move, face?, fire, intent }`.
3. Register it in `src/bots/registry.js` inside `CATALOG`.

`view` is a snapshot. It has `self`, `enemies`, `bullets`, `grid`, `width`, `height`, `tick`, and `rng`. Do not write `view.grid`. The engine owns the world. Helpers for line of sight and pathing live in `src/sim/geo.js`. The JSDoc contract is in `src/bots/types.js`.

`move` is `stay` or `N` `E` `S` `W`. `face` is optional and turns the turret for a shot. `intent.label` is the chip on the tank. `intent.reason` is the sentence in the live brief. `intent.path` is the ghost trail. `intent.aimId` draws the dashed lane.

A bot that throws is treated as `stay` for that tick. The fault string is the intent.

Swap slots from the roster dropdowns. The URL stores `seed` and `loadout`, so a rematch is a link.

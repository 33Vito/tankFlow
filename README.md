# tankFlow · Glass-Box Arena

Watch five algorithms compete in a seeded maze. Mind View puts their plans on the floor. Pause before an impact, predict who will survive, then step through the replay to find out.

![Mind View with an amber bank shot, cyan A* path, danger field and five live thought captions](docs/screenshots/mind-view.png)

## Run locally

Use Node.js 22.13+ or 24 and npm. The browser app has no runtime dependencies.

```sh
npm install
npm run dev
npm test
npm run build
npm run preview
npm run tournament -- 3 1042
```

The last command plays three consecutive seeds starting at 1042 using Node's built-in TypeScript stripping. With no arguments it runs one seed. For static hosting, serve the contents of `dist/` over HTTP(S). Vite emits relative asset paths for subdirectories. The app ships local Inter and Space Grotesk files with their licenses in `public/fonts/`.

## Watch a match

**Arena** starts immediately. Use Match setup to pick 2–5 different brains and an unsigned 32-bit seed. Shuffle starts a fresh maze. Each tank has five health points and three reusable shots. A hit or expiry returns a shot to its owner. Reflections can hit the shooter. The last survivor wins. Several survivors at 90 seconds, or no survivors, produce a draw.

| Control | Effect |
| --- | --- |
| Space | Play or pause |
| M | Toggle Mind View |
| 1 / 2 / 3 / 4 | Set 1× / 2× / 4× / 8× speed |
| 0.5× button | Slow the broadcast down |
| Follow | Smoothly frame living tanks |
| F | Toggle fullscreen |
| Replay slider or ← / → | Seek or move one simulation tick |
| Circular arrow | Restart the current match or replay |

**Replay** plays the recording so far. To see a complete recording, let the match finish or choose a completed duel in Tournament. Return to Arena to resume the live match. Recordings stay in memory until replaced or the tab is reloaded.

**Tournament** starts a three-seed round robin on first visit. Choose 1–10 consecutive seeds and run again to reset ratings. Each pair plays once per seed. Elo starts at 1200 with K = 24 and half a point for draws. K/D shows total opponent eliminations and deaths. A self-hit can count as a death without a kill. Click any result to watch. Changing the arena seed starts a fresh league on the next visit.

**Learn** connects each overlay to a strategy and its limitations. The avatars, labels and captions also distinguish the teams without relying on colour alone.

| Arena with Mind View off | Tournament |
| --- | --- |
| ![Arena with clean playfield](docs/screenshots/arena.png) | ![League standings and replay list](docs/screenshots/tournament.png) |

### Sharing and inspection

Use Share or open [a three-brain match](http://localhost:5173/#seed=42&brains=cartographer,banker,coward&speed=4&mind=1&mode=arena) on the default dev server. The URL hash accepts `seed`, ordered comma-separated `brains`, `speed`, `mind=0|1`, `follow=0|1` and `mode=arena|replay|tournament|lab|learn`. The link describes a starting configuration. It leaves out the playhead, tournament results and user code. A fresh direct replay link simulates the built-in match first.

For automation, inspect `window.__tankflow` in development or production. Read it again for a fresh snapshot of the current tick, state, winner, mode, playing, mind, speed and follow values. Treat the state object as read-only. A null winner can mean either ongoing play or a draw. Check `state.done`. Select the board with `[data-testid="arena"]`, a feed row with `[data-brain="banker"]` or a navigation button with `[data-mode="lab"]`.

## Write a brain

Open **Lab**, edit the JavaScript function body and press **Load & fight**. This enters My Brain with up to four current rivals. Match setup can then change the lineup. Each new match creates fresh memory.

```js
const me = o.self
const points = helpers.raycast(me, me.heading, o.maze.walls, 2, 500)
memory.scans = (memory.scans ?? 0) + 1
return {
  action: { throttle: 0.55, turn: 0.3, fire: me.ammo > 0 },
  thought: {
    caption: "Sweep " + memory.scans,
    overlays: [{ type: "ray", points }]
  }
}
```

The [typed contract](src/brains/api.ts) is `think(o, memory) => Decision`. The Lab additionally injects `helpers`. Inputs are world coordinates with +x right, +y down and clockwise angles in radians from +x.

- `o` contains `tick`, `seed`, `self`, living `enemies`, `bullets` and `maze`. Tanks expose id, x, y, heading, hp, ammo, cooldown in ticks and kills. Bullets have an owner, position, unit velocity vector v, age and bounce count.
- `o.maze.links` is a graph of 12 × 7 cells, 80 units per side, numbered row by row from zero. Walls have endpoints a and b. `helpers.pathfind(o.maze, me, goal)` returns A* waypoint centres. `helpers.raycast(start, angle, walls, bounces, length)` returns a polyline.
- `throttle` and `turn` are signed fractions from −1 to 1. `fire` is a boolean. Shots use the observed heading before steering. A decision lasts six ticks, with up to 0.378 radians of rotation.
- Overlays accept `{type: "path" | "ray", points, faint?}`, `{type: "heat", cells: [{id, value}]}`, `{type: "target", at}` and `{type: "circle", at, radius}`. Use plain serializable data. Keep captions brief.

**Run only trusted snippets.** Lab uses `new Function` in a local Web Worker. Code can make network requests and access worker-visible origin storage. A worker does not provide security isolation from the site. Use a separate origin without sensitive data. Compilation errors appear in the editor. Throws, invalid decisions or calls exceeding 12 ms yield idle actions. A 150 ms watchdog terminates a stuck worker. A restrictive Content Security Policy may disable dynamic compilation.

### Add a built-in

1. Create a module in `src/brains/` exporting a `Brain` with a unique lowercase id, display name, colour, algorithm, description and synchronous think function. Start with [Cartographer](src/brains/cartographer.ts).
2. Add it to `builtins` in [registry.ts](src/brains/registry.ts) and supply an icon in [icons.ts](src/ui/icons.ts). The first five entries form the default lineup. Tournament includes the entire registry of built-ins.
3. Use seeded randomness and memory local to the match. Return fresh decisions. Exercise the strategy over multiple seeds and test the overlay against the decision that produced it.

## Determinism and modules

The engine advances at 60 ticks per simulated second and thinks at 10 Hz. Scheduling, rendering and camera movement do not enter physics. A seed and **ordered** built-in lineup reproduce the same match for a given engine version and runtime. The action log preserves every tick, including held inputs and thoughts. Replay runs physics without executing any brains. Arbitrary JavaScript, timing guards, engine changes and floating-point differences between runtimes can change fresh simulations.

| Directory | Responsibility |
| --- | --- |
| [src/engine](src/engine/) | PRNG, maze, geometry, fixed steps, match log, replay, round robin |
| [src/brains](src/brains/) | Observation and decision types, strategies, helpers, Lab compiler |
| [src/render](src/render/) | Canvas, camera, overlays and DOM scoreboard |
| [src/ui](src/ui/) | Layout, icons, Lab and tournament worker clients |
| [src/main.ts](src/main.ts) | Clock, modes, controls, hash and inspection hooks |
| [tests](tests/) | Determinism, physics, termination, strategies, Lab and league tests |

Read [Architecture](docs/ARCHITECTURE.md) for the data flow and [Vision](docs/VISION.md) for the audience, uses and roadmap.

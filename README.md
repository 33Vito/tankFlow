# tankFlow · Strategy Ecology

Which strategy grows when its favourite opponent disappears? Watch six species compete for population share in duels or 2v2 alliances. Change the arena rules, forecast the next generation, then open a duel to see how the numbers came about.

![Population history, payoff matrix, fitness, event feed and a featured duel](docs/screenshots/run4-season.png)

## Meet the league

The synthwave broadcast pairs a moving population chart with a highlight reel, slow-motion finishes and live calls for invasions and extinctions. Each founder combines a policy with a physical loadout. Speed is in world units per tick and turn in radians per tick.

| Species | Colour | Hull | Radius | Speed | Turn | HP | Ammo |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| Vector | Cyan | Dart | 15 | 1.52 | .079 | 5 | Rail pierces each target once |
| Rebound | Gold | Fortress | 24 | .94 | .052 | 9 | Ricochet deals double damage after a bounce |
| Viper | Hot pink | Skimmer | 13 | 1.85 | .093 | 4 | Mines arm after 36 ticks and explode near rivals |
| Orbit | Violet | Twin fin | 17 | 1.65 | .071 | 6 | Slow missiles steer toward the nearest rival |
| Riot | Lime | Bruiser | 22 | 1.32 | .060 | 8 | Five short-range pellets share a single ammo slot |
| Helix | Orange | Diamond | 19 | 1.13 | .065 | 7 | Beam telegraphs its direction for 32 ticks |

Hybrids keep a parent's hull and strategy, inherit a different turret and ammo, and blend mobility, radius and armour within bounds. Inspect **Species genomes** for the current traits. The Lab assigns **My Brain** a six-HP Dart with piercing rail ammo.

## Quick start

Use Node.js 22.13+ or 24 and npm. The browser app has no runtime dependencies.

```sh
npm install
npm run dev
npm test
npm run build
npm run preview
```

Open the address printed by Vite. **Ecosystem** starts automatically with seed 1042 and 100 generations. For a shorter experiment, open [seed 7 with an ammo change at generation 10](http://localhost:5173/#mode=ecology&seed=7&gens=40&speed=fast&shock=ammo:3@10) on the default dev server. Compare it with [the same season without the shock](http://localhost:5173/#mode=ecology&seed=7&gens=40&speed=fast).

For static hosting, serve `dist/` over HTTP(S). Assets use relative paths. Inter and Space Grotesk ship locally with their licenses in `public/fonts/`.

## Foldable support

On a cover screen, use the bottom tabs to switch modes. Tap the population chart to inspect a generation and choose **Live shares** to return to the latest values. Swipe wide matrices and genome tables sideways. Tap a matrix cell to see its mean score and sample count, then drag the replay slider to seek.

Unfold to see charts and replays beside the matrix and fitness, or the Arena beside its lineup and feed. Folding, unfolding and rotating preserve the current session while the page stays open. Reduced motion disables shake, flashes, automatic camera tracking and slow motion, and cuts the particle budget.

[Cover screen broadcast](docs/screenshots/run4-cover.png)

## Offline single-file build

Run `npm run build:single`, then copy just `dist-single/index.html` to the device and open it directly in a browser. The file includes the scripts, styles, fonts, licenses, icon and workers. No server is needed. Hash options such as `#mode=arena&seed=42` work on the local file. Use `npm run build` for the usual relative-path site in `dist/`.

If worker creation is blocked, the app runs jobs on the main thread. **Use only trusted Lab code.** In this fallback, a slow strategy can stall the page and an infinite loop cannot be interrupted by the worker timeout.

## Watch and intervene

| Control | What happens |
| --- | --- |
| Pause, play, step | Stop at a generation boundary, resume or compute one generation. Space toggles playback with the page focused. |
| Slow, Normal, Fast | Change the wait between generations. Normal accelerates the opening four. |
| Seed | Start a fresh built-in population with a chosen seed and season length. |
| Circular arrow | Rerun the season with the same shocks and clear the prediction score. |
| Shock | Change one or more rules for the next generation. A vertical bolt marks the change. Hover over the history to inspect shares and shocks. |
| Predict | Choose a current species and a confidence before running the next generation. |
| Payoff matrix | Select any cell, including the diagonal, to replay a sampled encounter. Hover for the mean and sample count. |
| Highlight reel | Expand the canvas, pause, scrub or browse one highlight per generation with the arrows. Escape returns to the dashboard. |
| Event feed | Track lead changes, challenges, extinctions, cycles and possible stability. Play a record upset directly from the feed. |

The main chart shows the population **after** each update. Matrix and fitness describe everyone who played that generation, including a species that just went extinct. The fitness panel reports actual share change in percentage points (pp). The simplex rescales the current top three to sum to one over their shared history. Each vertex represents a pure population. The white point is the latest mix. Exactly three shares of at least 10% earn the dominant-species label.

![Matrix replay with a beam hit, armour gap and replay controls](docs/screenshots/run4-duel.png)

The reel favours wins by smaller populations, bank finishes, large health margins and action. Its generation badge can trail the live counter while a clip finishes. The matrix reports the **mean** of its samples. The selected replay illustrates one of them.

**Prediction scoring.** The largest gain in percentage points among the species available when you picked wins. Ties go to the first in population order. Entering mutants become eligible next time. Your confidence goes to your pick and the remainder splits equally among the others. The displayed mean multiclass Brier score averages `Σᵢ (pᵢ − yᵢ)²` over forecasts, where the winning species has outcome 1 and all others 0. Zero is perfect. A certain miss costs 2.

## How a duel generation works

1. Each founder starts with equal share. Every seventh generation, if fewer than eight species are present, a parent sampled by share seeds a mutant at 3.5%. Incumbents shrink proportionally.
2. The worker runs one short seeded duel per ordered species pair, including mirrors, plus five pairs sampled by share. Six species therefore play 41 duels. Each tank starts at its own full armour. A duel ends at elimination or the time limit.
3. A row's score against a column is `0.5 + (row HP fraction − column HP fraction) / 2` at the end. Average both starting orders from the row's perspective. Mirror encounters contribute both sides, hence 0.5. This rewards a health advantage even at timeout.
4. With shares `x` and empirical matrix `A`, fitness is `fᵢ = Σⱼ Aᵢⱼ xⱼ` and mean fitness is `f̄ = Σᵢ xᵢ fᵢ`. Complementary scores make the mean 0.5. The discrete replicator equation is

   ```text
   xᵢ′ = xᵢ × fᵢ / f̄
   ```

5. Mix 2.5% uniform mutation into the selected shares. Remove species below 0.5% and mutants still at or below entry share five generations after arrival. Renormalize the survivors. A mutant above entry share at that checkpoint establishes itself.

A cycle alert requires two consecutive rotations of the lead among three species. A possible evolutionarily stable strategy (ESS) requires a failed invasion while an incumbent stays above 80% for five generation transitions. These are observational heuristics. Small samples, shifting opponents and the cutoff can all change the outcome.

## Team Ecology

![Team Ecology with alliance shares and a four-tank highlight](docs/screenshots/run5-teams.png)

Choose **Teams** or open [a 20-generation team season](http://localhost:5173/#mode=teams&seed=1042&gens=20&speed=fast). The two ecology tabs keep independent seasons while the page stays open. The first switch copies the seed, length, pace and shocks so you can compare the formats.

- **Draft** pairs the largest population with the smallest, then the next largest with the next smallest. A seeded draw breaks ties. Nova, Pulse and Echo keep their lineups for five generations. At generations 6, 11, 16 and so on, the founders carry their current shares into a fresh draft.
- **Matches** put four tanks on the field. Partners target only rivals and cannot damage each other. Reflected self-hits still follow the shock setting. A side wins when all its opponents are out and at least one partner survives. The payoff uses each side’s mean remaining HP fraction, counting an eliminated member as zero.
- **Selection** uses the combined shares of the three pairs and a 3 × 3 matrix from 14 matches, including mirrors. Each partner receives the same team fitness multiplier. The usual 2.5% uniform mixing keeps all six founders available. Mutant trials and Lab entrants stay in Ecosystem.
- **Broadcast** shows combined population share on the alliance cards, individual shares on the chart and team fitness beside the matrix. Each replay shows its own lineups and remaining HP. A letter beside each name identifies the side. Predictions still score individual growth.

## Balance

The [run 5 balance report](docs/BALANCE.md) covers 6,030 Arena Brawls across 402 seeds. All six founders scored 47.91–53.28% against the field, counting draws as half. Viper reached 48.38%. Arena and Tournament use revised reload intervals. Short ecology matches retain their original timings and armour-based scoring.

Reproduce both seed blocks with `npm run tournament -- --balance 201 1042 7001`. The ordinary `npm run tournament -- 3 1042` also prints individual results and Elo.

## Supporting modes

![Arena with the scoreboard and match controls](docs/screenshots/run4-arena.png)

- **Arena** runs a full match. Choose 2–7 brains and an unsigned 32-bit seed. Brawl rewards the last survivor. King of the hill also rewards ten cumulative seconds in the centre. Battle royale closes a damaging ring. The 90-second limit gives the hill leader a win or declares a draw if no leader exists.
- **Maps and events** change the contest. Neon Circuit has boost pads and pulsing burn pools. Solar Forge opens the lanes and adds more pools. Warp District pairs teleport gates in tighter corridors. The first random event arrives at four seconds, then every eight seconds. Drop a Shield, Overdrive or Meteor shower anytime. An Arena restart repeats manual drops. Changing the mode, map or setup starts a new match.
- **Arena controls** include three reusable volley slots per tank. Reflections can hit the owner. Space pauses, M toggles the optional danger heatmap, 1–4 select 1× through 8× and F toggles fullscreen. Follow tracks living tanks. X-ray starts off.
- **Replay** plays the Arena recording so far. Seek with the slider or move one tick with the arrow keys. A fresh direct replay link simulates a complete built-in match.
- **Tournament** runs a round robin across 1–10 seeds, rotating maps each seed. Elo starts at 1200, K is 24 and draws score half. Select a result to watch. For a headless league run `npm run tournament -- 3 1042`.
- **Lab** lets a trusted local JavaScript strategy join a new population with **Enter ecosystem** or an Arena match with **Load & fight**.
- **Learn** introduces the algorithms and the broadcast.

## Brain API and genome

A [Brain](src/brains/api.ts) supplies metadata and a synchronous `think(o, memory)` function. In Lab, write its body. Lab also supplies `helpers`.

```js
const me = o.self
const path = helpers.pathfind(o.maze, me, o.enemies[0])
const goal = path[0] ?? o.enemies[0]
const delta = Math.atan2(goal.y - me.y, goal.x - me.x) - me.heading
const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
memory.scans = (memory.scans ?? 0) + 1
return {
  action: { throttle: 0.7, turn: turn / (6 * me.turn), fire: me.ammo > 0 },
  thought: { caption: "", overlays: [] }
}
```

- Observations include `tick`, `seed`, `duel`, `self`, living `enemies`, `bullets` and `maze`. Tanks expose id, position, heading, hp, maxHp, radius, speed, turn, hull, weapon, ammo, cooldown and kills. Bullets include an owner, position, direction `v`, age and bounce count. The maze is a 12 × 7 graph with 80-unit cells. Coordinates increase right and down. Angles increase clockwise from +x.
- Memory is private to an individual and resets each match. Helpers include A* `pathfind(maze, start, goal)` and `raycast(start, angle, walls, bounces, length)`. Throttle and turn are clamped to [−1, 1]. Fire is boolean. Each decision lasts six 60 Hz ticks. The thought object remains part of the recording contract. The broadcast omits captions and plans.
- Founders use the base policy unchanged. A mutant modifies the action with an aggression multiplier, optional ricochet search depth (0–3), a caution radius in world units and extra fire discipline in decision intervals. See [population.ts](src/ecology/population.ts). To add a built-in, export a Brain in `src/brains/`, register it in `registry.ts` define its loadout in `src/engine/traits.ts` and supply its silhouette in `src/ui/icons.ts`.

**Run only trusted code.** Lab compiles with `new Function`, normally in a worker. Code can access the network and worker-visible origin storage. Use a separate origin without sensitive data. Invalid decisions, throws and calls over 12 ms yield idle actions. A stalled Arena request times out after 150 ms. An ecology worker has a 10-second generation watchdog. These limits cannot isolate hostile code.

## Reproducibility and links

Use **Share** to copy the starting configuration. A built-in season reproduces with the same engine version, runtime, seed and ordered shock timeline. Neither playback speed nor predictions affect the simulation. Lab code, scores, recordings and playheads stay local. Arbitrary JavaScript, timing guards and floating-point differences can affect fresh runs.

```text
#mode=ecology&seed=7&gens=40&speed=fast&shock=ammo:3@10,openness:90@18
#mode=teams&seed=1042&gens=20&speed=fast&shock=timer:12@6
#mode=arena&seed=1042&format=collapse&map=rift&drops=meteor@253&speed=1
```

Both ecology modes accept 1–500 generations and `slow`, `normal` or `fast`. Shocks use `key:value@generation` and persist until changed. The keys are `ammo` (1–4), `life` (45–360 ticks), `openness` (0–100%), `timer` (5–18 seconds) and `selfHit` (0 or 1). The starting settings are two shots, a 240-tick lifetime, 65% openness, a ten-second limit and self-hits enabled. The `selfHit` setting controls reflected self-hits. Partners always ignore each other’s shots. Arena accepts formats `brawl`, `crown` or `collapse`, maps `circuit`, `forge` or `rift`, and comma-separated `turbo`, `shield` or `meteor` drops with a tick after @. The `brains` list retains the original IDs in roster order (`cartographer,banker,coward,flocker,gambler,prism`). Other options include numeric speeds, `follow` and the legacy `mind` flag for X-ray. Additional modes are `replay`, `tournament`, `lab` and `learn`.

Read `window.__tankflow` for a current snapshot. It includes `mode`, `seed`, `generation`, `shares` keyed by species id, `events`, `tick`, `winner`, `state` and playback flags. In both ecology modes the tick and winner refer to the displayed clip. Team Ecology adds `alliances` with names, members and shares for the latest generation. A null winner can indicate ongoing play or a draw. Treat snapshots as read-only.

## Module map

| Path | Responsibility |
| --- | --- |
| [src/ecology](src/ecology/) | Population, mutation, sampling, scores, selection, shocks, highlights and events |
| [src/engine](src/engine/) | Seeded maze, physics, matches, replay and round robin |
| [src/brains](src/brains/) | Policies, types, helpers and Lab compiler |
| [src/ui](src/ui/) | Worker entry points, controls, SVG charts, reel, Lab and league |
| [src/render](src/render/) | Canvas, camera, heatmap and scoreboard |
| [src/main.ts](src/main.ts) | Navigation, clocks, hash and browser inspection |
| [tests](tests/) | Ecology, engine, strategy, replay, Lab and tournament checks |

See [Architecture](docs/ARCHITECTURE.md) for the data flow and [Vision](docs/VISION.md) for the intended audiences and roadmap.

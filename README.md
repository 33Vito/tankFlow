# TankFlow · Glass Box Arena

**A spectator sport for algorithms. Every tank has to show its work.**

Seven tanks, seven ways of thinking: A\* search, a finite-state machine, potential fields, minimax, an evolved utility AI, an emotion model, and a random baseline.
They fight in a deterministic, seeded arena. The twist is that **each brain must publish a *Thought* with every decision**: an intent sentence plus whatever structure it has (a planned path, the options it scored, force vectors, predicted futures, moods). The arena draws those Thoughts live, and a commentator turns them into play-by-play and teaching moments ("*Magnet is stuck: the pull toward the enemy and the push from the wall cancel out. That's a local minimum.*").

![Arena](docs/screenshot-arena.png)

> Why this exists, who it is for, and where it could go: **[docs/VISION.md](docs/VISION.md)**.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173 (hot reload)
npm test             # engine + brain + league + commentator + evolution tests
npm run build        # typecheck + single-file build → dist/index.html
open dist/index.html # works straight from disk (file://), no server, no network, no keys
npx serve dist       # ...or serve it
npm run sim          # headless league: all brains, 1v1 round robin, 4 seeds
npm run evolve       # headless Evolution Lab: evolves Darwin's genome
```

Headless runner options:

```bash
npm run sim -- --seeds 10                       # more maps, tighter confidence intervals
npm run sim -- --format ffa --seeds 20          # free-for-all league
npm run sim -- --brains oracle,ariadne --seeds 20 --verbose   # per-match lines with state hashes
npm run evolve -- --gens 20                     # fresh maps each generation
npm run evolve -- --gens 20 --fixed             # fixed training maps: watch it overfit
```

## On your phone

The whole app is one self-contained file, so it runs on a phone with no server and no network.

1. Run `npm run build` (or get a copy of `dist/index.html` from someone who has).
2. Copy `dist/index.html` to the phone: USB, a cloud drive, or email it to yourself. Then download it.
3. Open it from the Files/Downloads app and choose your browser (Chrome works). The app runs offline.

Alternatively, on the same Wi-Fi, run `npm run dev -- --host` and open the printed network URL.

The layout is tuned for foldables and adapts live when you fold or unfold. A running match keeps its frame, focus and commentary:

- **Folded / narrow (< 900 px)**: the arena fills the width. Under it are a scrubber, large transport buttons, and a tabbed panel (**Minds · Commentary · Moments**). Setup and overlay toggles collapse behind **⚙ Setup** and **👁**. Tap a tank to focus it: its mind card jumps to the top of the Minds tab. Long-press a lineup chip to add a clone.
- **Unfolded (≈ 720–900 px)**: same, but with a bigger arena and two columns of mind cards. From 900 px the minds move into a side column; desktop (≥ 1200 px) keeps the original three-column layout.
- The League tables and Lab charts scroll sideways inside their own cards when they don't fit.

| Folded (384×854) | Unfolded (840×900) |
|---|---|
| <img src="docs/screenshot-fold-folded.png" width="260"> | <img src="docs/screenshot-fold-unfolded.png" width="420"> |

## Four modes

| Mode | What you see | What it teaches |
|---|---|---|
| **Arena** | One live match. Overlays for paths, aim points, force vectors and minimax "ghosts". A mind card per tank (state machine, option scores, forces, moods, genome). Commentary feed, spoiler-free key-moment markers with slow-mo replays, a "call the winner" prompt, timeline scrubbing, rule presets, and a share link that reproduces the exact match | How each algorithm thinks, and where each one breaks |
| **League** | 1v1 round-robin (sides swapped) or free-for-all across N seeds. Points, Elo, win rate with **95% Wilson intervals**, a head-to-head heatmap (click any cell to list and watch those matches), and an **upset finder** | What a benchmark is, why one match proves nothing, how to read uncertainty |
| **Evolution Lab** | A genetic algorithm breeds Darwin's 12 genes against a gauntlet. Chart of best/mean training fitness vs **validation on unseen maps**, a population "DNA barcode", the champion genome, and a "watch champion" button (genome encoded in the URL) | Optimisation without a programmer; overfitting; loss of diversity |
| **Field Guide** | What to watch for in each brain, its typical weakness, the overlay legend, fair-play rules, and a ~20-line brain template | Onboarding for viewers and brain authors |

| League | Evolution Lab |
|---|---|
| ![League](docs/screenshot-league.png) | ![Lab](docs/screenshot-lab.png) |

## The brains

| Brain | Algorithm | Its visual "tell" | Its characteristic weakness (named by the commentator) |
|---|---|---|---|
| **Ariadne** | A\* pathfinding (+ string pulling) | Dashed route; enemies ranked by path cost + HP | Optimises distance, not danger; never dodges |
| **Sentinel** | Finite-state machine (PATROL / HUNT / ENGAGE / EVADE / RETREAT) | State chips plus the reason for every switch | Only handles situations its designer foresaw |
| **Magnet** | Artificial potential fields | Force arrows plus the white resultant | Local minima (stuck behind walls); escapes by random wander |
| **Oracle** | 2-ply minimax over 5×5 manoeuvres, 0.5 s horizon | Ghost circles: its planned position and the reply it fears most; worst-case value per move | Short horizon, simplified world model, paranoid |
| **Darwin** | Utility AI whose 12 weights were **evolved**, not tuned | Six behaviour utilities competing; genome gauges | Only as good as its training opponents (overfitting) |
| **Vendetta** | Emotion model: anger/fear/confidence plus a grudge ledger | Mood gauges; nemesis highlighted in the ledger | Tunnel vision on its nemesis; panics when hurt |
| **Monkey** | Random baseline | Nothing to see, on purpose | Is chance level. Every brain must beat it (a test enforces this) |

Sample headless league (`npm run sim`, 4 seeds, 168 matches; identical in Node and Chrome):

```
Rank Brain      Algorithm              P    W    D    L  Pts   Elo  WinRate [95% CI]   Acc  Dmg/match
   1 Darwin     Evolved utility AI    48   46    0    2  138  1277   96% [ 86%- 99%]   52%    103
   2 Vendetta   Emotion model         48   35    0   13  105  1123   73% [ 59%- 83%]   32%     91
   3 Magnet     Potential fields      48   25    2   21   77  1048   54% [ 40%- 67%]   16%     64
   4 Sentinel   Finite-state machine  48   25    0   23   75    995   52% [ 38%- 66%]   26%     72
   5 Oracle     Minimax lookahead     48   23    2   23   71    990   50% [ 36%- 64%]   21%     63
   6 Ariadne    A* pathfinding        48   12    0   36   36    868   25% [ 15%- 39%]   26%     36
   7 Monkey     Random baseline       48    0    0   48    0    700    0% [  0%-  7%]    1%      3
```

Note how the confidence intervals of Magnet, Sentinel and Oracle overlap almost completely. The ranking among them is not yet meaningful, and the League screen shows exactly that.

## Architecture

```
src/
  engine/            pure simulation, no DOM, no clocks, no Math.random
    rng.ts           mulberry32 + seed mixing (independent streams per subsystem/brain)
    config.ts        the rulebook (every number), overridable per match / preset
    arena.ts         4-fold-symmetric, connectivity-checked map generation; collision & line of sight
    match.ts         the tick loop: think (10 Hz) → move → fire → shells → pickups → zone → end check
    types.ts         the brain contract (Action, Thought, Observation) + events/frames/results
  brains/            one file per algorithm, plus kit.ts (steering/aiming/threats) and pathfinding.ts (A*)
  narrate/           commentator: events + Thoughts → play-by-play, lessons, key moments
  modes/             league (schedule, standings, Elo, Wilson), evolution (GA), rule presets
  ui/                vanilla TS + canvas: renderer, Arena / League / Lab / Guide views
scripts/             headless sim + evolve runners (tsx)
tests/               vitest suites
```

**Determinism, across engines.** A match is fully defined by `(seed, entrants, config)`. Map, pickups and every brain get separate seeded RNG streams, brains get copies of the world (they can't corrupt it), and `Math.random` is banned (a test replaces it with a function that throws). The final state is fingerprinted (`result.hash`).
One finding from building this: **`Math.sin`/`cos`/`atan2` are not bit-identical across JS engines.** Chrome 157 and Node 24 disagree in the last bit on 2–20% of the calls a match makes, and in a chaotic simulation that produces a different winner. All simulation code therefore uses `src/engine/dmath.ts`: ports of the fdlibm kernels built only from `+ − × ÷ √`, which IEEE-754 makes exact everywhere. A test bans raw transcendental `Math.*` calls in simulation code, and a golden-hash test pins one match. Verified: the same 168-match league produces identical per-match hashes in Node and headless Chrome. So a match URL like `#/arena?seed=7&lineup=oracle,sentinel` really does replay identically on any machine.
Because simulation is cheap (~100k ticks/s in Node), the Arena simulates the whole match up front and records frames. That is what makes scrubbing, slow-mo highlights and spoiler-free markers trivial.

**Fairness.** Everyone decides every 3 ticks (10 Hz) with the same observation; maps are mirror-symmetric on both axes; leagues swap spawn sides; crashing brains idle instead of crashing the match; actions are clamped and NaN-safe.

## Add a new brain

1. Create `src/brains/hunter.ts`:

```ts
import type { BrainFactory } from '../engine/types';
import { angleTo } from '../engine/geometry';
import { aimToward, followPath, hasLos, leadPoint, nearest, onTarget, planPath } from './kit';

export const Hunter: BrainFactory = {
  id: 'hunter',
  name: 'Hunter',
  algorithm: 'Greedy chase',
  description: 'Drives at the nearest enemy and shoots on sight.',
  color: '#22d3ee',
  lessons: { style: 'greedy: always the nearest target', onDeath: 'Greedy choices ignore danger.' },
  create: () => ({
    // Use ctx.rng for randomness, and DMath (src/engine/dmath.ts) instead of Math.sin/cos/atan2
    // if you want your brain to replay bit-identically in every browser.
    think(obs /*, { rng } */) {
      const foe = nearest(obs.self, obs.enemies);
      if (!foe) return { action: { move: 0, turn: 0, aim: 0, fire: false }, thought: { intent: 'Victory lap.' } };
      const plan = planPath(obs, foe);
      const aim = leadPoint(obs, foe);
      const see = hasLos(obs, obs.self, foe);
      return {
        action: { ...followPath(obs, plan?.path ?? [foe]), aim: aimToward(obs, angleTo(obs.self, aim)), fire: see && onTarget(obs, aim) },
        thought: { intent: `Chasing ${foe.name}`, state: 'CHASE', targetId: foe.id, path: plan?.path, aimPoint: see ? aim : undefined },
      };
    },
  }),
};
```

2. Add it to `BRAINS` in `src/brains/index.ts`. It now shows up in the Arena, League, Field Guide, `npm run sim`, and the test suite, which checks that it explains itself, never uses `Math.random`, and beats the Monkey baseline.

**The `Thought` contract**: only `intent` is required. Fill in more and the UI renders it automatically:

| Field | Rendered as |
|---|---|
| `intent` | Speech bubble, mind card, commentary when you score a kill |
| `state` | Badge over the tank; state changes get narrated |
| `targetId`, `aimPoint` | Target line, crosshair |
| `path` | Dashed route with waypoints |
| `options[] {label, score, chosen, note}` | Ranked bars (utilities, minimax values, target ranking, grudges…) |
| `vectors[] {dx, dy, label, color}` | Force arrows from the tank, plus labelled bars |
| `ghosts[] {x, y, label}` | Predicted positions (dashed circles) |
| `gauges {name: 0..1}` | Mood / trait / genome bars |
| `fsm {states, current, transition}` | State chips plus the "why I switched" line |

Your `lessons` (`style`, `onKill`, `onDeath`, `onStuck`) are what the commentator says when your algorithm shines or fails.

## Tests

`npm test` runs 35 tests across 5 suites:

- **Engine**: RNG reproducibility; maps that are deterministic, symmetric, walled and fully connected; line of sight; **determinism** (identical results, event logs, frames and thoughts for the same seed; different seeds differ; recording doesn't change outcomes; `Math.random` is never called); **collisions** (tanks never overlap walls or each other; shells stop at walls); **win conditions** (elimination, timeout on HP, equal-HP draw, zone damage and simultaneous death = draw); **sandboxing** (crashing brain, NaN/out-of-range actions, map vandalism).
- **Cross-engine determinism**: DMath matches `Math.*` to within a few ulps (20k random inputs plus `atan2` edge cases); a source scan forbids engine-approximated `Math.*` and `Math.random` in simulation code; a golden match fingerprint.
- **Brains**: every brain emits a valid Thought on every decision, unique metadata, and each real brain beats Monkey in ≥80% of 10 duels.
- **League**: schedule shape, Wilson interval, Elo zero-sum, consistent table.
- **Commentator & evolution**: first blood, loss explanation and key moments; deterministic commentary; reproducible GA generations with monotone elitism on fixed seeds.

## Known gaps

- **Balance**: the evolved Darwin dominates the hand-written brains (96% in the sample league). That is a fair story ("the tuned beats the hand-written"), but leagues are more fun when Darwin is left out or the Lab's own champion is used. Ariadne is weak by design (no dodging).
- **Brain sandboxing is cooperative**: brains run on the main thread with no time budget. A brain with an infinite loop would hang the page. The roadmap has Web Worker isolation.
- **Perfect information**: no fog of war yet; every brain sees everything (bullets included).
- **Lab genomes** travel only via the URL; there is no gallery or persistence.
- **Commentary** is template-based English only (deterministic by design; an LLM caster is a roadmap item).
- **Phones**: verified in headless Chromium with touch emulation (360–915 px wide, fold/unfold resize), not yet on a physical foldable. Landscape on the folded cover screen works, but the arena is small. Long-press-to-clone depends on the browser firing `contextmenu` on long-press (Chrome on Android does).

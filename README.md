# tankFlow: Mindfield

**Glass-Box Algorithmic Tank Combat** — a zero-dependency, deterministic browser spectator arena and Node.js benchmark where six distinct computer science paradigms fight on identical tank hardware while projecting their live internal reasoning directly onto the battlefield as **Mind-Ray** overlays.

> Full design thesis, landscape analysis, and multi-phase roadmap: **[docs/CONCEPT.md](docs/CONCEPT.md)**

---

## What Is `tankFlow: Mindfield`?

Most bot-battle games are **opaque** (you see moving sprites, never *why* a bot turned or blundered), while algorithm visualizers are **solo and bloodless**. `tankFlow: Mindfield` fuses the two:

- **Strict Hardware Parity:** Every tank shares identical stats (`100 HP`, `145 px/s` speed, `420 px/s` shells, `5` ammo, identical turn/turret/reload rates). When a brain wins, the math won.
- **Six Iconic Algorithmic Fighters:**
  - **`A-Star`** *(Heuristic Search)* — weighted A\* grid pathfinder that calculates when breaching a destructible brick wall beats detouring. Renders cyan planned paths + explored/frontier tiles.
  - **`FlowField`** *(Potential Fields)* — zero-search continuous force-field controller surfing repulsive shell vectors and orbiting targets. Renders attract/repel/net force arrows + slipstream arcs.
  - **`MonteCarlo`** *(Stochastic Rollout)* — samples 14 seeded kinematic futures `0.9s` ahead using its isolated PRNG stream and picks the highest expected-value branch. Renders fanning red-to-green ghost trajectories.
  - **`BayesHunter`** *(Bayesian Inference)* — maintains a recursive occupancy belief grid updated via motion diffusion, 16-ray negative LOS sweeps, and gunshot/wall-break pings, firing blind snipes at posterior peaks. Renders magenta probability heatmaps + intercept reticles.
  - **`GreedyBlitz`** *(Greedy Reflex)* — zero lookahead; locks onto the highest immediate single-tick payoff and charges full throttle, blasting bricks in its path. Renders amber target-lock lasers.
  - **`ThreatMinimax`** *(Adversarial Minimax)* — maps enemy turret cones, bullet corridors, and cover shadows onto a local tactical grid for worst-case-safe peek-and-shoot duels. Renders crimson danger corridors + emerald safe pockets.
- **Spectator-First Broadcast Features:** 30 Hz live matches with play/pause, `0.5x–8x` speed, tick stepping, interactive **timeline scrubber** with highlight pins, per-brain **Mind-Ray X-Ray toggles**, live **auto-commentary ticker** (First Blood, Upsets, Wall Breaches, Storm KOs), **Brain Lab** educational explainers, bit-identical **URL-hash replay links**, and a chunked **Headless Tournament** tab with zero-sum Elo leaderboards and one-click match replay.

---

## Wider-Audience Uses

1. **CS Education & Live Classrooms:** Project a deterministic seed to show *why* greedy hill-climbing gets trapped in concave obstacles, how A\* narrows explored frontiers, how Artificial Potential Fields hit local saddle points, and how Bayesian belief filters track hidden targets in fog-of-war. Students can write compact ES-module strategies and run zero-backend class tournaments.
2. **Reproducible Agent & Code-Generation Benchmarking:** Compare classical planners or LLM-authored deterministic `Strategy` modules under identical API and compute rules across standardized maps (`Open Yard`, `Destructible Maze`, `Crossfire Pillars`, `Fog Labyrinth`), running multi-seed Elo suites in Node in seconds and opening any failure seed in the browser for visual post-mortems.
3. **Spectator Streaming & Short-Form Clips:** 30–60 second matches forced to decisive climaxes by a shrinking Neon Storm, paired with play-by-play commentary, kill streaks, and upset replays.
4. **Interactive Essays & Research Sandboxing:** Prototype bounded rationality, non-transitive rock-paper-scissors matchups, and glass-box interpretability using a standardized visual-thought overlay schema.
5. **Hackathons & Engineering Challenges:** Drop single-file JS strategies into a static repo and watch live Elo brackets without servers, API keys, or build steps.

---

## Quick Start & How to Run

Requires **Node.js `>= 20`** and any modern browser. **Zero npm dependencies, zero build step.**

### 1. Launch the Browser Spectator App

```bash
npm run serve
```

Then open **http://127.0.0.1:8080** (override port with `PORT=3000 npm run serve`). A 6-brain match auto-starts immediately with live Mind-Ray overlays.

**Browser Shortcuts:**
- `Space` — Play / Pause
- `,` / `←` and `.` / `→` — Step backward / forward 1 tick
- `R` — Restart match
- `1`–`6` — Toggle brain Mind-Ray (`Shift + 1..6` or click a tank on canvas to Spotlight)
- `0` — Enable all Mind-Ray overlays

### 2. Run the Native Test Suite (`node:test`)

```bash
npm test
```

Verifies PRNG determinism and per-tank stream isolation, swept physics and brick/storm mechanics, overlay on/off state-hash parity, pure-core DOM/RNG isolation, action clamping and fault isolation, URL hash replay round-trips, strategy contracts, and zero-sum tournament Elo conservation.

### 3. Run Headless CLI Simulations & Benchmarks

```bash
# Single deterministic match (prints placement table, state hash & replay query)
npm run sim
npm run sim -- --mode match --seed mindfield-42 --map crossfire-pillars

# Custom roster and fog-of-war override
npm run sim -- --mode match --seed fog-test-9 --map fog-labyrinth --bots bayes-hunter,a-star,flow-field --fog 260

# Multi-seed Free-For-All (FFA) Elo circuit with spawn rotation
npm run sim -- --mode ffa --seeds 16 --seed season-1

# 1v1 Round-Robin tournament with mirrored spawn corners and pairwise W-L matrix
npm run sim -- --mode duel --seeds 2 --map destructible-maze

# Show all CLI flags
npm run sim -- --help
```

---

## Architecture

`tankFlow: Mindfield` enforces a strict boundary between the **pure deterministic simulation** (`core/`, `strategies/`, `tournament/` — zero DOM, zero `window`, zero `Date.now()`, zero `Math.random()`) and the **browser presentation layer** (`index.html` + `src/ui/`), which only reads immutable tick snapshots, Mind-Ray overlays, and event logs.

```text
tankFlow/
├── index.html                    # Zero-build static entry point (<script type="module">)
├── scripts/
│   ├── serve.js                  # Zero-dep static HTTP file server (npm run serve)
│   └── sim.js                    # Headless CLI runner for matches & tournaments (npm run sim)
├── src/
│   ├── core/                     # Pure deterministic 30 Hz engine (Browser + Node)
│   │   ├── constants.js          # Arena/chassis stats & JSDoc contract typedefs
│   │   ├── prng.js               # xoshiro128** seeded PRNG + isolated per-tank streams
│   │   ├── maps.js               # 4 symmetrical seeded map presets + DDA raycast / LOS
│   │   ├── action.js             # Action clamping, angle helpers & try/catch fault isolation
│   │   ├── physics.js            # Wall-sliding kinematics, swept shells, bricks, pickups, storm
│   │   ├── hash.js               # Rolling 64-bit state hash (excludes Mind-Ray debug data)
│   │   ├── engine.js             # Fixed-tick simulation loop, snapshots & event log
│   │   └── replay.js             # MatchConfig <-> URL hash / query replay codec
│   ├── strategies/               # Pluggable brains (all share identical chassis stats)
│   │   ├── index.js              # StrategyRegistry + built-in registration
│   │   ├── common.js             # Pure math helpers (lead aim, bullet CPA, wall whiskers)
│   │   ├── aStar.js              # Heuristic graph search + brick-breach planner
│   │   ├── flowField.js          # Artificial potential fields + bullet surfer
│   │   ├── monteCarlo.js         # Seeded stochastic kinematic rollouts
│   │   ├── bayesHunter.js        # Recursive Bayesian occupancy belief grid
│   │   ├── greedyBlitz.js        # Myopic single-tick hill-climber
│   │   └── threatMinimax.js      # Adversarial firing-corridor & safe-pocket minimaxer
│   ├── tournament/               # Headless competitive evaluation
│   │   ├── elo.js                # Exact zero-sum 1v1 and pairwise FFA Elo updates
│   │   ├── runner.js             # Multi-seed FFA circuit & 1v1 round-robin matrix runner
│   │   └── index.js              # Barrel exports
│   └── ui/                       # Browser presentation layer (Canvas 2D + HUD)
│       ├── styles.css            # Dark neon tactical broadcast stylesheet (responsive)
│       ├── renderer.js           # Decoupled Canvas 2D arena, entities & visual FX renderer
│       ├── mindRayRenderer.js    # Declarative renderer for paths, tiles, vectors & markers
│       ├── timeline.js           # Frame-cached playback session & instant timeline scrubber
│       ├── commentary.js         # Pure event-log -> play-by-play narrator & highlight pins
│       ├── explainers.js         # Educational "How This Brain Thinks" profiles
│       ├── tournamentRunner.js   # Chunked non-blocking browser tournament runner
│       └── app.js                # UI bootstrap, 30 Hz loop, URL hash sync & shortcuts
└── test/                         # Native node:test verification suite
    ├── prng.test.js
    ├── physics.test.js
    ├── determinism.test.js
    ├── fault-isolation.test.js
    ├── replay.test.js
    ├── strategies.test.js
    └── tournament.test.js
```

```mermaid
flowchart LR
    subgraph PURE["Pure Deterministic Core (Zero DOM / Zero Math.random)"]
        CORE["src/core/ (30 Hz Engine, Physics, PRNG, Maps, Replay)"]
        STRAT["src/strategies/ (6 Mind-Ray Brains + Registry)"]
        TOURN["src/tournament/ (Zero-Sum Elo, FFA & 1v1 Runner)"]
        STRAT <-->|"TankObservation / TankAction + MindRayOverlay"| CORE
        TOURN --> CORE
    end

    subgraph UI["Browser Spectator Layer (index.html + src/ui/)"]
        APP["app.js + timeline.js + tournamentRunner.js"]
        REND["renderer.js + mindRayRenderer.js (Canvas 2D)"]
        HUD["Scoreboard, Commentary, Scrubber, Brain Lab"]
        APP -->|"Read-only Snapshot + Overlays"| REND
        APP --> HUD
    end

    CORE --> APP
    TOURN --> APP
```

---

## The `Strategy` Interface

Every strategy is a plain ES module returning an object matching `TankStrategy` (see full JSDoc types in [`src/core/constants.js`](src/core/constants.js)):

```ts
export interface StrategyManifest {
  id: string;        // Unique kebab-case ID, e.g. 'wall-hugger'
  name: string;      // Display name on scoreboard & canvas
  paradigm: string;  // Short CS paradigm label, e.g. 'Finite State Machine'
  tagline: string;   // One-line description
  color: string;     // Primary hex color for tank & Mind-Ray overlay
  version: string;
}

export interface TankAction {
  throttle: number;         // Clamped to [-1, 1] (negative = reverse at 65% speed)
  turn: number;             // Chassis turn rate [-1, 1]
  turretTurn?: number;      // Relative turret turn [-1, 1] (used if aimAngle is omitted)
  aimAngle?: number | null; // Desired world angle in radians (engine enforces slew rate)
  fire: boolean;            // Fire cannon if cooldown === 0 and ammo >= 1
  debug?: MindRayOverlay;   // Pure spectator visuals; ignored by physics & state hash
}

export interface MindRayOverlay {
  intentLabel?: string;
  paths?: { points: { x: number; y: number }[]; style: 'planned' | 'ghost' | 'orbit'; score?: number }[];
  tiles?: { col: number; row: number; weight: number; kind: 'explored' | 'frontier' | 'belief' | 'danger' | 'safe' }[];
  vectors?: { x: number; y: number; dx: number; dy: number; kind: 'attract' | 'repel' | 'net' | 'aim' }[];
  markers?: { x: number; y: number; radius?: number; label?: string; kind: 'target' | 'intercept' | 'trap' }[];
}

export interface TankStrategy {
  readonly manifest: StrategyManifest;
  init?(config: { tankId: string; arenaCols: number; arenaRows: number; tileSize: number }): void;
  decide(obs: Readonly<TankObservation>, rng: DeterministicRng): TankAction;
}
```

### Purity & Safety Rules for Strategies
1. **Never call `Math.random()` or `Date.now()`** — always use the isolated `rng` passed into `decide(obs, rng)` so replays and cross-environment state hashes stay bit-identical.
2. **Keep `collectDebug` side-effect-free** — only build `action.debug` when `obs.collectDebug === true`, and never change RNG consumption or control decisions based on `obs.collectDebug`.
3. **Fault Isolation** — `safeDecide` clamps all outputs and catches exceptions (degrading a faulty tick to idle), so buggy strategies can never crash a tournament.

---

## Step-by-Step: Add a New Strategy

### Step 1: Create your strategy file under `src/strategies/`

For example, create `src/strategies/sentinelOrbit.js`:

```js
/**
 * Minimal example strategy: SentinelOrbit
 * Orbits the arena center while lead-aiming the nearest visible enemy.
 */

import { angleDiff } from '../core/action.js';
import {
  avoidImmediateWall,
  computeLeadAim,
  inspectShotLine,
  steerTowardAngle,
} from './common.js';

export const MANIFEST = Object.freeze({
  id: 'sentinel-orbit',
  name: 'SentinelOrbit',
  paradigm: 'Geometric Orbit',
  tagline: 'Holds an orbital ring around the storm center and snaps lead shots.',
  color: '#38bdf8',
  version: '1.0.0',
});

export function createSentinelOrbitStrategy() {
  let orbitDir = 1;

  return {
    manifest: MANIFEST,

    init(config) {
      // Reset all per-match state cleanly here so mirror matches stay isolated
      orbitDir = config.tankId.length % 2 === 0 ? 1 : -1;
    },

    decide(obs, rng) {
      const { self, arena, visibleEnemies } = obs;

      // 1. Orbit the storm center at ~140px radius
      const cx = arena.storm.x;
      const cy = arena.storm.y;
      const dx = self.x - cx;
      const dy = self.y - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const targetRadius = Math.min(140, arena.storm.radius * 0.55);

      const radialPull = dist > targetRadius ? -0.6 : 0.4;
      const ux = dx / dist;
      const uy = dy / dist;
      const desiredX = ux * radialPull - uy * orbitDir;
      const desiredY = uy * radialPull + ux * orbitDir;

      const rawAngle = Math.atan2(desiredY, desiredX);
      const safeAngle = avoidImmediateWall(arena, self, rawAngle, 34);
      const move = steerTowardAngle(self.heading, safeAngle, 0.9, true);

      // 2. Track nearest visible enemy and fire when sightline is clear
      const target = visibleEnemies[0] || null;
      let aimAngle = self.heading;
      let fire = false;

      if (target) {
        const lead = computeLeadAim(self, target);
        aimAngle = lead.angle;
        const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, target.distance);
        if (aimErr < 0.16 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (rng.chance(0.01)) {
        orbitDir = -orbitDir;
      }

      // 3. Optional Mind-Ray overlay (pure spectator data; never read by physics)
      let debug;
      if (obs.collectDebug) {
        debug = {
          intentLabel: target ? `Engaging ${target.id}` : 'Orbiting Storm Core',
          vectors: [
            { x: self.x, y: self.y, dx: Math.cos(safeAngle) * 42, dy: Math.sin(safeAngle) * 42, kind: 'net' },
            { x: self.x, y: self.y, dx: Math.cos(aimAngle) * 54, dy: Math.sin(aimAngle) * 54, kind: 'aim' },
          ],
          markers: target
            ? [{ x: target.x, y: target.y, radius: 16, label: 'LOCK', kind: 'target' }]
            : undefined,
        };
      }

      return {
        throttle: move.throttle,
        turn: move.turn,
        aimAngle,
        fire,
        debug,
      };
    },
  };
}
```

### Step 2: Register it in `src/strategies/index.js`

Import your manifest & factory and register it:

```js
import {
  createSentinelOrbitStrategy,
  MANIFEST as SENTINEL_ORBIT_MANIFEST,
} from './sentinelOrbit.js';

registerStrategy({
  manifest: SENTINEL_ORBIT_MANIFEST,
  create: createSentinelOrbitStrategy,
});
```

### Step 3: (Optional) Add an educational profile in `src/ui/explainers.js`

Add a `'sentinel-orbit'` entry to `BRAIN_EXPLAINERS` in `src/ui/explainers.js` to give your bot a custom formula, Mind-Ray legend, strength, and blind spot in the **Brain Lab** and sidebar explainer. (Unlisted strategies automatically get a clean default card.)

### Step 4: Verify & Benchmark!

```bash
# Confirm purity, fault-safety, and zero-NaN invariants
npm test

# Pit your strategy against the built-in roster in CLI
npm run sim -- --mode ffa --seeds 12 --bots sentinel-orbit,a-star,flow-field,monte-carlo,bayes-hunter,greedy-blitz

# Watch your brain's Mind-Ray live in the browser
npm run serve
```

---

## Credits

Built with **Antigravity CLI + Gemini (Neon)**.

# tankFlow — Concept & MVP Architecture Design

> **Inspiration:** Viral short-form "AI坦克大战" spectator clips ([original X post](https://x.com/DenboLeahy39518/status/2132481988242382985)) — 33 seconds of instant drama where tanks named after chatbots clash and one explodes almost immediately.
>
> **Core Thesis:** Don't build another clone of *"stick LLM brand logos on tanks and call an API."* Build **Glass-Box Algorithmic Combat** — a spectator-first arena where *how* different algorithms think is rendered live on the battlefield, turning invisible computer science into a 30-second spectator sport, a classroom laboratory, and a deterministic benchmark.

---

## 1. Landscape: What Exists & What Is Missing

Existing bot-battle and simulation projects cluster into four disconnected silos:

| Category | Notable Examples | What They Nail | What Is Missing |
| :--- | :--- | :--- | :--- |
| **Classic Bot-Coding Arenas** | [Robocode Tank Royale](https://robocode.dev), [MIT Battlecode](https://battlecode.org), [Screeps](https://screeps.com), [CodinGame](https://www.codingame.com), [Lux AI](https://lux-ai.org), [Core War](https://corewar.co.uk) | Deep algorithmic skill ceilings (wave surfing, distributed pathing, resource micro) and competitive ladders. | **Opaque to spectators & high friction.** Viewers see moving sprites, never *why* a bot made a move. Heavy SDK/runtime setup; built for hardcore coders, not general audiences. |
| **LLM "Cyber Cricket" & Game Benchmarks** | [AgenTank](https://agentank.ai), [valbarov/ai-tank-battle](https://github.com/valbarov/ai-tank-battle), [CodeClash](https://codeclash.ai), [Kaggle Game Arena](https://www.kaggle.com/benchmarks/kaggle/game-arena), [TextArena](https://www.textarena.ai) | Viral brand-name intrigue ("Claude vs. Doubao vs. DeepSeek"), funny emergent blunders, dynamic Elo benchmarking. | **Expensive, non-deterministic, and gimmick-fragile.** Per-tick LLM calls are slow/costly/non-reproducible; once the brand-logo meme wears off, spatial gameplay often feels thin or turn-based. |
| **Viral Physics Spectator Sims** | *Earclacks* Weapon Ball, Horse Race Tests, Marbles on Stream | Instant 30-second readability, escalating stakes, visceral collisions, zero-interaction clip appeal. | **Zero intellectual substance.** Pure bouncing RNG — nothing to learn, analyze, benchmark, or out-design. |
| **Algorithm Visualizers** | [PathFinding.js](https://github.com/qiao/PathFinding.js), [Pathfinding Visualizer](https://github.com/clementmihailescu/Pathfinding-Visualizer) | Make invisible data structures (A* frontiers, Dijkstra waves, heuristics) immediately intuitive. | **Bloodless & solo.** No opponent, no time pressure, no emergent drama, no reason to share a 30-second clip. |

### The Missing Quadrant: Glass-Box Spectator Combat

```
                     HIGH SPECTATOR DRAMA & INSTANT READABILITY
                                        ▲
                                        │
       Weapon Ball / Marbles            │         ★ tankFlow ★
       (Viral physics RNG)              │   Glass-Box Algorithmic Combat
                                        │   (Visible math + 30s drama +
    LLM Logo Clips / AgenTank           │    deterministic zero-setup web)
    (Brand meme, opaque brains)         │
 ◄──────────────────────────────────────┼──────────────────────────────────►
  OPAQUE / BLACK-BOX                    │                   GLASS-BOX / EDUCATIONAL
                                        │
       Robocode / Battlecode            │         PathFinding.js / Sorting Vis
       Screeps / Core War               │         (Clear internals, zero stakes)
       (Deep code, hard to watch)       │
                                        ▼
                      LOW SPECTATOR ACCESSIBILITY / SOLO
```

**Nobody has fused** the X-ray interpretability of an algorithm visualizer, the 30-second narrative punch of viral spectator battles, and the deterministic rigor of a zero-setup browser benchmark. That empty upper-right quadrant is `tankFlow`.

---

## 2. Five Bold, Original Concept Directions (Beyond "AI vs. AI")

### Direction A: Mind-Ray Arena — *Algorithms as Martial Arts Schools*
* **Premise:** Every tank runs on identical hardware stats, but is piloted by a fundamentally different CS paradigm — **A\* Planner**, **Potential-Field Surfer**, **Monte Carlo Rollout Gambler**, **Bayesian Fog-Hunter**, **Greedy Hill-Climber**, and **Minimax Threat-Duelist**. Crucially, each tank projects its live internal computation directly onto the battlefield as a diegetic **"Mind-Ray" overlay**.
* **What makes it watchable:** You don't just see *what* happened; you see *how each brain failed or triumphed*. Watching `Greedy` lock a laser onto a medkit and ram straight into a concave brick trap while `PotentialField` surfs vector arrows sideways between three shells and `A*` blasts a calculated shortcut through a wall turns raw CS into instant slapstick and high-IQ drama. Toggling **X-Ray Vision** makes every match feel like watching martial-arts masters fight with visible aura techniques.

### Direction B: Darwin's Proving Ground — *Live Generational Evolution*
* **Premise:** Tanks begin at **Generation 0** with randomized compact policies (neural weights or behavior trees) — spinning awkwardly, shooting walls, and self-destructing in seconds. Across rapid 15-second generations, survivors breed, crossover, and mutate. Spectators act as **environmental gods**, dropping mid-evolution catastrophes (Ice Friction, Fog Age, Ricochet Walls, Shrinking Ammo) to watch entrenched apex species go extinct while bizarre mutants inherit the arena.
* **What makes it watchable:** A live **phylogenetic tree**, auto-named emergent species (*"Spiral-Kiter Mk.IV"*, *"Corner-Turret Cult"*), and a time-warp slider (fast-forward 50 generations in 5 seconds, then drop into 1× slow-mo to pit Gen-50 apex predators against Gen-0 ancestors). It creates serialized documentary arcs ("Can the Wall-Hugger dynasty survive the Storm Age?").

### Direction C: The Fog Market — *Economic & Mechanism-Design Warfare*
* **Premise:** Everything costs credits — fuel, bullets, radar sweeps, shields, and intel. Between short combat phases (or continuously), algorithmic agents run **economic & game-theoretic strategies** (Vickrey second-price bidding, Kelly-criterion risk sizing, Tit-for-Tat coalitions, Arbitrage, Predatory Pricing). Tanks bid live for radar reveals, place bounties on the match leader, and sign **time-bound smart-contract ceasefires** — only to backstab the exact tick the contract expires.
* **What makes it watchable:** Floating bid bubbles, glowing alliance tethers that snap bright red on betrayal, a live market ticker, and bounty crowns. It generates *Survivor* / *Among Us*-style social intrigue purely from deterministic economic algorithms — zero LLM required.

### Direction D: Chrono-Patch Gauntlet — *Self-Patching Code Arena*
* **Premise:** Instead of slow, non-reproducible per-tick LLM inference, contestants (humans, LLMs, or curated versioned personas) compete by **shipping deterministic JS strategy modules** across a Best-of-5 series. After each round, the engine emits a crisp structured autopsy (*"Died tick 214: 0% evasion against flanking fire; 74% shots trailed moving target"*), and each contestant patches its strategy code before the next round.
* **What makes it watchable:** Between-round **code-diff spotlights** (*"v2 added linear lead-prediction!"*, *"v3 broke wall avoidance and oscillated into the storm!"*), instant deterministic playback, and a genuine engineering storyline of adaptation and regression across rounds.

### Direction E: Speciated Physics — *Algorithmic Rule-Benders*
* **Premise:** Inspired by *Weapon Ball*'s escalating asymmetry, each algorithm bends one physical law of the arena in a rock-paper-scissors ecosystem: **Pheromone Swarms** (Ant Colony Optimization mini-drones leaving scent trails), **Ricochet Geometers** (ray-traced multi-bounce bank-shot lasers), **Cellular Architects** (shells that seed evolving Conway's Game of Life brick fortresses), **Flow-Rail Weavers** (laying Dijkstra speed currents), and **UCB1 Bandits** (dynamically testing and exploiting mystery mutator drops).
* **What makes it watchable:** Unmistakable visual clash of aesthetics — blooming cellular walls vs. neon laser geometry vs. glowing ant trails — engineered for maximum 30-second short-video virality while every mechanic maps directly to a real mathematical system.

---

## 3. Wider-Audience Potential & Concrete Purposes

A well-architected `tankFlow` transcends a weekend toy. Because the core is transparent, deterministic, and runs in any browser, it serves six concrete ecosystems:

1. **CS Education & Live Classrooms (High School to University AI/Algorithms)**
   * *Concrete Use:* A lecturer opens a fixed seed (`?seed=maze-local-minima&overlay=all`) on the projector to show *why* Greedy gets trapped in concave obstacles, how A*'s heuristic narrows the explored frontier compared to Dijkstra/BFS, and how Artificial Potential Fields get caught in local saddle points.
   * *Lab / Assignment Arena:* Instructors assign *"Write a `< 200`-line ES module strategy beating the 4 course baselines."* On demo day, students drop their `.js` files into a static browser page and watch a live double-elimination class championship with zero backend infrastructure.
2. **Reproducible Agent & Code-Generation Benchmarking**
   * *Concrete Use:* Evaluate both classical planners and LLM-written strategies (e.g., Claude vs. Gemini vs. DeepSeek vs. Doubao generating deterministic `Strategy` modules under identical API and compute rules) across standardized map suites (`Open Yard`, `Destructible Maze`, `Fog Labyrinth`, `Crossfire`).
   * Running the exact same pure JS core headlessly in Node executes **1,000-match Monte Carlo Elo suites in seconds**, exporting win-rate matrices, accuracy/survival telemetry, and exact failure-case seed URLs for instant visual post-mortems.
3. **Esports-Style Spectating, Streaming & Short-Form Viral Content**
   * *Concrete Use:* Built for Bilibili/Twitch/YouTube livestreams and 30-second X/TikTok/Shorts clips.
   * Deterministic seeds + **auto-commentary ticker** (*"`GreedyBlitz` baited into East Alcove — eliminated at 0:08!"*), **dramatic kill-cam slow-mo**, **pre-match viewer prediction polls**, and **one-click upset replays** recreate the "赛博斗蛐蛐" / *Weapon Ball* dopamine loop with genuine tactical depth that rewards repeat viewing.
4. **Data Storytelling & Interactive Journalism ("Explorable Explanations")**
   * *Concrete Use:* Following Nicky Case (*The Evolution of Trust*) and Red Blob Games, embed mini `tankFlow` arenas inside interactive essays (*"Why Simple Reflexes Beat Deep Search Under Time Pressure"*, *"How Fog of War Creates Non-Transitive Metas"*). Readers flip a single rule toggle (bullet speed, fog radius, wall destructibility) and watch the meta invert in real time.
5. **Multi-Agent & AI Safety Research Sandbox**
   * *Concrete Use:* Prototype and visually audit **bounded rationality** (capping A* node expansions or Monte Carlo rollouts per tick), **non-transitive rock-paper-scissors cycles**, **reward-hacking / stalemate exploitation**, and **glass-box interpretability** using a standardized visual-thought schema.
6. **Engineering Culture, Hackathons & Technical Recruiting**
   * *Concrete Use:* A 2-hour hackathon or conference booth challenge where engineers (solo or paired with AI assistants) author a single-file JS tank strategy, feed it into the tournament runner, and spectate the projected bracket live.

---

## 4. MVP Selection: `tankFlow: Mindfield`

### Chosen Direction
**Direction A — Mind-Ray Arena (*Algorithms as Martial Arts Schools*)**, elevated with destructible brick cover and a shrinking storm zone to guarantee tense, decisive **30–60 second matches**.

### Name
**`tankFlow: Mindfield`** *(Glass-Box Algorithmic Tank Arena)*
* **Why the name works:** Plays simultaneously on *minefield* (tactical tank danger), *mind* (visible algorithmic cognition), and *flow / field* (potential fields, flow fields, control flow). Crisp in English and instantly evocative in Chinese (*思维战场*).

### Why This Direction Wins for MVP
1. **3-Second "Aha!" Hook:** The instant the canvas starts moving, viewers see glowing paths, vector arrows, ghost futures, and belief heatmaps clashing in real time. Zero tutorial required; immediately distinct from *Robocode*, *AgenTank*, *Weapon Ball*, and static pathfinders.
2. **Strict Chassis Parity = Real Credibility:** Every tank has identical HP, speed, turn rate, bullet velocity, and cooldown. When an algorithm wins, viewers *know* the math won — making it authentic for education, benchmarking, and debate.
3. **Zero Runtime Dependencies & Instant Determinism:** Classical, vector, probabilistic, and rollout strategies execute in `< 0.5 ms/tick` in pure JS — unlocking zero-API-cost browser play, instant 100-match headless tournaments, bit-identical URL replays, and fast `node:test` verification.
4. **The Universal Spine for Future Phases:** Building a pure simulation core + pluggable `Strategy` contract + declarative `MindRayOverlay` protocol makes Directions B (Evolution), C (Auctions), D (LLM Chrono-Patch), and E (Speciated Physics) additive modules rather than rewrites.

### MVP Roster — Six Iconic Algorithmic Fighters (Equal Hardware, Distinct Brains)

| Fighter | CS Paradigm | Tactical Signature | Mind-Ray Visual Overlay | Iconic Failure / Drama Moment |
| :--- | :--- | :--- | :--- | :--- |
| **`A-Star`** | Heuristic Graph Search | Plans shortest cover-aware grid paths; breaches brick walls when shortcut gain exceeds shot cost. | Cyan path polyline + fading explored-tile frontier. | Recalculates mid-corridor when a rival shatters its planned cover. |
| **`FlowField`** | Control Theory / Potential Fields | Surfs continuous repulsive forces (bullets, walls, storm) + tangential orbit around targets. | Dynamic force-vector arrows + dodge rings. | Effortlessly weaves through 3 bullets, then stalls in a symmetric saddle-point corner. |
| **`MonteCarlo`** | Stochastic Rollout Simulation | Samples *N* seeded kinematic rollouts *K* ticks ahead; picks highest expected-value branch. | Fanning translucent ghost trajectories (red → green by EV). | Pulls off galaxy-brain jukes, or gambles on a lucky low-sample corridor. |
| **`BayesHunter`** | Probabilistic Inference | Maintains a decaying belief grid over hidden/last-seen foes + sound pings; leads shots at peaks. | Pulsing magenta probability heatmap + intercept reticle. | Fires a blind predictive shell around a corner and snipes an unseen enemy. |
| **`GreedyBlitz`** | Myopic Hill-Climbing | Zero lookahead; locks onto highest immediate score (weakest foe / pickup) with pure reflexes. | Sharp amber target-lock laser + aggression pulse. | Deletes a slow planner in 4 seconds — or slams face-first into a U-shaped brick trap. |
| **`ThreatMinimax`** | Adversarial Game Theory | Maps enemy firing corridors & cover shadows; plays worst-case-safe peek-and-shoot geometry. | Crimson danger cones + emerald safe-pocket tiles. | Wins tense 1v1 endgames inside the storm; struggles in chaotic 6-tank crossfire. |

---

## 5. MVP Architecture

### Design Constraints
* **Static web app, zero build step:** Plain ES Modules (`<script type="module">`), HTML5 Canvas 2D, vanilla CSS/JS, **zero runtime npm dependencies**. Opens via any static file server (`python3 -m http.server`, `npx serve`, GitHub Pages).
* **Strict Core / Presentation Separation:** `src/core/` and `src/strategies/` contain **zero DOM, Canvas, `window`, `Date.now()`, or `Math.random()` references**, running identically in browser and Node.js.
* **Native Unit Testing:** `node --test` (`node:test` + `node:assert/strict`) tests the deterministic simulation, physics, strategy contracts, and tournament engine directly.

### High-Level System Architecture

```mermaid
flowchart LR
    subgraph PURE["Pure Deterministic Core (Browser + Node.js, Zero DOM)"]
        CFG["MatchConfig + Seed"] --> SIM["Simulation Engine (Fixed 30 Hz Tick)"]
        PRNG["Seeded PRNG + Per-Tank Sub-Streams"] --> SIM
        MAP["Tile Arena + Destructible Cover + Storm"] --> SIM
        STRAT["Pluggable Strategy Registry (6 Fighters)"] <-->|"Readonly Observation / Action + MindRayOverlay"| SIM
        SIM --> SNAP["Immutable TickSnapshot + MatchEvents + StateHash"]
        TOURN["Headless Tournament & Elo Runner"] --> SIM
    end

    subgraph WEB["Static Browser Presentation Layer"]
        CTRL["Match Controller (Speed / Pause / Scrub / URL Seed)"] --> SIM
        SNAP --> REND["Canvas 2D Renderer (Arena + Entities + FX)"]
        SNAP --> RAY["Mind-Ray Overlay Layer (Paths / Heatmaps / Vectors)"]
        SNAP --> HUD["Broadcast HUD (Commentary + Telemetry + Leaderboard)"]
        TOURN --> HUD
    end

    subgraph TEST["Node.js Test & Batch Harness"]
        NT["node:test Suite (Determinism, Physics, Strategies, Elo)"] --> SIM
        NT --> TOURN
    end
```

### 5.1 Deterministic Seeded Simulation Core (`src/core/`)
* **Fixed Timestep:** Discrete `30 ticks/sec` (`dt = 1 / 30`), hard cap `1800 ticks` (60s) with **Shrinking Storm Ring** starting at tick `600` (20s) to force climactic finishes and eliminate passive stalemates.
* **Isolated Seeded PRNG:** Deterministic 32-bit PRNG (`mulberry32` / `xoshiro128**`) initialized from a hashed string seed. Crucially, each tank receives an **isolated per-tick sub-stream** `deriveRng(matchSeed, tankId, tick)` so one strategy sampling 200 Monte Carlo rolls never perturbs the world RNG or any opponent's RNG.
* **Canonical Order & Fault Isolation:** Entities are iterated in canonical ID order; all strategy outputs are clamped (`[-1, 1]`, `NaN`-guarded) and wrapped in `try/catch` so a buggy custom strategy degrades to a safe idle tick without crashing the match.
* **Zero-Side-Effect Overlays:** Strategies may optionally attach `debug: MindRayOverlay` when `obs.collectDebug === true`. Physics **never reads** `debug`, guaranteeing identical match hashes whether Mind-Ray overlays are on or off.
* **Rolling State Hash:** FNV-1a checksum over quantized tank positions, HPs, projectile positions, and brick grid each match (or tick in test mode) to mathematically prove replay & cross-environment determinism.

### 5.2 Pluggable Strategy Interface (TypeScript-Style Contract)

The runtime implementation uses plain ES modules with JSDoc `@typedef` annotations matching this exact contract:

```ts
export type TileType = 0 | 1 | 2; // 0 = Empty, 1 = Indestructible Steel, 2 = Destructible Brick

export interface Vec2 {
  x: number;
  y: number;
}

export interface DeterministicRng {
  next(): number;                    // [0, 1)
  range(min: number, max: number): number;
  int(min: number, maxInclusive: number): number;
}

export interface StrategyManifest {
  id: string;                        // e.g. 'a-star', 'potential-field'
  name: string;                      // Display name
  paradigm: string;                  // e.g. 'Heuristic Search', 'Control Theory'
  tagline: string;                   // 1-line spectator bio
  color: string;                     // Primary hex color for tank & Mind-Ray
  version: string;
}

export interface TankObservation {
  tick: number;
  dt: number;
  collectDebug: boolean;             // Hint: compute MindRayOverlay only when true
  arena: {
    width: number;                   // World units (e.g. 960)
    height: number;                  // World units (e.g. 640)
    tileSize: number;                // e.g. 40 (24 x 16 grid)
    cols: number;
    rows: number;
    tiles: Readonly<Uint8Array>;     // Length = cols * rows
    brickHp: Readonly<Uint8Array>;   // Remaining HP per tile
    storm: { x: number; y: number; radius: number; shrinkRate: number };
  };
  self: {
    id: string;
    x: number; y: number;
    vx: number; vy: number;
    heading: number;                 // Radians
    turretAngle: number;             // Radians
    hp: number; maxHp: number;
    ammo: number; maxAmmo: number;
    fireCooldown: number;            // Ticks until next shot
    radarRange: number;              // Effective vision radius (Infinity if no fog)
  };
  visibleEnemies: ReadonlyArray<{
    id: string;
    x: number; y: number;
    vx: number; vy: number;
    heading: number;
    turretAngle: number;
    hp: number;
    distance: number;
    bearing: number;
  }>;
  visibleProjectiles: ReadonlyArray<{
    id: number;
    ownerId: string;
    x: number; y: number;
    vx: number; vy: number;
    ttl: number;
  }>;
  pickups: ReadonlyArray<{
    id: number;
    kind: 'heal' | 'overcharge';
    x: number; y: number;
  }>;
  recentEvents: ReadonlyArray<
    | { type: 'shot_heard'; x: number; y: number; tick: number }
    | { type: 'wall_broken'; col: number; row: number; tick: number }
    | { type: 'hit_taken'; fromAngle: number; damage: number; tick: number }
    | { type: 'tank_destroyed'; tankId: string; x: number; y: number; tick: number }
  >;
}

export interface MindRayOverlay {
  intentLabel?: string;              // e.g. "Breaching North Cover", "Surfing 3 Shells"
  paths?: ReadonlyArray<{
    points: ReadonlyArray<Vec2>;
    style: 'planned' | 'ghost' | 'orbit';
    score?: number;                  // Optional 0..1 normalized quality (e.g. MC rollout EV)
  }>;
  tiles?: ReadonlyArray<{
    col: number; row: number;
    weight: number;                  // 0..1 intensity
    kind: 'explored' | 'frontier' | 'belief' | 'danger' | 'safe';
  }>;
  vectors?: ReadonlyArray<{
    x: number; y: number; dx: number; dy: number;
    kind: 'attract' | 'repel' | 'net' | 'aim';
  }>;
  markers?: ReadonlyArray<{
    x: number; y: number;
    radius?: number;
    label?: string;
    kind: 'target' | 'intercept' | 'trap';
  }>;
}

export interface TankAction {
  throttle: number;                  // Clamped to [-1, 1]
  turn: number;                      // Chassis turn rate fraction [-1, 1]
  turretTurn?: number;               // Relative turret turn [-1, 1]
  aimAngle?: number | null;          // Optional desired world angle (engine enforces max slew rate)
  fire: boolean;
  debug?: MindRayOverlay;            // Pure spectator data; ignored by physics
}

export interface TankStrategy {
  readonly manifest: StrategyManifest;
  init?(config: { tankId: string; arenaCols: number; arenaRows: number; tileSize: number }): void;
  decide(obs: Readonly<TankObservation>, rng: DeterministicRng): TankAction;
}
```

### 5.3 Renderer & Mind-Ray Spectator Overlays (`src/render/`)
* **Decoupled Frame Pipeline:** The renderer is a stateless Canvas 2D drawer taking `(snapshot, overlays, cameraFx, viewOptions)`. Screen shake, muzzle flashes, shell trails, explosion particles, and lethal-shot hit-stop live purely in the render layer.
* **5 Composable Visual Layers:**
  1. **Arena Layer:** Crisp dark tactical grid, steel blocks, cracked brick states, pulsing red storm boundary.
  2. **Mind-Ray Field Layer:** Translucent heatmaps (Bayesian belief clouds, Minimax danger/safe zones, A* explored tiles).
  3. **Mind-Ray Vector & Path Layer:** Glowing path ribbons, Monte Carlo rollout fans, Potential Field force arrows, Greedy lock-on beams.
  4. **Entity Layer:** Stylized geometric tanks with paradigm icons, turrets, HP/cooldown rings, shells, particles.
  5. **Broadcast Overlay Layer:** Floating `intentLabel` badges, kill-feed & rule-based **Live Play-by-Play Commentary** (*"`A-Star` blasts a breach through Brick (11,6)!"*, *"`GreedyBlitz` eliminated in 4.8s!"*).
* **Inspector Focus Modes:** `Clean Broadcast` (overlays off), `Spotlight` (click any tank or press `1–6` to isolate its mind), `Dual Compare` (overlay 2 rivals), and `Full Mind-Ray` (all tanks at balanced opacity).

### 5.4 Match Replay, Seed Sharing & Timeline Scrubber
* **Tiny Shareable Seed URL:** Every match is completely defined by `{ version, seed, mapId, rules, entrants }` (~200 bytes), synced directly to URL query params (e.g., `?seed=mindfield-42&map=fractured-cross&fog=0&bots=a-star,flow-field,...`). Sharing the URL reproduces the exact battle on any machine.
* **Keyframe Scrubber & Auto-Highlights:** During playback, the controller caches lightweight engine snapshots every 60 ticks (2 seconds). Scrubbing to any tick restores the nearest keyframe and fast-steps at most 59 ticks (`< 2 ms`), enabling instant rewind, frame-stepping, and clickable **Highlight Pins** on the timeline (First Blood, Wall Breaches, Near-Miss Dodges, Final Kill).

### 5.5 Tournament & Leaderboard Mode (`src/core/tournament.js`)
* **Two Formats:**
  * **Multi-Seed FFA Circuit:** Runs *N* seeded matches (e.g., 20–100) across the 4 MVP maps (`Open Yard`, `Destructible Maze`, `Crossfire Pillars`, `Fog Labyrinth`), **rotating spawn positions** across seeds to eliminate spawn-slot bias.
  * **1v1 Round-Robin Duel Matrix:** Every strategy duels every other strategy on mirrored seeds (swapping spawn corners), exposing rock-paper-scissors dominance.
* **Metrics & Bridge to Spectating:** Tracks **Elo rating**, Win %, Avg Rank, K/D, Shot Accuracy, Avg Survival Time, and a **Pairwise Matchup Heatmap**. Crucially, every simulated match stores `(seed, mapId, winner, upsetScore, fastestKillTick)` — clicking **"Watch Biggest Upset"** or any cell in the leaderboard immediately launches that exact deterministic match in the live Mind-Ray arena.
* **Smooth Execution:** In the browser, batch runs chunk across animation frames (or a Web Worker) with a live progress bar; in Node.js, the same module runs at full CPU speed.

### 5.6 Proposed Directory Layout & `node:test` Suite

```text
tankFlow/
├── index.html                  # Zero-build entry point (<script type="module">)
├── package.json                # { "type": "module", "scripts": { "test": "node --test" } }
├── styles/main.css             # Dark tactical broadcast UI
├── docs/CONCEPT.md             # This design document
├── src/
│   ├── core/
│   │   ├── prng.js             # Seeded PRNG + per-tank stream derivation
│   │   ├── maps.js             # 4 deterministic arena presets + LOS raycaster
│   │   ├── physics.js          # Kinematics, wall sliding, projectile & brick hits, storm
│   │   ├── engine.js           # Fixed-tick Simulation, event log, keyframing, stateHash
│   │   ├── replay.js           # MatchConfig <-> URL query / JSON codec
│   │   └── tournament.js       # Multi-seed FFA circuit, 1v1 matrix, Elo & upset finder
│   ├── strategies/
│   │   ├── index.js            # StrategyRegistry + safe clamped adapter
│   │   ├── aStar.js            # A* pathfinder + brick-breach planner
│   │   ├── flowField.js        # Potential-field bullet surfer & orbiter
│   │   ├── monteCarlo.js       # Seeded kinematic rollout evaluator
│   │   ├── bayesHunter.js      # Belief-grid fog tracker & intercept shooter
│   │   ├── greedyBlitz.js      # Myopic high-reflex berserker
│   │   └── threatMinimax.js    # Firing-corridor & safe-pocket minimaxer
│   ├── render/
│   │   ├── canvasRenderer.js   # Decoupled 2D arena, tank & FX renderer
│   │   └── mindRayRenderer.js  # Declarative overlay renderer (paths, tiles, vectors, markers)
│   └── ui/
│       ├── app.js              # Bootstrap, rAF fixed-step loop, keyboard shortcuts
│       ├── commentary.js       # Deterministic event-to-play-by-play narrator
│       ├── scrubber.js         # Keyframe timeline scrubber + highlight pins
│       └── tournamentView.js   # Elo table, matchup heatmap, one-click replay launcher
└── tests/
    ├── prng.test.js            # Determinism & per-tank RNG isolation
    ├── physics.test.js         # Collisions, brick destruction, LOS/fog, storm damage
    ├── determinism.test.js     # Identical state hashes across runs & overlay on/off parity
    ├── strategies.test.js      # Contract bounds, no NaNs, fault-isolation on throwing bots
    └── tournament.test.js      # Spawn rotation fairness, Elo math, replay reproducibility
```

---

## 6. Roadmap Beyond MVP

| Phase | Milestone | Key Capabilities Unlocked |
| :--- | :--- | :--- |
| **Phase 1 (MVP)** | **`tankFlow: Mindfield`** | Pure deterministic engine, 6 Mind-Ray paradigms, 4 maps, overlay inspector, seed URL replay + timeline scrubber, headless/UI tournament + matchup matrix, `node:test` coverage. |
| **Phase 2** | **Creator Studio & Broadcast Kit** | **Bring-Your-Own-Bot Sandbox** (in-browser code editor running custom JS strategies inside an isolated Web Worker with hard tick-time budgets); **Chrono-Patch Mode** (structured post-mortem telemetry export + diff viewer for LLM/student iterative coding gauntlets); **Viral Clip Mode** (9:16 vertical crop, auto-director slow-mo on kills, procedural Web Audio SFX, Canvas WebM export). |
| **Phase 3** | **Alternative Paradigms & Mutators** | **Darwin's Proving Ground** (in-browser genetic/neuroevolution sandbox with live phylogenetic tree & catastrophe buttons); **Fog Market Mutator** (credits, live radar/power-up auctions, smart-contract alliances & betrayals); **Speciated Physics Mode** (Boids mini-swarms, multi-bounce Ricochet Geometers, Conway's Game of Life Cellular Architects). |
| **Phase 4** | **Open Benchmark & Embeddable Ecosystem** | Versioned **`tankFlow-Bench v1`** CLI suite for benchmarking classical planners, ONNX/WASM RL agents, and LLM-generated bots; **PR-based Community Ladder** (GitHub Actions runs `node --test` + compute-budget validation and publishes static Elo leaderboards with clickable seed replays); drop-in `<tankflow-arena>` web component for interactive CS essays and classroom slides. |

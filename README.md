# tankFlow: Mindfield — **OVERDRIVE**

**Glass-Box Algorithmic Tank Warfare** — a zero-dependency, deterministic browser spectator arena and Node.js benchmark where six distinct computer science paradigms pilot hyper-asymmetric neon hulls, fire physics-bending signature weapons tied to their math, trigger cooldown special abilities, and battle across **5 game modes**, **interactive arena hazards**, and **seeded chaos mutators** — while projecting their live internal reasoning directly onto the battlefield as **Mind-Ray** overlays.

> Design docs: **[docs/CONCEPT.md](docs/CONCEPT.md)** (Round 1 Thesis) · **[docs/ROUND2-BOLD.md](docs/ROUND2-BOLD.md)** (Round 2 OVERDRIVE Plan)

---

## What Is `tankFlow: Mindfield`?

Most bot-battle games are **opaque** (you see moving sprites, never *why* a bot turned or blundered), while algorithm visualizers are **solo and bloodless**. `tankFlow: Mindfield` fuses both into an explosive OLED cyber-void spectator broadcast:

- **Hyper-Asymmetric Overdrive Archetypes (Default) + 1-Click Classic Parity:** Every CS paradigm commands a unique hull spanning a **1.8× hitbox range** (`r=10.5px` hover-dart → `r=19px` siege fortress; `r=28px` Boss Dreadnought) with bespoke weapons and specials — or flip on **`Classic Parity`** anytime for strict equal-hardware CS classroom benchmarks (`r=14, 100 HP, 145 px/s`).
- **Weaponized Mind-Ray X-Ray Overlays:** Live Canvas 2D thought layers visualize both the algorithm's math (A\* open/closed frontiers, potential-field force arrows, Monte Carlo EV rollouts, Bayesian posterior heatmaps, Minimax danger/safe grids) and its weapon telemetry (multi-bounce ricochet bank rays, curved homing splines, flak `E[DMG]` scatter cones, wall-piercing rail sightlines, nitro ram corridors, parabolic mortar arcs, and mine trigger rings).
- **Zero-Lag Spectacle & Strict Determinism:** Pre-baked additive glow sprites (zero per-frame `shadowBlur`), offscreen dirty-patched arena caching, ring-buffered particles & debris, spring-pop damage callouts, Hype Broadcast Announcer banners, and **render-only Kill-Cam slow-mo + zoom** that paces wall-clock frames without ever touching `sim.step()`.
- **Full Broadcast Suite:** Play/pause, `0.5x–8x` speed, tick stepping, scrubbable timeline with highlight pins, play-by-play auto-commentary, Archetype Tactical Scoreboard cards, **Brain Lab**, bit-identical **URL-hash replay links** (encoding mode, mutators, boss, seed, map & roster), and a chunked **Headless Tournament** Elo tab.

---

## Round 2: **OVERDRIVE** — Archetypes, Weapons, Modes & Mutators

### Six Overdrive Archetypes + Apex Boss

| Archetype (`strategyId`) | Silhouette & Size `r` | HP | Speed | Signature Weapon | Special Ability (CD) | Natural Counterplay |
| :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| **Pathbreaker** (`a-star`) | Diamond-Wedge (`13.5`) | `105` | `152` | **Prism Ricochet**: `20` dmg (`+6`/steel bounce, max 3 bounces = `38`), `1.5×` brick breach | **Waypoint Blink** (`8s`): teleports up to `105px` along A\* path | Crushes pillar campers & Minimax cover; pressured by FlowField in open fields |
| **Slipstream** (`flow-field`) | Tri-Wing Delta Dart (`10.5`) | `78` | `198` | **Vector Seekers**: twin `±18°` homing micro-missiles (`2×13` dmg) curving around walls | **Repulsor Pulse** (`7s`): `115px` shockwave reverses & hijacks enemy shots + knockback | Dodges mortars & rail-beams, hijacks Vulcan; fragile to Flak & bank shots |
| **Gambit** (`monte-carlo`) | Hex Cruiser (`15.0`) | `112` | `142` | **Stochastic Flak**: 5-pellet `±19°` shotgun (`45` max; 15% **Gold Jackpot** 7-pellet `63` dmg + shrapnel) | **Quantum Decoys** (`8s`): spawns 2 holographic EV-branch ghosts that bait enemy aim & seekers | Shreds FlowField & Greedy up close, baits Bayes; out-ranged by Mortar & Rail |
| **Phantom Oracle** (`bayes-hunter`) | Recon Strider (`12.0`) | `88` | `158` | **Phase Rail-Beam**: `10t` telegraph lock → instant `560px` hitscan (`36` dmg; pierces 1 brick at `27` dmg!) | **Sonar EMP Ping** (`9s`): `420px` fog-piercing reveal + `180px` EMP slow & charge interrupt | Punishes slow Minimax behind bricks & owns Blackout; vulnerable to rushes & jukes |
| **Overclock** (`greedy-blitz`) | Tusked Brawler (`16.0`) | `125` | `170` | **Twin Plasma Vulcan**: full-auto `6 shots/s` alternating bolts (`11` dmg, 10-round clip, thermal brick splash) | **Nitro Siege-Ram** (`7s`): `1.0s` `1.75×` plasma plow pulverizes bricks & slams hulls (`28` dmg + knockback) | Deletes snipers & shreds Boss HP; walks into Minimax mines & steel bonk stuns |
| **Aegis Bastion** (`threat-minimax`) | Octagon Fortress (`19.0`) | `160` | `112` | **Siege Mortar Arc**: lobs ballistic shells **over steel & brick walls** (`34` bullseye / `18` outer AoE) | **Proximity Mine** (`8s`): drops armed area-denial mines (`32` AoE dmg, max 3 active) | Dominates KOTH hills, CTF bases & storm endgames; big target for Rail & bank shots |
| **Apex Boss** (`boss-raid` modifier) | Dreadnought (`28.0`) | `120×N` | `108` | Supercharged host weapon (`1.3×` scale, `2×` ammo, `15%` armor) | **Phase 2 Enrage (`<50% HP`)**: 12-bolt Radial Bullet-Hell Nova every `6s` | Requires coordinated 5-raider flanking; deletes clustered raiders |

### Five Game Modes (`src/core/modes.js`)

1. **`ffa` — Overdrive FFA:** 2–6 asymmetric brains fight for survival; tiebreaker storm activates at `T=1140` (`38s`).
2. **`koth` — King of the Hill:** Control the glowing `88px` Hill zone (`+1 pt/tick` uncontested, halts when contested) as it shifts every `15s` across 3 anchors (`90t` respawns). First to **`600 pts`** wins!
3. **`ctf` — Capture the Core:** Deterministic 2-team split (`Cyan` vs `Crimson`, friendly fire OFF). Steal the enemy Energy Core (`-15%` carrier speed) and return it while your core is home. First to **`3 Captures`** wins!
4. **`battle-royale` — Battle Royale:** 1 life, 2 starting ammo, **3-phase off-center drifting storm** collapsing to `0px`, periodic **Supply Drop Crates** (`shield` + `mega-ammo`), and **`+25 HP` + full ammo Kill Siphon** on every KO!
5. **`boss-raid` — Boss Raid (1v5):** One chosen or seeded entrant pilots the colossal `r=28` **Apex Overlord Boss** against 5 allied Raiders (2 lives each, friendly fire OFF). Below 50% HP, the Boss triggers **Phase 2 Enrage** and fires radial bullet-hell novas!

### Eight Deterministic Mutators + Chaos Roll (`src/core/mutators.js`)

Stack any combination or press **`🎲 Chaos Roll`** (deterministically picks 2 chaos mutators + `World Surges` from the match seed):

- **`low-gravity-shells` (`LOW-G`):** `0.72×` projectile speed, `+2` extra steel wall bounces, sinusoidal lateral wave drift, `1.5×` TTL.
- **`hyper-turbo` (`TURBO`):** `1.5×` tank speed, `1.4×` turn/turret slew, `1.35×` projectile speed, `0.75×` cooldowns.
- **`dense-fog` (`BLACKOUT`):** Forces tight `210px` radar radius on any map.
- **`meteor-shower` (`METEORS`):** Every `5s`, 2–4 telegraphed orbital meteors slam down (`40` AoE dmg, shatters bricks, leaves temporary magma scorch).
- **`ammo-frenzy` (`FRENZY`):** `3×` ammo regen, `0.5×` fire cooldowns, `0.6×` special cooldowns.
- **`glass-cannon` (`GLASS`):** `50%` starting HP, `1.5×` all weapon damage.
- **`world-surges` (`SURGES`):** At `15s`, `30s`, and `45s`, triggers deterministic arena-wide twists (*Supply Rain*, *Conveyor Reversal*, *Global EMP Flash*, or *Meteor Salvo*).
- **`parity-classic` (`CLASSIC`):** Restores exact Round 1 equal-hardware stats (`r=14, 100 HP, 145 px/s`, standard cannon, no specials).

### Animated Arena Hazards & Five Power-Ups

- **6 Symmetrical Seeded Arenas:** `Open Yard`, `Destructible Maze`, `Crossfire Pillars`, `Fog Labyrinth`, plus two Round 2 Hazard Arenas: **`Reactor Foundry`** (central molten magma moat + perimeter neon turbo conveyor speedway) and **`Warp Nexus`** (2 paired cyan/magenta Warp Portals that teleport BOTH tanks and projectiles + central Voltaic EMP pulse floor).
- **5 Power-Ups (`src/core/powerups.js`):** **Nano-Repair** (`+35 HP`), **Overdrive** (`6s` `+35%` dmg & `1.6×` ammo regen), **Aegis Dome** (`+40` overshield HP), **Turbo Core** (`5s` `+35%` speed & halves special CD), and **Apex Star** (full ammo, resets special CD, empowers next shot with `+50%` dmg + shockwave).

---

## Quick Start & How to Run

Requires **Node.js `>= 20`** and any modern browser. **Zero npm dependencies, zero build step.**

### 1. Launch the Browser Spectator App

```bash
npm run serve
```

Open **http://127.0.0.1:8080** (override port with `PORT=3000 npm run serve`). A dramatic **Battle Royale + Orbital Meteors** match on **Reactor Foundry** auto-starts immediately with live Mind-Ray overlays.

**Browser Shortcuts:**
- `Space` — Play / Pause
- `,` / `←` and `.` / `→` — Step backward / forward 1 tick
- `R` — Restart match
- `1`–`6` — Toggle brain Mind-Ray (`Shift + 1..6` or click/tap a tank on canvas to Spotlight)
- `0` — Enable all Mind-Ray overlays

### 2. Run the Native Test Suite (`node:test`)

```bash
npm test
```

Runs all 11 deterministic suites covering archetypes/weapons/specials, hazards & power-ups, all 5 game modes, mutators & replay URL round-trips, PRNG stream isolation, overlay on/off hash parity, pure-core DOM/RNG isolation, fault isolation, strategy performance, and zero-sum Elo tournaments.

### 3. Run Headless CLI Simulations & Benchmarks

```bash
# Single deterministic match in any mode
npm run sim -- --mode battle-royale --map reactor-foundry --mutators meteor-shower --seed overdrive-42
npm run sim -- --mode boss-raid --map warp-nexus --boss threat-minimax --seed boss-42
npm run sim -- --mode koth --map warp-nexus --seed neon-7
npm run sim -- --mode ctf --mutators hyper-turbo,ammo-frenzy
npm run sim -- --mode ffa --parity --seed classic-1

# Multi-seed Elo circuit or 1v1 Round-Robin matrix
npm run sim -- --mode ffa --seeds 16 --seed season-1
npm run sim -- --mode duel --seeds 2 --map destructible-maze

# Show all CLI flags
npm run sim -- --help
```

---

## Architecture

`tankFlow: Mindfield` enforces a strict one-way boundary between the **pure deterministic simulation** (`src/core/`, `src/strategies/`, `src/tournament/` — zero DOM, zero `window`, zero `Date.now()`, zero `Math.random()`) and the **browser presentation layer** (`index.html` + `src/ui/`), which only consumes immutable tick snapshots, Mind-Ray overlays, and event logs.

```text
tankFlow/
├── index.html                    # Zero-build static entry point (<script type="module">)
├── scripts/
│   ├── serve.js                  # Zero-dep static HTTP file server (npm run serve)
│   └── sim.js                    # Headless CLI runner for all 5 modes & tournaments
├── src/
│   ├── core/                     # Pure deterministic 30 Hz engine (Browser + Node)
│   │   ├── constants.js          # Arena/tile/hazard enums & JSDoc contract typedefs
│   │   ├── prng.js               # xoshiro128** seeded PRNG + isolated sub-streams
│   │   ├── archetypes.js         # 6 Overdrive chassis specs + Apex Boss modifier
│   │   ├── weapons.js            # 7 signature weapons & 6 special ability resolvers
│   │   ├── powerups.js           # 5 weighted power-ups & effect applicators
│   │   ├── hazards.js            # Lava, Conveyors, Voltaic EMP cycle & Warp Portals
│   │   ├── mutators.js           # 8 stackable mutators, Chaos Roll & World Surges
│   │   ├── modes.js              # 5 Game Mode handlers (FFA, KOTH, CTF, BR, Boss Raid)
│   │   ├── maps.js               # 6 symmetrical seeded arenas + DDA raycast with normals
│   │   ├── action.js             # Action clamping, angle helpers & fault isolation
│   │   ├── physics.js            # Variable-radius collisions, swept projectiles & storm
│   │   ├── hash.js               # Rolling 64-bit state hash (excludes debug overlays)
│   │   ├── engine.js             # 11-phase fixed-tick loop, snapshots & event log
│   │   └── replay.js             # MatchConfig <-> URL hash codec (mode/mut/boss/parity)
│   ├── strategies/               # 6 mode- & weapon-aware Mind-Ray brains + Registry
│   ├── tournament/               # Zero-sum Elo, multi-seed circuits & 1v1 matrix
│   └── ui/                       # Presentation-only Canvas 2D & HUD layer
│       ├── styles.css            # OLED Cyber-Void hyper-neon CSS (344px–1440px)
│       ├── glowAtlas.js          # Pre-baked 64x64 additive glow sprites (zero shadowBlur)
│       ├── silhouettes.js        # Proportional SVG archetype hull icon generator
│       ├── renderer.js           # Dirty-cached floor, silhouettes, FX pool, Kill-Cam, Banners
│       ├── mindRayRenderer.js    # Declarative paths/tiles/cones/rings/vectors/markers
│       ├── timeline.js           # Frame-cached scrubbable match session
│       ├── commentary.js         # Pure event-log -> play-by-play & highlight pins
│       ├── explainers.js         # Overdrive Archetype, Weapon & CS Lab profiles
│       ├── tournamentRunner.js   # Chunked non-blocking browser tournament runner
│       └── app.js                # UI controller, Kill-Cam pacing, Mode/Mutator pickers
└── test/                         # 11 native node:test verification suites
```

---

## How to Extend `tankFlow: OVERDRIVE`

### 1. Add a New Strategy & Archetype

1. **Create your strategy module** in `src/strategies/myBot.js` exporting `MANIFEST` and a factory returning `{ manifest, init(cfg), decide(obs, rng) }`, and register it via `registerStrategy(...)` in [`src/strategies/index.js`](src/strategies/index.js).
   - Never call `Math.random()` or `Date.now()` — always use the isolated `rng` passed to `decide(obs, rng)`.
   - Only emit `action.debug` (`MindRayOverlay`) when `obs.collectDebug === true`, without changing control outputs or RNG calls.
2. **Register an Overdrive Archetype** in [`src/core/archetypes.js`](src/core/archetypes.js) inside `ARCHETYPE_REGISTRY[strategyId]`:
   ```js
   'my-bot': Object.freeze({
     id: 'vanguard',
     strategyId: 'my-bot',
     codename: 'Vanguard',
     hullShape: 'diamond-wedge', // or add a new silhouette in renderer.js + silhouettes.js
     radius: 14.5,
     maxHp: 115,
     maxSpeed: 156,
     reverseFactor: 0.65,
     turnRate: 3.8,
     turretRate: 5.4,
     maxAmmo: 5,
     fireCooldown: 14,
     ammoRegenTicks: 22,
     weaponId: 'ricochet',       // any ID in WEAPON_REGISTRY
     specialId: 'blink',         // any ID in SPECIAL_REGISTRY (or null)
     specialCooldown: 240,
     armorReduction: 0,
     weaponDamageScale: 1,
     isBoss: false,
     palette: Object.freeze({ primary: '#00FFB3', core: '#E0FFF4', halo: '#008866', accent: '#66FFD6' }),
   }),
   ```
3. **(Optional) Add custom silhouette & Brain Lab card:** Add a branch for your `hullShape` in [`src/ui/renderer.js`](src/ui/renderer.js) (`drawArchetypeChassisAndTurret`) and [`src/ui/silhouettes.js`](src/ui/silhouettes.js), and add a profile to `BRAIN_EXPLAINERS` in [`src/ui/explainers.js`](src/ui/explainers.js).

### 2. Add a New Signature Weapon

1. **Define weapon parameters** in `WEAPON_REGISTRY` inside [`src/core/weapons.js`](src/core/weapons.js) (`id`, `name`, `badge`, `type`, `speed`, `damage`, `ttl`, `range`, and any custom parameters).
2. **Implement deterministic firing & stepping** in [`src/core/physics.js`](src/core/physics.js) (`tryFireTankWeapon` & `stepProjectiles`) and/or [`src/core/weapons.js`](src/core/weapons.js). If your weapon uses randomness (like Stochastic Flak), derive strictly from `streamDeriver.derive('weapon:' + tank.id, tick)` so opponent RNG streams stay 100% isolated!
3. **Add visual rendering** in [`src/ui/renderer.js`](src/ui/renderer.js) (`drawProjectilesBeamsAndMortars` and turret barrel geometry in `drawArchetypeChassisAndTurret`).

### 3. Add a New Game Mode

1. **Implement a mode handler** in [`src/core/modes.js`](src/core/modes.js) exporting `{ meta, getDefaultStormStartTick, initState, step, onEliminate, onKill, buildObservation, checkVictory, computePlacements }` and add it to `MODE_REGISTRY`.
   - Use `streamDeriver.derive('__mode__', tick)` for any mode randomness.
   - Hash any new dynamic mode fields in [`src/core/hash.js`](src/core/hash.js).
2. **Render mode objects & HUD:** Draw custom arena objects in `drawModeWorldObjects()` in [`src/ui/renderer.js`](src/ui/renderer.js), add a mode banner in `updateModeBannerDom()` in [`src/ui/app.js`](src/ui/app.js), and add play-by-play formatting in [`src/ui/commentary.js`](src/ui/commentary.js). The Mode Strip pills and URL hash replay codec (`?mode=<id>`) automatically pick up every mode in `MODE_REGISTRY`!

---

## Credits

Built with **Antigravity CLI + Gemini (Neon)**.

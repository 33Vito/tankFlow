# tankFlow: Mindfield — **OVERDRIVE**

**Glass-Box Algorithmic Tank Warfare** — a zero-dependency, deterministic browser spectator arena and Node.js benchmark where six distinct computer science paradigms pilot hyper-asymmetric neon hulls, fire physics-bending signature weapons tied to their math, trigger cooldown special abilities, and battle across **5 game modes**, **interactive arena hazards**, and **seeded chaos mutators** — while projecting their live internal reasoning directly onto the battlefield as **Mind-Ray** overlays.

> Design docs: **[docs/CONCEPT.md](docs/CONCEPT.md)** (Round 1 Thesis) · **[docs/ROUND2-BOLD.md](docs/ROUND2-BOLD.md)** (Round 2 OVERDRIVE Plan)

---

## What Is `tankFlow: Mindfield`?

Most bot-battle games are **opaque** (you see moving sprites, never *why* a bot turned or blundered), while algorithm visualizers are **solo and bloodless**. `tankFlow: Mindfield` fuses both into an explosive OLED cyber-void spectator broadcast:

- **Hyper-Asymmetric Overdrive Archetypes (Default) + 1-Click Classic Parity:** Every CS paradigm commands a unique hull spanning a **1.8× hitbox range** (`r=10.5px` hover-dart → `r=19px` siege fortress; `r=28px` Boss Dreadnought) with bespoke weapons and specials — or flip on **`Classic Parity`** anytime for strict equal-hardware CS classroom benchmarks (`r=14, 100 HP, 145 px/s`).
- **Weaponized Mind-Ray X-Ray Overlays & Label Declutter:** Live Canvas 2D thought layers visualize both the algorithm's math (A\* open/closed frontiers, potential-field force arrows, Monte Carlo EV rollouts, Bayesian posterior heatmaps, Minimax danger/safe grids) and weapon telemetry (multi-bounce ricochet bank rays, curved homing splines, flak `E[DMG]` scatter cones, wall-piercing rail sightlines, nitro ram corridors, parabolic mortar arcs, and mine trigger rings). The presentation-only **label declutter** engine (`src/ui/labelLayout.js`) adds mode-aware leader tracking, focus/crowding alpha fading, simultaneous label caps, collision-avoiding slot placement, and neon leader lines.
- **Zero-Lag Spectacle, Vector Icon Helper & Strict Determinism:** Pre-baked additive glow sprites (zero per-frame `shadowBlur`), offscreen dirty-patched arena caching, a zero-emoji **SVG & Canvas vector icon helper** (`src/ui/icons.js`), ring-buffered particles & debris, spring-pop damage callouts, Hype Broadcast Announcer banners, and **render-only Kill-Cam slow-mo + zoom** that paces wall-clock frames without ever touching `sim.step()`.
- **Full Broadcast Suite, Brain Lab & Narrow-Screen UX:** Play/pause, `0.5x–8x` speed, tick stepping, scrubbable timeline with highlight pins, play-by-play auto-commentary, Archetype Tactical Scoreboard cards, a registry-driven **Brain Lab** (`src/ui/explainers.js`) that reads live chassis/weapon/special stats directly from `src/core/`, bit-identical **URL-hash replay links**, a chunked **Headless Tournament** Elo tab, **bottom-sheet controls on narrow portrait screens** (`<=600px`, keeping folded cover screens edge-to-edge arena-first), and a **Focus / Fullscreen mode** toggle (`F`) with a floating mini playback HUD.

---

## Overdrive Reference: Archetypes, Weapons, Modes & Mutators

> All values below reflect the live `30 Hz` simulation constants in `src/core/archetypes.js`, `src/core/weapons.js`, `src/core/modes.js`, `src/core/powerups.js`, and `src/core/constants.js` (post–Round 3 balance pass).

### Six Overdrive Archetypes + Apex Boss

| Archetype (`strategyId`) | Silhouette & `r` | HP | Armor | Speed | Signature Weapon (Dmg · CD · Clip · Regen) | Special Ability (CD) | Natural Counterplay |
| :--- | :---: | :---: | :---: | :---: | :--- | :--- | :--- |
| **Pathbreaker** (`a-star`) | Diamond-Wedge (`13.5`) | `360` | `0%` | `156` | **Prism Ricochet**: `20` dmg (`+6`/steel bounce, max `3` bounces = `38`), `1.5×` brick breach · `16t` CD · `5` clip · `24t` regen | **Waypoint Blink** (`240t` / `8s`): teleports up to `105px` along A\* path | Crushes pillar campers & Minimax cover; pressured by FlowField in open fields |
| **Slipstream** (`flow-field`) | Tri-Wing Delta Dart (`10.5`) | `255` | `0%` | `182` | **Vector Seekers**: twin `±18°` homing micro-missiles (`2×9.6` = `19.2` dmg, `360px` lock) · `17t` CD · `6` clip · `28t` regen | **Repulsor Pulse** (`240t` / `8s`): `110px` shockwave reverses & hijacks enemy shots + knockback | Dodges mortars & rail-beams, hijacks Vulcan; fragile to Flak & bank shots |
| **Gambit** (`monte-carlo`) | Hex Cruiser (`15.0`) | `368` | `0%` | `150` | **Stochastic Flak**: `5`-pellet `±18°` shotgun (`7`/pellet = `35` max; `15%` **Gold Jackpot** `7`-pellet `49` dmg + `7` shrapnel in `34px`) · `22t` CD · `4` clip · `31t` regen | **Quantum Decoys** (`240t` / `8s`): spawns `2` holographic EV-branch ghosts (`90t` / `3s`) that bait aim & seekers | Shreds FlowField & Greedy up close, baits Bayes; out-ranged by Mortar & Rail |
| **Phantom Oracle** (`bayes-hunter`) | Recon Strider (`12.0`) | `312` | `0%` | `159` | **Phase Rail-Beam**: `10t` telegraph lock → instant `560px` hitscan (`36` dmg; pierces `1` brick at `27` dmg, `35` brick dmg) · `24t` CD · `3` clip · `30t` regen | **Sonar EMP Ping** (`255t` / `8.5s`): `420px` fog-piercing reveal + `185px` EMP (`28t` slow, `+5t` fire delay & charge interrupt) | Punishes slow Minimax behind bricks & owns Blackout; vulnerable to rushes & jukes |
| **Overclock** (`greedy-blitz`) | Tusked Brawler (`16.0`) | `425` | `6%` | `166` | **Twin Plasma Vulcan**: full-auto `6 shots/s` alternating bolts (`8.8` dmg, `6` brick splash in `14px`) · `5t` CD · `10` clip · `13t` regen | **Nitro Siege-Ram** (`195t` / `6.5s`): `30t` (`1.0s`) `1.75×` plasma plow pulverizes bricks & slams hulls (`45` dmg + knockback) | Deletes snipers & shreds Boss HP; walks into Minimax mines & steel bonk stuns |
| **Aegis Bastion** (`threat-minimax`) | Octagon Fortress (`19.0`) | `460` | `5%` | `125` | **Siege Mortar Arc**: lobs ballistic shells **over steel & brick walls** (`65–425px` range, `50px` blast: `28` bullseye / `17` outer AoE) · `23t` CD · `5` clip · `27t` regen | **Proximity Mine** (`240t` / `8s`): drops armed mines (`28px` trigger, `52px` blast, `36` AoE dmg, max `3` active, `450t` TTL) | Dominates KOTH hills, CTF bases & storm endgames; big target for Rail & bank shots |
| **Apex Boss** (`boss-raid` modifier) | Dreadnought (`28.0`) | `375×N` (`1875` vs 5) | `26%` | `128` | Supercharged host weapon: `3.25×` dmg scale · `0.60×` fire CD (min `3t`) · `2×` clip (min `8`) · `0.54×` regen (min `4t`) | Host special + **Phase 2 Enrage (`<50% HP`)**: `16`-bolt Radial Bullet-Hell Nova (`72` dmg/bolt, `400 px/s`) every `72t` (`2.4s`) | Requires coordinated 5-raider flanking; deletes clustered raiders |

> **Classic Parity (`standard`):** `r=14`, `100 HP`, `0%` armor, `145 px/s`, Standard Cannon (`25` dmg / `35` overcharged, `420 px/s`, `14t` CD, `5` clip, `24t` regen, `460px` range), no specials.

### Five Game Modes (`src/core/modes.js`)

| Mode (`id`) | Match Time Limit | Win Condition | Lives & Respawns | Storm & Mode Mechanics |
| :--- | :---: | :--- | :--- | :--- |
| **`ffa` — Overdrive FFA** | `2400t` (`80s`) | Last tank standing (tiebreak: HP → kills → dmg) | `1` life (no respawns) | Tiebreaker storm starts at `T=1200` (`40s`; `T=600`/`20s` in Classic Parity), `34 HP/s` damage, `24px` min radius |
| **`koth` — King of the Hill** | `1800t` (`60s`) | First to **`600 pts`** (or highest score at time) | Infinite (`90t` / `3s` respawn + `30t` shield) | `88px` Hill (`+1 pt/tick` uncontested, halts when contested), shifts every `450t` (`15s`) across `3` anchors |
| **`ctf` — Capture the Core** | `1800t` (`60s`) | First team to **`3 Captures`** (`Cyan` vs `Crimson`) | Infinite (`90t` / `3s` respawn, FF OFF) | Carrier speed `-15%` (`0.85×`); dropped cores auto-return in `180t` (`6s`); own core must be home to score |
| **`battle-royale` — Battle Royale** | `2550t` (`85s`) | Last tank standing | `1` life, starts with `2` ammo | 3-phase off-center storm (`T=420`→`1020`→`1620`→`2220`, `14s–74s`, collapsing to `0px`), Supply Drops every `270t` (`9s`; `shield` + `mega-ammo`), **`+75 HP` + full ammo Kill Siphon** |
| **`boss-raid` — Boss Raid (1v5)** | `1800t` (`60s`) | Raiders slay Boss, or Boss wipes Raiders / survives `60s` | Boss `1` life; `5` Raiders w/ `2` lives (`120t` / `4s` respawn, FF OFF) | `r=28` Apex Boss (`375×N HP`, `26%` armor, `3.25×` dmg); `<50% HP` triggers **Phase 2 Enrage** (`16`-bolt Nova every `72t` / `2.4s`) |

### Eight Deterministic Mutators + Chaos Roll (`src/core/mutators.js`)

Stack any combination or press **`Chaos Roll`** (deterministically picks 2 chaos mutators + `World Surges` from the match seed):

- **`low-gravity-shells` (`LOW-G`):** `0.72×` projectile speed, `+2` extra steel wall bounces, sinusoidal lateral wave drift, `1.5×` TTL.
- **`hyper-turbo` (`TURBO`):** `1.5×` tank speed, `1.4×` turn/turret slew, `1.35×` projectile speed, `0.75×` cooldowns.
- **`dense-fog` (`BLACKOUT`):** Forces tight `210px` radar radius on any map.
- **`meteor-shower` (`METEORS`):** Every `150t` (`5s`), `2–4` telegraphed (`45t`) orbital meteors slam down (`52px` blast, `40` AoE dmg, shatters bricks, leaves `120t` magma scorch).
- **`ammo-frenzy` (`FRENZY`):** `3×` ammo regen, `0.5×` fire cooldowns, `0.6×` special cooldowns.
- **`glass-cannon` (`GLASS`):** `50%` starting HP, `1.5×` all weapon damage.
- **`world-surges` (`SURGES`):** At `450t` (`15s`), `900t` (`30s`), and `1350t` (`45s`), triggers deterministic arena-wide twists (*Supply Rain*, *Conveyor Reversal*, *Global EMP Flash*, or *Meteor Salvo*).
- **`parity-classic` (`CLASSIC`):** Restores exact Round 1 equal-hardware stats (`r=14, 100 HP, 145 px/s`, Standard Cannon, no specials).

### Animated Arena Hazards & Five Power-Ups

- **6 Symmetrical Seeded Arenas:** `Open Yard`, `Destructible Maze`, `Crossfire Pillars`, `Fog Labyrinth`, plus two Hazard Arenas: **`Reactor Foundry`** (central molten magma moat at `15 HP/s` + perimeter neon turbo conveyors at `75 px/s`) and **`Warp Nexus`** (2 paired cyan/magenta Warp Portals with `45t` warp immunity that teleport BOTH tanks and projectiles + central Voltaic EMP pulse floor on a `150t` / `5s` cycle dealing `12 HP/s` and `0.65×` speed).
- **5 Power-Ups (`src/core/powerups.js`, spawns every `180t` / `6s`, max `3` active):** **Nano-Repair** (`+95 HP` in Overdrive, `+30 HP` in Classic Parity), **Overdrive** (`6s` / `180t` of `+35%` dmg & `1.6×` ammo regen), **Aegis Dome** (`+40` overshield HP), **Turbo Core** (`5s` / `150t` of `+35%` move/turn speed, `+25%` turret slew & halves remaining special CD), and **Apex Star** (full ammo, resets special CD, empowers next shot with `+50%` dmg + shockwave).

---

## Round 3: Balance

Round 3 tuned hull HP pools (`255–460 HP`), added hull armor (`6%` Overclock, `5%` Aegis Bastion, `26%` Boss), rebalanced weapons/specials, extended FFA/BR time limits (`80s`/`85s`) and heals (`+95 HP` Nano-Repair, `+75 HP` BR Kill Siphon), upgraded Boss Raid lethality (`375×N HP`, `3.25×` dmg, `16`-bolt `2.4s` Enrage Nova), and improved all six strategies' mode/objective play.

Measured across `n = 60` seeded matches per mode rotating all 6 maps (`balance-before.json` → `balance-after.json`):

| Mode (`n=60`) | Median Length | `a-star` | `flow-field` | `monte-carlo` | `bayes-hunter` | `greedy-blitz` | `threat-minimax` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`ffa`** | `15.1s` → `57.2s` | `10%` → `17%` | `52%` → `13%` | `17%` → `20%` | `15%` → `25%` | `2%` → `10%` | `5%` → `15%` |
| **`koth`** | `60.0s` → `60.0s` | `33%` → `10%` | `37%` → `17%` | `8%` → `18%` | `8%` → `10%` | `13%` → `25%` | `0%` → `20%` |
| **`ctf`** | `60.0s` → `60.0s` | `30%` → `13%` | `30%` → `22%` | `3%` → `13%` | `5%` → `12%` | `32%` → `28%` | `0%` → `12%` |
| **`battle-royale`** | `22.6s` → `52.7s` | `18%` → `20%` | `32%` → `15%` | `33%` → `18%` | `5%` → `23%` | `8%` → `13%` | `3%` → `10%` |
| **`boss-raid`**\* | `10.2s` → `56.1s` | `10%` → `23%` | `28%` → `22%` | `12%` → `8%` | `7%` → `25%` | `35%` → `10%` | `8%` → `12%` |

- \*In **`boss-raid`**, Raiders vs. Boss win rate moved from **`100% / 0%`** to **`50% / 50%`**. Across all 5 modes, matches ending under `10s` dropped to **`0%`** (down from `17%` FFA, `5%` BR, `50%` Boss Raid), and **`100%`** of FFA/KOTH/CTF/BR matches (`93%` Boss Raid) now finish in the `30–90s` spectacle window.
- **Reproduce locally:**
  ```bash
  npm run balance -- --n 60
  ```
  *(Supports `--modes ffa,boss-raid` and `--out report.json` to save raw JSON.)*

### Round 3 UI & Spectator Additions

- **Focus / Fullscreen Mode (`F`):** Toggles full-viewport arena viewing with browser fullscreen support and a floating mini playback HUD (play/pause, speed cycle, tick clock, exit; `Esc` or `F` restores the full deck).
- **Bottom-Sheet Controls on Narrow Screens:** On narrow portrait viewports (`<=600px`, down to `344px` folded cover screens), match/mode/mutator controls dock inside a slide-up modal Bottom Sheet so the live canvas stays unobstructed above the fold.
- **Label Declutter (`src/ui/labelLayout.js`):** Caps simultaneous on-canvas callouts, fades non-focus/crowded Mind-Ray layers while prioritizing the spotlight and mode-aware leader tank, resolves pill collisions with pairwise relaxation, and draws neon leader lines back to anchors.
- **Vector Icon Helper (`src/ui/icons.js`):** Replaces all OS-dependent emoji glyphs with crisp inline SVG (`renderIcon`) and Canvas 2D (`drawCanvasIcon`) vector icons.
- **Registry-Driven Brain Lab (`src/ui/explainers.js`):** Dynamically generates every chassis, weapon, and special stat readout and normalized stat bar directly from `ARCHETYPE_REGISTRY`, `WEAPON_REGISTRY`, and `SPECIAL_REGISTRY` — zero hardcoded UI balance numbers.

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
- `F` — Toggle Fullscreen / Focus Mode (`Esc` exits Focus Mode or closes the mobile drawer)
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

# Multi-seed Elo circuit, 1v1 Round-Robin matrix, or 5-mode balance benchmark
npm run sim -- --mode ffa --seeds 16 --seed season-1
npm run sim -- --mode duel --seeds 2 --map destructible-maze
npm run balance -- --n 60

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
│   ├── sim.js                    # Headless CLI runner for all 5 modes & tournaments
│   └── balance.js                # Seeded multi-mode balance benchmark (npm run balance)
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
│       ├── styles.css            # OLED Cyber-Void hyper-neon CSS (344px–1440px, Bottom Sheet, Focus Mode)
│       ├── icons.js              # Crisp inline SVG & Canvas 2D vector icon helpers (zero emoji)
│       ├── labelLayout.js        # Collision-avoiding Mind-Ray label declutterer + leader lines
│       ├── glowAtlas.js          # Pre-baked 64x64 additive glow sprites (zero shadowBlur)
│       ├── silhouettes.js        # Proportional SVG archetype hull icon generator
│       ├── renderer.js           # Dirty-cached floor, silhouettes, FX pool, Kill-Cam, Banners
│       ├── mindRayRenderer.js    # Declarative paths/tiles/cones/rings/vectors/markers
│       ├── timeline.js           # Frame-cached scrubbable match session
│       ├── commentary.js         # Pure event-log -> play-by-play & highlight pins
│       ├── explainers.js         # Registry-driven Overdrive Archetype, Weapon & CS Lab profiles
│       ├── tournamentRunner.js   # Chunked non-blocking browser tournament runner
│       └── app.js                # UI controller, Kill-Cam pacing, Focus Mode, Bottom Sheet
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
     maxHp: 350,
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
3. **(Optional) Add custom silhouette & Brain Lab card:** Add a branch for your `hullShape` in [`src/ui/renderer.js`](src/ui/renderer.js) (`drawArchetypeChassisAndTurret`) and [`src/ui/silhouettes.js`](src/ui/silhouettes.js), and add a narrative profile to `ARCHETYPE_PROFILES` in [`src/ui/explainers.js`](src/ui/explainers.js) (numeric stats are pulled automatically from the core registries).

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

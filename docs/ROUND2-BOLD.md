# tankFlow: Mindfield — Round 2 Redesign Plan: **OVERDRIVE**

> **Catalyst:** Round 1 proved the glass-box thesis — crisp Mind-Ray overlays, deterministic 30 Hz physics, and zero-dependency execution — but played it too safe: identical rectangular chassis, muted dark-slate colors, one pea-shooter cannon, static cover, and a single FFA ruleset.
>
> **Round 2 Thesis ("OVERDRIVE"):** Unleash **hyper-asymmetric algorithmic warfare** inside an animated neon-void spectacle where every CS paradigm pilots a wildly distinct hull, fires a physics-bending weapon tailored to its math, triggers a signature cooldown ability, and battles across 5 game modes, interactive arena hazards, and seeded chaos mutators — while keeping **100% of Mindfield's soul**: live glass-box Mind-Ray thinking, bit-identical deterministic seeds, pure testable `src/core/`, zero npm dependencies, zero build step, and silky Canvas 2D performance on phones.
>
> *(Note: Round 1's strict equal-hardware setup survives as a one-click **`Classic Parity`** mutator for apples-to-apples CS classroom benchmarks, while **Overdrive Archetypes** becomes the bold headline default.)*

---

## 1. Per-Algorithm Tank Archetypes & Weaponized Mind-Rays

Every algorithmic fighter now has a physical body, silhouette, weapon mode, and special ability that **embody its mathematical paradigm**. Tank hitboxes span a dramatic **1.8× size range** (`radius 10.5px` dart vs. `19.0px` siege fortress; `28.0px` Boss Raid dreadnought).

### 1.1 The Six Overdrive Archetypes

#### 1. `A-Star` — **PATHBREAKER** *(Heuristic Graph Search → Geometric Ricochet Engineer)*
- **Chassis & Silhouette:** Compact angular diamond-wedge (`r = 13.5px`) with split front breaching prongs, glowing prism capacitor rails down a sleek rail-barrel, and animated cyan vertex pips at its 4 hull corners.
- **Signature Ammo — `Prism Ricochet` (`ricochet`):** Fires high-velocity faceted bolts (`500 px/s`) that **bank up to 3 times off indestructible steel walls**. Each bounce adds `+6` bonus damage (`20 → 26 → 32 → 38 dmg`) — rewarding geometric bank-shots! Deals `1.5×` breach damage (`30–57`) to destructible bricks.
- **Special Ability — `Waypoint Blink` (`CD: 240t / 8s`):** Instantly teleports up to `105px` (`~2.6 tiles`) forward along its A\* planned path onto the farthest walkable node (can blink *across* brick corners or through lethal crossfire, leaving a glowing cyan wireframe afterimage).
- **Weapon Mind-Ray:** Beyond its explored/frontier tile grid and planned route, A\* projects **live multi-bounce ray-trace polylines** (`style: 'ricochet'`) with glowing `B1` / `B2` reflection diamonds and a `BANK KILL!` marker when a 1- or 2-bounce corner shot intersects an enemy!

#### 2. `FlowField` — **SLIPSTREAM** *(Artificial Potential Fields → Hover-Skimmer Missile Swarm)*
- **Chassis & Silhouette:** Featherweight tri-wing delta hover-dart (`r = 10.5px` — smallest hitbox!) with no heavy treads; rides on glowing neon-lime rear thruster jets with twin swept seeker pods flanking a needle nose.
- **Signature Ammo — `Vector Seekers` (`homing`):** Launches **twin micro-missiles** at `±18°` offset (`340 px/s`, `13 dmg` each = `26` burst). Each missile runs a deterministic mini potential-field steering step (`turnRate: 2.9 rad/s` toward the nearest hostile in a `110°` forward cone, repelled slightly by steel edges) so salvos curve dramatically around cover!
- **Special Ability — `Repulsor Pulse` (`CD: 210t / 7s`):** Emits an instant `115px` potential-field shockwave that **reverses and hijacks enemy projectiles** (converting ownership to FlowField!) and shoves nearby tanks back with knockback impulse — weaponizing `−∇U` repulsion.
- **Weapon Mind-Ray:** Draws dual curved **predicted seeker splines** (`style: 'homing'`) arcing left/right around cover toward the target, plus a pulsing lime **Repulsor Ring** whenever incoming volleys enter deflection radius.

#### 3. `MonteCarlo` — **GAMBIT** *(Stochastic Rollouts → Chaos-Dice Flak Cruiser)*
- **Chassis & Silhouette:** Broad hexagonal casino-tech cruiser (`r = 15.0px`) with twin wide-bore scatter barrels, spinning holographic octahedron core atop the turret, and violet probability exhaust vents.
- **Signature Ammo — `Stochastic Flak` (`spread`):** Blasts a **5-pellet shotgun cone** (`±19°`, `440 px/s`, short-mid `ttl: 34t`, `9 dmg/pellet` = **`45 dmg` point-blank!**) with deterministic micro-jitter from its isolated weapon PRNG stream. **15% Jackpot Roll:** fires a blazing gold **7-pellet Crit-Cluster** (`63 max dmg`) with shrapnel pop at max range!
- **Special Ability — `Quantum Decoys` (`CD: 240t / 8s`):** Materializes **2 holographic moving Ghost Tanks** that follow MonteCarlo's #2 and #3 highest-EV rollout trajectories for `90t` (3s). Decoys appear as valid targets in enemy `visibleEnemies` (fooling GreedyBlitz and homing seekers!) and shatter into ultraviolet sparks + `FAKE!` pop on 1 hit.
- **Weapon Mind-Ray:** Overlays a translucent violet **expected-hit scatter cone** (`cones`) tagged with `E[DMG]: 31`, alongside its red-to-green rollout fan — and highlights the 2 decoy rollout branches in dashed electric gold when `Quantum Decoys` is primed.

#### 4. `BayesHunter` — **PHANTOM ORACLE** *(Bayesian Inference → Stealth Phase-Rail Sniper)*
- **Chassis & Silhouette:** Long, razor-slim recon strider (`r = 12.0px`) featuring an oversized split electromagnetic rail barrel extending well past its chassis, twin rear radar-dish fins, and glowing magenta optical array.
- **Signature Ammo — `Phase Rail-Beam` (`laser`):** Locks a thin scorching magenta telegraph line for **`10 ticks` (0.33s)** — giving agile bots a thrilling dodge window — then fires an **instantaneous piercing hitscan rail-beam** (`560px` range, `7px` wide, `36 dmg`). **Pierces 1 brick tile** (dealing `35` brick damage and continuing through at `27 dmg`!) and pierces multiple lined-up tanks; halts on steel.
- **Special Ability — `Sonar EMP Ping` (`CD: 270t / 9s`):** Fires a sweeping `420px` magenta sonar ring that **pierces fog-of-war** to spike its posterior belief grid to 100% on all foes in range, and hits enemies within `180px` with **`24 ticks` of EMP** (`-35%` turret slew, `+5t` fire delay, interrupts active charges).
- **Weapon Mind-Ray:** Combines its pulsing magenta **belief heatmap** with a **Wall-Piercing Sightline** (`style: 'beam'` — solid neon before brick, bright dashed line *through* brick to the posterior peak labeled `P=84% BLIND SNIPE`) plus a filling radial charge ring during the 10-tick lock-on.

#### 5. `GreedyBlitz` — **OVERCLOCK** *(Greedy Reflex → Nitro Twin-Vulcan Berserker)*
- **Chassis & Silhouette:** Wide armored street-brawler (`r = 16.0px`) with twin jagged front ramming tusks, dual parallel rotary Vulcan barrels that visibly alternate recoil, and roaring orange-gold rear turbo vents.
- **Signature Ammo — `Twin Plasma Vulcan` (`vulcan`):** Blistering full-auto alternating bolts (`470 px/s`, `11 dmg`, `5-tick` cooldown = **6 shots/sec**, `10-round` clip, fast `11t` regen, `±3°` alternating barrel spread, tiny `14px` thermal splash on brick). Unmatched close-range melting power if left unchecked.
- **Special Ability — `Nitro Siege-Ram` (`CD: 210t / 7s`):** Ignites a `30-tick` (`1.0s`) blazing plasma plow at **`1.75×` speed (`297 px/s`)**: **instantly pulverizes brick walls on chassis contact**, resists slows, and slams enemy hulls for **`28` ram damage + heavy knockback**. *(Rams into steel pillars emit giant spark showers + recoil stun — classic Greedy slapstick!)*
- **Weapon Mind-Ray:** Projects its blazing orange **target-lock laser**, a live **`MELT 1.4s`** TTK tag, and when `Nitro Siege-Ram` is armed, a pulsing wide **Ram-Corridor lane** (`cones`) highlighting every brick and wounded foe in its bulldoze path.

#### 6. `ThreatMinimax` — **AEGIS BASTION** *(Adversarial Minimax → Colossal Siege Artillery Fortress)*
- **Chassis & Silhouette:** Massive chamfered octagonal dreadnought (`r = 19.0px` — nearly 2× the diameter of FlowField!) with reactive side-armor skirts, heavy central mortar drum turret with hydraulic recoil struts, and glowing rear mine-drop hatch.
- **Signature Ammo — `Siege Mortar Arc` (`mortar`):** Lobs a high-arc ballistic shell **directly OVER steel and brick walls** to a targeted world coordinate (`110–420px` range, `24–36t` flight time). Projects a shrinking crimson impact telegraph ring (`46px` blast radius, `34` bullseye / `18` outer splash, damages bricks in blast). Lets Minimax bombard chokepoints from total cover!
- **Special Ability — `Proximity Mine Drop` (`CD: 240t / 8s`):** Drops an armed **Area-Denial Mine** (`18t` arming delay, `28px` trigger / `52px` blast radius, `32 dmg`, max `3` active per tank, `450t` lifetime, destructible by enemy fire) to seal flanking corners and objective zones.
- **Weapon Mind-Ray:** Combines crimson **Danger Corridors** and emerald **Safe Pockets** with glowing **parabolic mortar flight arcs** (`style: 'arc'`) ending in `MINIMAX TRAP` blast rings on predicted enemy escape tiles, plus dotted crimson **mine trigger rings** showing sealed choke routes.

---

### 1.2 Archetype Balance Table

| Archetype (Strategy) | Size `r` | HP | Speed (px/s) | Turn / Turret (rad/s) | Ammo / CD / Regen | Weapon Mode & Damage | Eff. Burst / Sust. DPS | Special Ability (CD) | Natural Counterplay (RPS) |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- | :---: | :--- | :--- |
| **Pathbreaker** (`A-Star`) | `13.5` | `105` | `152` | `3.9 / 5.8` | `5 / 14t / 22t` | **Prism Ricochet**: `20` (`+6`/bounce, max `38`, `3` bounces, `1.5×` brick) | `43–81 / 27–38` | **Waypoint Blink** `105px` (`8s`) | Crushes pillar campers & Minimax cover; pressured by FlowField open-field swarm |
| **Slipstream** (`FlowField`) | `10.5` | `78` | `198` | `5.6 / 6.8` | `6 / 13t / 24t` | **Vector Seekers**: `2×13` (`26` max) homing micro-missiles | `60 / 26–32` | **Repulsor Pulse** deflect + knockback (`7s`) | Dodges mortars/railguns & deflects Vulcan; fragile to MonteCarlo flak & bank shots |
| **Gambit** (`MonteCarlo`) | `15.0` | `112` | `142` | `3.7 / 5.2` | `4 / 18t / 26t` | **Stochastic Flak**: `5×9` (`45` max; 15% `7×9` Gold Crit) | `75 / 28–38` | **Quantum Decoys** 2× EV ghosts (`8s`) | Shreds FlowField & Greedy up close, baits Bayes; out-ranged by Mortar & Rail-Beam |
| **Phantom Oracle** (`BayesHunter`) | `12.0` | `88` | `158` | `4.1 / 4.6` | `3 / 28t* / 34t` | **Phase Rail-Beam**: `10t` charge → `36` hitscan (`27` thru 1 brick) | `36 / 26–31` | **Sonar EMP** `420px` reveal + `180px` slow (`9s`) | Punishes slow Minimax thru cover & owns Fog; vulnerable to Greedy rush & FlowField jukes |
| **Overclock** (`GreedyBlitz`) | `16.0` | `125` | `170` | `3.4 / 5.5` | `10 / 5t / 11t` | **Twin Vulcan**: `11` rapid bolts (`6/s`), `0.45×` rev speed | `66 / 30` | **Nitro Siege-Ram** `1.75×` spd + brick smash + `28` dmg (`7s`) | Deletes BayesHunter & A\* in open rushes; walks into Minimax mines & MonteCarlo flak |
| **Aegis Bastion** (`ThreatMinimax`) | `19.0` | `160` | `112` | `2.7 / 4.4` | `4 / 26t / 30t` | **Siege Mortar**: `34/18` AoE (`46px`) lobbed over walls | `39 / 34+ AoE` | **Proximity Mine** `32` dmg trap, max 3 (`8s`) | Dominates KOTH/endgames & walls off Greedy; big slow target for Bayes Rail & A\* banks |
| *Apex Boss* (`Boss Raid` mod) | `28.0` | `120×N` | `108` | `2.3 / 4.2` | `×2 / 0.75×` | Inherits host archetype weapon (`1.3×` scale) + **Phase 2 Nova** | High AoE | **Radial Bullet-Hell Nova** (`6s` <50% HP) | Requires 5-raider crossfire & flanking; deletes clustered raiders |

*\*BayesHunter's 28-tick cooldown begins after its 10-tick charge fires (38 ticks cycle at full charge).*

---

## 2. Visual Overhaul, Animated Arena & Phone Performance Budget

### 2.1 Hyper-Saturated Neon Void Palette

Shift from Round 1's conservative slate-navy (`#0a1224`) to an **OLED Cyber-Void (`#03030B`)** with deep ultraviolet grid lines (`rgba(110, 60, 255, 0.16)`) that gently pulse on shockwaves. Every archetype gets a high-voltage **3-stop neon ramp** so silhouettes, beams, and Mind-Rays pop off the screen even at `344px`:

| Entity / Element | Primary Neon (`100% sat`) | White-Hot Core | Ambient Halo | Accent / Secondary |
| :--- | :---: | :---: | :---: | :---: |
| **`A-Star` (Pathbreaker)** | `#00F5FF` Electric Cyan | `#E0FFFF` | `#0055FF` | `#66FFFF` Prism |
| **`FlowField` (Slipstream)** | `#39FF14` Acid Lime | `#EEFFDD` | `#00AA44` | `#CCFF00` Chartreuse |
| **`MonteCarlo` (Gambit)** | `#BF00FF` Hyper-Violet | `#F8DCFF` | `#6200EA` | `#FFD700` Jackpot Gold |
| **`BayesHunter` (Oracle)** | `#FF0099` Laser Magenta | `#FFE0F2` | `#AA0066` | `#FF66CC` Sonar Pink |
| **`GreedyBlitz` (Overclock)** | `#FF6A00` Solar Blaze | `#FFF5CC` | `#CC2200` | `#FFE100` Nitro Amber |
| **`ThreatMinimax` (Bastion)** | `#FF1744` Neon Scarlet | `#FFE0E6` | `#990022` | `#00FFB3` Safe Emerald |
| **Arena Hazards** | Lava `#FF3D00` / `#FFC400` | EMP `#00E5FF` / `#FFFF00` | Portal `#00F5FF` ↔ `#FF00E5` | Conveyor `#7C4DFF` |

### 2.2 Zero-Lag Glow & Bloom (Cheap Canvas 2D Techniques)

**Hard Rule: ZERO `ctx.shadowBlur` in the hot render loop.** `shadowBlur` kills mobile frame rates by running per-path Gaussian blurs. Instead:
1. **Pre-Baked Offscreen Glow Sprite Atlas (`src/ui/glowAtlas.js`):** At startup, generate a tiny offscreen canvas atlas of `64×64` radial soft-glow sprites (1 per archetype + white + hazard/pickup colors). Rendering neon bloom around tanks, bullets, mines, portals, and sparks is a single `ctx.drawImage()` under `ctx.globalCompositeOperation = 'lighter'` (additive blending) — **~15–25× faster than `shadowBlur`**.
2. **Dual-Pass Additive Laser Tubes:** For rail-beams, ricochet paths, and bullet trails, draw one wide soft stroke (`lineWidth: 9`, `alpha: 0.24`, `'lighter'`) followed by a razor-crisp white/tinted core (`lineWidth: 2.2`, `alpha: 0.96`). Instant bloom at `< 0.05ms`.
3. **Static Arena Offscreen Cache:** Render the deep obsidian base, grid, steel monoliths, and intact bricks onto a cached offscreen canvas. Only patch/redraw individual `40×40` tiles when a brick takes damage or shatters! Blitting the full arena each frame costs **1 `drawImage` (`< 0.2ms`)**.

### 2.3 Combat Juice, Explosions & Render-Only Kill-Cam Slow-Mo

- **Ring-Buffered Particle Engine (Zero GC Allocations):** Pre-allocated flat object pool (`max 200` on coarse/mobile, `max 420` desktop) supporting 5 particle archetypes:
  1. *Directional Spark Needles* (velocity-stretched neon streaks on hits & steel ricochets)
  2. *Spinning Brick Debris Shards* (4–6 polygonal rubble chunks with friction that settle into faint scorched rubble marks on the floor)
  3. *Additive Plasma Puffs* (expanding glow sprites on mortar/mine blasts & Vulcan bursts)
  4. *Tank Shatter Hulls* (on elimination: 6 spinning glowing chassis plates + dual concentric shockwaves + radial white flash + persistent neon scorch crater)
  5. *Tread / Plasma Ribbon Trails* (short ring-buffer exhaust ribbons behind every tank; roaring flame cone during GreedyBlitz `Nitro Siege-Ram`, cyan wireframe ghost on A\* `Waypoint Blink`).
- **Muzzle Flash & Barrel Recoil:** Multi-spike starburst + additive flash sprite; GreedyBlitz's Twin Vulcan alternates left/right barrel kick.
- **Spring-Pop Damage & Callout Numbers:** High-contrast outlined floating callouts scaled by impact: `-11`, `CRIT -54!`, `BANK ×2!`, `BLIND SNIPE!`, `DEFLECT!`, `RAM -28!`, `EMP!`, `SHIELD!`.
- **Directional Screen Shake:** Damped spring offset (`±3–9px`) + brief red/white rim flash on lethal blows and mortar blasts (automatically disabled when `prefers-reduced-motion: reduce`).
- **Dramatic Kill-Cam / Slow-Mo (100% Presentation-Only):**
  - Triggers on **First Blood**, **Final Kill**, **Boss Takedown**, **Multi-Kill**, or **Skill Kill** (2+ bounce bank kill / blind through-brick rail-snipe). Toggleable (`Kill-Cam: ON/OFF`).
  - **How it preserves determinism:** `sim.step()` never slows down. Instead, `app.js`'s rAF accumulator scales its tick consumption rate to **`0.22×` for `0.85s` wall-clock time**, while the renderer smoothly eases a Canvas 2D camera zoom (`1.0 → 1.38×`, clamped to arena bounds) onto the kill point, renders a crisp diagonal neon broadcast banner (`⚡ FIRST BLOOD • BANK SHOT!`), and animates explosion particles at full 60fps before snapping smoothly back to `1.0×`.

### 2.4 Animated Interactive Arena & Expanded Power-Ups

**New Dynamic Terrain Tiles (`src/core/maps.js` + `src/core/hazards.js`):**
- **`TILE_LAVA (3)` — Molten Plasma Pit:** Passable hazard; animated glowing magma ripples + rising embers; burns tanks inside for `15 dmg/sec` (`0.5/tick`). Projectiles fly safely over.
- **`TILE_CONVEYOR_N/E/S/W (4–7)` — Neon Turbo Belts:** Animated scrolling violet-cyan chevrons applying deterministic `+75 px/s` drift to tanks — enables drive-by slingshots and hilarious push-offs!
- **`TILE_EMP_FLOOR (8)` — Voltaic Pulse Grid:** Deterministic `150-tick` (`5s`) cycle: `90t` dormant → `30t` amber arc warning → `30t` live cyan-yellow electric discharge (`12 dmg/sec` + `0.65×` speed slow). Charge progress glows visibly inside each tile.
- **`TILE_TELEPORT_A / B (9, 10)` — Paired Warp Portals:** Swirling cyan/magenta ring vortexes; **warps BOTH tanks AND projectiles** to the paired exit tile preserving heading/velocity! Per-entity `45-tick` warp immunity prevents infinite ping-pong loops.
- **2 New Hazard Arenas (6 Total Presets):** Keep all 4 Round 1 maps (`Open Yard`, `Destructible Maze`, `Crossfire Pillars`, `Fog Labyrinth`) and add:
  - **`Reactor Foundry` (`reactor-foundry`):** Central magma moat with brick bridges + perimeter turbo conveyor speedway.
  - **`Warp Nexus` (`warp-nexus`):** 2 symmetrical Warp Portal pairs + central Voltaic EMP floor + angled steel ricochet baffles.

**5 Power-Up Pickups (`src/core/powerups.js`):**
1. **`heal` (Nano-Repair, emerald hex):** `+35 HP` instant restore.
2. **`overcharge` (Overdrive, gold bolt):** `6s` of `+35%` weapon damage + `1.6×` ammo regen.
3. **`shield` (Aegis Dome, electric blue octagon):** `+40` overshield HP (absorbs damage before hull HP; rendered as a translucent hexagonal energy shell).
4. **`haste` (Turbo Core, neon lime chevrons):** `5s` of `+35%` move/turn speed + halves remaining Special cooldown!
5. **`mega-ammo` (Apex Star, prismatic magenta-gold):** Full ammo refill + resets Special cooldown + empowers next shot (`+50%` dmg + shockwave)!

### 2.5 Phone Performance Budget (`60 FPS` Render / `30 Hz` Sim)

| Subsystem | Desktop Cap | Phone / Foldable Cap (`pointer: coarse`) | Target Budget / Frame |
| :--- | :---: | :---: | :---: |
| Canvas DPR Backing Store | `min(dpr, 2.5)` | `min(dpr, 2.0)` *(saves 55% pixel fill on 3× phones)* | — |
| Simulation Tick (`30 Hz` = every 2nd rAF) | 6 brains + hazards + modes | Same (bit-identical) | `< 3.5 ms` amortized (`< 1.8 ms/rAF`) |
| Static Floor/Wall Offscreen Blit | 1× `drawImage` + dirty brick patch | Same | `< 0.25 ms` |
| Animated Hazards & Power-Ups | Full shaders/pulses | Simplified 2-pass pulses | `< 1.0 ms` |
| Mind-Ray Underlay (Tiles/Paths/Cones) | All enabled | All enabled (batched paths) | `< 2.0 ms` |
| Entities, Silhouettes, Projectiles, Beams | Full detail + dual-pass glow | Full detail + glow atlas | `< 2.2 ms` |
| Particles + Debris Pool (Zero `shadowBlur`) | `420` pool cap | `200` pool cap | `< 1.4 ms` |
| HUD DOM Updates (dirty-checked) | `15 Hz` throttled | `10 Hz` throttled | `< 1.0 ms` |
| **Total Frame Budget (`16.6 ms` @ 60fps)** | — | — | **`~9.5 ms` peak (43% headroom)** |

---

## 3. Five Game Modes & Deterministic Mutators / Events

### 3.1 Five Core Game Modes (`src/core/modes.js`)

| Mode ID | Name | Core Rules & Pacing | Win Condition | Mode-Aware `obs.mode` Payload | How Brains Adapt |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`ffa`** | **Overdrive FFA** | 2–6 tanks battle; late tiebreaker storm begins at `T=1140` (`38s`). Full Overdrive archetypes + hazards + power-ups. | Last tank standing, or tiebreak (`HP → Kills → Dmg`) at `1800t`. | `{ id: 'ffa', phase, scores }` | Pure survival, flanking, pickup control, and matchup hunting. |
| **`koth`** | **King of the Hill** | Glowing `88px` Hill zone spawns at center and **shifts deterministically every `450t` (15s)** across 3 symmetric anchors. Uncontested hold = `+1 pt/tick`; contested (2+ tanks) = `0`. Eliminated bots **respawn after `90t` (3s)** with `30t` spawn-shield. | First to **`600 pts`** (20s control) or highest score at `1800t`. | `{ id: 'koth', hill: { x, y, radius, ownerId, contested, nextShiftTick, nextPos }, scores, targetScore: 600 }` | A\* breaches shortcuts to the next hill; ThreatMinimax mines hill approaches & lobs mortars onto holders; FlowField orbits inside rim; GreedyBlitz dives the hill leader. |
| **`ctf`** | **Capture the Core** | Deterministic **2-Team Split** (`Cyan` vs `Crimson`, friendly fire OFF). Each side has a glowing Energy Core at West/East base. Touch enemy core to carry (`-15%` move speed, glowing beacon); return to own base while own core is home to score! Dropped cores auto-return after `180t` or instantly on ally touch. `90t` respawn. | First team to **`3 Captures`** or highest captures (tiebreak: carrier progress → kills) at `1800t`. | `{ id: 'ctf', myTeam, enemyTeam, myBase, enemyBase, cores: [...], teamScores, capturesToWin: 3 }` | Fast FlowField/A\* act as runners; ThreatMinimax guards base with mines; `visibleEnemies` auto-excludes allies while `visibleAllies` lets bots escort carriers! |
| **`battle-royale`** | **Battle Royale** | 1 life (no respawns). Starts at `2` ammo. **Multi-Phase Drifting Storm** begins at `T=240` (`8s`) with a **seed-shifted off-center final circle** (3 shrink waves). **Supply Drop Crates** telegraph & drop every `240t` (`shield` + `mega-ammo`). **Kill Siphon:** every KO restores `+25 HP` & full ammo! | Last tank alive as safe zone collapses to `0px`. | `{ id: 'battle-royale', stormPhase, nextCenter, nextRadius, nextShrinkTick, supplyDrops: [...] }` | A\* & MonteCarlo rotate early toward `nextCenter`; GreedyBlitz chases Supply Drops & Kill Siphons; BayesHunter ambushes storm choke edges. |
| **`boss-raid`** | **Boss Raid (1v5)** | One chosen/seeded entrant pilots the **Apex Overlord Boss** (`r=28`, `HP = 120 × raiders`, `15%` armor, host archetype's supercharged weapon). At **`<50% HP`**, Boss enters **Phase 2 ENRAGE** (unlocks 12-bolt Radial Bullet-Hell Nova every `6s` + crimson overdrive aura). The 5 Raiders share `teamId: 'raiders'` (friendly fire OFF) with **2 lives each** (`120t` respawn). | Raiders win when Boss hits `0 HP`; Boss wins if all Raiders lose all lives or Boss survives `2100t` (`70s`). | `{ id: 'boss-raid', role: 'boss' \| 'raider', bossId, bossHp, bossMaxHp, bossPhase, raiderLivesRemaining, novaCooldown }` | Raiders encircle & flank the Boss without shooting allies (Mind-Ray shows coordinated crossfire angles); Boss AI prioritizes low-life raiders & triggers Enrage Novas when surrounded! |

### 3.2 Deterministic Mutators & World Events (`src/core/mutators.js`)

Mutators are stackable rule modifiers (0–3 active, or **`Chaos Roll`** deterministically picks 2 from the seed). Every random coordinate/event pulls from `streamDeriver.derive('__mutators__', tick)`:

1. **`low-gravity-shells` ("Low-G Ricochet"):** All non-beam projectiles move `0.72×` speed, gain `+2` extra wall bounces, gentle sinusoidal drift, and `1.5×` TTL — instant neon bullet-hell pinball.
2. **`hyper-turbo` ("2× Overdrive"):** Tank speed `1.5×`, turn/turret `1.4×`, projectile speed `1.35×`, cooldowns `0.75×`.
3. **`dense-fog` ("Blackout Radar"):** Forces tight `210px` radar radius on any map.
4. **`meteor-shower` ("Orbital Meteors"):** Every `150t` (5s), 2–4 deterministic meteors telegraph glowing impact circles (`obs.arena.telegraphs`) for `45t` (1.5s), then detonate (`40` AoE dmg, `52px` radius, shatters bricks, spawns brief lava scorch).
5. **`ammo-frenzy` ("Ammo Frenzy"):** `3×` ammo regen, `0.5×` fire cooldowns, `0.6×` special ability cooldowns.
6. **`glass-cannon` ("Glass Cannon"):** All tanks start at `50% maxHp`, all weapon damage `1.5×` — explosive 12–20s highlight clips.
7. **`parity-classic` ("Classic Parity"):** Overrides all tanks to identical Round 1 baseline stats (`r=14, 100 HP, 145 px/s`, standard cannon, no specials) for strict CS parity benchmarking.

**Deterministic World Surges (`world-surges` mutator, optional or auto in Chaos Roll):** At ticks `450`, `900`, and `1350`, fires a deterministic arena-wide twist — *Supply Rain* (3 power-ups drop), *Conveyor Reversal*, *Global EMP Flash*, or *Meteor Salvo* — announced in Play-by-Play and a brief canvas HUD banner.

---

## 4. Architecture Changes (`src/core/`), Determinism & Strategy Compatibility

### 4.1 Pure Data-Driven Module Layout

```mermaid
flowchart LR
    subgraph PURE["Pure Deterministic Core (Zero DOM / Zero Math.random / Node + Browser)"]
        REG["Data Registries: archetypes.js · weapons.js · modes.js · mutators.js · powerups.js"]
        MAPS["maps.js + hazards.js (Lava, Conveyors, EMP, Portals, Debris)"]
        ENG["engine.js (30 Hz Tick, Isolated PRNG Streams, Rolling StateHash)"]
        PHY["physics.js (Variable-Radius Collisions, Ricochet/Homing/Beam/Mortar/Mines)"]
        STR["src/strategies/ (6 Mode+Weapon Aware Brains + Legacy Compat)"]
        REG --> ENG
        MAPS --> ENG
        ENG <--> PHY
        ENG <-->|"Extended TankObservation / TankAction + MindRay"| STR
    end

    subgraph UI["Presentation-Only Layer (Zero Feedback Into Sim)"]
        APP["app.js (Kill-Cam Slow-Mo Accumulator, Mode/Mutator Pickers)"]
        ATLAS["glowAtlas.js (Pre-baked Additive Sprites)"]
        REND["renderer.js + mindRayRenderer.js (Static Floor Cache, Silhouettes, FX Pool)"]
        APP -->|"Immutable Snapshot + Overlays"| REND
        ATLAS --> REND
    end

    ENG --> APP
```

**New files in `src/core/` (all zero-DOM ES modules):**
- `src/core/archetypes.js` — `ARCHETYPE_REGISTRY` + `getArchetype(strategyId, options)` (returns immutable chassis spec, palette, weaponId, specialId; falls back cleanly to `'standard'` for unknown custom bots or when `parity-classic` is active; provides `applyBossModifier()`).
- `src/core/weapons.js` — `WEAPON_REGISTRY` & `SPECIAL_REGISTRY` + pure firing/stepping helpers (`fireWeapon`, `triggerSpecial`, `stepBeams`, `stepMortars`, `stepMines`, `stepDecoys`).
- `src/core/modes.js` — `MODE_REGISTRY` (`ffa`, `koth`, `ctf`, `battle-royale`, `boss-raid`), each exporting `{ meta, initState, step, buildObservation, checkVictory, computePlacements }`.
- `src/core/mutators.js` — `MUTATOR_REGISTRY` + `resolveActiveMutators(seed, mutatorIds)` + `applyChassisMutators()` + `stepMutatorEvents()`.
- `src/core/powerups.js` — `POWERUP_REGISTRY` (`heal`, `overcharge`, `shield`, `haste`, `mega-ammo`) + deterministic weighted picker & effect applicator.
- `src/core/hazards.js` — Pure tile hazard steppers (Lava burn, Conveyor velocity push, Voltaic EMP cycle, Warp Portal tank & projectile teleportation with cooldown map).
- **Updated core modules:** `constants.js` (new tile enums + extended JSDoc types), `maps.js` (6 presets + hazard layers), `action.js` (sanitizes `useSpecial`, `targetPoint`), `physics.js` (per-tank `tank.radius`, variable stats, knockback impulses, swept ricochet/beam/homing/mortar/mine/decoy collisions), `hash.js` (hashes all new dynamic world state, still strictly excluding `overlays`), `replay.js` (adds `mode`, `mut`, `boss`, `parity` URL params with full Round 1 backward compatibility), `engine.js` (orchestrates the clean 11-phase fixed-tick pipeline).

### 4.2 Determinism Guarantees

1. **Non-Interfering Isolated PRNG Sub-Streams** (all derived via `createStreamDeriver(seed)`):
   - `'map:' + mapId` (tick `0`) → deterministic arena, hazards, portal pairs
   - `'__world__'` (per `tick`) → power-up spawns & fallback jitter
   - `'__mode__'` (per `tick`) → KOTH hill shifts, BR storm center drift & drops, Boss Raid patterns
   - `'__mutators__'` (per `tick`) → Chaos Roll selection, meteor coordinates, World Surges
   - `'weapon:' + tank.id` (per `tick`) → stochastic flak spread & Gold Jackpot crit rolls (completely isolated from strategy `decide()` RNG!)
   - `tank.id` (per `tick`) → strategy `decide(obs, rng)` stream (100% isolated per tank)
2. **Strict Canonical Iteration:** All arrays (`tanks`, `projectiles`, `mines`, `decoys`, `telegraphs`) are processed in canonical ID order (`tank.id` sorted; numeric entity IDs strictly monotonic).
3. **One-Way Presentation Boundary:** Particles, brick debris shards, glow sprites, screen shake, `fxRng`, and Kill-Cam slow-mo live exclusively in `src/ui/`. Slow-mo only scales wall-clock `accumulator` pacing in `app.js` — `sim.step()` always advances fixed `dt = 1/30`.
4. **Overlay Hash Parity:** `hash.js` never touches `action.debug` / `overlays`. Turning Mind-Ray on or off produces bit-identical state hashes across all 5 modes and all 7 mutators.

### 4.3 Backward-Compatible `Strategy` Contract Extension

Existing Round 1 strategies (and external user bots) continue running with **zero code changes and zero faults**:

- **`TankObservation` (purely additive fields):**
  - `self` adds `{ radius, maxSpeed, turnRate, turretRate, archetypeId, weaponId, weaponSpec, chargeProgress, shield, maxShield, specialId, specialCooldown, specialMaxCooldown, empTicks, hasteTicks, ramTicks, teamId, isBoss, lives, carryingCore }`.
  - `arena` adds `{ hazards: { portals, empPhase, empTicksLeft }, telegraphs: [{ x, y, radius, ticksLeft, kind }] }`.
  - Top-level adds `{ visibleAllies, mines, mode, activeMutators }`.
  - `visibleEnemies` filters out same-`teamId` allies automatically (so legacy bots never friendly-fire in CTF or Boss Raid!) and includes enemy Quantum Decoys seamlessly.
- **`TankAction` (purely additive optional fields, clamped in `sanitizeAction`):**
  - `useSpecial?: boolean` (default `false`)
  - `targetPoint?: { x: number, y: number } | null` (clamped inside arena; if omitted on `mortar` or `blink`, engine auto-projects a safe point along `turretAngle`!)
- **`MindRayOverlay` (additive optional primitives):**
  - `paths[].style` extends `'planned' | 'ghost' | 'orbit'` with `'ricochet' | 'homing' | 'arc' | 'beam'`.
  - Optional `cones?: { x, y, angle, spread, radius, label? }[]` and `rings?: { x, y, radius, kind: 'blast' | 'repulsor' | 'mine' | 'sonar' | 'objective' }[]`.

---

## 5. UI Overhaul & Foldable / Mobile Engineering Constraints

### 5.1 New Broadcast Controls & Archetype Cards

- **Quick Mode Strip:** Instant 1-tap pill selector (`FFA`, `KOTH`, `CTF`, `BR`, `BOSS`) with colored mode badges and dynamic **Boss Selector** (shown only when `BOSS` is active).
- **Mutator Picker Popover + Active Chips:** Multi-select toggle chips for all 7 mutators + `🎲 Chaos Roll` button + `⚖ Classic Parity` quick toggle. Active mutators display as glowing micro-pills on the stage telemetry bar.
- **Scoreboard → Archetype Tactical Cards:** Each fighter row upgrades into a high-contrast card showing:
  - Neon archetype color bar + procedural mini **hull silhouette icon** (visually scaling small → giant!)
  - Codename + Weapon badge (`RICOCHET`, `SEEKERS`, `FLAK`, `RAIL`, `VULCAN`, `MORTAR`)
  - Dual **HP + Aegis Shield** meter, ammo pips, and a live **Special Ability Charge Bar** (`BLINK RDY`, `RAM 2.4s`, `EMP RDY`)
  - Mode-aware score pill (KOTH points, CTF core carrier icon, Boss HP bar, Raider lives) + Mind-Ray toggle.
- **Brain Lab → Archetype Showcase:** Upgraded cards featuring large hyper-neon silhouette previews, 4 stat bars (Size, Armor, Speed, Burst), Signature Weapon + Special Ability panels, CS formula, and Weapon Mind-Ray legend.
- **Broadcast Extras:** `Kill-Cam: ON/OFF` toggle in playback deck; live **Boss Health Bar** header banner during Boss Raid; **Team Scoreboard Banner** (`CYAN 2 — 1 CRIMSON`) during CTF; **Tournament Tab** gains Mode & Mutator dropdowns so Elo benchmarks run in any ruleset.

### 5.2 Strict Foldable & Mobile Layout Guarantees

| Constraint | Target Specification | Concrete Implementation Strategy |
| :--- | :--- | :--- |
| **Folded Cover Screen (`344×882`)** | Zero horizontal overflow (`scrollWidth <= 344`), canvas visible immediately above fold | Compact 1-row topbar (`Brand + ⚙ Settings + Share`), horizontal scrollable `Mode` pill strip with `min-width: 0`, all secondary selectors (Map, Seed, Mutators, Fog, Roster, Boss) inside the collapsible `⚙ Settings` 2-col CSS grid drawer; telemetry bar hides hash & wraps cleanly. |
| **Unfolded Inner Screen (`1104×884`)** | Balanced broadcast layout with canvas + sidebar visible simultaneously | 2-column CSS grid (`minmax(0, 1fr) 316px`), canvas height capped via `min(100%, calc((100dvh - 215px) * 1.5))`, compact Archetype Cards with `overflow-y: auto` on scoreboard so nothing pushes controls off-screen. |
| **Touch Targets (`>= 44px`)** | Every interactive control `>= 44×44px` on touch/mobile | Under `@media (pointer: coarse), (max-width: 720px)`, enforce `min-height: 44px` on `.btn`, `.nav-tab`, `.mode-pill`, `.speed-btn`, `.mini-btn`, `.mr-chip`, `.mutator-chip`, `.input-ctrl`, and a `44px` hit-area timeline slider thumb (fixing Round 1's `32px` compact buttons). |
| **DPR-Sharp Canvas** | Razor sharp at `1×–3×` without mobile GPU lag | `ResizeObserver` tracks exact CSS rect, backs `<canvas>` at `Math.min(dpr, isCoarse ? 2 : 2.5)`, renders in logical `960×640` with `getCompactLabelScale()` scaling labels smoothly when CSS width `< 520px`. |
| **Zero Console Errors** | `0` runtime errors/warnings across all modes, scrubs & resizes | Defensive snapshot guards for optional mode/mutator/hazard fields, clean FX/camera reset on rapid mode switch or timeline seek, and automated headless browser smoke check. |

---

## 6. Test Plan (`node:test`) & 2-Build-Run Implementation Plan

### 6.1 Native `node:test` Verification Suite

All 7 Round 1 test suites remain green (testing both Overdrive default and `parityMode: true`), plus **5 new deterministic suites**:

1. **`test/archetypes-weapons.test.js`**
   - Verifies all 6 archetype stats/radii/variable circle-vs-circle and circle-vs-wall separation (small `10.5px` vs giant `19px` hulls).
   - Verifies each weapon: `ricochet` steel reflections + bounce damage scaling (`20→26→32→38`); `homing` angular turn toward target; `spread` 5-pellet cone + deterministic 15% Gold Jackpot; `laser` 10-tick charge + 1-brick pierce + steel block; `vulcan` 5-tick rapid cycle; `mortar` flight *over* steel walls + AoE falloff.
   - Verifies all 6 Specials: `blink` never teleports inside steel/OOB; `repulsor` flips projectile `ownerId` + velocity; `decoy` spawns 2 ghosts that pop on 1 hit; `sonar-emp` reveals through fog & applies EMP slow; `nitro-ram` shatters bricks on contact & deals ram damage; `mine-drop` arms after `18t`, detonates on proximity, enforces max-3 cap.
2. **`test/hazards-powerups.test.js`**
   - Verifies Lava damage ticks, Conveyor deterministic velocity push, Voltaic EMP periodic phase transitions, Warp Portal teleportation for both tanks & projectiles + `45t` cooldown preventing infinite loops, and all 5 power-ups (`shield` absorbs before HP, `haste` boosts speed & halves special CD, `mega-ammo` supercharges next shot).
3. **`test/modes.test.js`**
   - Exercises all 5 modes (`ffa`, `koth`, `ctf`, `battle-royale`, `boss-raid`) to completion: KOTH scoring/contesting/hill-shift/respawn; CTF team split, zero friendly-fire, core steal/drop/return/3-capture win; Battle Royale drifting storm, supply drops, kill-siphon; Boss Raid Boss scaling, Phase 2 Enrage Nova `<50% HP`, raider lives, and both Boss-win & Raider-win endings.
4. **`test/mutators.test.js`**
   - Tests all 7 mutators solo & stacked, deterministic `Chaos Roll`, Meteor Shower telegraph-to-impact damage & brick destruction, World Surges, `parity-classic` exact Round 1 stat restoration, and URL replay hash round-trips (`encodeMatchConfig` ↔ `decodeMatchConfig`) for modes, mutators, and boss selection.
5. **`test/determinism.test.js` & `test/strategies.test.js` (Expanded)**
   - Bit-identical rolling `stateHash` across every mode + mutator combo; `collectDebug` on/off hash parity with new weapon/cone/ring overlays; PRNG stream isolation (MonteCarlo flak rolls never perturb opponent RNG or pickup RNG); legacy Round 1 strategy (omitting `useSpecial`/`targetPoint`) runs with `0` faults; pure-core AST/regex check confirms zero DOM/`Math.random`/`Date.now`; 6-brain Overdrive + Meteor Shower stays `< 10 ms/tick`.

---

### 6.2 Implementation Order (Split into 2 Build Runs)

#### Build Run 1 — Pure Core Overdrive, 6 Weaponized Brains & Full `node:test` Proof
*Deliverable: Complete headless-runnable, 100% deterministic Round 2 engine, all 6 upgraded brains, CLI support, and full passing `node:test` suite.*

1. **Core Registries (`src/core/`):** Create `archetypes.js`, `weapons.js`, `powerups.js`, `hazards.js`, `mutators.js`, `modes.js`; extend `constants.js` and `action.js`.
2. **Arenas & Physics:** Upgrade `maps.js` (new tile enums + `reactor-foundry` & `warp-nexus`), `physics.js` (variable tank radii, knockback, ricochet/homing/flak/laser/vulcan/mortar/mine/decoy/special resolvers, tile hazards), `hash.js`, `replay.js`, and `engine.js` (11-phase fixed-tick loop + isolated PRNG sub-streams).
3. **Mode- & Weapon-Aware Strategies (`src/strategies/`):** Extend `common.js` (ricochet solver, hazard avoidance, mode-objective selector, special triggers) and upgrade all 6 brains (`aStar`, `flowField`, `monteCarlo`, `bayesHunter`, `greedyBlitz`, `threatMinimax`) with weapon mastery, special usage, mode awareness, and Weapon Mind-Ray overlays.
4. **Tournament & CLI (`src/tournament/`, `scripts/sim.js`):** Pass `gameMode`, `mutators`, `bossStrategy`, and `parity` cleanly through tournament runner and CLI flags.
5. **Gate 1 Verification:** Run `npm test` (all 12 test suites green, 0 faults, 100% hash determinism, `< 10 ms/tick`) + smoke-run every mode via `npm run sim`.

#### Build Run 2 — Hyper-Neon Visual Spectacle, Kill-Cam Slow-Mo, Responsive UI & Mobile QA
*Deliverable: Full Overdrive browser broadcast app, zero-lag glow & particle FX, interactive mode/mutator controls, Archetype Cards, and verified phone/foldable layout.*

1. **Zero-Lag Neon Renderer (`src/ui/glowAtlas.js`, `src/ui/renderer.js`):** Implement OLED obsidian floor & offscreen tile cache, pre-baked additive glow sprite atlas (zero `shadowBlur`), animated Lava/Conveyor/EMP/Portal tiles, 6 bespoke chassis silhouettes + Boss Dreadnought, all weapon/beam/mortar/mine/decoy FX, ring-buffered particles & brick debris, tread/plasma trails, spring damage numbers, directional screen shake, and Kill-Cam camera zoom + broadcast banner.
2. **Weapon Mind-Ray Renderer (`src/ui/mindRayRenderer.js`):** Add `ricochet` bank lines, `homing` curved splines, `arc` mortar trajectories, `beam` wall-pierce sightlines, `cones` (flak/ram/sonar), and `rings` (blast/repulsor/mine/hill).
3. **Commentary & Brain Lab (`src/ui/commentary.js`, `src/ui/explainers.js`):** Add play-by-play callouts for skill kills (Bank Kills, Blind Snipes, Nitro Smashes, Deflections, Core Captures, Boss Enrage, Meteor KOs) and full Archetype Weapon/Special Lab specs.
4. **Controls, Archetype Cards & Mobile Polish (`index.html`, `src/ui/app.js`, `src/ui/styles.css`):** Wire Mode strip, Mutator drawer, Boss picker, Kill-Cam render-only slow-mo accumulator, Archetype Cards in Scoreboard & Brain Lab, Tournament mode/mutator selectors, `>=44px` touch targets, `344×882` cover & `1104×884` foldable responsive grids.
5. **Gate 2 Verification:** Re-run `npm test` + browser verification at Desktop (`1440×900`), Foldable Inner (`1104×884`), and Cover (`344×882`): confirm **0 console errors**, **0 horizontal overflow**, **`>=44px` touch targets**, **DPR-sharp canvas**, and smooth 60fps Kill-Cam / scrubbing across all 5 modes.

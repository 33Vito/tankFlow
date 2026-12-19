# TankFlow · Glass Box Arena

**A spectator sport for algorithms. Every tank has to show its work.**

Seven tanks, seven ways of thinking: A\* search, a finite-state machine, potential fields, minimax, an evolved utility AI, an emotion model, and a random baseline.
**v2 goes loud**: every brain drives its own neon tank (size, speed, armour, HP) with a signature weapon that matches how it thinks: ricochet rail, scattergun, swarm missiles, charge lance, mortar, flamethrower, chaos cannon. Add destructible crates, EMPs, King of the Hill, Boss rush, battle royale, 8-tank free-for-alls, play-money bets, a kill-cam, and a **Pilot** mode where *you* take on the algorithms with a touch joystick.
They fight in a deterministic, seeded arena. The twist is that **each brain must publish a *Thought* with every decision**: an intent sentence plus whatever structure it has (a planned path, the options it scored, force vectors, predicted futures, moods). The arena draws those Thoughts live, and a commentator turns them into play-by-play and teaching moments ("*Magnet is stuck: the pull toward the enemy and the push from the wall cancel out. That's a local minimum.*").

![Arena v2: 7-way free-for-all](docs/screenshot-v2-arena-desktop.png)

> Why this exists, who it is for, and where it could go: **[docs/VISION.md](docs/VISION.md)**.

## opus-combined: the best of the four prototypes

This branch is the Glass Box Arena (`tankflow/opus`) with the strongest ideas from the other three prototypes ported onto it. See **[docs/COMBINED.md](docs/COMBINED.md)** for what came from where and what was left out.

- **Ecology tab** (from `tankflow/astra`): the brains are species. Every generation each pair duels on fresh seeded maps, the results build a payoff matrix, and replicator dynamics grow the brains that beat whatever is common. Shock the rules mid-season, forecast who grows next, click a matrix cell to watch the duel. Rock-paper-scissors cycles, extinctions and comebacks are called out in the feed.
- **Mutators** (from `tankflow/neon`): Turbo, Ammo frenzy, Low-G shells (cannon shells bounce), Glass armour and Meteors (telegraphed strikes that every brain's dodge logic reads). Stack any number on top of any mode, or press 🎰 Chaos roll. Available in the Arena, the League, `npm run balance -- --mut fog,meteors` and as Ecology shocks.
- **Fog of war** (from `tankflow/grok`, merged with neon's Blackout): brains only see rivals within 5 tiles or right after they fire. Otherwise they get the last known position and chase a ghost, which the arena draws as a dashed `?`.
- **Balance gate** (from `tankflow/grok`): a test fails if any brain drops below 35% or climbs above 75% in the duel league, or if the random baseline climbs above 20%.

Links carry mutators too: `#/arena?seed=42&mut=fog,meteors`, `#/ecology?seed=1042`.

| Ecology | Fog of war + Meteors |
|---|---|
| <img src="docs/screenshot-combined-ecology.png" width="420"> | <img src="docs/screenshot-combined-fog.png" width="420"> |

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173 (hot reload)
npm test             # engine, weapons, modes, brains, league, commentator, evolution, pilot, render-only checks
npm run build        # typecheck + single-file build → dist/index.html
open dist/index.html # works straight from disk (file://), no server, no network, no keys
npx serve dist       # ...or serve it
npm run sim          # headless league: all brains, 1v1 round robin, 4 seeds
npm run evolve       # headless Evolution Lab: evolves Darwin's genome
npm run balance      # duel league + head-to-head matrix (--seeds N, --rules koth|boss|...)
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

- **Pilot** on a phone: a virtual joystick under the arena, a big FIRE button, and touch-and-hold on the arena to aim and fire.
- **Folded / narrow (< 900 px)**: the arena fills the width. Under it are a scrubber, large transport buttons, and a tabbed panel (**Minds · Commentary · Moments**). Setup and overlay toggles collapse behind **⚙ Setup** and **👁**. Tap a tank to focus it: its mind card jumps to the top of the Minds tab. Long-press a lineup chip to add a clone.
- **Unfolded (≈ 720–900 px)**: same, but with a bigger arena and two columns of mind cards. From 900 px the minds move into a side column; desktop (≥ 1200 px) keeps the original three-column layout.
- The League tables and Lab charts scroll sideways inside their own cards when they don't fit.

| Folded (384×854) | Unfolded (840×900) | Pilot, folded |
|---|---|---|
| <img src="docs/screenshot-v2-arena-folded.png" width="220"> | <img src="docs/screenshot-v2-arena-unfolded.png" width="360"> | <img src="docs/screenshot-v2-pilot-folded.png" width="220"> |

## v2: chassis and weapons

Each algorithm's weapon matches its way of thinking, and each one shows its work with its own overlay. All numbers live in `src/engine/weapons.ts` (tiles, ticks; 30 ticks = 1 s).

| Brain | Chassis (hitbox ⌀ · speed · HP · frontal armour) | Weapon | Why it fits / what you see |
|---|---|---|---|
| **Ariadne** (A\*) | **Pathfinder**: 0.60 · 2.7 t/s · 95 · none | **Ricochet rail**: fast slugs, 2 wall bounces | Search again: it ray-traces 72 angles for **bank shots** around corners and draws the bounce path |
| **Sentinel** (FSM) | **Bulwark**: 0.92 · 2.0 t/s · 125 · 30% | **Scattergun**: 5 pellets, 20° cone, short range | New states **BRACE** (turn the armoured nose into incoming fire) and **GRAB** |
| **Magnet** (potential fields) | **Tesla**: 0.72 · 2.3 t/s · 100 · none | **Swarm missiles**: slow, homing, small splash | The missiles are little potential fields themselves |
| **Oracle** (minimax) | **Seer**: 0.68 · 2.2 t/s · 90 · 10% | **Charge lance**: 0.5 s telegraphed charge, then a hitscan beam | Its search horizon *is* the charge time; the mind card draws the whole **minimax tree** |
| **Darwin** (evolved utility) | **Mutant**: 0.72 · 2.2 t/s · 90 · none | **Mortar**: lobs over walls, 2.5–10 tiles, splash, landing ring telegraphed | Re-evolved for v2 (new "hill" gene); no direct fire at all |
| **Vendetta** (emotions) | **Berserker**: 0.80 · 2.7 t/s · 130 · 30% | **Flamethrower**: 2.5-tile stream | Anger closes the distance; fear makes it flee |
| **Monkey** (random) | **Junker**: 0.76 · 2.1 t/s · 90 · none | **Chaos cannon**: every shot is a random weapon | Still chance level |

Arena objects: **crates** (destructible cover; every brain's map updates when one breaks), **repair kits**, and **EMP pickups** that jam nearby enemy brains for ~2 s (no Thought, no shots; their overlay turns to static).
Procedural map families from the seed: blocks, pillars, maze, fortress, islands, open. Each family has its own neon palette (Synthwave, Glacier, Toxic, Magma, Acid sunset, Gold rush).
The **Classic (v1)** preset puts everyone back in the identical v1 tank with the cannon.

### Balance (v2)

v1's Darwin won 96% of its duels. v2 duel league (`npm run balance`: 6 seeds, 252 duels, sides swapped, all by elimination):

```
          Ariadne Sentine  Magnet  Oracle  Darwin Vendett  Monkey    WIN%
 Ariadne        ·     100      25      42      25      75     100     61%
 Sentine        0       ·      75      58      33      58     100     54%
  Magnet       75      25       ·      50      50      50     100     58%
  Oracle       58      42      50       ·      58      67     100     63%
  Darwin       75      67      50      42       ·       0     100     56%
 Vendett       25      42      50      33     100       ·     100     58%
  Monkey        0       0       0       0       0       0       ·      0%
```

Every real brain lands between 54% and 63%, and the matchups are rock-paper-scissors rather than a ladder. Ariadne's rail beats Sentinel's armour 12–0, Sentinel out-brawls Magnet, Vendetta's flamer roasts Darwin's mortar, and Darwin out-ranges Ariadne. A test (`Balance smoke test`) keeps every real brain between 30% and 80% and Monkey under 10%.

## Effects (render-only)

Neon glow sprites (additive, pre-rendered: no per-frame `shadowBlur`), muzzle flashes, tracers, missile smoke trails, mortar arcs with ground shadows, flame streams, laser charge telegraphs, ricochet sparks, crate debris, EMP shockwaves, explosions with debris and smoke, scorch decals, floating damage numbers, screen shake, flashes, **hit-stop** on kills and a **kill-cam** (slow-mo, punch-in and letterbox) on the final blow. Tanks and bullets are interpolated between ticks, so slow-mo stays smooth.
None of it touches the simulation. Particles are a capped pool (700) whose randomness comes from a hash of (tick, id), so a replay looks the same every time, and a test renders whole matches and checks that the recording and the result hash don't change.
**Motion FX** (shake, flashes, hit-stop, kill-cam) defaults to off when the OS asks for `prefers-reduced-motion`. You can toggle it under the 👁 overlay menu, and the choice is remembered.

## Five modes

| Mode | What you see | What it teaches |
|---|---|---|
| **Arena** | One live match of 2–8 tanks (⚔ *All 7 FFA* in one tap) under any of 11 rule sets: Deathmatch, King of the Hill, Boss rush (the first brain becomes a Titan vs everyone), Battle royale, Labyrinth, Crate island, Open field, Glass cannon, Blitz, No zone, Classic v1. Bet play-money 🪙 on the winner before kick-off (pays ×N, kept in localStorage). Overlays for paths, aim points, force vectors and minimax "ghosts". A mind card per tank (state machine, option scores, forces, moods, genome). Commentary feed, spoiler-free key-moment markers with slow-mo replays, a "call the winner" prompt, timeline scrubbing, rule presets, and a share link that reproduces the exact match | How each algorithm thinks, and where each one breaks |
| **Pilot** | You vs 1–4 algorithms, simulated live. Pick a chassis from the garage; on phones the left stick drives and holding a finger on the arena aims and fires (big FIRE button too); on desktop it's WASD + mouse. The opponents' minds stay on screen while you fight them. Every input is sampled at the brains' 10 Hz and logged, so a human match is still reproducible (seed + opponents + input log; a test proves it) | What it feels like to be the one *without* an overlay |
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

v1 sample headless league (classic rules, before v2's rebalance; kept for comparison):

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
    weapons.ts       the v2 arsenal and the garage (one chassis per brain)
    match.ts         the tick loop: think (10 Hz) → move → fire → projectiles → pickups → zone → hill → end check
    types.ts         the brain contract (Action, Thought, Observation) + events/frames/results
  brains/            one file per algorithm, plus kit.ts (steering/aiming/threats) and pathfinding.ts (A*)
  narrate/           commentator: events + Thoughts → play-by-play, lessons, key moments
  modes/             league (schedule, standings, Elo, Wilson), evolution (GA), rule presets
  ui/                vanilla TS + canvas: renderer (render.ts) + render-only effects (fx.ts: themes,
                     glow sprites, particle pool), Arena / Pilot / League / Lab / Guide views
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
| `shotPath[]` | Predicted shot: bank-shot bounces, laser line, mortar landing |
| `tree[] {label, score, chosen, replies[]}` | A drawn search tree (Oracle's minimax) in the mind card |

Your `lessons` (`style`, `onKill`, `onDeath`, `onStuck`) are what the commentator says when your algorithm shines or fails.

## Tests

`npm test` runs 72 tests across 8 suites:

- **Engine**: RNG reproducibility; maps that are deterministic, symmetric, walled and fully connected; line of sight; **determinism** (identical results, event logs, frames and thoughts for the same seed; recording doesn't change outcomes; `Math.random` is never called); **collisions** (including tanks of different sizes); **win conditions**; **sandboxing**.
- **Cross-engine determinism**: DMath vs `Math.*`; a source scan that bans engine-approximated `Math.*` in simulation code; a golden match fingerprint.
- **Weapons & modes (v2)**: Ariadne's bank-shot search agrees with the engine's ricochet physics; ricochet bounce limit; shotgun cone and range; homing missiles curve in where a shell misses; laser charge telegraph, then a beam that stops at the first tank; mortar over a wall with splash; flamer range; chaos cannon variety; frontal armour; crates break and every brain's map updates; EMP jams; King of the Hill; Boss mode; every preset runs a 7-brain match; classic rules; **8-tank determinism** in 4 modes with every weapon firing; **balance smoke test**.
- **Pilot & render-only effects**: a human pilot drives/aims/fires a chosen chassis; a logged human match **replays bit-identically**; `hrand` is deterministic; the particle pool is capped and expires; simulation code never imports the UI; rendering every frame of three 7-tank matches (all effects, scrubbing, kill-cam) leaves frames and result hash untouched.
- **Brains**, **League**, **Commentator & evolution**: as in v1.
- **Combined** (`tests/combined.test.ts`): every mutator finishes deterministically with six real brains; turbo/glass/frenzy retune chassis and weapons; Low-G shells bounce; fog hands brains a stale memory of far rivals; meteors are telegraphed, land and hurt; plain matches keep their pre-mutator fingerprint; Ecology seasons are deterministic, normalised and complementary, and a shock opens a fresh matrix; the **balance gate**.

## Known gaps

- **Balance is per mode**: the duel table above is for Deathmatch. In free-for-alls and objective modes the spread is wider, because some brains handle crowds and hills better than others, which is part of the show. Run `npm run balance -- --rules koth` or `npm run sim -- --format ffa` to see it. Measured: in 20 six-tank free-for-alls (`npm run sim -- --format ffa --seeds 20`) **Magnet won 10 outright**, because homing missiles shine in crowds. Darwin won 4, Oracle and Sentinel 2 each, Vendetta and Ariadne 1 each, and Monkey none. FFA balance is the next tuning target. A 60-seed check on this branch with rotated spawns gave Magnet 18 wins, Oracle 17, Darwin 10, Sentinel 9, Ariadne 6 and Vendetta 0: the flamer brawler gets kited in crowds. Weapons were not retuned here, so duel balance and the golden fingerprint stay as they were.
- **Pilot replays** are reproducible in code (seed + input log), but there is no "share my human match" link yet. The input log would need compressing into the URL.
- **Brain sandboxing is cooperative**: brains run on the main thread with no time budget.
- **Fog of war is opt-in** (a mutator). Without it every brain sees everything, bullets included. Only the brains' generic fallback (chase the last known position) handles fog; none of them reasons about uncertainty yet, which is the obvious next brain (neon's Bayesian hunter).
- **Ecology** uses the founder brains as fixed species. Astra's mutant hybrids (new chassis/weapon combinations entering mid-season) and Team Ecology 2v2 were not ported.
- **Commentary** is template-based English only.
- **Phones**: verified in headless Chromium with touch emulation (360–915 px wide, fold/unfold resize, joystick via CDP touch events), not on a physical foldable. Frame rate was not measured on real phone hardware. The particle pool is capped at 700, glow uses pre-rendered sprites, and the arena's static layer is cached until a crate breaks.

# opus-combined: what came from where

Four prototypes explored the same idea: seeded, deterministic tank fights where named algorithms show their thinking. This branch keeps one engine and ports the best idea from each of the others onto it, rather than starting a fifth codebase.

## Why `tankflow/opus` is the base

| | astra | grok | neon | opus |
|---|---|---|---|---|
| Stack | Vite + TS | plain JS, no build | plain JS, no build (32k lines) | Vite + TS, single-file build |
| Physics | continuous | integer grid | continuous | continuous, cross-engine bit-identical (DMath) |
| Explaining the brains | species cards | one-line intent | Mind-Ray overlays | Thought contract: paths, options, forces, ghosts, FSM, search tree + commentator |
| Duel balance (6+ seeds) | tuned for ecology | 18–32% band | tuned | 51–62% for every real brain, with rock-paper-scissors cycles |
| Extras | Ecology, Teams, Lab | arena rules, URL rematches | 5 modes, 8 mutators, hazards, Brain Lab | 10 modes, League, Evolution Lab, Pilot, bets, kill-cam |

Opus had the cleanest contract between engine, brains and renderer, the most tests (62), a golden cross-engine fingerprint, and the best duel balance. Its brains also form non-transitive cycles (Ariadne beats Sentinel 98%, Sentinel beats Magnet 81%, Magnet beats Ariadne 81%), which is exactly what makes a population game interesting. So the other prototypes' ideas were ported onto it.

`tankflow/grok-combined` went the other way: a new integer-grid engine. It is smaller, but it drops the continuous physics, weapons and overlays all four prototypes had, and its four-tank lineups are uneven (blitz/mini/roll 35–40% vs bayes/path/flow 10–15%).

## Ported

**From astra: Strategy Ecology** (`src/modes/ecology.ts`, `src/ui/ecologyView.ts`, the Ecology tab)
- Brains as species, duels on fresh seeds every generation, a smoothed payoff matrix per rulebook, replicator dynamics with a small mutation floor so extinct species can return.
- Rule shocks from the next generation (any mode plus any mutators), each with its own matrix.
- Stacked population chart with shock markers and hover readout, fitness bars, forecast game, and a feed that calls lead changes, extinctions, comebacks, A→B→C→A cycles, equilibria and upsets (with a Watch link to the exact duel).
- Deterministic: plain arithmetic, no `exp`, so a season is identical in every engine.

**From neon: mutators** (`src/modes/mutators.ts`)
- Turbo, Ammo frenzy, Low-G shells, Glass armour, Meteors, plus Chaos roll (two picked from the seed). They compile to config (`tune`, `fog`, `meteors`), so `(config, seed, entrants)` still fully determines a match and replay links stay exact.
- Meteors are part of the observation and of the shared `incomingThreat` helper, so every brain that dodges shells also dodges meteors; Sentinel's FSM evades them.
- Opus's old "Glass cannon" mode became the Glass mutator (old `rules=glass` links still work).

**From grok (and neon's Blackout): fog of war**
- Brains see rivals within 5 tiles, or for 18 ticks after a rival fires. Otherwise they get the last known position with `TankView.seen`. Existing brains need no changes: they hunt the ghost.
- The arena dims what nobody can see and draws each brain's remembered contacts as dashed `?` ghosts (focus a tank to see only its view). The commentator explains the rule.

**From grok: a balance gate** in `tests/combined.test.ts`, plus `--mut` for `npm run balance`.

## Left out, and why

- **astra**: mutant hybrid species and Team Ecology 2v2. Hybrids need a chassis/brain split the opus brains don't have; 2v2 needs team-aware brains. Both are good next steps.
- **neon**: the 3.7k-line renderer, label declutter, CTF and hazards (conveyors, lava), specials (blink, decoys), the Bayesian and Monte Carlo brains. Opus's overlays already cover the "glass box" idea; a Bayesian hunter is the natural brain to add now that fog exists.
- **grok**: the integer grid and the beacon/vice/shatter arena rules (opus already has King of the Hill, a closing zone and destructible crates).

## Unchanged guarantees

- Plain matches keep the golden fingerprint `80e7cd30` (seed 7, six brains). Mutator state only enters the fingerprint when it is switched on.
- `npm test`: 72 tests, 8 suites. `npm run build` still produces one self-contained `dist/index.html` (copied to `preview/index.html`).

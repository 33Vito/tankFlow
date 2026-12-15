# Glass Command

TankFlow is a spectator sport for competing decision systems. Four named algorithms share one seeded arena. Each algorithm wears a kit that matches its personality: hull size, stride, armor, and a unique ammo mode. Every shot, mine, mortar, and retreat is drawn on the board as a path ghost, an aim line, and a one-line reason. The match is the explanation.

## Audience

- Teachers who need a two-minute demo of greedy search versus lookahead versus kiting, without an API key.
- Students and developers who want to drop in a strategy file and see it fight a known field.
- Viewers who will share a seed because the tanks argue in public, not because a hidden model won.

The viral clip of chatbots driving tanks is a black box. You cannot rematch it. You cannot see why a tank turned. You cannot run it on a phone without a vendor. Glass Command inverts that. The algorithm is the character. The kit is the accent.

## Why this, not those

Three product shapes were on the table.

1. **Glass Command (shipped).** Named strategies, asymmetric kits, live intent, four arena rules, seeded rematch, static web page.
2. **In-browser bot lab.** A text editor and a sandbox. Strong for developers, weak as a clip.
3. **Character drama.** Personality meters and banter with a thin random mover behind it. Close to the viral clip. Empty as a lesson.

Glass Command wins because the same match is a lesson, a benchmark, and a clip. A seed plus a mode in the URL is the share mechanism. A 40-line bot file is the contribution mechanism.

## Kits are the source of truth

Bots do not secretly share a 3-hp slug. `src/sim/kits.js` is the table. The engine copies a kit onto each tank at deploy. Ammo is a tagged union handled in `src/sim/ammo.js`. The renderer scales hulls from `kit.scale` and colors them from `kit.color`.

| Name | Strategy | Hull | Ammo | What you should notice |
| --- | --- | --- | --- | --- |
| VEX | Greedy hunter | Small, fast, 3 hp | Scattergun (3-cell spread) | Closes Manhattan distance and dumps pellets on a lane. |
| MIRA | Cartographer | Heavy, stride 2, 4 hp (5 in the vice), armor 1 | Mortar arc (2-tick delay, 2 dmg) | Paths to a nest, hangs shells over walls, strides in the storm. |
| ROOK | Trap kite | Mid hull, 4 hp | Ricochet while moving, mine on stay | Plants a dare, banks shots off steel. |
| NOX | One-tick lookahead | Slim, 3 hp | Laser + EMP scramble | Scores legal moves, then cuts a beam that whites out an overlay. |
| YOU | Human stick | Mid hull, 4 hp | Homing seeker | On-screen N/W/E/S/Fire. Seeker turns toward the nearest body. |

Armor only bites damage above 1, so a slug still hurts MIRA and a mortar does not delete her.

A fifth catalog entry, PILOT, reads the keyboard and the touch stick so a person can replace one slot.

## Four arena rules

Mode is a rules object, not a second engine. `src/sim/modes.js` plus a few branches in `applyActions`.

| Mode | Board | Win | Watch for |
| --- | --- | --- | --- |
| Shatter maze | Interior `+` brick, steel border | Last tank standing | Pellets and beams carve lanes. |
| The vice | Open yard, storm inset every 36 ticks | Last tank standing | Rim burns. Standing still is a death sentence. |
| Beacon | Open yard, 3×3 glowing core | Score 18 on the core, or last tank | MIRA wants the nest. Everyone else wants her off it. |
| Fog raid | Line-of-sight only | Last tank standing | Bots see what they can look at. Crates overcharge the next round. |

Seeded crowd events keep the board from going quiet: a surge that resets cooldowns, a crate drop from the stands, and an optional spectator jam stored as `?jam=TICK` so rematch stays honest.

## Spectator book

The chrome is a book, not a debug bar.

- Live odds from remaining hp, kills, and beacon score. Cosmetic. They do not steer the sim.
- Call the winner. The pick is stored as `?call=t0` so a shared link shows the bet.
- Cheer. Screen shake and sparks. Cosmetics only. `prefers-reduced-motion` skips them.
- Jam overlays. Sets `jamTick` on the current match and in the URL. At that tick every tank's view whites out for four ticks. Deterministic because the tick is in the URL.

Kill cam is derived from `kill` and `blast` events: a short slow-motion window, a zoom toward the cell, and a particle burst. Reduced motion drops shake, particles, and slow-mo. Intent lines and hull colors stay.

## Shareable because it is deterministic

One integer seed picks spawn order, crate placement, surge tick, drop tick, and every bot-local roll. Mode and jam tick ride in the URL next to the seed. The same tuple replays the same fingerprint and event hash.

No runtime network. No paid model. New competitors register in `src/bots/registry.js`. New ammo tags register in `kits.js` and `ammo.js`. New modes register in `modes.js`.

## Engine shape

Integer grid. Tick reducer. Bots are `step(BotView) => Action`. The engine owns `WorldState`. FX is a pure overlay: the renderer ingests events, it never writes the sim. Oracle lookahead reconstructs a cloned grid, kits, mines, and crates, then calls `applyActions` without the world RNG so a forecast cannot steal the crowd drop.

## Foldable and static

`index.html` at the branch root. No build step. Serve with `python3 -m http.server 4173`.

The arena is a square that fits in `visualViewport.height` minus the measured header and chrome. Touch targets are 44px. Resize and fold do not restart the match. DPR is capped at 3. Horizontal overflow is clipped. Outer cover (~360×800, ~412×915) stacks the board above the roster. Inner tablet (~884×1104, ~1104×884) uses three columns.

## How to run

```
python3 -m http.server 4173
npm test
npm run match -- --seed 42 --mode shatter
npm run win-rates
npm run foldable
```

Open `/?seed=42&mode=shatter&call=t1`. Swap `mode` among `shatter`, `vice`, `beacon`, `fog`. Put `pilot` in the loadout for the stick.

## Proof of balance

`scripts/win-rates.mjs` runs a seeded batch across all four modes. The ship gate is: every kit between 18% and 32% overall, fog mean ticks about 50, no fog share above 40%, and MIRA at 15–35% in the vice. The table in `docs/win-rates.md` is the receipt.

Fog used to time out because MIRA sat when she could not see anyone, then won on leftover HP. She now walks a last-seen point, footsteps reveal tanks within two cells, and fog matches cap at 90 ticks. The vice used to delete the heavy hull: stride-2 plus a shotgun in the open. In the vice MIRA strides every tick, fires on the move, and deploys with one extra hit point. Scatter is two pellets with a short fuse so the open yard is not a VEX farm.

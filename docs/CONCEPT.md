# Glass Command

TankFlow is a spectator sport for competing decision systems. Four named algorithms share one seeded arena. Every shot, turn, and retreat is drawn on the board as a path ghost, an aim line, and a one-line reason. The match is the explanation.

## Audience

- Teachers who need a two-minute demo of greedy search versus lookahead versus kiting, without an API key.
- Students and developers who want to drop in a strategy file and see it fight a known field.
- Viewers who will share a seed because the tanks argue in public, not because a hidden model won.

The viral clip of chatbots driving tanks is a black box. You cannot rematch it. You cannot see why a tank turned. You cannot run it on a phone without a vendor. Glass Command inverts that. The algorithm is the character.

## Why this, not those

Three product shapes were on the table.

1. **Glass Command (shipped).** Named strategies, live intent, seeded rematch, static web page. Watchable in one tap. Teachable with the same file a bot author edits.
2. **In-browser bot lab.** A text editor and a sandbox. Strong for developers, weak as a clip. Most visitors would bounce before they wrote a function.
3. **Character drama.** Personality meters and banter with a thin random mover behind it. Close to the viral clip. Easy to share, empty as a lesson.

Glass Command wins because the same match is a lesson, a benchmark, and a clip. A seed in the URL is the share mechanism. A 40-line bot file is the contribution mechanism.

## What you see

Each competitor has a name, a motto, a color, and a public `step(view)` function. The view is a censored snapshot: self, living enemies, bullets, the grid, a private RNG stream. The function returns a move, an optional facing, a fire flag, and an intent. The engine owns the world. Bots never write it.

The four stock strategies are distinct on purpose.

| Name | Strategy | What you should notice |
| --- | --- | --- |
| VEX | Greedy hunter | Walks the shortest Manhattan step and shoots on a clear lane. |
| MIRA | Cartographer | Paths to a cell with cover and line of sight, then holds. |
| ROOK | Kite | Keeps a mid range, sidesteps incoming lanes, trades shots. |
| NOX | One-tick lookahead | Scores legal moves against a short forecast of bullets and contact. |

A fifth catalog entry, PILOT, reads the keyboard so a person can replace one slot.

## Shareable because it is deterministic

One integer seed picks spawn order entropy and every bot-local roll. The same seed and the same loadout replay the same fingerprint. That is the teaching trick and the esports trick. You can disagree about a choice, rewind the tick, and point at the intent line.

No runtime network. No paid model. New competitors register in `src/bots/registry.js`.

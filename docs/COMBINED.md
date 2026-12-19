# What this prototype took from each branch

Glass Box is a new spectator arena, not a merge of four engines. The four closed prototypes disagreed on physics, UI, and product story. This branch keeps the shared thesis — seeded, deterministic, glass-box tank fights — and takes one strong idea from each line of work.

## From `tankflow/astra` — Strategy Ecology

- Asymmetric species loadouts: hull, speed, and ammo belong to the algorithm, not a shared slug.
- Foldable / narrow layouts that keep the session alive across resize.
- A small payoff view: click a league cell and watch the pairing. Full replicator seasons, mutants, and Team Ecology 2v2 stayed out; they are a different product.

## From `tankflow/neon` — Mindfield

- Readable intent overlays: planned paths, force arrows, belief heat, scored options.
- Six named CS strategies (A*, potential fields, Monte Carlo, Bayes, greedy, 1-ply threat).
- A balance script and a classroom field guide. Five modes, eight mutators, and the full Mind-Ray renderer were too large to finish and verify here.

## From `tankflow/opus` — Glass Box Arena

- Thought contract: every decision publishes an intent plus optional structure. Physics never reads it.
- Commentator that turns events and lessons into play-by-play.
- Pilot mode and a league table. Evolution Lab, DMath, and the v2 chassis zoo were left on the branch.

## From `tankflow/grok` — Glass Command

- Integer-grid kits, four arena rules (shatter, vice, beacon, fog), and a pilot stick.
- Resize does not restart the match. Shareable `seed` / `mode` / `loadout` URLs.
- A balance gate in tests. Static no-build hosting was dropped in favour of Vite + Vitest so types and a production build are checkable.

## Stack choice

Vite + TypeScript + Vitest. The integer grid keeps algorithms readable and the match finishable. Continuous neon physics from astra/neon/opus would have meant rewriting four combat models before a spectator could press Play.

# Astra Combined

A selective integration of the four independent prototype branches, not a merge of incompatible simulation engines. The Opus simulation, seven brain factories, Pilot, replay, League and Evolution Lab remain the foundation.

| Source | Selected strengths | Integration |
| --- | --- | --- |
| Opus | Asymmetric chassis and weapons, algorithm diversity, explainable thoughts, touch Pilot, offline file | Retained engine and renderer, all existing modes and tests |
| Astra | Strategy ecology, payoff matrices, environmental shocks, population history, accessible replay | New Ecology tab using the same Opus duel engine, one shared seed with swapped spawn orders for each pair, fractional-HP advantage payoffs, replicator dynamics with 2.5% uniform mixing, prediction and matchup replay |
| Grok | Spectator intervention with replayable settings | Crowd Jam mode: global non-damaging EMP at tick 600, logged in replay, visuals and commentary |
| Neon | Arena-first focus view and seeded chaos | Focus button/F/Escape preserve playback; Chaos Roll picks two distinct rule modifications from damage, supplies, early zone and dense crates, plus the global jam |

## Ecology
Six non-random founder strategies start equally. Each generation runs 30 duels on 15 shared maps. A payoff is 0.5 + (row remaining HP fraction − opponent remaining HP fraction)/2, averaged across the two spawn orders; the diagonal is 0.5. Fitness is the payoff row weighted by current population shares. The next population is proportional to share × fitness, mixed with 2.5% uniform population. This measures relative health performance, not win rate. Maps are derived from the season seed and generation. A rule change applies to the next full generation; reset uses the same seed to rerun an experiment. Stop/pause finishes the current generation, reset or leaving the tab cancels between individual matches. Click a cell to replay either exact fixture. Predictions count the largest percentage-point gain, with ties broken by registry order. The season ends at 100 generations.

This is the simplified founder-only ecology model; Astra's team drafting, hybrid genomes, extinction rules and Brier scoring are not ported. Neon’s full CTF and hazard engines and Grok's discrete grid engine remain in their own branches. Existing balance tuning is inherited from Opus; no new claim of cross-branch balance is made.

## Run
`npm ci`, `npm test`, `npm run build`. Open `preview/index.html` directly (offline) or run `npm run dev`.

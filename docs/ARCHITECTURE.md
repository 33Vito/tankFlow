# Architecture

The default view runs a sequence of deterministic population updates. A generation is the boundary for user input. A tick is the boundary for match physics. Both clocks can pause independently.

```text
hash + local controls → season controller → module worker
                                             ↓
   prior shares + generation seed + rules → pair schedule
                                             ↓
                               Match → actions + final HP
                                             ↓
           payoff matrix → fitness → selection → mutation → events
                  ↓                              ↓
         representative duels           population history
                  ↓                              ↓
         Replay → Canvas                SVG plots + feed
```

## One generation

[ui/ecology.ts](../src/ui/ecology.ts) owns the immutable population snapshots, timeline, season record for upsets, prediction ledger and generation clock. It posts at most one job at a time. [ui/tournament.worker.ts](../src/ui/tournament.worker.ts) serves two protocols in separate worker instances. A league request streams round-robin results. A season request computes one generation and returns a single structured clone. Both use the same match implementation.

The page commits only completed results. Opening a dialog, pausing or leaving the view cancels the pending timer and terminates any in-flight generation. Resuming recomputes from the last accepted snapshot. Choosing a forecast locks it before the job starts. A paused forecast or shock runs one step. The pace selector changes the wait between jobs. Normal mode fills the first few samples quickly, then allows time to read the results.

The [ecology modules](../src/ecology/) have no DOM or worker dependency. Given a job and deterministic brain functions, they return plain data.

1. **Rules and randomness.** `index.ts` folds validated shocks through the requested generation in chronological order. Each value persists until replaced. Mulberry32 starts from the season seed XOR a fixed integer multiple of the generation index. This stream drives parent choice, genome changes, pair sampling and independent match seeds. Fresh match streams drive maze, spawns and stochastic policies.
2. **Population.** `population.ts` represents an effectively infinite population by shares. One sample instantiates one individual with fresh memory. Founders reference built-ins or the loaded Lab policy. Every seventh generation, subject to an eight-species cap, a sampled lineage contributes a variant at 3.5%. Its base id identifies the policy. Its species id identifies its share, colour and replay label. Mirror opponents get a distinct in-match id.
3. **Phenotype.** A mutant scales the base throttle, backs away inside the caution radius, can accept additional reflected opportunities and may lengthen the interval between shots. A hybrid retains the parent hull and receives a different weapon and bounded blended physical stats. The genome belongs to the lineage. Match memory belongs to the individual.
4. **Payoffs.** `payoff.ts` runs each ordered pair once and adds five draws with replacement from current shares. The total is `n² + 5`. Each off-diagonal game informs both cells with complementary scores. The row score is `0.5 + (own HP fraction − opponent HP fraction) / 2`. A mirror contributes its two perspectives equally. The heatmap displays rounded percentages. Full precision flows into selection.
5. **Update.** Fitness is the matrix-vector product `f = Ax`. Compute `xᵢ′ = xᵢ fᵢ / (x·f)`, retaining shares for a zero mean. Mix `0.975 xᵢ′ + 0.025 / n`. Remove shares below 0.005. At age five, remove mutants at or below 0.035. Normalize survivors. The payoff table and fitness bars refer to entrants. The chart and genome table refer to survivors.
6. **Events.** `events.ts` compares consecutive leaders and checks the last seven distinct consecutive leader runs for ABCABCA within the supplied history. The UI supplies up to 32 prior snapshots. A failed challenge and the same species above 80% across five transitions trigger a possible ESS. The detector also emits entries, successful and failed trials, extinctions and a new season record for share disadvantage overcome in a win. Shock events use the rule timeline.
7. **Predictions.** The controller compares changes among pre-existing ids. Disappearing species end at zero. Ties follow population order. The selected probability and evenly divided remainder form a multiclass distribution. Sum squared differences from the one-hot outcome and average over submitted predictions. This state never enters the job.

## Team Ecology

The `mode=teams` hash sets the job’s `teams` flag. [Alliances](../src/ecology/alliances.ts) reconstructs the five-generation draft from its opening snapshot within the rolling history. A separate seeded stream resolves ties. The six founders retain stable indices and individual population histories. The three alliances take the place of species in the sampler, matrix and fitness calculation. Their starting shares are sums of the members’ shares.

For an alliance with share `X` and selected share `Y`, a member with share `x` receives `0.975 × Y × x / X + 0.025 / 6`. Summing the two members gives exactly the alliance replicator result with 2.5% uniform mixing. Team seasons keep all six slots and skip mutant entry and culling. The next draft ranks individual shares again. Fitness and the matrix use the draft that played the games, including on a draft boundary.

Each side occupies two adjacent slots. The arena recording stores both side IDs, and the second copy of a mirror has distinct tank and side IDs. Match observations and damage use the same rivalry check. The winning ID is the surviving side. The score substitutes the mean of both members’ HP fractions for each individual fraction. Compact replay commands contain four actions per decision.

## Matches and recordings

[engine/match.ts](../src/engine/match.ts) creates a frozen 12 × 7 maze with randomized Kruskal and optional extra openings. Observations copy dynamic data from one pre-move state every sixth tick. Built-ins run synchronously. Each of the 60 ticks per second records commands, advances movement and resolves contacts. A swept segment handles reflected shots and impacts. The firing direction comes from the pre-steering heading. Spent and expired shots release capacity.

[Traits](../src/engine/traits.ts) define hull, radius, handling, armour and ammo. Ecology passes duel rules, closer starts, short time limits and smaller Rebound and Riot search budgets. Arena and league use the 90-second limit. Arena formats, map tiles and scheduled drops live in [arena.ts](../src/engine/arena.ts). Every match resolves movement and shots through the same physics code. Event randomness comes from seed and tick. The renderer has independent streams for scenery and debris.

Recordings include seed, ordered IDs, physical loadouts, arena configuration, manual drop ticks and decisions. League recordings omit debug overlays to limit memory use. Ecology transmits one action array per six-tick decision plus the exact tick count and rules. `recording()` expands those held inputs for [Replay](../src/engine/replay.ts). Seeking reconstructs the initial state with the recorded rules and applies commands from the nearest useful checkpoint. Checkpoints are created every 300 ticks. Playback never calls a brain.

The worker chooses an illustrative duel for each pair and ranks the whole generation for its highlight. The ranking favours surprising outcomes, decisive reflections and distinct opponents, with health margin, hits and duration contributing. The UI holds the latest representative matrix, one clip per generation and the record upsets. Other match logs can be collected. The small reel runs at 2× and catches up between clips. The expanded player runs at 1× with manual seeking. Knockout clips slow to 0.38× before the final hit unless reduced motion is enabled.

## Rendering and boundaries

- [ui/charts.ts](../src/ui/charts.ts) draws SVG stacked areas with shared cubic boundaries, interactive heatmap cells, fitness bars and a ternary trajectory. Barycentric coordinates use the same three species over their joint lifetime. The triangle keeps vertex order stable while those species exchange ranks. Shock markers share the history scale.
- [render/draw.ts](../src/render/draw.ts) uses Canvas 2D for both players. The optional Arena heatmap derives only from current public positions. The camera and wall-clock animation accumulator never enter selection or physics.
- [main.ts](../src/main.ts) selects the active mode, delegates the season hash and exposes `window.__tankflow`. The seed and timeline reproduce a built-in run within an engine version and runtime. Reloading starts at generation zero. Forecasts, recordings and Lab source remain in memory.
- Lab uses `new Function` on trusted local input. Arena asks a dedicated worker for individual decisions. Ecology compiles the source inside its generation worker. Both validate replies and guard slow decisions. The page can terminate a stuck worker. Arbitrary code can still be nondeterministic, access origin resources or interfere with its worker. A public service would require separate isolation.
- [tests/ecology.test.ts](../tests/ecology.test.ts) exercises selection, cyclic payoffs, mutation, event detection, shock parsing, prediction scoring, deterministic runs and replay fidelity. The other suites cover the shared engine, Lab validation, built-ins and league.

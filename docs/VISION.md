# tankFlow · Strategy Ecology

A strategy wins a duel, spreads through the population and changes which opponents everyone meets. A rival that barely survived the opening rounds may now have a plentiful source of wins. Can the leader survive its own success?

That is the question a season should leave on screen. A single fight has a short memory. It ends just as the viewer starts to recognize a rivalry. Population shares carry the consequences forward. The same upset means something different when the winner is a rare mutant, when it threatens a leader and when it is already common. A spectator has time to form a theory, place a forecast and see whether it holds up.

The useful unit of evidence is a generation. Each matrix row describes performance against several opponents. Weighting those scores by the current population explains why an unchanged program can thrive one round and decline the next. A replay gives the viewer a concrete encounter to inspect. The matrix puts that encounter back in context.

## The evolution league

A cyan Dart may lose a straight fight and still grow when the population shifts. The broadcast now follows six physical lineages. Each has its own hitbox and handling. The matrix compares the fraction of armour left. Mutants can combine one lineage's hull with another's ammo.

| Species | Colour | Hull | Radius | Speed | Turn | HP | Ammo |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| Vector | Cyan | Dart | 15 | 1.52 | .079 | 5 | Rail pierces each target once |
| Rebound | Gold | Fortress | 24 | .94 | .052 | 9 | Ricochet deals double damage after a bounce |
| Viper | Hot pink | Skimmer | 13 | 1.85 | .093 | 4 | Mines arm after 36 ticks and explode near rivals |
| Orbit | Violet | Twin fin | 17 | 1.65 | .071 | 6 | Slow missiles steer toward the nearest rival |
| Riot | Lime | Bruiser | 22 | 1.32 | .060 | 8 | Five short-range pellets share a single ammo slot |
| Helix | Orange | Diamond | 19 | 1.13 | .065 | 7 | Beam telegraphs its direction for 32 ticks |

Watch a finish in slow motion, then try to explain the next change in share. Keep that test grounded in the seeded ecology duels. The separate Arena lets spectators explore how a closing ring, control of the centre or a timed meteor shower changes a match without disturbing their season.

## Who would use it?

| Audience | Experience to try | Evidence of value |
| --- | --- | --- |
| Economics and game theory classes | Calculate a replicator step, interpret a simplex trajectory, introduce a challenger and debate a possible ESS. Repeat with a policy shock. | Students distinguish high fitness, large share and resistance to invasion on an unseen seed. |
| CS and algorithm learners | Compare grid search, potential fields, stochastic sampling and local steering as the maze changes. | Learners predict which matchup will change, edit one decision rule and test their explanation. |
| AI evaluators and agent developers | Enter LLM-written policies into several populations and measure survival under changing rules. | Results include variation across seeds, opponents and shocks, with reproducible failure cases. |
| Esports audiences and streamers | Follow an underdog through a season, predict growth with confidence and replay a record upset. | Viewers return for another forecast and can explain a lead change. |
| Corporate strategy workshops | Give groups the same market of competing policies, let each choose one intervention and compare outcomes. | Participants revise a stated assumption when the environment changes and propose a follow-up experiment. |
| Researchers and independent experimenters | Freeze policies, vary mutation and sampling, and compare trajectories across repeated runs. | Another operator can reproduce an observation and locate its sensitivity to a modelling choice. |

## Making the dynamics watchable

**Start with a visible question.** Give the population chart the most space. Ask which band will widen next. Share is the size of a species today. Fitness helps forecast the next change. Display both, especially when a tiny species tops the fitness chart. A viewer who catches that discrepancy has a reason to keep watching.

**Give spectators a decision.** Stop at a generation boundary. Ask everyone to choose a species and confidence. A confident miss costs more than a cautious one. Over several rounds, compare average Brier scores and ask which observations actually improved the predictions. Keep forecasts separate from simulation state and wagering.

**Cut to a fight with a purpose.** A record upset has an opponent, a generation and a measurable gap in share. Show that context alongside the replay. Let a sceptical viewer inspect the reverse matchup and sample counts. If a streamer wants to linger, opening the clip holds the season in place.

**Make the intervention visible.** Mark the exact generation when a rule changes. Try the same seed with and without the shock. A before-and-after chart alone cannot separate a rule change from a favourable draw or the arrival of a mutant. Give the audience a chance to challenge the caster’s explanation.

**Keep the cast readable.** A new lineage inherits a known strategy, gets a short id and enters at a visible trial share. Show its traits and its fate. Retain names, icons, numeric values and playback controls for viewers who have trouble distinguishing colours or following motion. Prioritize keyboard navigation, transcript controls and pattern fills in classroom trials.

## A lesson in frequency dependence

Take two species from a matrix and write down one row. Ask students to weight its scores by today's shares. Then double the frequency of its weakest opponent, renormalize and repeat. The policy has stayed fixed while its expected payoff changed. Run one generation and account for the difference between the predicted selection step and the observed change after mutation and removal.

For a three-species lesson, follow the white point on the simplex. Ask whether movement toward a corner persists when a rare strategy enters. A repeating sequence of leaders can suggest a cycle. A persistent incumbent can suggest stability. Require students to name the competing explanations, including sampling noise and a weak invader. A formal ESS claim would need evidence against alternative challengers and local deviations.

For a workshop, assign teams different hypotheses about how scarcity affects competition. Record predictions before a common shock and compare them with an unchanged run. Debrief the assumptions that failed. The exercise helps participants practise experimental reasoning. It cannot establish how real businesses will behave or rank employees.

## Evaluating generated strategies

An LLM can write a policy that beats a familiar opponent and still disappear when the population changes. Evaluate the generated program across founder mixes, map families and policy shocks. Report time to extinction, average share through the season, ability to establish from rarity, worst matchup, and recovery after a shock. Retain the whole payoff matrix alongside any aggregate score.

For a credible benchmark, freeze the engine, baseline population, generation budget and allowed tools. Record prompt, model version, number of attempts, edits and code digest with contributor consent. Separate practice and evaluation seeds. Pair comparisons by seed and starting slot, publish draws and failures, and report uncertainty across seasons. Hold out some opponents so a strategy cannot simply memorize the public roster. Results apply to these programs under these conditions. Claims about general model ability would require different evidence.

## Risks and limits

| Risk | How to address it |
| --- | --- |
| Goodhart’s law | Optimizing final share alone can reward exploiting the timer, health scoring or one opponent. Publish multiple metrics, vary incentives and retain disconfirming replays. |
| Sampling fairness | A few duels can decide the fate of a rare species. Cover both lineup orders, show counts, add paired maps and report sensitivity to repeated sampling. |
| False stability | A cutoff can eliminate a viable challenger. Label ESS and cycle alerts as heuristics, rerun challenges and vary mutation and entry rates. |
| Compute and latency | Pair coverage grows quadratically. Cap live rosters and match duration, keep work off the UI thread and reserve large replications for explicit batch jobs. |
| User-code safety | The local Lab is for trusted experiments. A public runner needs disposable isolation, denied network access, deterministic compute and memory limits, validation and abuse handling. |
| Selection bias | A reel deliberately overrepresents surprises. Keep the denominator and the rest of the matrix accessible. |
| Repetitive seasons | Rotate public challenges and map families while retaining frozen benchmarks for comparison. |

## Monetisation

Keep the local simulation, editor and replay tools free. Test paid classroom packs with guided experiments, instructor controls and downloadable reports. Offer hosted private seasons for teams, facilitated strategy workshops and a broadcast package for creators. A sponsor could fund a public seed challenge under published rules. Exclude paid advantages, paid ranked rerolls and wagering. Measure compute cost per completed season and renewal interest before committing to continuous hosting.

## Phased roadmap

| Phase | Deliverable | Decision before expanding |
| --- | --- | --- |
| 1 · Local broadcast | Seeded ecology, mutations, four plots, shocks, predictions, highlights and trusted Lab entry | Can first-time viewers explain a reversal and reproduce a run? |
| 2 · Teaching and research | Side-by-side controls, named scenarios, adjustable mutation, data export, accessible transcripts and lesson plans | Can a class reproduce a result and explain a counterexample independently? |
| 3 · Evaluation | Isolated execution, held-out seasons, paired starts, versioned receipts and uncertainty reports | Can another operator reproduce rankings and safely investigate failures? |
| 4 · Shared seasons | Synchronized watch rooms, caster controls, moderated entries and private league hosting | Do groups host repeat sessions at sustainable cost? |

The first pilot can run in one classroom or on one stream. Collect a forecast before a shock, immediately afterward and after an invasion. Ask viewers to explain the change using a matrix cell and a replay. That reveals whether the broadcast teaches the audience how to read the ecosystem.

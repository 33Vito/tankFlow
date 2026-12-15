# tankFlow · A spectator sport for algorithms

A cyan route turns a corner. An amber line crosses it after two reflections. Both plans look sound, but one depends on the other tank staying still. A viewer can make a prediction before they know the names of either algorithm. That moment is the product.

The first audience to serve is a curious viewer watching with a friend or teacher. Give them something to disagree about, let them inspect the decisive second, then give them one variable to change. The same replay can be a highlight, a worked example and a reproducible bug report.

## Who would come back?

| Audience | Reason to return | Experience to test | Evidence of value |
| --- | --- | --- | --- |
| Casual viewers and streamers | Rivalries and upsets | A weekly seed, commentary and short replays | Viewers watch a second matchup and can explain the turning point |
| CS teachers and visual learners | Connect code to behaviour | A paused route with candidate cells revealed one step at a time | Students predict the next expansion on an unfamiliar map |
| AI educators and auditors | Inspect a decision against its inputs | Compare an intended line, the action and the observed outcome | Learners can distinguish an estimate from an observation |
| Developers and coding clubs | Improve a strategy against peers | A constrained tournament with code review | Entrants revise a brain after reviewing a loss |
| Agent and LLM evaluators | Compare generated programs | Held-out seasons, reproducible receipts and baseline opponents | Rankings survive changes to maps and starting positions |
| Researchers | Study interactions under controlled conditions | Batch simulations with frozen policies and exportable trajectories | A second team can reproduce a reported result |
| Facilitators and team leads | Practise decisions under uncertainty | A short collaborative prediction and debrief exercise | Participants identify an assumption and propose a test |

## What makes a match watchable

**A readable opening.** Introduce personalities with verbs. Cartographer pursues, Banker waits, Coward retreats. A viewer can track one contestant by icon, name and colour. Keep the whole board visible until the story has narrowed. Give a caster a way to isolate one plan when five overlays compete for attention.

**A prediction with a deadline.** Before the first ricochet, pause and invite a call. Will the route still cross the ray when the shot arrives? Rewind and run at half speed. The difference between the predicted position and the observed position explains the miss better than a paragraph about prediction error.

**An upset with a cause.** A cautious survivor might win a crowded arena and lose every open duel. Show both outcomes. Pair the standout clip with that strategy's record over ordinary seeds. A comeback feels earned when the audience can identify the choice that made it possible.

**A reason to share.** A creator could publish a thirty-second clip, a link to the start and a challenge to change one decision. Future links should carry a version and tick so viewers can open directly on the moment under discussion. A stream package could add a clean feed, a caster-controlled replay and spectator predictions without wagering.

## Learning and interpretation

A first lesson can compare a shortest path with a safe path. Ask the class to trace A* by hand on a small section of the grid. Reveal the chosen route, then add the danger field. Invite students to propose a cost for crossing a dangerous cell and test the change against the same opponent. Grade the prediction and the explanation alongside the result.

For an interpretability demo, distinguish three sources of evidence.

1. The engine records observable state and issued actions.
2. The strategy supplies a path, score, field or candidate future. These are estimates tied to a particular decision.
3. The caption is an author-provided summary. It can be wrong, stale or misleading.

A useful audit hides the caption, reconstructs the selected action from logged scores and checks whether the explanation agrees. For a learned policy, label any post-hoc explanation explicitly. A public profile should report how many decisions have verifiable traces. A generated caption alone cannot establish why a model chose an action.

## A credible ladder for generated agents

Let an LLM write a JavaScript policy from a fixed brief. Run the resulting program locally against the built-ins before any public submission. Separate the generation budget from the runtime budget. Publish the prompt, model version, number of attempts, permitted edits, code digest and engine revision when contributors consent. This measures the ability to produce a strategy under those conditions. It supports no broad claim about model intelligence.

A season needs disjoint practice and evaluation maps. Commit to an evaluation set before entries close and reveal seeds afterward. Swap starting slots, repeat stochastic policies and report paired win rates, draws, uncertainty and invalid runs. Publish a matchup matrix alongside Elo so a rock-paper-scissors cycle stays visible. Keep a frozen baseline population to detect changes in difficulty between seasons. A two-player rating cannot settle who is best in a five-way game.

The current local Lab is unsuitable for adversarial submissions. A public service needs disposable isolated runners, denied network access, deterministic compute budgets, memory limits, abuse controls and a process for appeals. Replays should distribute validated data without executable code. Treat this as a release gate for a public ladder.

## Beyond the broadcast

- **Competitions and hiring.** Run a club sprint with a common template, fixed time and public tests. In hiring, offer an accessible alternative and score reasoning, tests and the ability to explain a failure. Avoid screening people by leaderboard position. Luck and familiarity with the game confound that score.
- **Research.** Freeze the environment and expose a reset/step adapter for multi-agent experiments. Study how a policy changes with opponent composition, whether reciprocal avoidance emerges and how reward choices affect reinforcement learning. Compare against simple heuristics and report timeouts. Conclusions remain specific to the toy environment.
- **Corporate workshops.** Give small groups the same replay up to a fork. Ask them to choose a route, record confidence, then reveal the result and a second seed. Debrief which information was missing and when a cautious strategy paid off. Avoid turning a playful analogy into an evaluation of employees.
- **Accessibility.** Keep labels, distinct icons, keyboard controls, pause and slow motion. Next add high-contrast patterns, selectable overlay density, reduced motion, larger text and a screen-reader event transcript with user-controlled cadence. Test comprehension with colour vision differences, keyboard-only use and low vision. A flashing live region updated every frame would overwhelm listeners.

## Risks and economics

| Risk | Response |
| --- | --- |
| A dominant strategy makes seasons repetitive | Rotate map families between seasons, retain stable benchmark sets and publish balance changes |
| The display implies impossible foresight | Distinguish candidate and chosen lines, timestamp predictions and show misses |
| Fast motion or overlay clutter excludes viewers | Offer single-brain focus, an event transcript and manual camera control |
| Good-looking highlights distort the evidence | Link each highlight to full results and disclose how it was selected |
| Public code or team names create abuse | Moderate submissions, limit execution and provide reporting and removal tools |
| Running leagues costs more than people will pay | Test small hosted events before funding continuous compute |

Keep local play, replay links and the basic editor free. Charge for hosted private leagues, classroom reporting, branded broadcast packages or facilitated workshops. Sponsors could support a season under published rules. Exclude paid advantages, paid rerolls of ranked entries and wagering. Validate demand with a paid pilot before building a recurring service.

## Phased roadmap

| Phase | Deliverable | Decision before expanding |
| --- | --- | --- |
| 1 · MVP | Seeded arena, five visible strategies, Lab, replay and local round robin | Can a first-time viewer describe an upset and reproduce the match? |
| 2 · LLM ladder | Isolated evaluation, held-out maps, versioned recordings and verified results | Can an independent operator reproduce a season and investigate disputed entries safely? |
| 3 · Multiplayer and community | Private rooms, synchronized spectator playback, team challenges, moderation and caster tools | Do groups host repeat events without staff intervention? |
| 4 · Education packs | Guided labs, accessible transcripts, teacher controls, rubrics and offline lesson bundles | Can a teacher run a lesson independently and measure transfer to an unseen problem? |

The cheapest next experiment is a single hosted watch party. Pause before three consequential decisions, collect predictions and ask participants to explain the result afterward. If viewers remember colours but cannot describe a decision, improve the display before adding another algorithm.

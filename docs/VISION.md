# TankFlow: Glass Box Arena

> **A spectator sport for algorithms. Every tank has to show its work.**

## 1. The insight

The viral "AI tank battle" clips work because people love seeing *named agents with personalities* fight: you pick a favourite within seconds, and when one dies at the start, that's a story.
But those clips are **black boxes**. You see *who* won and never *why*. That makes them fun once and forgettable after.

Glass Box Arena keeps the spectacle and turns the hidden part, the decision-making, into the main event.
**Explainability is part of the rules, not an add-on:** the brain API asks every algorithm, every decision, for an *action* plus a *Thought* (intent sentence, planned path, alternatives it weighed with scores, force vectors, mood…).
The arena draws those Thoughts on top of the battlefield, and a rule-based commentator turns them into play-by-play.

So a match stops being "red beat blue". It becomes:

> *"Ariadne's A\* found the shortest route and drove straight into Oracle's crossfire. Shortest isn't safest."*
> *"Magnet is stuck behind a wall: the forces cancel out. That's a local minimum, the classic weakness of potential fields."*

## 2. Who it is for, and what for

| Audience | Purpose | What they get from the arena |
|---|---|---|
| **Students / CS teachers** | Learn algorithms by watching them in a world with real consequences | A\*, finite-state machines, potential fields, minimax, utility AI and genetic algorithms side by side, each with its own visual "tell" and its typical failure mode named live |
| **Kids & casual viewers** | Pick a character, cheer, and learn without noticing | Characters with algorithm "personalities", readable intent bubbles, highlight replays in slow motion |
| **AI-literacy / general public** | Understand what an AI *benchmark* is and why one anecdote isn't evidence | The **League** shows that one match is luck and many seeded matches are data, with confidence intervals and a head-to-head matrix |
| **Engineers & researchers** | Write a brain, test it against baselines, reproduce any result | A deterministic seeded engine, a ~20-line brain interface, a headless runner, shareable match URLs |
| **Streamers / esports-style casting** | Watchable autonomous matches with storylines | Commentary feed, key-moment detection, spoiler-free timeline, slow-mo replays |
| **Decision-making & economics demos** | Show trade-offs (risk vs reward, exploration vs exploitation, overfitting) | Utility scores and minimax "worst-case replies" on screen; the Evolution Lab shows training-vs-validation overfitting |

## 3. Why this presentation works

1. **Characters create attachment.** Each algorithm is a named character whose personality *is* its algorithm (Ariadne follows the thread, Oracle assumes the worst, Vendetta holds grudges).
2. **Conflict exposes behaviour.** You learn the most about an algorithm where it fails, and combat produces failure cases on purpose.
3. **Showing the thinking is the hook.** Overlays answer "why did it do that?" while you are still asking it.
4. **Determinism builds trust.** Same seed, same match, on every machine. Any controversial moment can be replayed and checked, and any league result can be reproduced from a URL.
5. **Baselines keep everyone honest.** A random "Monkey" plays in every league. If your clever brain can't reliably beat it, the table will tell you.

## 4. What ships in v0.1

- **Engine:** deterministic, seeded, render-free simulation (walls, bullets, repair kits, shrinking zone, a fixed decision rate for fairness), recorded into replayable frames.
- **Seven brains**, each with a different paradigm and a different visual overlay:
  Ariadne (A\* hunter), Sentinel (finite-state machine), Magnet (potential fields), Oracle (2-ply minimax lookahead), Darwin (utility AI with evolved weights), Vendetta (emotion/personality model), Monkey (random baseline).
- **Arena mode:** live match with Thought overlays, a mind panel per tank, a commentary feed, a spoiler-free timeline with key-moment markers, slow-mo highlight replays, and shareable seed URLs.
- **League mode:** 1v1 round-robin or free-for-all across many seeds, with points, Elo, Wilson confidence intervals, a head-to-head heatmap, and a click-through to watch any individual match.
- **Evolution Lab:** a genetic algorithm evolves Darwin's weights against a gauntlet. The chart separates training fitness from held-out validation, so viewers can watch overfitting happen, then send the champion into the arena.

## 4b. What ships in v2: "go loud"

Feedback on v0.1 was that everything was too conservative. v2 keeps the glass box and turns up everything around it:

- **Every algorithm gets a body and a weapon that match its mind.** A\* gets a ricochet rail and searches for bank shots. The state machine gets an armoured brick, a scattergun, and a BRACE state. Potential fields fire homing missiles, which are little potential fields themselves. Minimax gets a charge lance whose charge time *is* its search horizon, and its whole tree is drawn. The evolved brain gets a mortar that ignores walls. The emotional brain gets a flamethrower. The random baseline gets a chaos cannon. Different sizes, speeds, HP and armour make matchups rock-paper-scissors instead of a ladder: v1's 96% Darwin is now a league where every real brain sits between 54% and 63%.
- **A loud art direction**: six neon palettes tied to procedural map families, glow, particles, tracers, smoke, scorch decals, screen shake, hit-stop and a kill-cam on the final blow. All of it is render-only, deterministic per replay, and switched off by `prefers-reduced-motion` (with a toggle).
- **More ways to play and watch**: 8-tank free-for-alls, King of the Hill, Boss rush (one Titan vs a team that never talks to itself), battle royale, crate islands, destructible cover, EMPs that literally black out a brain's overlay, play-money bets before kick-off, and **Pilot**: a human with a joystick vs the algorithms, the only tank on the field that doesn't explain itself.

The teaching value goes up with the noise. A weapon is a new failure mode to narrate (Ariadne's perfect bank shot, Oracle's telegraphed lance that a dodger can read, Darwin's mortar shells landing on an empty square). Asymmetric chassis make "why did X beat Y?" a real question that the head-to-head matrix answers.

## 5. Roadmap

| Phase | Theme | Ideas |
|---|---|---|
| **v0.2: Classroom** | Teaching packs | Lesson presets ("Why A\* isn't enough", "Local minima"), quizzes that pause the match ("What will Sentinel do next?"), a step-through debugger for a single brain |
| **v0.3: Workshop** | Write-your-own | In-browser brain editor with hot reload, brain sandboxing (Web Worker + time budget), a community brain gallery imported by URL |
| **v0.4: LLM brains, honestly measured** | AI literacy | An adapter that lets an LLM be a brain (its natural-language rationale becomes the Thought), latency and cost shown as handicaps, and LLM-vs-classic leagues that show where language models help and where a 40-line FSM wins |
| **v0.5: Broadcast** | Esports & streaming | Auto-director camera (v2 has the kill-cam), auto-generated highlight reels (GIF/MP4), bracket tournaments, crowd predictions with scoring (v2 has single-player bets), shareable human-pilot replays (the input log already exists) |
| **v1.0: Platform** | Research & benchmarks | Versioned rule-sets, a public leaderboard with reproducible seeds, fog of war and team modes (cooperation/communication), and the same "glass box" framework for other domains (traffic, markets, ecosystems) |

## 6. Design principles

- **No black boxes.** A brain that doesn't explain itself shows up as "?" on screen, and that looks bad on purpose.
- **Reproducible or it didn't happen.** One seed reproduces one match. Brains get a seeded RNG, and `Math.random` is banned (the tests enforce it).
- **Fair by construction.** Symmetric maps, a fixed decision rate (10 Hz for everyone), mirrored starting sides in leagues.
- **Teach through failure.** The commentator names each algorithm's characteristic weakness when it shows up.

# Architecture

The simulation has no DOM dependency. The same `Match` powers the live broadcast, the tournament worker, the Node CLI and the tests.

```text
seed + ordered brain IDs
  → initial state (maze, spawns, empty event log)
  → observation per living brain → decision + thought
  → per-tick recording → physics → updated state + impact events
                             ↓
                Canvas, captions, scoreboard
```

## One simulated second

1. `engine/rng.ts` supplies independent seeded streams. Randomized Kruskal builds a connected 12 × 7 graph. Extra openings add loops. Each closed edge has a corresponding axis-aligned segment.
2. Every sixth tick, `Match` copies dynamic information from the same pre-move state for each strategy. The maze is shared and frozen. Each brain gets its own memory. A Lab worker receives a structured clone and returns a validated decision before the step proceeds.
3. All 60 ticks append a decision array to the log. Consecutive held inputs share the same array. The physics step processes tanks in lineup order, fires on the observed heading, steers, and resolves circular contact with vehicles and wall segments.
4. A moving shot consumes its travel distance in segments, reflecting at each wall. The predictor uses the same cast function. A swept segment checks each live tank, including the owner after a bounce. Hits produce time-stamped events. Expired and consumed shots release ammunition.
5. The last survivor or tick 5400 ends the game. The renderer reads state and the current thought shapes. Effects derive from event age. The camera smooths in real time and has no influence on decisions.

## Time and playback

`main.ts` accumulates elapsed animation time multiplied by speed and spends whole ticks. It caps catch-up after long frame stalls. Changing speed changes the number of steps drawn per frame. `Replay.seek` restores the nearest useful cached state and applies logged commands to the requested tick. Checkpoints are created lazily every 300 ticks. The thought at tick N belongs to the commands that produced tick N. A replay never needs the original JavaScript.

## Work outside the main thread

- Tournament runs a generator in a module worker. Each result includes its recording and a standings snapshot. The UI stores results in memory. The CLI consumes the generator directly.
- Lab starts one worker per custom match. A synchronous function receives an observation, memory and helpers. The worker checks the result and elapsed time. The page terminates an unresponsive worker. This design is for trusted local experiments. Public submissions would need isolated execution, network restrictions and resource accounting.
- The page never uploads a recording or embeds code in a share link. Static hosting needs no server-side simulation.

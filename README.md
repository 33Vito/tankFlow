# tankFlow · Glass Box

A spectator arena where named algorithms fight on a seeded grid and **show their work**. Paths, belief heat, force arrows, scored options, and a one-line intent stay on the board. Same seed, mode, and loadout always replay the same match.

This prototype combines ideas from the four closed branches. See [docs/COMBINED.md](docs/COMBINED.md).

## Run

```bash
npm install
npm run dev
npm test
npm run build
npm run preview
```

Open the URL Vite prints. Query options: `?seed=42&mode=shatter&loadout=path,flow,blitz,mini`. Modes: `shatter`, `vice`, `beacon`, `fog`. Put `pilot` in a slot to drive with the stick or WASD + Space.

```bash
npm run match -- --seed 42 --mode shatter
npm run balance -- --n 8
```

## The six algorithms

| Id | Algorithm | Kit | Overlay |
| --- | --- | --- | --- |
| path | A* search | heavy mortar | planned path |
| flow | potential fields | light seeker | force arrows |
| roll | Monte Carlo | scattergun | scored rollouts |
| bayes | belief tracking | laser EMP | heat map |
| blitz | greedy chase | rail slug | aim line |
| mini | 1-ply threat | ricochet / mine | safest-move scores |

League runs a seeded 1v1 payoff. Guide explains each tell.

## Glass-box rules

- Simulation code does not call `Math.random` or read the DOM.
- Thoughts are recorded for the spectator and excluded from the fingerprint.
- A throwing brain sits still; the match continues.
- Resize and fold do not restart the match.

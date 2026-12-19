import { DIRS, DIR_LIST, blocked, manhattan } from "../engine/geo";
import type { BrainFactory, Dir, Observation } from "../engine/types";
import { canShoot, decide, nearestEnemy, shotLine } from "./helpers";

function sampleScore(obs: Observation, move: Dir | "stay", foeX: number, foeY: number): number {
  let x = obs.self.x;
  let y = obs.self.y;
  if (move !== "stay") {
    x += DIRS[move].x;
    y += DIRS[move].y;
  }
  if (blocked(obs.grid, x, y)) return -20;
  let score = 8 - manhattan({ x, y }, { x: foeX, y: foeY });
  for (const b of obs.bullets) {
    if (b.ownerId !== obs.self.id && manhattan({ x, y }, b) <= 1) score -= 6;
  }
  if (obs.mode === "beacon") {
    score += 4 - manhattan({ x, y }, { x: Math.floor(obs.width / 2), y: Math.floor(obs.height / 2) });
  }
  for (let i = 0; i < 4; i += 1) {
    const dir = DIR_LIST[Math.floor(obs.rng() * 4)];
    const nx = x + DIRS[dir].x;
    const ny = y + DIRS[dir].y;
    if (!blocked(obs.grid, nx, ny)) {
      x = nx;
      y = ny;
    }
    score += 0.4 * (8 - manhattan({ x, y }, { x: foeX, y: foeY }));
  }
  return score;
}

/** Monte Carlo: score a handful of seeded rollouts, pick the best first step. */
export const createRoll: BrainFactory = () => ({
  meta: {
    id: "roll",
    name: "ROLL",
    title: "Gambler",
    algorithm: "Monte Carlo rollouts",
    motto: "Try the futures. Keep the luckiest first step.",
    color: "#fbbf24",
    kitId: "roll",
    lesson: "A short rollout can miss a mine that lands two ticks later.",
  },
  think(obs) {
    const foe = nearestEnemy(obs);
    const fx = foe?.x ?? Math.floor(obs.width / 2);
    const fy = foe?.y ?? Math.floor(obs.height / 2);
    const options = (["stay", ...DIR_LIST] as Array<Dir | "stay">).map((move) => ({
      label: move,
      score: sampleScore(obs, move, fx, fy),
      chosen: false,
    }));
    options.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    options[0].chosen = true;
    const move = options[0].label as Dir | "stay";
    const los = foe ? canShoot(obs, foe) : null;
    const fire = Boolean(foe && obs.self.cooldown === 0 && manhattan(obs.self, foe) <= 4);
    return decide(move, fire, {
      intent: `Best rollout is ${move} (${options[0].score.toFixed(1)}).`,
      state: "SAMPLE",
      path: foe ? [{ x: foe.x, y: foe.y }] : [],
      targetId: foe?.id ?? null,
      options: options.map((o) => ({ label: o.label, score: Number(o.score.toFixed(2)), chosen: o.chosen })),
      shotPath: los && foe ? shotLine(obs.self, los, 4) : [],
    }, los ?? undefined);
  },
});

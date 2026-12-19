import { DIRS, DIR_LIST, blocked, manhattan } from "../engine/geo";
import type { BrainFactory, Dir, Observation } from "../engine/types";
import { canShoot, decide, nearestEnemy, shotLine } from "./helpers";

function threatAt(obs: Observation, x: number, y: number): number {
  let t = 0;
  for (const b of obs.bullets) {
    if (b.ownerId === obs.self.id) continue;
    t += Math.max(0, 3 - manhattan({ x, y }, b));
  }
  for (const m of obs.mines) {
    if (m.ownerId !== obs.self.id && m.x === x && m.y === y) t += 5;
  }
  for (const e of obs.enemies) {
    if ((e.x === x || e.y === y) && manhattan({ x, y }, e) <= 5) t += 1.2;
  }
  if (obs.mode === "vice" && obs.stormInset > 0) {
    if (x < obs.stormInset || y < obs.stormInset || x >= obs.width - obs.stormInset || y >= obs.height - obs.stormInset) t += 4;
  }
  return t;
}

/** One-ply threat minimax: pick the legal cell with the lowest worst-case danger. */
export const createMini: BrainFactory = () => ({
  meta: {
    id: "mini",
    name: "MINI",
    title: "Threat look",
    algorithm: "1-ply minimax",
    motto: "Assume the worst adjacent future.",
    color: "#fb923c",
    kitId: "mini",
    lesson: "A one-ply horizon cannot see a mortar that lands in two ticks.",
  },
  think(obs) {
    const foe = nearestEnemy(obs);
    const options = (["stay", ...DIR_LIST] as Array<Dir | "stay">).map((move) => {
      let x = obs.self.x;
      let y = obs.self.y;
      if (move !== "stay") {
        x += DIRS[move].x;
        y += DIRS[move].y;
      }
      if (blocked(obs.grid, x, y)) return { label: move, score: -99, chosen: false };
      const threat = threatAt(obs, x, y);
      const chase = foe ? -0.35 * manhattan({ x, y }, foe) : 0;
      const hill =
        obs.mode === "beacon" ? -0.4 * manhattan({ x, y }, { x: Math.floor(obs.width / 2), y: Math.floor(obs.height / 2) }) : 0;
      return { label: move, score: Number((-threat + chase + hill).toFixed(2)), chosen: false };
    });
    options.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    options[0].chosen = true;
    const move = options[0].label as Dir | "stay";
    const los = foe ? canShoot(obs, foe) : null;
    const fire = Boolean(obs.self.cooldown === 0 && (move === "stay" || (los && foe && manhattan(obs.self, foe) <= 6)));
    return decide(move, fire, {
      intent: `Safest reply is ${move} (score ${options[0].score}).`,
      state: move === "stay" ? "MINE" : "EVADE",
      path: foe ? [{ x: foe.x, y: foe.y }] : [],
      targetId: foe?.id ?? null,
      options,
      shotPath: los && foe ? shotLine(obs.self, los, 8) : [],
    }, los ?? undefined);
  },
});

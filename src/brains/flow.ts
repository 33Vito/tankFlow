import { DIRS, DIR_LIST, blocked } from "../engine/geo";
import type { BrainFactory, Dir } from "../engine/types";
import { canShoot, decide, nearestEnemy, shotLine, threatened } from "./helpers";

/** Potential fields: attract to prey, repel walls, bullets, and the storm rim. */
export const createFlow: BrainFactory = () => ({
  meta: {
    id: "flow",
    name: "FLOW",
    title: "Field runner",
    algorithm: "Potential fields",
    motto: "Follow the net force.",
    color: "#67e8f9",
    kitId: "flow",
    lesson: "Potential fields cancel behind walls. That stall is a local minimum.",
  },
  think(obs) {
    const foe = nearestEnemy(obs);
    let ax = 0;
    let ay = 0;
    if (foe) {
      ax += foe.x - obs.self.x;
      ay += foe.y - obs.self.y;
    }
    if (obs.mode === "beacon") {
      ax += Math.floor(obs.width / 2) - obs.self.x;
      ay += Math.floor(obs.height / 2) - obs.self.y;
    }
    for (const dir of DIR_LIST) {
      const n = { x: obs.self.x + DIRS[dir].x, y: obs.self.y + DIRS[dir].y };
      if (blocked(obs.grid, n.x, n.y)) {
        ax -= DIRS[dir].x * 2.4;
        ay -= DIRS[dir].y * 2.4;
      }
    }
    for (const b of obs.bullets) {
      if (b.ownerId === obs.self.id) continue;
      const dx = obs.self.x - b.x;
      const dy = obs.self.y - b.y;
      const d = Math.max(1, Math.abs(dx) + Math.abs(dy));
      ax += (dx / d) * 3;
      ay += (dy / d) * 3;
    }
    if (obs.mode === "vice" && obs.stormInset > 0) {
      if (obs.self.x <= obs.stormInset + 1) ax += 2;
      if (obs.self.y <= obs.stormInset + 1) ay += 2;
      if (obs.self.x >= obs.width - obs.stormInset - 2) ax -= 2;
      if (obs.self.y >= obs.height - obs.stormInset - 2) ay -= 2;
    }
    let best: Dir | "stay" = "stay";
    let bestScore = -Infinity;
    for (const dir of DIR_LIST) {
      const n = { x: obs.self.x + DIRS[dir].x, y: obs.self.y + DIRS[dir].y };
      if (blocked(obs.grid, n.x, n.y)) continue;
      const score = DIRS[dir].x * ax + DIRS[dir].y * ay;
      if (score > bestScore) {
        bestScore = score;
        best = dir;
      }
    }
    if (threatened(obs) && best !== "stay") {
      /* keep fleeing along the net force */
    }
    const los = foe ? canShoot(obs, foe) : null;
    const fire = Boolean(foe && los && obs.self.cooldown === 0);
    const mag = Math.hypot(ax, ay) || 1;
    return decide(best, fire, {
      intent: foe ? `Net force toward ${foe.name}.` : "Drifting on residual field.",
      state: threatened(obs) ? "REPULSE" : "ATTRACT",
      path: foe ? [{ x: foe.x, y: foe.y }] : [],
      targetId: foe?.id ?? null,
      vectors: [
        { dx: ax / mag, dy: ay / mag, label: "net" },
        ...(foe ? [{ dx: Math.sign(foe.x - obs.self.x), dy: Math.sign(foe.y - obs.self.y), label: "pull" }] : []),
      ],
      shotPath: los && foe ? shotLine(obs.self, los, 6) : [],
    }, los ?? undefined);
  },
});

import { DIR_LIST, manhattan, pathfind, firstStep } from "../engine/geo";
import type { BrainFactory, Point } from "../engine/types";
import { canShoot, decide, nearestEnemy, occupied, shotLine } from "./helpers";

/** Belief hunter: remember last sightings, search the hottest cell, fire a beam on LOS. */
export const createBayes: BrainFactory = () => {
  const belief = new Map<string, { x: number; y: number; w: number }>();
  return {
    meta: {
      id: "bayes",
      name: "BAYES",
      title: "Belief hunter",
      algorithm: "Bayesian tracking",
      motto: "Hunt the hottest cell, not the last ghost.",
      color: "#c084fc",
      kitId: "bayes",
      lesson: "Fog makes the posterior stale. Sonar ticks rewrite the map.",
    },
    think(obs) {
      for (const [k, cell] of belief) {
        cell.w *= 0.86;
        if (cell.w < 0.08) belief.delete(k);
      }
      for (const e of obs.enemies) {
        belief.set(e.id, { x: e.x, y: e.y, w: 1 });
      }
      const foe = nearestEnemy(obs);
      let goal: Point = { x: Math.floor(obs.width / 2), y: Math.floor(obs.height / 2) };
      let bestW = -1;
      for (const cell of belief.values()) {
        if (cell.w > bestW) {
          bestW = cell.w;
          goal = { x: cell.x, y: cell.y };
        }
      }
      if (obs.mode === "beacon" && (!foe || manhattan(obs.self, goal) > 5)) {
        goal = { x: Math.floor(obs.width / 2), y: Math.floor(obs.height / 2) };
      }
      const path = pathfind(obs.grid, obs.self, goal, occupied(obs));
      const move = firstStep(path, obs.self);
      const los = foe ? canShoot(obs, foe) : null;
      const fire = Boolean(los && obs.self.cooldown === 0);
      const heat = [...belief.values()].map((c) => ({ x: c.x, y: c.y, value: c.w }));
      if (!heat.length) {
        for (const dir of DIR_LIST) {
          heat.push({ x: obs.self.x + (dir === "E" ? 2 : dir === "W" ? -2 : 0), y: obs.self.y + (dir === "S" ? 2 : dir === "N" ? -2 : 0), value: 0.2 });
        }
      }
      return decide(move, fire, {
        intent: foe ? `Posterior locks ${foe.name}.` : `Searching hottest cell ${goal.x},${goal.y}.`,
        state: foe ? "LOCK" : "SEARCH",
        path,
        targetId: foe?.id ?? null,
        heat,
        aim: goal,
        shotPath: los && foe ? shotLine(obs.self, los, 10) : [],
      }, los ?? undefined);
    },
  };
};

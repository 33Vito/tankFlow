import { manhattan } from "../engine/geo";
import type { BrainFactory } from "../engine/types";
import { canShoot, decide, nearestEnemy, shotLine, stepAlong } from "./helpers";

/** Greedy chase: close Manhattan distance and dump slugs on a lane. */
export const createBlitz: BrainFactory = () => ({
  meta: {
    id: "blitz",
    name: "BLITZ",
    title: "Greedy hunter",
    algorithm: "Greedy chase",
    motto: "Nearest body. Shortest step. Fire.",
    color: "#fb7185",
    kitId: "blitz",
    lesson: "Greedy distance ignores incoming fire and mines.",
  },
  think(obs) {
    const foe = nearestEnemy(obs);
    const goal =
      obs.mode === "beacon" && (!foe || manhattan(obs.self, foe) > 4)
        ? { x: Math.floor(obs.width / 2), y: Math.floor(obs.height / 2) }
        : foe
          ? { x: foe.x, y: foe.y }
          : { x: obs.self.x, y: obs.self.y };
    const { move: best, path } = stepAlong(obs, goal);
    const los = foe ? canShoot(obs, foe) : null;
    const fire = Boolean(los && obs.self.cooldown === 0);
    return decide(best, fire, {
      intent: foe ? `Closing on ${foe.name} (${manhattan(obs.self, foe)}).` : "No target. Holding.",
      state: fire ? "DUMP" : "CHASE",
      path,
      targetId: foe?.id ?? null,
      aim: goal,
      shotPath: los && foe ? shotLine(obs.self, los, manhattan(obs.self, foe)) : [],
    }, los ?? undefined);
  },
});

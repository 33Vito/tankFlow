import type { BrainFactory } from "../engine/types";
import { canShoot, decide, goalFor, nearestEnemy, stepAlong } from "./helpers";

/** A* cartographer: shortest route, mortar over walls. */
export const createPath: BrainFactory = () => ({
  meta: {
    id: "path",
    name: "PATH",
    title: "Cartographer",
    algorithm: "A* search",
    motto: "The shortest lane is still a lane.",
    color: "#5eead4",
    kitId: "path",
    lesson: "A* optimises distance, not danger. Watch it walk a mortar line.",
  },
  think(obs) {
    const foe = nearestEnemy(obs);
    const goal = goalFor(obs);
    const { move, path } = stepAlong(obs, goal);
    const los = foe ? canShoot(obs, foe) : null;
    const fire = Boolean(foe && obs.self.cooldown === 0 && manhattanSafe(obs, foe) <= 7);
    return decide(move, fire, {
      intent: foe ? `A* to ${foe.name} via ${path.length} cells.` : "Sweeping the nest.",
      state: fire ? "SHELL" : "ROUTE",
      path,
      targetId: foe?.id ?? null,
      aim: foe ? { x: foe.x, y: foe.y } : goal,
      shotPath: foe ? [{ x: foe.x, y: foe.y }] : [],
      options: [
        { label: "shortest path", score: path.length ? Number((1 / path.length).toFixed(2)) : 1, chosen: true },
        { label: "hold nest", score: 0.2 },
      ],
    }, los ?? undefined);
  },
});

function manhattanSafe(obs: { self: { x: number; y: number } }, foe: { x: number; y: number }): number {
  return Math.abs(obs.self.x - foe.x) + Math.abs(obs.self.y - foe.y);
}

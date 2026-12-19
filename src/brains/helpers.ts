import { aligned, firstStep, lineOfSight, manhattan, pathfind } from "../engine/geo";
import type { Action, Dir, Observation, Point, PublicTank, Thought } from "../engine/types";

export function nearestEnemy(obs: Observation): PublicTank | null {
  if (!obs.enemies.length) return null;
  return [...obs.enemies].sort((a, b) => manhattan(obs.self, a) - manhattan(obs.self, b) || a.id.localeCompare(b.id))[0];
}

export function occupied(obs: Observation): Set<string> {
  return new Set(obs.enemies.map((e) => `${e.x},${e.y}`));
}

export function goalFor(obs: Observation): Point {
  if (obs.mode === "beacon") {
    return { x: Math.floor(obs.width / 2), y: Math.floor(obs.height / 2) };
  }
  const foe = nearestEnemy(obs);
  return foe ? { x: foe.x, y: foe.y } : { x: obs.self.x, y: obs.self.y };
}

export function canShoot(obs: Observation, target: PublicTank): Dir | null {
  const dir = aligned(obs.self, target);
  if (!dir) return null;
  if (!lineOfSight(obs.grid, obs.self.x, obs.self.y, target.x, target.y)) return null;
  return dir;
}

export function shotLine(from: Point, dir: Dir, steps: number): Point[] {
  const d = { N: { x: 0, y: -1 }, E: { x: 1, y: 0 }, S: { x: 0, y: 1 }, W: { x: -1, y: 0 } }[dir];
  const path: Point[] = [];
  for (let i = 1; i <= steps; i += 1) path.push({ x: from.x + d.x * i, y: from.y + d.y * i });
  return path;
}

export function decide(
  move: Action["move"],
  fire: boolean,
  thought: Thought,
  face?: Dir,
): Action {
  return { move, fire, face, thought };
}

export function stepAlong(obs: Observation, goal: Point): { move: Action["move"]; path: Point[] } {
  const path = pathfind(obs.grid, obs.self, goal, occupied(obs));
  return { move: firstStep(path, obs.self), path };
}

export function threatened(obs: Observation): boolean {
  return obs.bullets.some((b) => b.ownerId !== obs.self.id && manhattan(b, obs.self) <= 2);
}

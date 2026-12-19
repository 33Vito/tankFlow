import type { Dir, Point } from "./types";

export const DIRS: Record<Dir, Point> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

export const DIR_LIST: Dir[] = ["N", "E", "S", "W"];

export function blocked(grid: number[][], x: number, y: number): boolean {
  if (y < 0 || x < 0 || y >= grid.length || x >= grid[0].length) return true;
  return grid[y][x] !== 0;
}

export function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function dirToward(from: Point, to: Point): Dir {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "E" : "W";
  return dy >= 0 ? "S" : "N";
}

export function opposite(dir: Dir): Dir {
  if (dir === "N") return "S";
  if (dir === "S") return "N";
  if (dir === "E") return "W";
  return "E";
}

export function lineOfSight(grid: number[][], x0: number, y0: number, x1: number, y1: number): boolean {
  if (x0 === x1) {
    const step = y1 > y0 ? 1 : -1;
    for (let y = y0 + step; y !== y1; y += step) {
      if (blocked(grid, x0, y)) return false;
    }
    return true;
  }
  if (y0 === y1) {
    const step = x1 > x0 ? 1 : -1;
    for (let x = x0 + step; x !== x1; x += step) {
      if (blocked(grid, x, y0)) return false;
    }
    return true;
  }
  return false;
}

export function aligned(a: Point, b: Point): Dir | null {
  if (a.x === b.x && a.y !== b.y) return b.y < a.y ? "N" : "S";
  if (a.y === b.y && a.x !== b.x) return b.x < a.x ? "W" : "E";
  return null;
}

/** 4-connected BFS. Returns cells from the first step through the goal, or []. */
export function pathfind(grid: number[][], start: Point, goal: Point, blockedCells?: Set<string>): Point[] {
  if (start.x === goal.x && start.y === goal.y) return [];
  const key = (p: Point) => `${p.x},${p.y}`;
  const q: Point[] = [start];
  const prev = new Map<string, string | null>();
  prev.set(key(start), null);
  while (q.length) {
    const cur = q.shift()!;
    for (const dir of DIR_LIST) {
      const next = { x: cur.x + DIRS[dir].x, y: cur.y + DIRS[dir].y };
      const k = key(next);
      if (prev.has(k)) continue;
      const isGoal = next.x === goal.x && next.y === goal.y;
      if (!isGoal && (blocked(grid, next.x, next.y) || blockedCells?.has(k))) continue;
      if (isGoal && blocked(grid, next.x, next.y) && grid[next.y]?.[next.x] !== 1) continue;
      prev.set(k, key(cur));
      if (isGoal) {
        const path: Point[] = [];
        let walk: string | null = k;
        while (walk && walk !== key(start)) {
          const [x, y] = walk.split(",").map(Number);
          path.push({ x, y });
          walk = prev.get(walk) ?? null;
        }
        return path.reverse();
      }
      q.push(next);
    }
  }
  return [];
}

export function firstStep(path: Point[], from: Point): Dir | "stay" {
  if (!path.length) return "stay";
  const n = path[0];
  if (n.x === from.x && n.y === from.y - 1) return "N";
  if (n.x === from.x && n.y === from.y + 1) return "S";
  if (n.y === from.y && n.x === from.x + 1) return "E";
  if (n.y === from.y && n.x === from.x - 1) return "W";
  return "stay";
}

import { isWall, lineOfSight } from '../engine/arena';
import type { Vec } from '../engine/geometry';
import type { ArenaMap } from '../engine/types';
import { DMath } from '../engine/dmath';

export interface PathResult {
  /** Tile-centre waypoints from start (exclusive) to goal (inclusive). */
  path: Vec[];
  cost: number;
  /** Number of tiles A* expanded (shown to spectators as "effort"). */
  expanded: number;
}

const DIRS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** Extra cost for hugging walls, so routes keep a tank-width of clearance. */
function wallPenalty(map: ArenaMap, c: number, r: number): number {
  let n = 0;
  for (const [dc, dr] of DIRS) if (isWall(map, c + dc, r + dr)) n++;
  return n * 0.15;
}

/**
 * Classic A* on the tile grid (8-connected, no corner cutting, octile heuristic).
 * Deterministic: ties are broken by insertion order.
 */
export function astar(map: ArenaMap, from: Vec, to: Vec): PathResult | null {
  const { cols, rows } = map;
  const sc = Math.floor(from.x);
  const sr = Math.floor(from.y);
  const gc = Math.floor(to.x);
  const gr = Math.floor(to.y);
  if (isWall(map, gc, gr) || isWall(map, sc, sr)) return null;
  const N = cols * rows;
  const g = new Float64Array(N).fill(Infinity);
  const parent = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const h = (c: number, r: number) => {
    const dx = Math.abs(c - gc);
    const dy = Math.abs(r - gr);
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
  };
  // Small binary heap keyed on f, with a sequence number for stable ties.
  const heap: [number, number, number][] = [];
  let seq = 0;
  const push = (f: number, i: number) => {
    heap.push([f, seq++, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (less(heap[k], heap[p])) {
        [heap[k], heap[p]] = [heap[p], heap[k]];
        k = p;
      } else break;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === k) break;
        [heap[k], heap[m]] = [heap[m], heap[k]];
        k = m;
      }
    }
    return top[2];
  };
  const start = sr * cols + sc;
  const goal = gr * cols + gc;
  g[start] = 0;
  push(h(sc, sr), start);
  let expanded = 0;
  while (heap.length) {
    const i = pop();
    if (closed[i]) continue;
    closed[i] = 1;
    expanded++;
    if (i === goal) break;
    const c = i % cols;
    const r = (i - c) / cols;
    for (const [dc, dr, step] of DIRS) {
      const nc = c + dc;
      const nr = r + dr;
      if (isWall(map, nc, nr)) continue;
      if (dc && dr && (isWall(map, c + dc, r) || isWall(map, c, r + dr))) continue;
      const j = nr * cols + nc;
      if (closed[j]) continue;
      const ng = g[i] + step + wallPenalty(map, nc, nr);
      if (ng < g[j]) {
        g[j] = ng;
        parent[j] = i;
        push(ng + h(nc, nr), j);
      }
    }
  }
  if (!Number.isFinite(g[goal])) return null;
  const path: Vec[] = [];
  for (let i = goal; i !== start && i >= 0; i = parent[i]) {
    const c = i % cols;
    path.push({ x: c + 0.5, y: (i - c) / cols + 0.5 });
  }
  path.reverse();
  if (path.length) path[path.length - 1] = { x: to.x, y: to.y };
  return { path, cost: g[goal], expanded };
}

function less(a: [number, number, number], b: [number, number, number]) {
  return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
}

/** Line of sight wide enough for a tank (centre line plus two offset rails). */
export function clearLine(map: ArenaMap, a: Vec, b: Vec, radius: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = DMath.hypot(dx, dy) || 1;
  const ox = (-dy / l) * radius;
  const oy = (dx / l) * radius;
  return (
    lineOfSight(map, a.x, a.y, b.x, b.y) &&
    lineOfSight(map, a.x + ox, a.y + oy, b.x + ox, b.y + oy) &&
    lineOfSight(map, a.x - ox, a.y - oy, b.x - ox, b.y - oy)
  );
}

/** "String pulling": drop waypoints that can be skipped in a straight line. */
export function smoothPath(map: ArenaMap, from: Vec, path: Vec[], radius: number): Vec[] {
  if (path.length <= 1) return path;
  const out: Vec[] = [];
  let anchor = from;
  let i = 0;
  while (i < path.length) {
    let j = path.length - 1;
    while (j > i && !clearLine(map, anchor, path[j], radius)) j--;
    out.push(path[j]);
    anchor = path[j];
    i = j + 1;
  }
  return out;
}

export function pathLength(from: Vec, path: Vec[]): number {
  let l = 0;
  let p = from;
  for (const q of path) {
    l += DMath.hypot(q.x - p.x, q.y - p.y);
    p = q;
  }
  return l;
}

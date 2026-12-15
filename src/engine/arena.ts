import type { ArenaConfig, MapLayout } from './config';
import type { Vec } from './geometry';
import { Rng } from './rng';
import type { ArenaMap } from './types';

/** Obstacle stamps (dx, dy offsets) placed in the top-left quadrant, then mirrored. */
const SHAPES: [number, number][][] = [
  [[0, 0]],
  [[0, 0], [1, 0]],
  [[0, 0], [0, 1]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [0, 1], [0, 2]],
  [[0, 0], [1, 0], [0, 1]],
  [[0, 0], [1, 0], [1, 1]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
];

export const FLOOR = 0;
export const WALL = 1;
export const CRATE = 2;

/** Blocks movement, shells and line of sight: walls AND crates. */
export function isWall(map: ArenaMap, c: number, r: number): boolean {
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return true;
  return map.walls[r * map.cols + c] !== FLOOR;
}

/** Indestructible wall (or outside the map). */
export function isSolid(map: ArenaMap, c: number, r: number): boolean {
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return true;
  return map.walls[r * map.cols + c] === WALL;
}

export function isCrate(map: ArenaMap, c: number, r: number): boolean {
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
  return map.walls[r * map.cols + c] === CRATE;
}

export function isWallAt(map: ArenaMap, x: number, y: number): boolean {
  return isWall(map, Math.floor(x), Math.floor(y));
}

/** Eight spawns: corners first (duels use opposite corners), then edge midpoints. */
export function spawnPoints(cols: number, rows: number): Vec[] {
  const midX = cols / 2;
  const midY = rows / 2;
  return [
    { x: 1.5, y: 1.5 },
    { x: cols - 1.5, y: rows - 1.5 },
    { x: cols - 1.5, y: 1.5 },
    { x: 1.5, y: rows - 1.5 },
    { x: midX, y: 1.5 },
    { x: midX, y: rows - 1.5 },
    { x: 1.5, y: midY },
    { x: cols - 1.5, y: midY },
  ];
}

export const LAYOUTS: Exclude<MapLayout, 'auto'>[] = ['blocks', 'pillars', 'maze', 'fortress', 'islands'];

/**
 * Generate a 4-fold mirror-symmetric arena (fair for every spawn), with all
 * open tiles connected. Deterministic for a given seed.
 */
export function generateArena(config: ArenaConfig, seed: number): ArenaMap {
  const { cols, rows } = config;
  const spawns = spawnPoints(cols, rows);
  const rng = new Rng(seed).fork('map');
  const layout = config.layout === 'auto' ? rng.pick(LAYOUTS) : config.layout;
  for (let attempt = 0; attempt < 60; attempt++) {
    const map = tryGenerate(config, rng, spawns, layout);
    if (map) return map;
  }
  // Fallback: open arena with border only (never expected in practice).
  return { cols, rows, walls: borderOnly(cols, rows), spawns, layout: 'open' };
}

function borderOnly(cols: number, rows: number): Uint8Array {
  const walls = new Uint8Array(cols * rows);
  for (let c = 0; c < cols; c++) {
    walls[c] = 1;
    walls[(rows - 1) * cols + c] = 1;
  }
  for (let r = 0; r < rows; r++) {
    walls[r * cols] = 1;
    walls[r * cols + cols - 1] = 1;
  }
  return walls;
}

function tryGenerate(config: ArenaConfig, rng: Rng, spawns: Vec[], layout: Exclude<MapLayout, 'auto'>): ArenaMap | null {
  const { cols, rows } = config;
  const walls = borderOnly(cols, rows);
  const halfC = Math.floor(cols / 2);
  const halfR = Math.floor(rows / 2);
  const mirror = (c: number, r: number): [number, number][] => [
    [c, r],
    [cols - 1 - c, r],
    [c, rows - 1 - r],
    [cols - 1 - c, rows - 1 - r],
  ];
  const reserved = (c: number, r: number) => {
    // Keep spawn pockets and the arena centre (the hill) open.
    for (const s of spawns) {
      if (Math.abs(c + 0.5 - s.x) < 2.2 && Math.abs(r + 0.5 - s.y) < 2.2) return true;
    }
    return c >= halfC - 2 && r >= halfR - 2;
  };
  const put = (c: number, r: number, v: number) => {
    if (c < 1 || r < 1 || c >= halfC || r >= halfR || reserved(c, r)) return;
    for (const [cc, rr] of mirror(c, r)) walls[rr * cols + cc] = v;
  };
  const stamp = (c0: number, r0: number, shape: [number, number][], v = WALL) => {
    for (const [dx, dy] of shape) put(c0 + dx, r0 + dy, v);
  };
  const density = config.obstacleDensity;
  if (density > 0) {
    switch (layout) {
      case 'blocks': {
        const blocks = density + rng.int(0, 2);
        for (let i = 0; i < blocks; i++) stamp(rng.int(1, halfC - 1), rng.int(1, halfR - 1), rng.pick(SHAPES));
        break;
      }
      case 'open': {
        for (let i = 0; i < Math.max(1, Math.round(density / 3)); i++) stamp(rng.int(3, halfC - 2), rng.int(3, halfR - 2), [[0, 0]]);
        break;
      }
      case 'pillars': {
        // A regular colonnade with jitter: lots of short sight lines.
        const ox = rng.int(3, 4);
        const oy = rng.int(3, 4);
        for (let c = ox; c < halfC; c += 3) {
          for (let r = oy; r < halfR; r += 3) {
            if (rng.chance(0.15)) continue;
            stamp(c, r, rng.chance(0.3) ? [[0, 0], [1, 0], [0, 1], [1, 1]] : [[0, 0]]);
          }
        }
        break;
      }
      case 'maze': {
        // Long thin walls: corridors and dead ends. Pathfinding heaven, potential-field hell.
        const n = density + 2 + rng.int(0, 2);
        for (let i = 0; i < n; i++) {
          const len = rng.int(3, 5);
          const horiz = rng.chance(0.5);
          const c0 = rng.int(1, halfC - 1);
          const r0 = rng.int(1, halfR - 1);
          stamp(c0, r0, Array.from({ length: len }, (_, k) => (horiz ? [k, 0] : [0, k]) as [number, number]));
        }
        break;
      }
      case 'fortress': {
        // A walled keep around the centre with a gate on every side, plus outer cover.
        const fc = halfC - 4;
        const fr = halfR - 4;
        for (let r = fr; r < halfR; r++) if (r !== halfR - 2) stampRaw(fc, r);
        for (let c = fc; c < halfC; c++) if (c !== halfC - 2) stampRaw(c, fr);
        for (let i = 0; i < Math.max(1, density - 2); i++) stamp(rng.int(1, fc - 2), rng.int(1, halfR - 1), rng.pick(SHAPES.slice(0, 5)));
        break;
      }
      case 'islands': {
        // Few hard walls; clusters of crates you can blow apart.
        for (let i = 0; i < Math.max(1, density - 2); i++) stamp(rng.int(1, halfC - 1), rng.int(1, halfR - 1), rng.pick(SHAPES.slice(0, 3)));
        for (let i = 0; i < density; i++) stamp(rng.int(2, halfC - 2), rng.int(2, halfR - 2), rng.pick(SHAPES.slice(5)), CRATE);
        break;
      }
    }
    // Scatter destructible crates on free tiles.
    const crates = config.crateDensity > 0 ? config.crateDensity + rng.int(0, 2) : 0;
    for (let i = 0; i < crates; i++) {
      const c = rng.int(1, halfC - 1);
      const r = rng.int(1, halfR - 1);
      if (walls[r * cols + c] === FLOOR) stamp(c, r, rng.chance(0.4) ? [[0, 0], [1, 0]] : [[0, 0]], CRATE);
    }
  }
  function stampRaw(c: number, r: number) {
    // Fortress walls may touch the reserved centre ring (but never spawns).
    for (const s of spawns) if (Math.abs(c + 0.5 - s.x) < 2.2 && Math.abs(r + 0.5 - s.y) < 2.2) return;
    for (const [cc, rr] of mirror(c, r)) walls[rr * cols + cc] = WALL;
  }
  const map: ArenaMap = { cols, rows, walls, spawns, layout };
  // Connectivity: every spawn must reach every other WITHOUT breaking crates,
  // and the centre must be reachable. Seal pockets that nothing can ever reach.
  const start = spawns[0];
  const seen = floodFill(map, Math.floor(start.x), Math.floor(start.y));
  for (const s of spawns) {
    if (!seen[Math.floor(s.y) * cols + Math.floor(s.x)]) return null;
  }
  if (!seen[(halfR - 1) * cols + (halfC - 1)]) return null;
  const reach = floodFill(map, Math.floor(start.x), Math.floor(start.y), true);
  for (let i = 0; i < walls.length; i++) {
    if (walls[i] === FLOOR && !reach[i]) walls[i] = WALL;
  }
  return map;
}

/** Tiles reachable from (c, r). With `throughCrates`, crates count as passable (they can be shot apart). */
export function floodFill(map: ArenaMap, c: number, r: number, throughCrates = false): Uint8Array {
  const seen = new Uint8Array(map.cols * map.rows);
  const stack: number[] = [r * map.cols + c];
  seen[r * map.cols + c] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const cc = i % map.cols;
    const rr = (i - cc) / map.cols;
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nc = cc + dc;
      const nr = rr + dr;
      if (throughCrates ? isSolid(map, nc, nr) : isWall(map, nc, nr)) continue;
      const j = nr * map.cols + nc;
      if (!seen[j]) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  return seen;
}

/** True if a circle at (x, y) overlaps any wall tile. */
export function circleHitsWall(map: ArenaMap, x: number, y: number, radius: number): boolean {
  const c0 = Math.floor(x - radius);
  const c1 = Math.floor(x + radius);
  const r0 = Math.floor(y - radius);
  const r1 = Math.floor(y + radius);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (!isWall(map, c, r)) continue;
      const nx = Math.max(c, Math.min(x, c + 1));
      const ny = Math.max(r, Math.min(y, r + 1));
      const dx = x - nx;
      const dy = y - ny;
      if (dx * dx + dy * dy < radius * radius) return true;
    }
  }
  return false;
}

/**
 * Line of sight between two points (grid traversal, Amanatides & Woo).
 * Returns true if no wall tile lies on the segment.
 */
export function lineOfSight(map: ArenaMap, ax: number, ay: number, bx: number, by: number): boolean {
  let c = Math.floor(ax);
  let r = Math.floor(ay);
  const ec = Math.floor(bx);
  const er = Math.floor(by);
  const dx = bx - ax;
  const dy = by - ay;
  const stepC = dx > 0 ? 1 : -1;
  const stepR = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? c + 1 - ax : ax - c) * tDeltaX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? r + 1 - ay : ay - r) * tDeltaY : Infinity;
  for (let guard = 0; guard < 512; guard++) {
    if (isWall(map, c, r)) return false;
    if (c === ec && r === er) return true;
    if (tMaxX < tMaxY) {
      if (tMaxX > 1) return true;
      tMaxX += tDeltaX;
      c += stepC;
    } else {
      if (tMaxY > 1) return true;
      tMaxY += tDeltaY;
      r += stepR;
    }
  }
  return true;
}

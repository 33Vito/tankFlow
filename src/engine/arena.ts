import type { ArenaConfig } from './config';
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

export function isWall(map: ArenaMap, c: number, r: number): boolean {
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return true;
  return map.walls[r * map.cols + c] === 1;
}

export function isWallAt(map: ArenaMap, x: number, y: number): boolean {
  return isWall(map, Math.floor(x), Math.floor(y));
}

export function spawnPoints(cols: number, rows: number): Vec[] {
  const midX = cols / 2;
  return [
    { x: 1.5, y: 1.5 },
    { x: cols - 1.5, y: rows - 1.5 },
    { x: cols - 1.5, y: 1.5 },
    { x: 1.5, y: rows - 1.5 },
    { x: midX, y: 1.5 },
    { x: midX, y: rows - 1.5 },
  ];
}

/**
 * Generate a 4-fold mirror-symmetric arena (fair for every spawn), with all
 * open tiles connected. Deterministic for a given seed.
 */
export function generateArena(config: ArenaConfig, seed: number): ArenaMap {
  const { cols, rows } = config;
  const spawns = spawnPoints(cols, rows);
  const rng = new Rng(seed).fork('map');
  for (let attempt = 0; attempt < 60; attempt++) {
    const map = tryGenerate(config, rng, spawns);
    if (map) return map;
  }
  // Fallback: open arena with border only (never expected in practice).
  return { cols, rows, walls: borderOnly(cols, rows), spawns };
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

function tryGenerate(config: ArenaConfig, rng: Rng, spawns: Vec[]): ArenaMap | null {
  const { cols, rows } = config;
  const walls = borderOnly(cols, rows);
  const halfC = Math.floor(cols / 2);
  const halfR = Math.floor(rows / 2);
  const set = (c: number, r: number) => {
    for (const [cc, rr] of [
      [c, r],
      [cols - 1 - c, r],
      [c, rows - 1 - r],
      [cols - 1 - c, rows - 1 - r],
    ]) {
      walls[rr * cols + cc] = 1;
    }
  };
  const reserved = (c: number, r: number) => {
    // Keep spawn pockets and the arena centre open.
    for (const s of spawns) {
      if (Math.abs(c + 0.5 - s.x) < 2.2 && Math.abs(r + 0.5 - s.y) < 2.2) return true;
    }
    return c >= halfC - 1 && r >= halfR - 1;
  };
  const blocks = config.obstacleDensity > 0 ? config.obstacleDensity + rng.int(0, 2) : 0;
  for (let i = 0; i < blocks; i++) {
    const shape = rng.pick(SHAPES);
    const c0 = rng.int(1, halfC - 1);
    const r0 = rng.int(1, halfR - 1);
    for (const [dx, dy] of shape) {
      const c = c0 + dx;
      const r = r0 + dy;
      if (c >= halfC || r >= halfR || reserved(c, r)) continue;
      set(c, r);
    }
  }
  const map: ArenaMap = { cols, rows, walls, spawns };
  // Connectivity: every spawn must reach every other; seal unreachable pockets.
  const start = spawns[0];
  const seen = floodFill(map, Math.floor(start.x), Math.floor(start.y));
  for (const s of spawns) {
    if (!seen[Math.floor(s.y) * cols + Math.floor(s.x)]) return null;
  }
  for (let i = 0; i < walls.length; i++) {
    if (!walls[i] && !seen[i]) walls[i] = 1;
  }
  return map;
}

export function floodFill(map: ArenaMap, c: number, r: number): Uint8Array {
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
      if (isWall(map, nc, nr)) continue;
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

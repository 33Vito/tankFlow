/**
 * Shared pure-math geometric & tactical helpers for tankFlow strategies.
 * Zero DOM dependencies, zero Math.random(), zero side effects.
 */

import {
  BULLET_SPEED,
  TANK_RADIUS,
  TILE_BRICK,
  TILE_STEEL,
} from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { castRay, getTile, isSolidTile } from '../core/maps.js';

/**
 * Compute smooth chassis throttle and turn commands to move toward a desired world angle.
 * @param {number} currentHeading
 * @param {number} desiredAngle
 * @param {number} [speedScale=1]
 * @param {boolean} [allowReverse=false]
 * @returns {{ throttle: number, turn: number }}
 */
export function steerTowardAngle(currentHeading, desiredAngle, speedScale = 1, allowReverse = false) {
  const diff = angleDiff(currentHeading, desiredAngle);
  const absDiff = Math.abs(diff);

  if (allowReverse && absDiff > Math.PI * 0.68) {
    const revDiff = angleDiff(normalizeAngle(currentHeading + Math.PI), desiredAngle);
    const turn = clamp(revDiff * 2.4, -1, 1);
    const align = Math.max(0.2, Math.cos(revDiff));
    return { throttle: -align * speedScale, turn };
  }

  const turn = clamp(diff * 2.4, -1, 1);
  // Slow down while pivoting sharply so the tank hugs tight corridors cleanly
  const throttle = absDiff > 1.35 ? 0.15 * speedScale : Math.max(0.25, Math.cos(diff)) * speedScale;
  return { throttle: clamp(throttle, -1, 1), turn };
}

/**
 * Steer toward a world coordinate (tx, ty).
 * @param {{ x: number, y: number, heading: number }} self
 * @param {number} tx
 * @param {number} ty
 * @param {{ speedScale?: number, allowReverse?: boolean, stopRadius?: number }} [opts]
 * @returns {{ throttle: number, turn: number, dist: number, angle: number }}
 */
export function steerTowardPoint(self, tx, ty, opts = {}) {
  const dx = tx - self.x;
  const dy = ty - self.y;
  const dist = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const stopRadius = opts.stopRadius ?? 6;
  if (dist <= stopRadius) {
    return { throttle: 0, turn: 0, dist, angle };
  }
  const { throttle, turn } = steerTowardAngle(
    self.heading,
    angle,
    opts.speedScale ?? 1,
    opts.allowReverse ?? false
  );
  return { throttle, turn, dist, angle };
}

/**
 * 2-step iterative linear intercept lead-angle solver.
 * @param {{ x: number, y: number }} self
 * @param {{ x: number, y: number, vx: number, vy: number }} target
 * @param {number} [bulletSpeed]
 * @returns {{ angle: number, interceptX: number, interceptY: number, leadTime: number }}
 */
export function computeLeadAim(self, target, bulletSpeed = BULLET_SPEED) {
  let px = target.x;
  let py = target.y;
  let t = 0;

  for (let i = 0; i < 2; i++) {
    const dist = Math.hypot(px - self.x, py - self.y);
    t = clamp(dist / bulletSpeed, 0, 1.15);
    px = target.x + target.vx * t;
    py = target.y + target.vy * t;
  }

  return {
    angle: Math.atan2(py - self.y, px - self.x),
    interceptX: px,
    interceptY: py,
    leadTime: t,
  };
}

/**
 * Check if a turret shot along `angle` reaches `targetDist` without hitting steel.
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {{ x: number, y: number }} self
 * @param {number} angle
 * @param {number} targetDist
 * @returns {{ clear: boolean, blockedByBrick: boolean, blockedBySteel: boolean, hitCol: number, hitRow: number, dist: number }}
 */
export function inspectShotLine(arena, self, angle, targetDist) {
  const ray = castRay(
    arena.tiles,
    arena.cols,
    arena.rows,
    arena.tileSize,
    self.x,
    self.y,
    angle,
    targetDist
  );
  if (!ray.hit || ray.dist >= targetDist - 10) {
    return {
      clear: true,
      blockedByBrick: false,
      blockedBySteel: false,
      hitCol: ray.col,
      hitRow: ray.row,
      dist: ray.dist,
    };
  }
  return {
    clear: false,
    blockedByBrick: ray.tile === TILE_BRICK,
    blockedBySteel: ray.tile === TILE_STEEL,
    hitCol: ray.col,
    hitRow: ray.row,
    dist: ray.dist,
  };
}

/**
 * Identify enemy projectiles on a near-collision course with `self` within `horizonSec`.
 * @param {import('../core/constants.js').TankObservation} obs
 * @param {number} [horizonSec=0.85]
 * @param {number} [dangerRadius=34]
 */
export function analyzeIncomingProjectiles(obs, horizonSec = 0.85, dangerRadius = 34) {
  const { self, visibleProjectiles } = obs;
  const threats = [];

  for (let i = 0; i < visibleProjectiles.length; i++) {
    const p = visibleProjectiles[i];
    if (p.ownerId === self.id) continue;

    const rx = self.x - p.x;
    const ry = self.y - p.y;
    const speedSq = p.vx * p.vx + p.vy * p.vy;
    if (speedSq < 1) continue;

    const tca = (rx * p.vx + ry * p.vy) / speedSq;
    if (tca < -0.02 || tca > horizonSec) continue;

    const clampedT = Math.max(0, tca);
    const closestX = p.x + p.vx * clampedT;
    const closestY = p.y + p.vy * clampedT;
    const dx = self.x - closestX;
    const dy = self.y - closestY;
    const cpaDist = Math.hypot(dx, dy);

    if (cpaDist <= dangerRadius) {
      const speed = Math.sqrt(speedSq);
      const dirX = p.vx / speed;
      const dirY = p.vy / speed;
      // Choose perpendicular side away from bullet line
      const cross = dirX * ry - dirY * rx;
      const sign = cross >= 0 ? 1 : -1;
      const perpX = -dirY * sign;
      const perpY = dirX * sign;

      threats.push({
        bullet: p,
        tca: clampedT,
        cpaDist,
        urgency: (1 - clampedT / horizonSec) * (1 - cpaDist / (dangerRadius + 10)),
        perpX,
        perpY,
      });
    }
  }

  threats.sort((a, b) => a.tca - b.tca);
  return threats;
}

/**
 * Simple local whisker check so steering around a solid corner doesn't grind into steel.
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {{ x: number, y: number }} self
 * @param {number} desiredAngle
 * @param {number} [probeDist=34]
 * @returns {number} adjusted angle
 */
export function avoidImmediateWall(arena, self, desiredAngle, probeDist = 34) {
  const centerRay = castRay(
    arena.tiles,
    arena.cols,
    arena.rows,
    arena.tileSize,
    self.x,
    self.y,
    desiredAngle,
    probeDist
  );
  if (!centerRay.hit) return desiredAngle;

  const offsets = [0.55, -0.55, 1.1, -1.1, 1.65, -1.65];
  let bestAngle = desiredAngle;
  let bestDist = centerRay.dist;
  for (let i = 0; i < offsets.length; i++) {
    const cand = normalizeAngle(desiredAngle + offsets[i]);
    const r = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, cand, probeDist * 1.4);
    if (!r.hit) return cand;
    if (r.dist > bestDist) {
      bestDist = r.dist;
      bestAngle = cand;
    }
  }
  return bestAngle;
}

/**
 * Distance from a point to the storm boundary (positive = safely inside, negative = outside).
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function stormMargin(arena, x, y) {
  const d = Math.hypot(x - arena.storm.x, y - arena.storm.y);
  return arena.storm.radius - d;
}

/**
 * Pick the most recent acoustic/combat cue point if no enemies are visible.
 * @param {import('../core/constants.js').TankObservation} obs
 * @returns {{ x: number, y: number, kind: string } | null}
 */
export function latestAcousticCue(obs) {
  for (let i = obs.recentEvents.length - 1; i >= 0; i--) {
    const ev = obs.recentEvents[i];
    if (ev.type === 'shot_heard') {
      return { x: ev.x, y: ev.y, kind: 'shot_heard' };
    }
    if (ev.type === 'wall_broken') {
      return {
        x: (ev.col + 0.5) * obs.arena.tileSize,
        y: (ev.row + 0.5) * obs.arena.tileSize,
        kind: 'wall_broken',
      };
    }
    if (ev.type === 'hit_taken') {
      return {
        x: clamp(obs.self.x + Math.cos(ev.fromAngle) * 180, obs.arena.tileSize * 2, obs.arena.width - obs.arena.tileSize * 2),
        y: clamp(obs.self.y + Math.sin(ev.fromAngle) * 180, obs.arena.tileSize * 2, obs.arena.height - obs.arena.tileSize * 2),
        kind: 'hit_taken',
      };
    }
  }
  return null;
}

/**
 * Check if a tile (col, row) is inside arena bounds and walkable (empty).
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {number} col
 * @param {number} row
 * @returns {boolean}
 */
export function isTileWalkable(arena, col, row) {
  return !isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col, row));
}

/**
 * Compute clearance score (0..1) of a point from surrounding solid tiles.
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function wallClearanceScore(arena, x, y) {
  const c = Math.floor(x / arena.tileSize);
  const r = Math.floor(y / arena.tileSize);
  if (isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, c, r))) return 0;
  let solidNeighbors = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dc === 0 && dr === 0) continue;
      if (isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, c + dc, r + dr))) {
        solidNeighbors++;
      }
    }
  }
  const marginX = Math.min(x - arena.tileSize, arena.width - arena.tileSize - x);
  const marginY = Math.min(y - arena.tileSize, arena.height - arena.tileSize - y);
  const borderOk = Math.min(marginX, marginY) > TANK_RADIUS * 1.1 ? 1 : 0.3;
  return clamp((1 - solidNeighbors / 8) * borderOk, 0, 1);
}

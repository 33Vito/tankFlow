/**
 * Shared pure-math geometric, weapon, hazard, and mode-objective helpers for tankFlow strategies.
 * Zero DOM dependencies, zero Math.random(), zero side effects.
 */

import {
  BULLET_SPEED,
  TANK_RADIUS,
  TILE_BRICK,
  TILE_EMP_FLOOR,
  TILE_LAVA,
  TILE_STEEL,
} from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { castRay, getTile, hasLineOfSight, isSolidTile, tileToWorld, worldToTile } from '../core/maps.js';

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
  const throttle = absDiff > 1.35 ? 0.15 * speedScale : Math.max(0.25, Math.cos(diff)) * speedScale;
  return { throttle: clamp(throttle, -1, 1), turn };
}

/**
 * Steer toward a world coordinate (tx, ty).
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
 */
export function computeLeadAim(self, target, bulletSpeed = BULLET_SPEED) {
  const spd = bulletSpeed > 10 ? bulletSpeed : BULLET_SPEED;
  let px = target.x;
  let py = target.y;
  let t = 0;

  for (let i = 0; i < 2; i++) {
    const dist = Math.hypot(px - self.x, py - self.y);
    t = clamp(dist / spd, 0, 1.15);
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
 * Check if a turret shot along `angle` reaches `targetDist` without hitting walls.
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
 * Inspect a Phase Rail-Beam shot line that can pierce through up to 1 brick tile (halts on steel or 2nd brick).
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {{ x: number, y: number }} self
 * @param {number} angle
 * @param {number} targetDist
 */
export function inspectRailLine(arena, self, angle, targetDist) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const maxD = Math.min(560, targetDist);
  let curX = self.x;
  let curY = self.y;
  let traveled = 0;
  let piercedBrick = false;
  let brickPt = null;
  let piercedIdx = -1;

  for (let seg = 0; seg < 4 && traveled < maxD; seg++) {
    const rem = maxD - traveled;
    const ray = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, curX, curY, angle, rem);
    if (!ray.hit) {
      return {
        clear: true,
        piercedBrick,
        blockedBySteel: false,
        endX: self.x + dx * maxD,
        endY: self.y + dy * maxD,
        brickPt,
        dist: maxD,
      };
    }
    const hitDist = traveled + ray.dist;
    const idx = ray.row * arena.cols + ray.col;
    if (ray.tile === TILE_STEEL) {
      return {
        clear: hitDist >= targetDist - 14,
        piercedBrick,
        blockedBySteel: hitDist < targetDist - 14,
        endX: ray.x,
        endY: ray.y,
        brickPt,
        dist: hitDist,
      };
    }
    if (ray.tile === TILE_BRICK) {
      if (idx === piercedIdx) {
        traveled += Math.min(rem, arena.tileSize * 0.25 + 2);
        curX = self.x + dx * traveled;
        curY = self.y + dy * traveled;
        continue;
      }
      if (!piercedBrick) {
        piercedBrick = true;
        piercedIdx = idx;
        brickPt = { x: ray.x, y: ray.y };
        let exitDist = hitDist + 2;
        while (exitDist < maxD) {
          const tc = Math.floor((self.x + dx * exitDist) / arena.tileSize);
          const tr = Math.floor((self.y + dy * exitDist) / arena.tileSize);
          if (tr * arena.cols + tc !== idx) break;
          exitDist += 5;
        }
        traveled = Math.min(maxD, exitDist);
        curX = self.x + dx * traveled;
        curY = self.y + dy * traveled;
      } else {
        return {
          clear: hitDist >= targetDist - 14,
          piercedBrick: true,
          blockedBySteel: false,
          endX: ray.x,
          endY: ray.y,
          brickPt,
          dist: hitDist,
        };
      }
    } else {
      break;
    }
  }

  return {
    clear: true,
    piercedBrick,
    blockedBySteel: false,
    endX: self.x + dx * maxD,
    endY: self.y + dy * maxD,
    brickPt,
    dist: maxD,
  };
}

/**
 * Trace a multi-bounce Prism Ricochet ray off steel walls, testing intersection with an optional target.
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {number} x0
 * @param {number} y0
 * @param {number} angle
 * @param {number} [maxBounces=2]
 * @param {number} [maxDist=520]
 * @param {{ x: number, y: number, radius?: number } | null} [target=null]
 */
export function traceRicochetShot(arena, x0, y0, angle, maxBounces = 2, maxDist = 520, target = null) {
  let cx = x0;
  let cy = y0;
  let ang = angle;
  let rem = maxDist;
  const points = [{ x: x0, y: y0 }];
  const bouncePoints = [];
  let bounces = 0;
  let hitTarget = false;
  const hitR = target ? (target.radius || TANK_RADIUS) + 6 : 0;

  for (let seg = 0; seg <= maxBounces && rem > 8; seg++) {
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const ray = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, cx, cy, ang, rem);
    const segLen = ray.hit ? ray.dist : rem;

    if (target) {
      const rx = target.x - cx;
      const ry = target.y - cy;
      const proj = rx * dx + ry * dy;
      if (proj > 10 && proj <= segLen) {
        const perp = Math.abs(rx * -dy + ry * dx);
        if (perp <= hitR) {
          points.push({ x: cx + dx * proj, y: cy + dy * proj });
          hitTarget = true;
          break;
        }
      }
    }

    const endX = cx + dx * segLen;
    const endY = cy + dy * segLen;
    points.push({ x: endX, y: endY });

    if (!ray.hit || ray.tile !== TILE_STEEL || seg === maxBounces) {
      break;
    }

    // Reflect across exact wall face normal
    const hasNormal = ray.normalX !== 0 || ray.normalY !== 0;
    const nx = hasNormal ? ray.normalX : -dx;
    const ny = hasNormal ? ray.normalY : -dy;
    const nLen = Math.hypot(nx, ny) || 1;
    const unx = nx / nLen;
    const uny = ny / nLen;
    const dot = dx * unx + dy * uny;
    const rx = dx - 2 * dot * unx;
    const ry = dy - 2 * dot * uny;

    bounces++;
    bouncePoints.push({ x: ray.x, y: ray.y, bounceNum: bounces });
    cx = ray.x + unx * 2;
    cy = ray.y + uny * 2;
    ang = Math.atan2(ry, rx);
    rem -= segLen;
  }

  return { hitTarget, bounces, points, bouncePoints };
}

/**
 * Search for a 1- or 2-bounce steel bank shot hitting `target` (fast 18-ray angular sweep).
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {{ x: number, y: number }} self
 * @param {{ x: number, y: number, radius?: number }} target
 * @param {number} [maxBounces=2]
 */
export function findRicochetBankShot(arena, self, target, maxBounces = 2) {
  const directAngle = Math.atan2(target.y - self.y, target.x - self.x);
  // Check 16 symmetric candidate offset angles around direct sightline
  const offsets = [
    0.35, -0.35, 0.65, -0.65, 0.95, -0.95, 1.25, -1.25,
    1.55, -1.55, 1.9, -1.9, 2.3, -2.3, 2.75, -2.75,
  ];
  let best = null;
  for (let i = 0; i < offsets.length; i++) {
    const candAngle = normalizeAngle(directAngle + offsets[i]);
    const trace = traceRicochetShot(arena, self.x, self.y, candAngle, maxBounces, 540, target);
    if (trace.hitTarget && trace.bounces >= 1) {
      if (!best || trace.bounces < best.bounces) {
        best = { angle: candAngle, ...trace };
        if (best.bounces === 1) break;
      }
    }
  }
  return best;
}

/**
 * Identify enemy projectiles on a near-collision course with `self` within `horizonSec`.
 */
export function analyzeIncomingProjectiles(obs, horizonSec = 0.85, dangerRadius = 34) {
  const { self, visibleProjectiles } = obs;
  const threats = [];
  const rad = dangerRadius + Math.max(0, (self.radius || TANK_RADIUS) - TANK_RADIUS);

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

    if (cpaDist <= rad) {
      const speed = Math.sqrt(speedSq);
      const dirX = p.vx / speed;
      const dirY = p.vy / speed;
      const cross = dirX * ry - dirY * rx;
      const sign = cross >= 0 ? 1 : -1;
      const perpX = -dirY * sign;
      const perpY = dirX * sign;

      threats.push({
        bullet: p,
        tca: clampedT,
        cpaDist,
        urgency: (1 - clampedT / horizonSec) * (1 - cpaDist / (rad + 10)),
        perpX,
        perpY,
      });
    }
  }

  threats.sort((a, b) => a.tca - b.tca);
  return threats;
}

/**
 * Detect active arena telegraphs (mortars, meteors, charging rail-beams) and armed enemy mines
 * threatening `self`, returning escape vector + urgency.
 * @param {import('../core/constants.js').TankObservation} obs
 */
export function analyzeHazardThreats(obs) {
  const { self, arena, mines } = obs;
  let escapeX = 0;
  let escapeY = 0;
  let urgency = 0;

  const telegraphs = arena.telegraphs || [];
  for (let i = 0; i < telegraphs.length; i++) {
    const tg = telegraphs[i];
    if (tg.kind === 'supply_drop') continue;
    if (tg.ownerId && tg.ownerId === self.id) continue;

    if (tg.kind === 'beam' && tg.angle !== undefined) {
      const dx = Math.cos(tg.angle);
      const dy = Math.sin(tg.angle);
      const rx = self.x - tg.x;
      const ry = self.y - tg.y;
      const proj = rx * dx + ry * dy;
      if (proj > 0 && proj <= (tg.range || 560)) {
        const perp = Math.abs(rx * -dy + ry * dx);
        const dangerW = (self.radius || TANK_RADIUS) + 22;
        if (perp < dangerW) {
          const side = rx * -dy + ry * dx >= 0 ? 1 : -1;
          const u = (1 - perp / dangerW) * 1.4;
          escapeX += -dy * side * u;
          escapeY += dx * side * u;
          urgency = Math.max(urgency, u);
        }
      }
    } else if (tg.kind === 'mortar' || tg.kind === 'meteor') {
      const dx = self.x - tg.x;
      const dy = self.y - tg.y;
      const dist = Math.hypot(dx, dy);
      const dangerR = tg.radius + (self.radius || TANK_RADIUS) + 12;
      if (dist < dangerR) {
        const nx = dist > 1 ? dx / dist : 1;
        const ny = dist > 1 ? dy / dist : 0;
        const timeUrg = tg.ticksLeft <= 22 ? 1.5 : 0.9;
        const u = (1 - dist / dangerR) * timeUrg;
        escapeX += nx * u;
        escapeY += ny * u;
        urgency = Math.max(urgency, u);
      }
    }
  }

  // Armed hostile mines
  if (Array.isArray(mines)) {
    for (let i = 0; i < mines.length; i++) {
      const mn = mines[i];
      if (mn.isFriendly) continue;
      const dx = self.x - mn.x;
      const dy = self.y - mn.y;
      const dist = Math.hypot(dx, dy);
      const avoidR = mn.triggerRadius + (self.radius || TANK_RADIUS) + 26;
      if (dist < avoidR && dist > 0.5) {
        const u = (1 - dist / avoidR) * 1.25;
        escapeX += (dx / dist) * u;
        escapeY += (dy / dist) * u;
        urgency = Math.max(urgency, u);
      }
    }
  }

  // Standing in Lava or warning/active EMP floor
  const c = Math.floor(self.x / arena.tileSize);
  const r = Math.floor(self.y / arena.tileSize);
  const curTile = getTile(arena.tiles, arena.cols, arena.rows, c, r);
  const empDangerous = arena.hazards && arena.hazards.empPhase !== 'dormant';
  if (curTile === TILE_LAVA || (curTile === TILE_EMP_FLOOR && empDangerous)) {
    const toCenter = Math.atan2(arena.height / 2 - self.y, arena.width / 2 - self.x);
    escapeX += Math.cos(toCenter) * 0.9;
    escapeY += Math.sin(toCenter) * 0.9;
    urgency = Math.max(urgency, curTile === TILE_LAVA ? 0.95 : 0.75);
  }

  return { urgency, escapeX, escapeY };
}

/**
 * Tile traversal penalty for pathfinders & grid evaluators (Lava, EMP, telegraphs, enemy mines).
 */
export function getTileHazardCost(obs, col, row) {
  const { arena, mines } = obs;
  const tile = getTile(arena.tiles, arena.cols, arena.rows, col, row);
  let cost = 0;

  if (tile === TILE_LAVA) cost += 4.8;
  else if (tile === TILE_EMP_FLOOR) {
    const phase = arena.hazards?.empPhase || 'dormant';
    if (phase === 'active') cost += 3.8;
    else if (phase === 'warning') cost += 2.6;
  }

  const wx = (col + 0.5) * arena.tileSize;
  const wy = (row + 0.5) * arena.tileSize;

  const telegraphs = arena.telegraphs || [];
  for (let i = 0; i < telegraphs.length; i++) {
    const tg = telegraphs[i];
    if (tg.kind !== 'mortar' && tg.kind !== 'meteor') continue;
    if (tg.ownerId && tg.ownerId === obs.self.id) continue;
    const d = Math.hypot(wx - tg.x, wy - tg.y);
    if (d < tg.radius + 14) cost += 5.0;
  }

  if (Array.isArray(mines)) {
    for (let i = 0; i < mines.length; i++) {
      const mn = mines[i];
      if (mn.isFriendly) continue;
      if (Math.hypot(wx - mn.x, wy - mn.y) < mn.triggerRadius + 24) {
        cost += 4.5;
      }
    }
  }

  return cost;
}

/**
 * Compute a unified mode-aware tactical objective point for KOTH, CTF, Battle Royale, and Boss Raid.
 * Returns null in standard FFA.
 * @param {import('../core/constants.js').TankObservation} obs
 * @returns {{ x: number, y: number, urgency: number, label: string, kind: string } | null}
 */
export function findModeObjective(obs) {
  const { mode, self, tick } = obs;
  if (!mode || mode.id === 'ffa') return null;

  if (mode.id === 'koth' && mode.hill) {
    const ticksToShift = mode.hill.nextShiftTick - tick;
    if (ticksToShift > 0 && ticksToShift <= 75 && mode.hill.nextPos) {
      return {
        x: mode.hill.nextPos.x,
        y: mode.hill.nextPos.y,
        urgency: 0.85,
        label: 'ROTATE NEXT HILL',
        kind: 'koth_next',
      };
    }
    const dist = Math.hypot(mode.hill.x - self.x, mode.hill.y - self.y);
    return {
      x: mode.hill.x,
      y: mode.hill.y,
      urgency: dist > mode.hill.radius * 0.72 ? 0.95 : 0.75,
      label: mode.hill.ownerId === self.id ? 'HOLDING HILL' : 'CAPTURE HILL',
      kind: 'koth_hill',
    };
  }

  if (mode.id === 'ctf' && mode.cores) {
    const myCore = mode.cores.find((c) => c.teamId === mode.myTeam);
    const enemyCore = mode.cores.find((c) => c.teamId === mode.enemyTeam);

    // 1. If carrying enemy core: sprint home!
    if (self.carryingCore && mode.myBase) {
      return {
        x: mode.myBase.x,
        y: mode.myBase.y,
        urgency: 1.0,
        label: 'SCORE CORE!',
        kind: 'ctf_return',
      };
    }
    // 2. If own core is dropped nearby: return it immediately!
    if (myCore && myCore.state === 'dropped') {
      return {
        x: myCore.x,
        y: myCore.y,
        urgency: 0.95,
        label: 'RECOVER CORE',
        kind: 'ctf_recover',
      };
    }
    // 3. If enemy stole our core: intercept carrier!
    if (myCore && myCore.state === 'carried') {
      return {
        x: myCore.x,
        y: myCore.y,
        urgency: 0.92,
        label: 'HUNT CARRIER',
        kind: 'ctf_intercept',
      };
    }
    // 4. If an ally is carrying the enemy core: escort them home!
    if (enemyCore && enemyCore.state === 'carried' && enemyCore.carrierId !== self.id) {
      return {
        x: enemyCore.x,
        y: enemyCore.y,
        urgency: 0.78,
        label: 'ESCORT CARRIER',
        kind: 'ctf_escort',
      };
    }
    // 5. Otherwise raid the enemy core!
    if (enemyCore) {
      return {
        x: enemyCore.x,
        y: enemyCore.y,
        urgency: 0.85,
        label: 'RAID ENEMY CORE',
        kind: 'ctf_raid',
      };
    }
  }

  if (mode.id === 'battle-royale') {
    // Rush incoming supply drops if close & safe
    if (Array.isArray(mode.supplyDrops) && mode.supplyDrops.length > 0) {
      let bestDrop = null;
      let bestDist = Infinity;
      for (let i = 0; i < mode.supplyDrops.length; i++) {
        const d = mode.supplyDrops[i];
        const dist = Math.hypot(d.x - self.x, d.y - self.y);
        if (dist < 280 && dist < bestDist) {
          bestDist = dist;
          bestDrop = d;
        }
      }
      if (bestDrop) {
        return {
          x: bestDrop.x,
          y: bestDrop.y,
          urgency: 0.8,
          label: 'SUPPLY DROP',
          kind: 'br_supply',
        };
      }
    }
    // Rotate toward off-center next circle
    if (mode.nextCenter) {
      const dist = Math.hypot(mode.nextCenter.x - self.x, mode.nextCenter.y - self.y);
      const threshold = Math.max(70, (mode.nextRadius || 120) * 0.75);
      if (dist > threshold) {
        return {
          x: mode.nextCenter.x,
          y: mode.nextCenter.y,
          urgency: mode.stormPhase >= 2 ? 0.92 : 0.65,
          label: 'ROTATE SAFE ZONE',
          kind: 'br_zone',
        };
      }
    }
  }

  if (mode.id === 'boss-raid') {
    if (mode.role === 'raider') {
      // Spread raiders out around the Boss in a coordinated flank ring!
      const boss = obs.visibleEnemies.find((e) => e.id === mode.bossId || e.isBoss);
      const bx = boss ? boss.x : obs.arena.width * 0.5;
      const by = boss ? boss.y : obs.arena.height * 0.5;
      // Deterministic personal flank angle per raider id so raiders encircle instead of clumping
      let idHash = 0;
      for (let i = 0; i < self.id.length; i++) idHash = (idHash * 31 + self.id.charCodeAt(i)) | 0;
      const slotAngle = ((Math.abs(idHash) % 6) / 6) * Math.PI * 2 + tick * 0.008;
      const idealRing = self.weaponId === 'spread' || self.weaponId === 'vulcan' ? 155 : 225;
      return {
        x: clamp(bx + Math.cos(slotAngle) * idealRing, obs.arena.tileSize * 2, obs.arena.width - obs.arena.tileSize * 2),
        y: clamp(by + Math.sin(slotAngle) * idealRing, obs.arena.tileSize * 2, obs.arena.height - obs.arena.tileSize * 2),
        urgency: boss ? 0.65 : 0.88,
        label: boss ? 'FLANK BOSS' : 'CONVERGE BOSS',
        kind: 'boss_flank',
      };
    }
  }

  return null;
}

/**
 * Value heuristic for all 5 Overdrive power-up kinds.
 */
export function evaluatePickupValue(self, pk) {
  const hpFrac = self.hp / Math.max(1, self.maxHp);
  if (pk.kind === 'mega-ammo') return 95;
  if (pk.kind === 'shield') return (self.shield || 0) < 20 ? 78 : 30;
  if (pk.kind === 'haste') return 72;
  if (pk.kind === 'overcharge') return 76;
  if (pk.kind === 'heal') return hpFrac < 0.85 ? (1 - hpFrac) * 125 + 18 : 10;
  return 40;
}

/**
 * Simple local whisker check so steering around a solid corner doesn't grind into walls.
 */
export function avoidImmediateWall(arena, self, desiredAngle, probeDist = 34) {
  const dist = probeDist + Math.max(0, (self.radius || TANK_RADIUS) - TANK_RADIUS);
  const centerRay = castRay(
    arena.tiles,
    arena.cols,
    arena.rows,
    arena.tileSize,
    self.x,
    self.y,
    desiredAngle,
    dist
  );
  if (!centerRay.hit) return desiredAngle;

  const offsets = [0.55, -0.55, 1.1, -1.1, 1.65, -1.65];
  let bestAngle = desiredAngle;
  let bestDist = centerRay.dist;
  for (let i = 0; i < offsets.length; i++) {
    const cand = normalizeAngle(desiredAngle + offsets[i]);
    const r = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, cand, dist * 1.4);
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
 */
export function stormMargin(arena, x, y) {
  const d = Math.hypot(x - arena.storm.x, y - arena.storm.y);
  return arena.storm.radius - d;
}

/**
 * Pick the most recent acoustic/combat cue point if no enemies are visible.
 */
export function latestAcousticCue(obs) {
  for (let i = obs.recentEvents.length - 1; i >= 0; i--) {
    const ev = obs.recentEvents[i];
    if (ev.type === 'sonar_ping') {
      return { x: ev.x, y: ev.y, kind: 'sonar_ping' };
    }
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
 * Check if a tile (col, row) is inside arena bounds and walkable (not solid steel/brick).
 */
export function isTileWalkable(arena, col, row) {
  return !isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col, row));
}

/**
 * Compute clearance score (0..1) of a point from surrounding solid tiles.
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

// Reusable scratch buffers for zero-GC deterministic grid BFS navigation
let navBufSize = 0;
let navDist = new Int16Array(0);
let navQueue = new Int16Array(0);

const NAV_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * Fast deterministic waypoint finder around solid walls toward (toX, toY).
 * Returns target directly when unobstructed; otherwise runs a compact BFS on the arena tile grid
 * and returns a nearby unobstructed stepping-stone coordinate so non-A* strategies don't stall on maze walls.
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {number} fromX
 * @param {number} fromY
 * @param {number} toX
 * @param {number} toY
 * @returns {{ x: number, y: number, blocked: boolean, pathDist: number }}
 */
export function findNavWaypoint(arena, fromX, fromY, toX, toY, lookaheadSteps = 2) {
  const directDist = Math.hypot(toX - fromX, toY - fromY);
  if (
    directDist < arena.tileSize * 1.1 ||
    hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, fromX, fromY, toX, toY)
  ) {
    return { x: toX, y: toY, blocked: false, pathDist: directDist };
  }

  const { cols, rows, tiles, tileSize } = arena;
  const total = cols * rows;
  if (navBufSize < total) {
    navBufSize = total;
    navDist = new Int16Array(total);
    navQueue = new Int16Array(total);
  }

  const start = worldToTile(fromX, fromY, tileSize);
  const goal = worldToTile(toX, toY, tileSize);
  const sc = clamp(start.col, 1, cols - 2);
  const sr = clamp(start.row, 1, rows - 2);
  let gc = clamp(goal.col, 1, cols - 2);
  let gr = clamp(goal.row, 1, rows - 2);

  // If goal tile is solid, snap to nearest walkable neighbor
  if (isSolidTile(tiles[gr * cols + gc])) {
    let bestD = Infinity;
    let bestC = gc;
    let bestR = gr;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nc = gc + dc;
        const nr = gr + dr;
        if (nc <= 0 || nc >= cols - 1 || nr <= 0 || nr >= rows - 1) continue;
        if (!isSolidTile(tiles[nr * cols + nc])) {
          const d = dc * dc + dr * dr;
          if (d < bestD) {
            bestD = d;
            bestC = nc;
            bestR = nr;
          }
        }
      }
    }
    gc = bestC;
    gr = bestR;
  }

  const startIdx = sr * cols + sc;
  const goalIdx = gr * cols + gc;
  if (startIdx === goalIdx) {
    return { x: toX, y: toY, blocked: false, pathDist: directDist };
  }

  const runBfs = (allowBrick) => {
    navDist.fill(-1, 0, total);
    let head = 0;
    let tail = 0;
    navDist[goalIdx] = 0;
    navQueue[tail++] = goalIdx;

    while (head < tail) {
      const curr = navQueue[head++];
      if (curr === startIdx) return true;
      const cc = curr % cols;
      const cr = (curr - cc) / cols;
      const nextD = navDist[curr] + 1;

      for (let d = 0; d < 4; d++) {
        const nc = cc + NAV_DIRS[d][0];
        const nr = cr + NAV_DIRS[d][1];
        if (nc <= 0 || nc >= cols - 1 || nr <= 0 || nr >= rows - 1) continue;
        const nIdx = nr * cols + nc;
        if (navDist[nIdx] !== -1) continue;
        const tile = tiles[nIdx];
        if (tile === TILE_STEEL || (!allowBrick && tile === TILE_BRICK)) continue;
        navDist[nIdx] = nextD;
        navQueue[tail++] = nIdx;
      }
    }
    return navDist[startIdx] !== -1;
  };

  let reached = runBfs(false);
  if (!reached) reached = runBfs(true);
  if (!reached) {
    return { x: toX, y: toY, blocked: true, pathDist: directDist };
  }

  // Walk up to lookaheadSteps tiles downhill from start toward goal to produce a clean corner-rounding waypoint
  let curC = sc;
  let curR = sr;
  const steps = navDist[startIdx];
  for (let step = 0; step < lookaheadSteps; step++) {
    const curD = navDist[curR * cols + curC];
    if (curD <= 0) break;
    let bestC = curC;
    let bestR = curR;
    let bestScore = curD;
    for (let d = 0; d < NAV_DIRS.length; d++) {
      const dc = NAV_DIRS[d][0];
      const dr = NAV_DIRS[d][1];
      const nc = curC + dc;
      const nr = curR + dr;
      if (nc <= 0 || nc >= cols - 1 || nr <= 0 || nr >= rows - 1) continue;
      if (dc !== 0 && dr !== 0) {
        if (isSolidTile(tiles[curR * cols + nc]) || isSolidTile(tiles[nr * cols + curC])) continue;
      }
      const nd = navDist[nr * cols + nc];
      if (nd >= 0 && nd < bestScore) {
        bestScore = nd;
        bestC = nc;
        bestR = nr;
      }
    }
    if (bestC === curC && bestR === curR) break;
    curC = bestC;
    curR = bestR;
  }

  const wp = tileToWorld(curC, curR, tileSize);
  return { x: wp.x, y: wp.y, blocked: true, pathDist: steps * tileSize };
}

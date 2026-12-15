/**
 * Deterministic tank kinematics, wall sliding collisions, swept projectile impacts,
 * brick destruction, pickups, and shrinking storm mechanics.
 */

import {
  BULLET_DAMAGE,
  BULLET_OVERCHARGE_DAMAGE,
  BULLET_RADIUS,
  BULLET_SPEED,
  BULLET_TTL,
  DT,
  PICKUP_HEAL_AMOUNT,
  PICKUP_OVERCHARGE_TICKS,
  PICKUP_RADIUS,
  STORM_DAMAGE_PER_TICK,
  STORM_MIN_RADIUS,
  TANK_FIRE_COOLDOWN,
  TANK_MAX_HP,
  TANK_MAX_SPEED,
  TANK_MUZZLE_OFFSET,
  TANK_RADIUS,
  TANK_REVERSE_FACTOR,
  TANK_TURN_RATE,
  TANK_TURRET_RATE,
  TILE_BRICK,
  TILE_EMPTY,
} from './constants.js';
import { angleDiff, clamp, normalizeAngle } from './action.js';
import { castRay, getTile, isSolidTile } from './maps.js';

/**
 * Resolve circle-vs-solid-tile collisions so tanks slide smoothly along walls and corners.
 * @param {{ x: number, y: number }} body
 * @param {number} radius
 * @param {{ tiles: Uint8Array, cols: number, rows: number, tileSize: number, width: number, height: number }} arena
 */
export function resolveCircleWallCollision(body, radius, arena) {
  const { tiles, cols, rows, tileSize } = arena;

  for (let pass = 0; pass < 2; pass++) {
    const minCol = Math.max(0, Math.floor((body.x - radius) / tileSize));
    const maxCol = Math.min(cols - 1, Math.floor((body.x + radius) / tileSize));
    const minRow = Math.max(0, Math.floor((body.y - radius) / tileSize));
    const maxRow = Math.min(rows - 1, Math.floor((body.y + radius) / tileSize));

    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        if (!isSolidTile(getTile(tiles, cols, rows, c, r))) continue;

        const rectLeft = c * tileSize;
        const rectRight = rectLeft + tileSize;
        const rectTop = r * tileSize;
        const rectBottom = rectTop + tileSize;

        const closestX = clamp(body.x, rectLeft, rectRight);
        const closestY = clamp(body.y, rectTop, rectBottom);

        const dx = body.x - closestX;
        const dy = body.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < radius * radius) {
          if (distSq > 1e-12) {
            const dist = Math.sqrt(distSq);
            const overlap = radius - dist;
            body.x += (dx / dist) * overlap;
            body.y += (dy / dist) * overlap;
          } else {
            // Center fell inside solid tile: push out along minimal axis
            const leftPen = body.x - rectLeft;
            const rightPen = rectRight - body.x;
            const topPen = body.y - rectTop;
            const bottomPen = rectBottom - body.y;
            const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
            if (minPen === leftPen) body.x = rectLeft - radius;
            else if (minPen === rightPen) body.x = rectRight + radius;
            else if (minPen === topPen) body.y = rectTop - radius;
            else body.y = rectBottom + radius;
          }
        }
      }
    }
  }

  // Clamp strictly inside steel border
  const minX = tileSize + radius;
  const maxX = arena.width - tileSize - radius;
  const minY = tileSize + radius;
  const maxY = arena.height - tileSize - radius;
  body.x = clamp(body.x, minX, maxX);
  body.y = clamp(body.y, minY, maxY);
}

/**
 * Step a single tank's chassis and turret kinematics for one fixed tick.
 * @param {any} tank
 * @param {import('./constants.js').TankAction} action
 * @param {any} arena
 * @param {number} [dt]
 */
export function stepTankKinematics(tank, action, arena, dt = DT) {
  if (!tank.alive) return;

  // 1. Turret slew (either absolute aimAngle or relative turretTurn)
  const maxTurretStep = TANK_TURRET_RATE * dt;
  if (action.aimAngle !== null && action.aimAngle !== undefined) {
    const diff = angleDiff(tank.turretAngle, action.aimAngle);
    const delta = clamp(diff, -maxTurretStep, maxTurretStep);
    tank.turretAngle = normalizeAngle(tank.turretAngle + delta);
  } else {
    const turnRate = action.turretTurn ?? 0;
    tank.turretAngle = normalizeAngle(tank.turretAngle + turnRate * maxTurretStep);
  }

  // 2. Chassis rotation
  tank.heading = normalizeAngle(tank.heading + action.turn * TANK_TURN_RATE * dt);

  // 3. Linear translation + wall sliding
  const speed =
    action.throttle >= 0
      ? action.throttle * TANK_MAX_SPEED
      : action.throttle * TANK_MAX_SPEED * TANK_REVERSE_FACTOR;

  const oldX = tank.x;
  const oldY = tank.y;
  tank.x += Math.cos(tank.heading) * speed * dt;
  tank.y += Math.sin(tank.heading) * speed * dt;

  resolveCircleWallCollision(tank, TANK_RADIUS, arena);

  tank.vx = (tank.x - oldX) / dt;
  tank.vy = (tank.y - oldY) / dt;
}

/**
 * Separate overlapping alive tanks in canonical order and re-resolve wall bounds.
 * @param {any[]} tanks
 * @param {any} arena
 */
export function resolveTankToTankCollisions(tanks, arena) {
  const minDist = TANK_RADIUS * 2;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < tanks.length; i++) {
    const a = tanks[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < tanks.length; j++) {
      const b = tanks[j];
      if (!b.alive) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDistSq) {
        let nx = 1;
        let ny = 0;
        let dist = 0;
        if (distSq > 1e-12) {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
        }
        const push = (minDist - dist) * 0.5;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;

        resolveCircleWallCollision(a, TANK_RADIUS, arena);
        resolveCircleWallCollision(b, TANK_RADIUS, arena);
      }
    }
  }
}

/**
 * Apply damage to a brick tile; destroys brick and emits event if HP reaches 0.
 * @param {any} arena
 * @param {number} col
 * @param {number} row
 * @param {number} damage
 * @param {string} byTankId
 * @param {number} tick
 * @param {any[]} tickEvents
 */
export function damageBrickTile(arena, col, row, damage, byTankId, tick, tickEvents) {
  if (col < 0 || row < 0 || col >= arena.cols || row >= arena.rows) return;
  const idx = row * arena.cols + col;
  if (arena.tiles[idx] !== TILE_BRICK) return;

  const remaining = Math.max(0, arena.brickHp[idx] - damage);
  arena.brickHp[idx] = remaining;
  if (remaining <= 0) {
    arena.tiles[idx] = TILE_EMPTY;
    arena.brickHp[idx] = 0;
    tickEvents.push({
      type: 'wall_broken',
      tick,
      col,
      row,
      byTankId,
      x: (col + 0.5) * arena.tileSize,
      y: (row + 0.5) * arena.tileSize,
    });
  }
}

/**
 * Segment-vs-circle earliest hit fraction t in [0, 1], or Infinity if no hit.
 * @param {number} x0
 * @param {number} y0
 * @param {number} dx
 * @param {number} dy
 * @param {number} cx
 * @param {number} cy
 * @param {number} radius
 * @returns {number}
 */
export function segmentCircleHitFraction(x0, y0, dx, dy, cx, cy, radius) {
  const fx = x0 - cx;
  const fy = y0 - cy;
  const a = dx * dx + dy * dy;
  const rSq = radius * radius;

  // Already overlapping at start
  if (fx * fx + fy * fy <= rSq) return 0;
  if (a < 1e-12) return Infinity;

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - rSq;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;

  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-b - sqrtDisc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  const t2 = (-b + sqrtDisc) / (2 * a);
  if (t2 >= 0 && t2 <= 1) return t2;
  return Infinity;
}

/**
 * Attempt to fire a tank's main cannon.
 * Handles point-blank wall hits cleanly so a tank pressed against brick still breaches it.
 * @param {any} tank
 * @param {import('./constants.js').TankAction} action
 * @param {any} arena
 * @param {any[]} tanks
 * @param {any[]} projectiles
 * @param {() => number} allocProjectileId
 * @param {number} tick
 * @param {any[]} tickEvents
 * @param {() => number} getAliveCount
 * @param {(victim: any, cause: string, killer: any | null) => void} onEliminate
 */
export function tryFireTank(
  tank,
  action,
  arena,
  tanks,
  projectiles,
  allocProjectileId,
  tick,
  tickEvents,
  getAliveCount,
  onEliminate
) {
  if (!tank.alive || !action.fire || tank.fireCooldown > 0 || tank.ammo < 1) {
    return;
  }

  const angle = tank.turretAngle;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const damage = tank.overchargeTicks > 0 ? BULLET_OVERCHARGE_DAMAGE : BULLET_DAMAGE;

  tank.ammo -= 1;
  tank.fireCooldown = TANK_FIRE_COOLDOWN;
  tank.shotsFired += 1;

  const muzzleX = tank.x + cos * TANK_MUZZLE_OFFSET;
  const muzzleY = tank.y + sin * TANK_MUZZLE_OFFSET;

  tickEvents.push({
    type: 'shot_fired',
    tick,
    tankId: tank.id,
    x: tank.x,
    y: tank.y,
    angle,
  });

  // Check if muzzle itself hits a wall or point-blank enemy tank
  const wallRay = castRay(
    arena.tiles,
    arena.cols,
    arena.rows,
    arena.tileSize,
    tank.x,
    tank.y,
    angle,
    TANK_MUZZLE_OFFSET + BULLET_RADIUS
  );

  // Check point-blank enemy along barrel segment
  let pointBlankTarget = null;
  let bestT = Infinity;
  const segDx = muzzleX - tank.x;
  const segDy = muzzleY - tank.y;
  for (let i = 0; i < tanks.length; i++) {
    const other = tanks[i];
    if (!other.alive || other.id === tank.id) continue;
    const t = segmentCircleHitFraction(
      tank.x,
      tank.y,
      segDx,
      segDy,
      other.x,
      other.y,
      TANK_RADIUS + BULLET_RADIUS
    );
    if (t < bestT) {
      bestT = t;
      pointBlankTarget = other;
    }
  }

  const wallT = wallRay.hit ? wallRay.dist / Math.max(1e-6, TANK_MUZZLE_OFFSET) : Infinity;

  if (pointBlankTarget && bestT <= wallT) {
    applyBulletTankHit(tank, pointBlankTarget, damage, angle, tank.x + segDx * bestT, tank.y + segDy * bestT, tick, tickEvents, getAliveCount, onEliminate);
    return;
  }

  if (wallRay.hit) {
    if (wallRay.tile === TILE_BRICK) {
      damageBrickTile(arena, wallRay.col, wallRay.row, damage, tank.id, tick, tickEvents);
    }
    return;
  }

  projectiles.push({
    id: allocProjectileId(),
    ownerId: tank.id,
    x: muzzleX,
    y: muzzleY,
    vx: cos * BULLET_SPEED,
    vy: sin * BULLET_SPEED,
    angle,
    ttl: BULLET_TTL,
    damage,
  });
}

/**
 * Apply projectile hit damage to a target tank and handle elimination if lethal.
 * @param {any | null} attacker
 * @param {any} victim
 * @param {number} damage
 * @param {number} bulletAngle
 * @param {number} hitX
 * @param {number} hitY
 * @param {number} tick
 * @param {any[]} tickEvents
 * @param {() => number} getAliveCount
 * @param {(victim: any, cause: string, killer: any | null) => void} onEliminate
 */
export function applyBulletTankHit(
  attacker,
  victim,
  damage,
  bulletAngle,
  hitX,
  hitY,
  tick,
  tickEvents,
  getAliveCount,
  onEliminate
) {
  if (!victim.alive) return;

  const actualDamage = Math.min(victim.hp, damage);
  victim.hp = Math.max(0, victim.hp - damage);

  if (attacker) {
    attacker.shotsHit += 1;
    attacker.damageDealt += actualDamage;
  }

  const fromAngle = normalizeAngle(bulletAngle + Math.PI);
  tickEvents.push({
    type: 'hit',
    tick,
    attackerId: attacker ? attacker.id : null,
    targetId: victim.id,
    damage: actualDamage,
    remainingHp: victim.hp,
    x: hitX,
    y: hitY,
    fromAngle,
  });

  if (victim.hp <= 0) {
    if (attacker && attacker.id !== victim.id) {
      attacker.kills += 1;
    }
    onEliminate(victim, 'projectile', attacker);
    tickEvents.push({
      type: 'kill',
      tick,
      killerId: attacker ? attacker.id : null,
      victimId: victim.id,
      weapon: 'cannon',
      x: victim.x,
      y: victim.y,
      aliveRemaining: getAliveCount(),
    });
  }
}

/**
 * Advance all projectiles one fixed tick using exact swept collision tests.
 * @param {any[]} projectiles
 * @param {any[]} tanks
 * @param {Map<string, any>} tankById
 * @param {any} arena
 * @param {number} tick
 * @param {any[]} tickEvents
 * @param {() => number} getAliveCount
 * @param {(victim: any, cause: string, killer: any | null) => void} onEliminate
 * @returns {any[]} surviving projectiles
 */
export function stepProjectiles(
  projectiles,
  tanks,
  tankById,
  arena,
  tick,
  tickEvents,
  getAliveCount,
  onEliminate
) {
  const survivors = [];

  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    const dx = p.vx * DT;
    const dy = p.vy * DT;
    const stepDist = Math.hypot(dx, dy);

    // 1. Earliest wall intersection along swept ray
    const wallRay = castRay(
      arena.tiles,
      arena.cols,
      arena.rows,
      arena.tileSize,
      p.x,
      p.y,
      p.angle,
      stepDist + BULLET_RADIUS
    );
    const wallDist = wallRay.hit ? Math.max(0, wallRay.dist - BULLET_RADIUS) : Infinity;

    // 2. Earliest enemy tank intersection along swept segment
    let hitTank = null;
    let bestTankDist = Infinity;
    for (let j = 0; j < tanks.length; j++) {
      const target = tanks[j];
      if (!target.alive || target.id === p.ownerId) continue;
      const t = segmentCircleHitFraction(
        p.x,
        p.y,
        dx,
        dy,
        target.x,
        target.y,
        TANK_RADIUS + BULLET_RADIUS
      );
      if (t <= 1) {
        const dist = t * stepDist;
        if (dist < bestTankDist) {
          bestTankDist = dist;
          hitTank = target;
        }
      }
    }

    if (hitTank && bestTankDist <= wallDist) {
      const hitFrac = stepDist > 1e-6 ? bestTankDist / stepDist : 0;
      const attacker = tankById.get(p.ownerId) || null;
      applyBulletTankHit(
        attacker,
        hitTank,
        p.damage,
        p.angle,
        p.x + dx * hitFrac,
        p.y + dy * hitFrac,
        tick,
        tickEvents,
        getAliveCount,
        onEliminate
      );
      continue;
    }

    if (wallRay.hit && wallDist <= stepDist) {
      if (wallRay.tile === TILE_BRICK) {
        damageBrickTile(arena, wallRay.col, wallRay.row, p.damage, p.ownerId, tick, tickEvents);
      }
      continue;
    }

    p.x += dx;
    p.y += dy;
    p.ttl -= 1;

    if (
      p.ttl > 0 &&
      p.x > 0 &&
      p.x < arena.width &&
      p.y > 0 &&
      p.y < arena.height
    ) {
      survivors.push(p);
    }
  }

  return survivors;
}

/**
 * Handle pickup collection and overcharge countdowns.
 * @param {any[]} tanks
 * @param {any[]} pickups
 * @param {number} tick
 * @param {any[]} tickEvents
 * @returns {any[]} remaining pickups
 */
export function stepPickups(tanks, pickups, tick, tickEvents) {
  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    if (t.overchargeTicks > 0) t.overchargeTicks -= 1;
  }

  const collectRadiusSq = (TANK_RADIUS + PICKUP_RADIUS) * (TANK_RADIUS + PICKUP_RADIUS);
  const remaining = [];

  for (let i = 0; i < pickups.length; i++) {
    const pk = pickups[i];
    let collector = null;
    for (let j = 0; j < tanks.length; j++) {
      const t = tanks[j];
      if (!t.alive) continue;
      const dx = t.x - pk.x;
      const dy = t.y - pk.y;
      if (dx * dx + dy * dy <= collectRadiusSq) {
        collector = t;
        break;
      }
    }

    if (collector) {
      if (pk.kind === 'heal') {
        collector.hp = Math.min(TANK_MAX_HP, collector.hp + PICKUP_HEAL_AMOUNT);
      } else {
        collector.overchargeTicks = PICKUP_OVERCHARGE_TICKS;
      }
      tickEvents.push({
        type: 'pickup_collected',
        tick,
        tankId: collector.id,
        kind: pk.kind,
        x: pk.x,
        y: pk.y,
      });
    } else {
      remaining.push(pk);
    }
  }

  return remaining;
}

/**
 * Update the shrinking storm ring and apply storm damage to tanks outside it.
 * @param {{ x: number, y: number, radius: number, shrinkRate: number, active: boolean }} storm
 * @param {any[]} tanks
 * @param {number} tick
 * @param {number} stormStartTick
 * @param {any[]} tickEvents
 * @param {(victim: any, cause: string, killer: any | null) => void} onEliminate
 */
export function stepStorm(storm, tanks, tick, stormStartTick, tickEvents, onEliminate) {
  if (tick === stormStartTick && !storm.active) {
    storm.active = true;
    tickEvents.push({
      type: 'storm_shrink_start',
      tick,
      radius: storm.radius,
    });
  }

  if (tick >= stormStartTick && storm.radius > STORM_MIN_RADIUS) {
    storm.radius = Math.max(STORM_MIN_RADIUS, storm.radius - storm.shrinkRate * DT);
  }

  const rSq = storm.radius * storm.radius;
  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    if (!t.alive) continue;
    const dx = t.x - storm.x;
    const dy = t.y - storm.y;
    if (dx * dx + dy * dy > rSq) {
      t.hp = Math.max(0, t.hp - STORM_DAMAGE_PER_TICK);
      if (t.hp <= 0) {
        onEliminate(t, 'storm', null);
      }
    }
  }
}

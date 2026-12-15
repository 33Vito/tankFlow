/**
 * Data-driven Weapon & Special Ability Registries + pure deterministic resolvers
 * for tankFlow: OVERDRIVE.
 * Supports: standard, ricochet, homing, spread (with isolated weapon PRNG),
 * laser (charged wall-piercing hitscan), vulcan, mortar (over-wall arc),
 * plus all 6 Specials: blink, repulsor, decoy, sonar-emp, nitro-ram, mine-drop.
 * Zero DOM dependencies.
 */

import {
  BRICK_MAX_HP,
  BULLET_DAMAGE,
  BULLET_OVERCHARGE_DAMAGE,
  BULLET_RADIUS,
  BULLET_SPEED,
  BULLET_TTL,
  DT,
  TILE_BRICK,
  TILE_STEEL,
} from './constants.js';
import { angleDiff, clamp, normalizeAngle } from './action.js';
import { castRay, getTile, isSolidTile } from './maps.js';

const DEG = Math.PI / 180;

/** @type {Readonly<Record<string, Readonly<Record<string, any>>>>} */
export const WEAPON_REGISTRY = Object.freeze({
  standard: Object.freeze({
    id: 'standard',
    name: 'Standard Cannon',
    badge: 'CANNON',
    type: 'ballistic',
    speed: BULLET_SPEED,
    radius: BULLET_RADIUS,
    damage: BULLET_DAMAGE,
    overchargeDamage: BULLET_OVERCHARGE_DAMAGE,
    ttl: BULLET_TTL,
    maxBounces: 0,
    bounceDamageBonus: 0,
    brickMultiplier: 1.0,
    projectilesPerShot: 1,
    range: 460,
  }),

  ricochet: Object.freeze({
    id: 'ricochet',
    name: 'Prism Ricochet',
    badge: 'RICOCHET',
    type: 'ricochet',
    speed: 500,
    radius: 4,
    damage: 20,
    bounceDamageBonus: 6,
    maxBounces: 3,
    brickMultiplier: 1.5,
    ttl: 88,
    projectilesPerShot: 1,
    range: 620,
  }),

  homing: Object.freeze({
    id: 'homing',
    name: 'Vector Seekers',
    badge: 'SEEKERS',
    type: 'homing',
    speed: 340,
    radius: 3.8,
    damage: 13,
    projectilesPerShot: 2,
    salvoOffsets: Object.freeze([-18 * DEG, 18 * DEG]),
    turnRate: 2.9, // rad/sec
    seekConeHalfAngle: 55 * DEG, // 110 deg forward cone
    seekRange: 380,
    steelRepelRadius: 42,
    steelRepelStrength: 1.35,
    maxBounces: 0,
    bounceDamageBonus: 0,
    brickMultiplier: 1.0,
    ttl: 58,
    armSeekAge: 4,
    range: 360,
  }),

  spread: Object.freeze({
    id: 'spread',
    name: 'Stochastic Flak',
    badge: 'FLAK',
    type: 'spread',
    speed: 440,
    radius: 3.2,
    damage: 9,
    projectilesPerShot: 5,
    spreadHalfAngle: 19 * DEG,
    ttl: 34,
    jackpotChance: 0.15,
    jackpotPellets: 7,
    jackpotRadius: 3.6,
    jitterAngle: 0.045,
    jitterSpeed: 0.06,
    shrapnelRadius: 34,
    shrapnelDamage: 7,
    maxBounces: 0,
    bounceDamageBonus: 0,
    brickMultiplier: 1.0,
    range: 250,
  }),

  laser: Object.freeze({
    id: 'laser',
    name: 'Phase Rail-Beam',
    badge: 'RAIL',
    type: 'laser',
    chargeTicks: 10,
    range: 560,
    beamWidth: 7,
    damage: 36,
    piercedDamage: 27,
    brickDamage: 35,
    maxBrickPierce: 1,
    speed: 9999,
  }),

  vulcan: Object.freeze({
    id: 'vulcan',
    name: 'Twin Plasma Vulcan',
    badge: 'VULCAN',
    type: 'vulcan',
    speed: 470,
    radius: 3.4,
    damage: 11,
    ttl: 56,
    barrelOffset: 5.5,
    alternatingSpread: 3 * DEG,
    brickSplashRadius: 14,
    brickSplashDamage: 6,
    maxBounces: 0,
    bounceDamageBonus: 0,
    brickMultiplier: 1.0,
    projectilesPerShot: 1,
    range: 420,
  }),

  mortar: Object.freeze({
    id: 'mortar',
    name: 'Siege Mortar Arc',
    badge: 'MORTAR',
    type: 'mortar',
    minRange: 110,
    maxRange: 420,
    minFlightTicks: 24,
    maxFlightTicks: 36,
    blastRadius: 46,
    bullseyeRadius: 18,
    bullseyeDamage: 34,
    outerDamage: 18,
    brickDamage: 28,
    range: 420,
    speed: 320,
  }),
});

/** @type {Readonly<Record<string, Readonly<Record<string, any>>>>} */
export const SPECIAL_REGISTRY = Object.freeze({
  blink: Object.freeze({
    id: 'blink',
    name: 'Waypoint Blink',
    shortLabel: 'BLINK',
    cooldown: 240,
    maxDist: 105,
  }),
  repulsor: Object.freeze({
    id: 'repulsor',
    name: 'Repulsor Pulse',
    shortLabel: 'PULSE',
    cooldown: 210,
    radius: 115,
    knockbackSpeed: 280,
  }),
  decoy: Object.freeze({
    id: 'decoy',
    name: 'Quantum Decoys',
    shortLabel: 'DECOY',
    cooldown: 240,
    count: 2,
    ttl: 90,
  }),
  'sonar-emp': Object.freeze({
    id: 'sonar-emp',
    name: 'Sonar EMP Ping',
    shortLabel: 'SONAR',
    cooldown: 270,
    revealRadius: 420,
    empRadius: 180,
    empDuration: 24,
    fireDelayAdd: 5,
  }),
  'nitro-ram': Object.freeze({
    id: 'nitro-ram',
    name: 'Nitro Siege-Ram',
    shortLabel: 'RAM',
    cooldown: 210,
    duration: 30,
    speedMultiplier: 1.75,
    ramDamage: 28,
    knockbackSpeed: 310,
  }),
  'mine-drop': Object.freeze({
    id: 'mine-drop',
    name: 'Proximity Mine',
    shortLabel: 'MINE',
    cooldown: 240,
    armTicks: 18,
    triggerRadius: 28,
    blastRadius: 52,
    damage: 32,
    brickDamage: 24,
    maxActivePerTank: 3,
    ttl: 450,
    mineRadius: 8,
  }),
});

/**
 * Look up an immutable weapon spec by ID (falls back to 'standard').
 * @param {string} weaponId
 */
export function getWeaponSpec(weaponId) {
  return WEAPON_REGISTRY[weaponId] || WEAPON_REGISTRY.standard;
}

/**
 * Look up an immutable special spec by ID (or null if none).
 * @param {string | null | undefined} specialId
 */
export function getSpecialSpec(specialId) {
  if (!specialId) return null;
  return SPECIAL_REGISTRY[specialId] || null;
}

/**
 * Check if two entities are hostile (returns false for self or same non-null teamId).
 * @param {string | null} ownerId
 * @param {string | null} ownerTeamId
 * @param {{ id: string, teamId?: string | null }} target
 * @returns {boolean}
 */
export function isHostileTarget(ownerId, ownerTeamId, target) {
  if (!target) return false;
  if (ownerId && target.id === ownerId) return false;
  if (ownerTeamId && target.teamId && ownerTeamId === target.teamId) return false;
  return true;
}

/**
 * Compute multiplicative damage scale for a tank's shot.
 * Preserves exact Round 1 standard overcharge (35 / 25 = 1.4x) for 'standard' weapon.
 * @param {any} tank
 * @param {any} weapon
 * @param {any} mutatorMods
 * @param {boolean} [isEmpowered=false]
 */
export function computeWeaponDamageScale(tank, weapon, mutatorMods, isEmpowered = false) {
  let scale = (tank.weaponDamageScale || 1) * (mutatorMods?.damageScale ?? 1);
  if (tank.overchargeTicks > 0) {
    if (weapon.id === 'standard' && weapon.overchargeDamage) {
      scale *= weapon.overchargeDamage / weapon.damage;
    } else {
      scale *= 1.35;
    }
  }
  if (isEmpowered) {
    scale *= 1.5;
  }
  return scale;
}

/**
 * Check if a circle at (x, y) with `radius` is completely free of solid tiles and within border bounds.
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {any} arena
 */
export function isCircleWalkable(x, y, radius, arena) {
  const { tiles, cols, rows, tileSize, width, height } = arena;
  if (
    x < tileSize + radius ||
    x > width - tileSize - radius ||
    y < tileSize + radius ||
    y > height - tileSize - radius
  ) {
    return false;
  }
  const minCol = Math.max(0, Math.floor((x - radius) / tileSize));
  const maxCol = Math.min(cols - 1, Math.floor((x + radius) / tileSize));
  const minRow = Math.max(0, Math.floor((y - radius) / tileSize));
  const maxRow = Math.min(rows - 1, Math.floor((y + radius) / tileSize));
  const rSq = radius * radius;

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      if (!isSolidTile(getTile(tiles, cols, rows, c, r))) continue;
      const left = c * tileSize;
      const right = left + tileSize;
      const top = r * tileSize;
      const bottom = top + tileSize;
      const cx = clamp(x, left, right);
      const cy = clamp(y, top, bottom);
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < rSq - 1e-4) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Trigger a tank's signature Special Ability if ready.
 * @param {object} ctx
 * @param {any} ctx.tank
 * @param {import('./constants.js').TankAction} ctx.action
 * @param {any[]} ctx.tanks
 * @param {any[]} ctx.projectiles
 * @param {any[]} ctx.mines
 * @param {any[]} ctx.decoys
 * @param {any} ctx.arena
 * @param {any} ctx.mutatorMods
 * @param {() => number} ctx.allocEntityId
 * @param {number} ctx.tick
 * @param {any[]} ctx.tickEvents
 * @param {(tankId: string, ev: any) => void} ctx.pushTankEvent
 */
export function triggerSpecial(ctx) {
  const {
    tank,
    action,
    tanks,
    projectiles,
    mines,
    decoys,
    arena,
    mutatorMods,
    allocEntityId,
    tick,
    tickEvents,
    pushTankEvent,
  } = ctx;

  if (!tank.alive || !action.useSpecial || !tank.specialId || tank.specialCooldown > 0) {
    return false;
  }

  const spec = getSpecialSpec(tank.specialId);
  if (!spec) return false;

  const cdScale = mutatorMods?.specialCooldownScale ?? 1;
  const appliedCd = Math.max(30, Math.round((tank.specialMaxCooldown || spec.cooldown) * cdScale));

  if (spec.id === 'blink') {
    const maxDist = spec.maxDist;
    let targetX = tank.x + Math.cos(tank.heading) * maxDist;
    let targetY = tank.y + Math.sin(tank.heading) * maxDist;
    if (action.targetPoint) {
      const dx = action.targetPoint.x - tank.x;
      const dy = action.targetPoint.y - tank.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        const clampedDist = Math.min(maxDist, dist);
        targetX = tank.x + (dx / dist) * clampedDist;
        targetY = tank.y + (dy / dist) * clampedDist;
      }
    }

    // Walk backward from farthest desired point until a safe walkable tile is found
    const dx = targetX - tank.x;
    const dy = targetY - tank.y;
    let destX = tank.x;
    let destY = tank.y;
    let found = false;
    const steps = 18;
    for (let s = steps; s >= 2; s--) {
      const frac = s / steps;
      const cx = tank.x + dx * frac;
      const cy = tank.y + dy * frac;
      if (isCircleWalkable(cx, cy, tank.radius, arena)) {
        destX = cx;
        destY = cy;
        found = true;
        break;
      }
    }
    if (!found) {
      // Fallback: short radial search at 60px around heading
      const offsets = [0.4, -0.4, 0.85, -0.85, 1.3, -1.3];
      for (let i = 0; i < offsets.length && !found; i++) {
        const a = normalizeAngle(tank.heading + offsets[i]);
        for (let d = 72; d >= 24; d -= 16) {
          const cx = tank.x + Math.cos(a) * d;
          const cy = tank.y + Math.sin(a) * d;
          if (isCircleWalkable(cx, cy, tank.radius, arena)) {
            destX = cx;
            destY = cy;
            found = true;
            break;
          }
        }
      }
    }

    const fromX = tank.x;
    const fromY = tank.y;
    tank.x = destX;
    tank.y = destY;
    tank.knockbackVx = 0;
    tank.knockbackVy = 0;
    tank.specialCooldown = appliedCd;
    tickEvents.push({
      type: 'special_used',
      tick,
      tankId: tank.id,
      specialId: 'blink',
      fromX,
      fromY,
      toX: destX,
      toY: destY,
    });
    return true;
  }

  if (spec.id === 'repulsor') {
    const rSq = spec.radius * spec.radius;
    let deflectedCount = 0;
    let pushedCount = 0;

    // Reverse and hijack hostile projectiles inside radius
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!isHostileTarget(tank.id, tank.teamId, { id: p.ownerId, teamId: p.teamId })) {
        continue;
      }
      const dx = p.x - tank.x;
      const dy = p.y - tank.y;
      if (dx * dx + dy * dy <= rSq) {
        const speed = Math.hypot(p.vx, p.vy) || 340;
        const outAngle =
          dx * dx + dy * dy > 1 ? Math.atan2(dy, dx) : normalizeAngle(p.angle + Math.PI);
        p.ownerId = tank.id;
        p.teamId = tank.teamId;
        p.angle = outAngle;
        p.vx = Math.cos(outAngle) * speed * 1.1;
        p.vy = Math.sin(outAngle) * speed * 1.1;
        p.ttl = Math.min(110, p.ttl + 20);
        p.deflected = true;
        deflectedCount++;
      }
    }

    // Knockback hostile tanks inside radius
    for (let i = 0; i < tanks.length; i++) {
      const other = tanks[i];
      if (!other.alive || !isHostileTarget(tank.id, tank.teamId, other)) continue;
      const dx = other.x - tank.x;
      const dy = other.y - tank.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= spec.radius + other.radius) {
        const nx = dist > 1e-4 ? dx / dist : Math.cos(tank.heading);
        const ny = dist > 1e-4 ? dy / dist : Math.sin(tank.heading);
        const falloff = clamp(1 - dist / (spec.radius + other.radius + 20), 0.35, 1);
        other.knockbackVx += nx * spec.knockbackSpeed * falloff;
        other.knockbackVy += ny * spec.knockbackSpeed * falloff;
        pushedCount++;
      }
    }

    tank.specialCooldown = appliedCd;
    tickEvents.push({
      type: 'special_used',
      tick,
      tankId: tank.id,
      specialId: 'repulsor',
      x: tank.x,
      y: tank.y,
      radius: spec.radius,
      deflectedCount,
      pushedCount,
    });
    return true;
  }

  if (spec.id === 'decoy') {
    let baseAngle = tank.heading;
    if (action.targetPoint) {
      const dx = action.targetPoint.x - tank.x;
      const dy = action.targetPoint.y - tank.y;
      if (dx * dx + dy * dy > 16) {
        baseAngle = Math.atan2(dy, dx);
      }
    }

    const offsets = [-0.65, 0.65];
    const turnRates = [-0.55, 0.55];
    const spawnedIds = [];
    for (let k = 0; k < spec.count; k++) {
      const h = normalizeAngle(baseAngle + offsets[k]);
      const id = allocEntityId();
      const speed = tank.maxSpeed * 0.92;
      let sx = tank.x + Math.cos(h) * (tank.radius + 8);
      let sy = tank.y + Math.sin(h) * (tank.radius + 8);
      if (!isCircleWalkable(sx, sy, tank.radius * 0.9, arena)) {
        sx = tank.x;
        sy = tank.y;
      }
      decoys.push({
        id,
        decoyId: `decoy-${id}`,
        ownerId: tank.id,
        teamId: tank.teamId,
        color: tank.color,
        archetypeId: tank.archetypeId,
        weaponId: tank.weaponId,
        radius: tank.radius,
        x: sx,
        y: sy,
        vx: Math.cos(h) * speed,
        vy: Math.sin(h) * speed,
        speed,
        heading: h,
        turretAngle: tank.turretAngle,
        turnRate: turnRates[k],
        displayHp: Math.max(1, Math.round(tank.hp)),
        maxHp: tank.maxHp,
        ttl: spec.ttl,
        portalCooldown: 0,
      });
      spawnedIds.push(id);
    }

    tank.specialCooldown = appliedCd;
    tickEvents.push({
      type: 'special_used',
      tick,
      tankId: tank.id,
      specialId: 'decoy',
      x: tank.x,
      y: tank.y,
      decoyIds: spawnedIds,
    });
    return true;
  }

  if (spec.id === 'sonar-emp') {
    const revealSq = spec.revealRadius * spec.revealRadius;
    const empSq = spec.empRadius * spec.empRadius;
    let revealedCount = 0;
    let empCount = 0;

    for (let i = 0; i < tanks.length; i++) {
      const other = tanks[i];
      if (!other.alive || !isHostileTarget(tank.id, tank.teamId, other)) continue;
      const dx = other.x - tank.x;
      const dy = other.y - tank.y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= revealSq) {
        revealedCount++;
        pushTankEvent(tank.id, {
          type: 'sonar_ping',
          targetId: other.id,
          x: other.x,
          y: other.y,
          tick,
        });
      }
      if (dSq <= empSq) {
        empCount++;
        if (other.ramTicks <= 0) {
          other.empTicks = Math.max(other.empTicks || 0, spec.empDuration);
        }
        other.fireCooldown = Math.max(other.fireCooldown, 0) + spec.fireDelayAdd;
        if (other.chargeTicksLeft > 0) {
          other.chargeTicksLeft = 0;
          other.chargeTotalTicks = 0;
        }
      }
    }

    tank.specialCooldown = appliedCd;
    tickEvents.push({
      type: 'special_used',
      tick,
      tankId: tank.id,
      specialId: 'sonar-emp',
      x: tank.x,
      y: tank.y,
      revealRadius: spec.revealRadius,
      empRadius: spec.empRadius,
      revealedCount,
      empCount,
    });
    return true;
  }

  if (spec.id === 'nitro-ram') {
    tank.ramTicks = spec.duration;
    tank.ramHitIds = new Set();
    tank.empTicks = 0;
    tank.empFloorSlowTicks = 0;
    tank.specialCooldown = appliedCd;
    tickEvents.push({
      type: 'special_used',
      tick,
      tankId: tank.id,
      specialId: 'nitro-ram',
      x: tank.x,
      y: tank.y,
      duration: spec.duration,
    });
    return true;
  }

  if (spec.id === 'mine-drop') {
    // Enforce max-3 active mines per tank (remove oldest)
    const owned = [];
    for (let i = 0; i < mines.length; i++) {
      if (mines[i].ownerId === tank.id) owned.push(i);
    }
    while (owned.length >= spec.maxActivePerTank) {
      const oldestIdx = owned.shift();
      if (oldestIdx !== undefined) {
        mines.splice(oldestIdx, 1);
        for (let k = 0; k < owned.length; k++) {
          if (owned[k] > oldestIdx) owned[k] -= 1;
        }
      }
    }

    // Drop slightly behind tank if walkable, else directly under tank
    let mx = tank.x - Math.cos(tank.heading) * (tank.radius + 4);
    let my = tank.y - Math.sin(tank.heading) * (tank.radius + 4);
    if (!isCircleWalkable(mx, my, spec.mineRadius, arena)) {
      mx = tank.x;
      my = tank.y;
    }

    const mineId = allocEntityId();
    const dmgScale = (tank.weaponDamageScale || 1) * (mutatorMods?.damageScale ?? 1);
    mines.push({
      id: mineId,
      ownerId: tank.id,
      teamId: tank.teamId,
      color: tank.color,
      x: mx,
      y: my,
      radius: spec.mineRadius,
      triggerRadius: spec.triggerRadius,
      blastRadius: spec.blastRadius,
      damage: spec.damage * dmgScale,
      brickDamage: spec.brickDamage,
      armTicksLeft: spec.armTicks,
      ttl: spec.ttl,
    });

    tank.specialCooldown = appliedCd;
    tickEvents.push({
      type: 'special_used',
      tick,
      tankId: tank.id,
      specialId: 'mine-drop',
      mineId,
      x: mx,
      y: my,
    });
    return true;
  }

  return false;
}

/**
 * Cast and resolve an instantaneous Phase Rail-Beam hitscan laser.
 * Pierces up to 1 destructible brick tile (dealing brickDamage and continuing at piercedDamage),
 * pierces multiple lined-up hostile tanks, and halts on steel.
 * @param {object} ctx
 * @param {any} ctx.tank
 * @param {number} ctx.angle
 * @param {any} ctx.weapon
 * @param {any[]} ctx.tanks
 * @param {any[]} ctx.decoys
 * @param {any[]} ctx.mines
 * @param {any[]} ctx.beams
 * @param {any} ctx.arena
 * @param {any} ctx.mutatorMods
 * @param {boolean} ctx.isEmpowered
 * @param {() => number} ctx.allocEntityId
 * @param {number} ctx.tick
 * @param {any[]} ctx.tickEvents
 * @param {(arena: any, col: number, row: number, damage: number, byTankId: string, tick: number, tickEvents: any[]) => void} ctx.damageBrick
 * @param {(attacker: any | null, victim: any, damage: number, cause: string, meta: any) => void} ctx.applyDamage
 */
export function resolveLaserBeam(ctx) {
  const {
    tank,
    angle,
    weapon,
    tanks,
    decoys,
    mines,
    beams,
    arena,
    mutatorMods,
    isEmpowered,
    allocEntityId,
    tick,
    tickEvents,
    damageBrick,
    applyDamage,
  } = ctx;

  const dmgScale = computeWeaponDamageScale(tank, weapon, mutatorMods, isEmpowered);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const maxDist = weapon.range || 560;
  const beamWidth = weapon.beamWidth || 7;
  const halfWidth = beamWidth * 0.5;

  // Step through walls allowing up to maxBrickPierce (1) brick tile pierce
  let curX = tank.x;
  let curY = tank.y;
  let traveled = 0;
  let piercedBrick = false;
  let pierceDist = Infinity;
  let piercePoint = null;
  let piercedIdx = -1;

  for (let seg = 0; seg < 4 && traveled < maxDist; seg++) {
    const remaining = maxDist - traveled;
    const ray = castRay(
      arena.tiles,
      arena.cols,
      arena.rows,
      arena.tileSize,
      curX,
      curY,
      angle,
      remaining
    );
    if (!ray.hit) {
      traveled = maxDist;
      break;
    }

    const totalHitDist = traveled + ray.dist;
    const hitIdx = ray.row * arena.cols + ray.col;

    if (ray.tile === TILE_STEEL) {
      traveled = totalHitDist;
      break;
    }

    if (ray.tile === TILE_BRICK) {
      if (hitIdx === piercedIdx) {
        // Still exiting the pierced brick tile; advance to just beyond this tile
        const nudge = Math.min(remaining, arena.tileSize * 0.25 + 2);
        traveled += nudge;
        curX = tank.x + dx * traveled;
        curY = tank.y + dy * traveled;
        continue;
      }

      damageBrick(arena, ray.col, ray.row, (weapon.brickDamage || 35) * dmgScale, tank.id, tick, tickEvents);

      if (!piercedBrick && (weapon.maxBrickPierce || 1) >= 1) {
        piercedBrick = true;
        pierceDist = totalHitDist;
        piercePoint = { x: ray.x, y: ray.y };
        piercedIdx = hitIdx;
        // Skip past the pierced brick tile along ray direction
        let exitDist = totalHitDist + 2;
        while (exitDist < maxDist) {
          const tc = Math.floor((tank.x + dx * exitDist) / arena.tileSize);
          const tr = Math.floor((tank.y + dy * exitDist) / arena.tileSize);
          if (tr * arena.cols + tc !== hitIdx) break;
          exitDist += 4;
        }
        traveled = Math.min(maxDist, exitDist);
        curX = tank.x + dx * traveled;
        curY = tank.y + dy * traveled;
      } else {
        traveled = totalHitDist;
        break;
      }
    } else {
      traveled = totalHitDist;
      break;
    }
  }

  const endX = tank.x + dx * traveled;
  const endY = tank.y + dy * traveled;

  // Collect all hostile tanks intersected by the beam segment (front to back)
  /** @type {{ tank: any, proj: number }[]} */
  const hitTanks = [];
  for (let i = 0; i < tanks.length; i++) {
    const other = tanks[i];
    if (!other.alive || !isHostileTarget(tank.id, tank.teamId, other)) continue;
    const rx = other.x - tank.x;
    const ry = other.y - tank.y;
    const proj = rx * dx + ry * dy;
    if (proj < 0 || proj > traveled + other.radius) continue;
    const perp = Math.abs(rx * -dy + ry * dx);
    if (perp <= other.radius + halfWidth) {
      hitTanks.push({ tank: other, proj });
    }
  }
  hitTanks.sort((a, b) => a.proj - b.proj);

  for (let i = 0; i < hitTanks.length; i++) {
    const h = hitTanks[i];
    const throughWall = piercedBrick && h.proj > pierceDist;
    const baseDmg = throughWall ? weapon.piercedDamage || 27 : weapon.damage || 36;
    const hitX = tank.x + dx * clamp(h.proj, 0, traveled);
    const hitY = tank.y + dy * clamp(h.proj, 0, traveled);
    applyDamage(tank, h.tank, baseDmg * dmgScale, 'projectile', {
      x: hitX,
      y: hitY,
      angle,
      weapon: 'laser',
      blindSnipe: throughWall,
      empowered: isEmpowered,
    });
  }

  // Shatter enemy decoys caught in beam
  for (let i = decoys.length - 1; i >= 0; i--) {
    const d = decoys[i];
    if (!isHostileTarget(tank.id, tank.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
    const rx = d.x - tank.x;
    const ry = d.y - tank.y;
    const proj = rx * dx + ry * dy;
    if (proj < 0 || proj > traveled + d.radius) continue;
    const perp = Math.abs(rx * -dy + ry * dx);
    if (perp <= d.radius + halfWidth) {
      decoys.splice(i, 1);
      tickEvents.push({
        type: 'decoy_shattered',
        tick,
        decoyId: d.id,
        ownerId: d.ownerId,
        attackerId: tank.id,
        x: d.x,
        y: d.y,
      });
    }
  }

  // Destroy enemy mines caught in beam
  for (let i = mines.length - 1; i >= 0; i--) {
    const m = mines[i];
    if (!isHostileTarget(tank.id, tank.teamId, { id: m.ownerId, teamId: m.teamId })) continue;
    const rx = m.x - tank.x;
    const ry = m.y - tank.y;
    const proj = rx * dx + ry * dy;
    if (proj < 0 || proj > traveled + m.radius) continue;
    const perp = Math.abs(rx * -dy + ry * dx);
    if (perp <= m.radius + halfWidth) {
      mines.splice(i, 1);
      tickEvents.push({
        type: 'mine_destroyed',
        tick,
        mineId: m.id,
        ownerId: m.ownerId,
        byTankId: tank.id,
        x: m.x,
        y: m.y,
      });
    }
  }

  // Empowered Apex Star shockwave splash at beam terminus
  if (isEmpowered) {
    applyShockwaveSplash(tank, endX, endY, 42, 14, tanks, arena, tick, tickEvents, damageBrick, applyDamage);
  }

  const beamId = allocEntityId();
  beams.push({
    id: beamId,
    ownerId: tank.id,
    color: tank.color,
    x0: tank.x + dx * (tank.radius + 6),
    y0: tank.y + dy * (tank.radius + 6),
    x1: endX,
    y1: endY,
    piercedBrick,
    pierceX: piercePoint ? piercePoint.x : null,
    pierceY: piercePoint ? piercePoint.y : null,
    width: beamWidth,
    ttl: 6,
  });

  tickEvents.push({
    type: 'beam_fired',
    tick,
    beamId,
    tankId: tank.id,
    x0: tank.x,
    y0: tank.y,
    x1: endX,
    y1: endY,
    piercedBrick,
    hitCount: hitTanks.length,
  });
}

/**
 * Small AoE shockwave splash used by Apex Star (mega-ammo) empowered shots & flak jackpot shrapnel.
 */
export function applyShockwaveSplash(
  attacker,
  x,
  y,
  radius,
  damage,
  tanks,
  arena,
  tick,
  tickEvents,
  damageBrick,
  applyDamage
) {
  for (let i = 0; i < tanks.length; i++) {
    const other = tanks[i];
    if (!other.alive) continue;
    if (attacker && !isHostileTarget(attacker.id, attacker.teamId, other)) continue;
    const d = Math.hypot(other.x - x, other.y - y);
    if (d <= radius + other.radius) {
      applyDamage(attacker, other, damage, 'projectile', {
        x: other.x,
        y: other.y,
        angle: Math.atan2(other.y - y, other.x - x),
        weapon: 'shockwave',
      });
    }
  }
  const minC = Math.max(1, Math.floor((x - radius) / arena.tileSize));
  const maxC = Math.min(arena.cols - 2, Math.floor((x + radius) / arena.tileSize));
  const minR = Math.max(1, Math.floor((y - radius) / arena.tileSize));
  const maxR = Math.min(arena.rows - 2, Math.floor((y + radius) / arena.tileSize));
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (arena.tiles[r * arena.cols + c] !== TILE_BRICK) continue;
      const bx = (c + 0.5) * arena.tileSize;
      const by = (r + 0.5) * arena.tileSize;
      if (Math.hypot(bx - x, by - y) <= radius + arena.tileSize * 0.45) {
        damageBrick(arena, c, r, damage, attacker ? attacker.id : 'world', tick, tickEvents);
      }
    }
  }
}

/**
 * Step all in-flight Siege Mortar shells and detonate those whose flight time finishes.
 * Shells arc directly OVER steel and brick walls!
 * @param {object} ctx
 * @returns {any[]} surviving in-flight mortars
 */
export function stepMortars(ctx) {
  const {
    mortars,
    tanks,
    tankById,
    decoys,
    mines,
    arena,
    tick,
    tickEvents,
    damageBrick,
    applyDamage,
  } = ctx;

  const survivors = [];
  for (let i = 0; i < mortars.length; i++) {
    const m = mortars[i];
    m.ticksLeft -= 1;
    const progress = clamp(1 - m.ticksLeft / Math.max(1, m.totalTicks), 0, 1);
    m.x = m.startX + (m.targetX - m.startX) * progress;
    m.y = m.startY + (m.targetY - m.startY) * progress;
    m.altitude = Math.sin(progress * Math.PI);

    if (m.ticksLeft > 0) {
      survivors.push(m);
      continue;
    }

    // Impact detonation!
    const attacker = tankById.get(m.ownerId) || null;
    let hitCount = 0;

    for (let j = 0; j < tanks.length; j++) {
      const target = tanks[j];
      if (!target.alive) continue;
      if (!isHostileTarget(m.ownerId, m.teamId, target)) continue;
      const dist = Math.hypot(target.x - m.targetX, target.y - m.targetY);
      if (dist <= m.blastRadius + target.radius) {
        const isBullseye = dist <= m.bullseyeRadius + target.radius * 0.5;
        const dmg = isBullseye ? m.bullseyeDamage : m.outerDamage;
        applyDamage(attacker, target, dmg, 'projectile', {
          x: target.x,
          y: target.y,
          angle: Math.atan2(target.y - m.targetY, target.x - m.targetX),
          weapon: 'mortar',
          bullseye: isBullseye,
        });
        hitCount++;
      }
    }

    // Shatter enemy decoys in blast radius
    for (let j = decoys.length - 1; j >= 0; j--) {
      const d = decoys[j];
      if (!isHostileTarget(m.ownerId, m.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
      if (Math.hypot(d.x - m.targetX, d.y - m.targetY) <= m.blastRadius + d.radius) {
        decoys.splice(j, 1);
        tickEvents.push({
          type: 'decoy_shattered',
          tick,
          decoyId: d.id,
          ownerId: d.ownerId,
          attackerId: m.ownerId,
          x: d.x,
          y: d.y,
        });
      }
    }

    // Destroy enemy mines in blast radius
    for (let j = mines.length - 1; j >= 0; j--) {
      const mn = mines[j];
      if (!isHostileTarget(m.ownerId, m.teamId, { id: mn.ownerId, teamId: mn.teamId })) continue;
      if (Math.hypot(mn.x - m.targetX, mn.y - m.targetY) <= m.blastRadius + mn.radius) {
        mines.splice(j, 1);
        tickEvents.push({
          type: 'mine_destroyed',
          tick,
          mineId: mn.id,
          ownerId: mn.ownerId,
          byTankId: m.ownerId,
          x: mn.x,
          y: mn.y,
        });
      }
    }

    // Damage bricks in blast radius
    const minC = Math.max(1, Math.floor((m.targetX - m.blastRadius) / arena.tileSize));
    const maxC = Math.min(arena.cols - 2, Math.floor((m.targetX + m.blastRadius) / arena.tileSize));
    const minR = Math.max(1, Math.floor((m.targetY - m.blastRadius) / arena.tileSize));
    const maxR = Math.min(arena.rows - 2, Math.floor((m.targetY + m.blastRadius) / arena.tileSize));
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (arena.tiles[r * arena.cols + c] !== TILE_BRICK) continue;
        const bx = (c + 0.5) * arena.tileSize;
        const by = (r + 0.5) * arena.tileSize;
        if (Math.hypot(bx - m.targetX, by - m.targetY) <= m.blastRadius + arena.tileSize * 0.5) {
          damageBrick(arena, c, r, m.brickDamage, m.ownerId, tick, tickEvents);
        }
      }
    }

    tickEvents.push({
      type: 'mortar_impact',
      tick,
      mortarId: m.id,
      ownerId: m.ownerId,
      x: m.targetX,
      y: m.targetY,
      blastRadius: m.blastRadius,
      hitCount,
    });
  }

  return survivors;
}

/**
 * Step all deployed Proximity Mines (arming delay, proximity trigger, blast AoE, TTL).
 * @param {object} ctx
 * @returns {any[]} surviving mines
 */
export function stepMines(ctx) {
  const {
    mines,
    tanks,
    tankById,
    decoys,
    arena,
    tick,
    tickEvents,
    damageBrick,
    applyDamage,
  } = ctx;

  const survivors = [];
  for (let i = 0; i < mines.length; i++) {
    const m = mines[i];
    m.ttl -= 1;
    if (m.ttl <= 0) continue;

    if (m.armTicksLeft > 0) {
      m.armTicksLeft -= 1;
      survivors.push(m);
      continue;
    }

    // Armed: check proximity trigger against hostiles and enemy decoys
    let triggered = false;
    for (let j = 0; j < tanks.length; j++) {
      const target = tanks[j];
      if (!target.alive) continue;
      if (!isHostileTarget(m.ownerId, m.teamId, target)) continue;
      const dist = Math.hypot(target.x - m.x, target.y - m.y);
      if (dist <= m.triggerRadius + target.radius * 0.5) {
        triggered = true;
        break;
      }
    }
    if (!triggered) {
      for (let j = 0; j < decoys.length; j++) {
        const d = decoys[j];
        if (!isHostileTarget(m.ownerId, m.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
        if (Math.hypot(d.x - m.x, d.y - m.y) <= m.triggerRadius + d.radius * 0.5) {
          triggered = true;
          break;
        }
      }
    }

    if (!triggered) {
      survivors.push(m);
      continue;
    }

    // Detonate!
    const attacker = tankById.get(m.ownerId) || null;
    let hitCount = 0;
    for (let j = 0; j < tanks.length; j++) {
      const target = tanks[j];
      if (!target.alive) continue;
      if (!isHostileTarget(m.ownerId, m.teamId, target)) continue;
      const dist = Math.hypot(target.x - m.x, target.y - m.y);
      if (dist <= m.blastRadius + target.radius) {
        applyDamage(attacker, target, m.damage, 'mine', {
          x: target.x,
          y: target.y,
          angle: Math.atan2(target.y - m.y, target.x - m.x),
          weapon: 'mine',
        });
        hitCount++;
      }
    }

    for (let j = decoys.length - 1; j >= 0; j--) {
      const d = decoys[j];
      if (!isHostileTarget(m.ownerId, m.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
      if (Math.hypot(d.x - m.x, d.y - m.y) <= m.blastRadius + d.radius) {
        decoys.splice(j, 1);
        tickEvents.push({
          type: 'decoy_shattered',
          tick,
          decoyId: d.id,
          ownerId: d.ownerId,
          attackerId: m.ownerId,
          x: d.x,
          y: d.y,
        });
      }
    }

    const minC = Math.max(1, Math.floor((m.x - m.blastRadius) / arena.tileSize));
    const maxC = Math.min(arena.cols - 2, Math.floor((m.x + m.blastRadius) / arena.tileSize));
    const minR = Math.max(1, Math.floor((m.y - m.blastRadius) / arena.tileSize));
    const maxR = Math.min(arena.rows - 2, Math.floor((m.y + m.blastRadius) / arena.tileSize));
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (arena.tiles[r * arena.cols + c] !== TILE_BRICK) continue;
        const bx = (c + 0.5) * arena.tileSize;
        const by = (r + 0.5) * arena.tileSize;
        if (Math.hypot(bx - m.x, by - m.y) <= m.blastRadius + arena.tileSize * 0.5) {
          damageBrick(arena, c, r, m.brickDamage || 24, m.ownerId, tick, tickEvents);
        }
      }
    }

    tickEvents.push({
      type: 'mine_detonated',
      tick,
      mineId: m.id,
      ownerId: m.ownerId,
      x: m.x,
      y: m.y,
      blastRadius: m.blastRadius,
      hitCount,
    });
  }

  return survivors;
}

/**
 * Advance holographic Quantum Decoys along smooth curved trajectories.
 * @param {any[]} decoys
 * @param {any} arena
 * @param {(body: any, radius: number, arena: any) => void} resolveWallCollision
 * @returns {any[]} surviving decoys
 */
export function stepDecoys(decoys, arena, resolveWallCollision) {
  const survivors = [];
  for (let i = 0; i < decoys.length; i++) {
    const d = decoys[i];
    d.ttl -= 1;
    if (d.ttl <= 0) continue;

    d.heading = normalizeAngle(d.heading + d.turnRate * DT);
    d.turretAngle = d.heading;
    const oldX = d.x;
    const oldY = d.y;
    d.x += Math.cos(d.heading) * d.speed * DT;
    d.y += Math.sin(d.heading) * d.speed * DT;
    resolveWallCollision(d, d.radius, arena);
    d.vx = (d.x - oldX) / DT;
    d.vy = (d.y - oldY) / DT;
    // If pinched against a wall, gently deflect curve
    if (Math.hypot(d.vx, d.vy) < d.speed * 0.35) {
      d.heading = normalizeAngle(d.heading + (d.turnRate >= 0 ? 0.9 : -0.9));
    }
    survivors.push(d);
  }
  return survivors;
}

/**
 * Decay short-lived rendered rail-beams.
 * @param {any[]} beams
 * @returns {any[]}
 */
export function stepBeams(beams) {
  const survivors = [];
  for (let i = 0; i < beams.length; i++) {
    beams[i].ttl -= 1;
    if (beams[i].ttl > 0) survivors.push(beams[i]);
  }
  return survivors;
}

/**
 * Run deterministic mini potential-field steering step for a Vector Seeker homing missile.
 * Steers smoothly toward nearest hostile (or enemy decoy) in a 110-deg forward cone,
 * with mild lateral repulsion away from nearby steel walls so salvos curve around cover.
 * @param {any} p
 * @param {any[]} tanks
 * @param {any[]} decoys
 * @param {any} arena
 */
export function steerHomingProjectile(p, tanks, decoys, arena) {
  const spec = WEAPON_REGISTRY.homing;
  // Brief 4-tick booster launch flare so twin +/-18 deg seekers arc dramatically outward before locking on
  if ((p.age || 0) < (spec.armSeekAge || 4)) return;
  const speed = Math.hypot(p.vx, p.vy) || spec.speed;
  const coneHalf = spec.seekConeHalfAngle;
  const maxRangeSq = spec.seekRange * spec.seekRange;

  let bestTarget = null;
  let bestScore = Infinity;

  // Consider both real hostile tanks AND enemy decoys (decoys legitimately fool seekers!)
  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    if (!t.alive || !isHostileTarget(p.ownerId, p.teamId, t)) continue;
    const dx = t.x - p.x;
    const dy = t.y - p.y;
    const dSq = dx * dx + dy * dy;
    if (dSq > maxRangeSq || dSq < 1) continue;
    const bearing = Math.atan2(dy, dx);
    const diff = Math.abs(angleDiff(p.angle, bearing));
    if (diff > coneHalf) continue;
    const score = Math.sqrt(dSq) * (1 + diff * 0.45);
    if (score < bestScore) {
      bestScore = score;
      bestTarget = { x: t.x, y: t.y, bearing };
    }
  }

  for (let i = 0; i < decoys.length; i++) {
    const d = decoys[i];
    if (!isHostileTarget(p.ownerId, p.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
    const dx = d.x - p.x;
    const dy = d.y - p.y;
    const dSq = dx * dx + dy * dy;
    if (dSq > maxRangeSq || dSq < 1) continue;
    const bearing = Math.atan2(dy, dx);
    const diff = Math.abs(angleDiff(p.angle, bearing));
    if (diff > coneHalf) continue;
    const score = Math.sqrt(dSq) * (1 + diff * 0.45);
    if (score < bestScore) {
      bestScore = score;
      bestTarget = { x: d.x, y: d.y, bearing };
    }
  }

  let steerDelta = 0;
  const maxTurn = (p.turnRate || spec.turnRate) * DT;

  if (bestTarget) {
    steerDelta += clamp(angleDiff(p.angle, bestTarget.bearing), -maxTurn, maxTurn);
  }

  // Mild potential-field repulsion from steel tiles directly flanking/ahead
  const col = Math.floor(p.x / arena.tileSize);
  const row = Math.floor(p.y / arena.tileSize);
  let repelX = 0;
  let repelY = 0;
  const rInfl = spec.steelRepelRadius;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const c = col + dc;
      const r = row + dr;
      if (getTile(arena.tiles, arena.cols, arena.rows, c, r) !== TILE_STEEL) continue;
      const wx = (c + 0.5) * arena.tileSize;
      const wy = (r + 0.5) * arena.tileSize;
      const dx = p.x - wx;
      const dy = p.y - wy;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && dist < rInfl) {
        const w = (1 - dist / rInfl) * spec.steelRepelStrength;
        repelX += (dx / dist) * w;
        repelY += (dy / dist) * w;
      }
    }
  }
  if (repelX !== 0 || repelY !== 0) {
    const repelAngle = Math.atan2(repelY, repelX);
    const repelDiff = angleDiff(p.angle, repelAngle);
    steerDelta += clamp(repelDiff * 0.25, -maxTurn * 0.45, maxTurn * 0.45);
  }

  steerDelta = clamp(steerDelta, -maxTurn, maxTurn);
  if (steerDelta !== 0) {
    p.angle = normalizeAngle(p.angle + steerDelta);
    p.vx = Math.cos(p.angle) * speed;
    p.vy = Math.sin(p.angle) * speed;
  }
}

export { BRICK_MAX_HP };

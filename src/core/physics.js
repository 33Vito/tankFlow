/**
 * Deterministic tank kinematics, variable-radius wall/tank collisions,
 * swept projectile impacts (ricochet, homing, flak, vulcan, low-G wave),
 * brick destruction, power-ups, Nitro Siege-Ram, unified shield/armor damage,
 * and shrinking storm mechanics.
 * Zero DOM dependencies.
 */

import {
  BRICK_MAX_HP,
  BULLET_RADIUS,
  DT,
  EMP_FLOOR_SLOW_FACTOR,
  PICKUP_RADIUS,
  STORM_DAMAGE_PER_TICK,
  STORM_MIN_RADIUS,
  TANK_FIRE_COOLDOWN,
  TANK_MAX_SPEED,
  TANK_RADIUS,
  TANK_REVERSE_FACTOR,
  TANK_TURN_RATE,
  TANK_TURRET_RATE,
  TILE_BRICK,
  TILE_EMPTY,
  TILE_STEEL,
} from './constants.js';
import { angleDiff, clamp, normalizeAngle } from './action.js';
import { castRay, getTile, isSolidTile } from './maps.js';
import {
  applyShockwaveSplash,
  computeWeaponDamageScale,
  getWeaponSpec,
  isHostileTarget,
  resolveLaserBeam,
  SPECIAL_REGISTRY,
  steerHomingProjectile,
  WEAPON_REGISTRY,
} from './weapons.js';
import { applyPowerupToTank } from './powerups.js';

/**
 * Resolve circle-vs-solid-tile collisions so tanks slide smoothly along walls and corners.
 * @param {{ x: number, y: number }} body
 * @param {number} radius
 * @param {{ tiles: Uint8Array, cols: number, rows: number, tileSize: number, width: number, height: number }} arena
 * @returns {{ hitSteel: boolean, pushX: number, pushY: number }}
 */
export function resolveCircleWallCollision(body, radius, arena) {
  const { tiles, cols, rows, tileSize } = arena;
  const startX = body.x;
  const startY = body.y;
  let hitSteel = false;

  for (let pass = 0; pass < 2; pass++) {
    const minCol = Math.max(0, Math.floor((body.x - radius) / tileSize));
    const maxCol = Math.min(cols - 1, Math.floor((body.x + radius) / tileSize));
    const minRow = Math.max(0, Math.floor((body.y - radius) / tileSize));
    const maxRow = Math.min(rows - 1, Math.floor((body.y + radius) / tileSize));

    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const tile = getTile(tiles, cols, rows, c, r);
        if (!isSolidTile(tile)) continue;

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
          if (tile === TILE_STEEL) hitSteel = true;
          if (distSq > 1e-12) {
            const dist = Math.sqrt(distSq);
            const overlap = radius - dist;
            body.x += (dx / dist) * overlap;
            body.y += (dy / dist) * overlap;
          } else {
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
  const beforeClampX = body.x;
  const beforeClampY = body.y;
  body.x = clamp(body.x, minX, maxX);
  body.y = clamp(body.y, minY, maxY);
  if (body.x !== beforeClampX || body.y !== beforeClampY) {
    hitSteel = true;
  }

  return {
    hitSteel,
    pushX: body.x - startX,
    pushY: body.y - startY,
  };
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
 * Step a single tank's variable-archetype chassis & turret kinematics, status speeds,
 * knockback impulses, and Nitro Siege-Ram brick pulverization / steel bonk.
 * @param {any} tank
 * @param {import('./constants.js').TankAction} action
 * @param {any} arena
 * @param {number} [dt]
 * @param {number} [tick]
 * @param {any[]} [tickEvents]
 */
export function stepTankKinematics(tank, action, arena, dt = DT, tick = 0, tickEvents = []) {
  if (!tank.alive) return;

  const radius = tank.radius || TANK_RADIUS;
  const baseMaxSpeed = tank.maxSpeed || TANK_MAX_SPEED;
  const reverseFactor = tank.reverseFactor ?? TANK_REVERSE_FACTOR;
  const baseTurnRate = tank.turnRate || TANK_TURN_RATE;
  const baseTurretRate = tank.turretRate || TANK_TURRET_RATE;

  const isRamming = (tank.ramTicks || 0) > 0;
  const hasHaste = (tank.hasteTicks || 0) > 0;
  const hasEmp = (tank.empTicks || 0) > 0 && !isRamming;
  const hasEmpFloor = (tank.empFloorSlowTicks || 0) > 0 && !isRamming;
  const isStunned = (tank.stunTicks || 0) > 0;

  // 1. Turret slew (scaled by haste / EMP)
  let turretRate = baseTurretRate;
  if (hasHaste) turretRate *= 1.25;
  if (hasEmp) turretRate *= 0.65;

  const maxTurretStep = turretRate * dt;
  if (action.aimAngle !== null && action.aimAngle !== undefined) {
    const diff = angleDiff(tank.turretAngle, action.aimAngle);
    const delta = clamp(diff, -maxTurretStep, maxTurretStep);
    tank.turretAngle = normalizeAngle(tank.turretAngle + delta);
  } else {
    const turnRateInput = action.turretTurn ?? 0;
    tank.turretAngle = normalizeAngle(tank.turretAngle + turnRateInput * maxTurretStep);
  }

  // 2. Chassis rotation (scaled by haste / stun)
  let turnRate = baseTurnRate;
  if (hasHaste) turnRate *= 1.35;
  if (isStunned) turnRate *= 0.3;
  tank.heading = normalizeAngle(tank.heading + action.turn * turnRate * dt);

  // 3. Linear speed & movement
  let maxSpeed = baseMaxSpeed;
  if (hasHaste) maxSpeed *= 1.35;
  if (isRamming) maxSpeed *= SPECIAL_REGISTRY['nitro-ram'].speedMultiplier;
  if (hasEmpFloor) maxSpeed *= EMP_FLOOR_SLOW_FACTOR;
  if (tank.carryingCore) maxSpeed *= 0.85;
  if (isStunned) maxSpeed *= 0.2;

  const throttleInput = isRamming ? Math.max(0.85, action.throttle) : action.throttle;
  const speed =
    throttleInput >= 0
      ? throttleInput * maxSpeed
      : throttleInput * maxSpeed * reverseFactor;

  const oldX = tank.x;
  const oldY = tank.y;
  const moveDx = Math.cos(tank.heading) * speed * dt;
  const moveDy = Math.sin(tank.heading) * speed * dt;
  const kbVx = tank.knockbackVx || 0;
  const kbVy = tank.knockbackVy || 0;

  tank.x += moveDx + kbVx * dt;
  tank.y += moveDy + kbVy * dt;

  // Decay knockback velocity cleanly
  if (kbVx !== 0 || kbVy !== 0) {
    tank.knockbackVx = kbVx * 0.78;
    tank.knockbackVy = kbVy * 0.78;
    if (tank.knockbackVx * tank.knockbackVx + tank.knockbackVy * tank.knockbackVy < 16) {
      tank.knockbackVx = 0;
      tank.knockbackVy = 0;
    }
  }

  // Nitro Siege-Ram: instantly pulverize brick walls on chassis contact!
  if (isRamming) {
    const pad = radius + 3;
    const minCol = Math.max(1, Math.floor((tank.x - pad) / arena.tileSize));
    const maxCol = Math.min(arena.cols - 2, Math.floor((tank.x + pad) / arena.tileSize));
    const minRow = Math.max(1, Math.floor((tank.y - pad) / arena.tileSize));
    const maxRow = Math.min(arena.rows - 2, Math.floor((tank.y + pad) / arena.tileSize));
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        if (arena.tiles[r * arena.cols + c] !== TILE_BRICK) continue;
        const left = c * arena.tileSize;
        const top = r * arena.tileSize;
        const cx = clamp(tank.x, left, left + arena.tileSize);
        const cy = clamp(tank.y, top, top + arena.tileSize);
        const dx = tank.x - cx;
        const dy = tank.y - cy;
        if (dx * dx + dy * dy < pad * pad) {
          damageBrickTile(arena, c, r, BRICK_MAX_HP * 2, tank.id, tick, tickEvents);
        }
      }
    }
  }

  const colRes = resolveCircleWallCollision(tank, radius, arena);

  // Nitro Siege-Ram frontal steel bonk (classic Greedy slapstick recoil stun!)
  if (isRamming && colRes.hitSteel && throttleInput > 0.35) {
    const fwdX = Math.cos(tank.heading);
    const fwdY = Math.sin(tank.heading);
    const opposingPush = -(colRes.pushX * fwdX + colRes.pushY * fwdY);
    if (opposingPush > 2.2) {
      tank.ramTicks = 0;
      tank.stunTicks = 10;
      tank.knockbackVx = -fwdX * 140;
      tank.knockbackVy = -fwdY * 140;
      tickEvents.push({
        type: 'ram_wall_bonk',
        tick,
        tankId: tank.id,
        x: tank.x,
        y: tank.y,
      });
    }
  }

  tank.vx = (tank.x - oldX) / dt;
  tank.vy = (tank.y - oldY) / dt;
}

/**
 * Separate overlapping alive tanks with variable radii (mass-weighted by radius^2),
 * and resolve Nitro Siege-Ram tank-on-tank impacts.
 * @param {any[]} tanks
 * @param {any} arena
 * @param {{
 *   tick?: number,
 *   tickEvents?: any[],
 *   mutatorMods?: any,
 *   applyDamage?: (attacker: any | null, victim: any, damage: number, cause: string, meta: any) => void
 * }} [opts]
 */
export function resolveTankToTankCollisions(tanks, arena, opts = {}) {
  const ramSpec = SPECIAL_REGISTRY['nitro-ram'];

  for (let i = 0; i < tanks.length; i++) {
    const a = tanks[i];
    if (!a.alive) continue;
    const ra = a.radius || TANK_RADIUS;

    for (let j = i + 1; j < tanks.length; j++) {
      const b = tanks[j];
      if (!b.alive) continue;
      const rb = b.radius || TANK_RADIUS;

      const minDist = ra + rb;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;

      // Check ram contact with tiny tolerance so grazing rams register crisply
      const ramDist = minDist + 2;
      if (distSq < ramDist * ramDist && opts.applyDamage) {
        let nx = 1;
        let ny = 0;
        if (distSq > 1e-12) {
          const d = Math.sqrt(distSq);
          nx = dx / d;
          ny = dy / d;
        }
        const dmgScale = opts.mutatorMods?.damageScale ?? 1;

        if ((a.ramTicks || 0) > 0 && isHostileTarget(a.id, a.teamId, b)) {
          if (!a.ramHitIds) a.ramHitIds = new Set();
          if (!a.ramHitIds.has(b.id)) {
            a.ramHitIds.add(b.id);
            const scale = (a.weaponDamageScale || 1) * dmgScale * (a.overchargeTicks > 0 ? 1.35 : 1);
            const dmg = ramSpec.ramDamage * scale;
            b.knockbackVx = (b.knockbackVx || 0) + nx * ramSpec.knockbackSpeed;
            b.knockbackVy = (b.knockbackVy || 0) + ny * ramSpec.knockbackSpeed;
            opts.applyDamage(a, b, dmg, 'ram', {
              x: (a.x + b.x) * 0.5,
              y: (a.y + b.y) * 0.5,
              angle: Math.atan2(ny, nx),
              weapon: 'nitro-ram',
            });
            if (opts.tickEvents) {
              opts.tickEvents.push({
                type: 'ram_impact',
                tick: opts.tick ?? 0,
                attackerId: a.id,
                targetId: b.id,
                damage: dmg,
                x: b.x,
                y: b.y,
              });
            }
          }
        }

        if (b.alive && (b.ramTicks || 0) > 0 && isHostileTarget(b.id, b.teamId, a)) {
          if (!b.ramHitIds) b.ramHitIds = new Set();
          if (!b.ramHitIds.has(a.id)) {
            b.ramHitIds.add(a.id);
            const scale = (b.weaponDamageScale || 1) * dmgScale * (b.overchargeTicks > 0 ? 1.35 : 1);
            const dmg = ramSpec.ramDamage * scale;
            a.knockbackVx = (a.knockbackVx || 0) - nx * ramSpec.knockbackSpeed;
            a.knockbackVy = (a.knockbackVy || 0) - ny * ramSpec.knockbackSpeed;
            opts.applyDamage(b, a, dmg, 'ram', {
              x: (a.x + b.x) * 0.5,
              y: (a.y + b.y) * 0.5,
              angle: Math.atan2(-ny, -nx),
              weapon: 'nitro-ram',
            });
            if (opts.tickEvents) {
              opts.tickEvents.push({
                type: 'ram_impact',
                tick: opts.tick ?? 0,
                attackerId: b.id,
                targetId: a.id,
                damage: dmg,
                x: a.x,
                y: a.y,
              });
            }
          }
        }
      }

      if (!a.alive || !b.alive) continue;

      if (distSq < minDist * minDist) {
        let nx = 1;
        let ny = 0;
        let dist = 0;
        if (distSq > 1e-12) {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
        }
        const overlap = minDist - dist;
        // Mass proportional to radius^2 so light darts bounce off dreadnoughts
        const invMassA = 1 / (ra * ra);
        const invMassB = 1 / (rb * rb);
        const totalInv = invMassA + invMassB;
        const pushA = overlap * (invMassA / totalInv);
        const pushB = overlap * (invMassB / totalInv);

        a.x -= nx * pushA;
        a.y -= ny * pushA;
        b.x += nx * pushB;
        b.y += ny * pushB;

        resolveCircleWallCollision(a, ra, arena);
        resolveCircleWallCollision(b, rb, arena);
      }
    }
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
 * Unified damage application handling spawn-shield, Boss armor, Aegis overshield,
 * hull HP, telemetry counters, hit events, and lethal elimination/kill callbacks.
 */
export function applyTankDamage(
  attacker,
  victim,
  rawDamage,
  cause,
  meta,
  tick,
  tickEvents,
  getAliveCount,
  onEliminate,
  onKill
) {
  if (!victim || !victim.alive) return 0;
  if (rawDamage <= 0) return 0;

  // Spawn-shield grants brief invulnerability after respawning (KOTH / CTF / Boss Raid)
  if ((victim.spawnShieldTicks || 0) > 0 && cause !== 'storm') {
    return 0;
  }

  // Boss armor reduction
  const armor = victim.armorReduction || 0;
  const dmg = rawDamage * (1 - armor);

  // Aegis Dome overshield absorbs damage before hull HP
  const currentShield = victim.shield || 0;
  const shieldAbsorbed = Math.min(currentShield, dmg);
  victim.shield = Math.max(0, currentShield - shieldAbsorbed);

  const remainingDmg = dmg - shieldAbsorbed;
  const hpLost = Math.min(victim.hp, remainingDmg);
  victim.hp = Math.max(0, victim.hp - remainingDmg);

  const totalEffective = shieldAbsorbed + hpLost;
  const isCombatHit =
    cause === 'projectile' || cause === 'ram' || cause === 'mine' || cause === 'beam';

  if (attacker && attacker.id !== victim.id) {
    if (isCombatHit && !meta?.noShotHitCredit) {
      attacker.shotsHit += 1;
    }
    attacker.damageDealt += totalEffective;
  }

  const bulletAngle = meta?.angle ?? 0;
  const fromAngle = normalizeAngle(bulletAngle + Math.PI);

  if (!meta?.silentHit) {
    tickEvents.push({
      type: 'hit',
      tick,
      attackerId: attacker ? attacker.id : null,
      targetId: victim.id,
      damage: totalEffective,
      shieldAbsorbed,
      remainingHp: victim.hp,
      remainingShield: victim.shield,
      x: meta?.x ?? victim.x,
      y: meta?.y ?? victim.y,
      fromAngle,
      weapon: meta?.weapon || 'cannon',
      bounces: meta?.bounces || 0,
      blindSnipe: Boolean(meta?.blindSnipe),
      bullseye: Boolean(meta?.bullseye),
      isJackpot: Boolean(meta?.isJackpot),
      deflected: Boolean(meta?.deflected),
    });
  }

  if (victim.hp <= 0) {
    if (attacker && attacker.id !== victim.id) {
      attacker.kills += 1;
    }
    victim.deaths = (victim.deaths || 0) + 1;
    onEliminate(victim, cause, attacker);
    if (isCombatHit) {
      tickEvents.push({
        type: 'kill',
        tick,
        killerId: attacker ? attacker.id : null,
        victimId: victim.id,
        weapon: meta?.weapon || 'cannon',
        bounces: meta?.bounces || 0,
        blindSnipe: Boolean(meta?.blindSnipe),
        deflected: Boolean(meta?.deflected),
        x: victim.x,
        y: victim.y,
        aliveRemaining: getAliveCount(),
      });
      if (attacker && onKill) {
        onKill(attacker, victim);
      }
    }
  }

  return totalEffective;
}

/**
 * Legacy-compatible wrapper for applyBulletTankHit.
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
  onEliminate,
  onKill = null,
  extraMeta = {}
) {
  return applyTankDamage(
    attacker,
    victim,
    damage,
    'projectile',
    { x: hitX, y: hitY, angle: bulletAngle, ...extraMeta },
    tick,
    tickEvents,
    getAliveCount,
    onEliminate,
    onKill
  );
}

/**
 * Step active Phase Rail-Beam charges and fire completed beams.
 * @param {object} ctx
 */
export function stepWeaponCharges(ctx) {
  const {
    tanks,
    actions,
    decoys,
    mines,
    beams,
    arena,
    mutatorMods,
    allocEntityId,
    tick,
    tickEvents,
    applyDamage,
  } = ctx;

  for (let i = 0; i < tanks.length; i++) {
    const tank = tanks[i];
    if (!tank.alive || (tank.chargeTicksLeft || 0) <= 0) continue;

    // Track turret gently during the first half of lock-on; lock line tightly for final 4 ticks (dodge window!)
    if (tank.chargeTicksLeft > 4) {
      tank.chargeAngle = tank.turretAngle;
    }
    tank.chargeTicksLeft -= 1;

    if (tank.chargeTicksLeft <= 0) {
      const weapon = getWeaponSpec(tank.weaponId);
      const isEmpowered = (tank.empoweredShots || 0) > 0;
      if (isEmpowered) tank.empoweredShots -= 1;

      tank.ammo = Math.max(0, tank.ammo - 1);
      tank.fireCooldown = tank.weaponFireCooldown || weapon.fireCooldown || 28;
      tank.shotsFired += 1;
      tank.chargeTotalTicks = 0;

      tickEvents.push({
        type: 'shot_fired',
        tick,
        tankId: tank.id,
        weaponId: weapon.id,
        x: tank.x,
        y: tank.y,
        angle: tank.chargeAngle,
      });

      resolveLaserBeam({
        tank,
        angle: tank.chargeAngle,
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
        damageBrick: damageBrickTile,
        applyDamage,
      });
    }
  }
  void actions;
}

/**
 * Spawn a single ballistic/ricochet/homing/spread/vulcan projectile with point-blank wall/tank checks.
 */
function spawnProjectileWithPointBlank(ctx) {
  const {
    tank,
    muzzleX,
    muzzleY,
    angle,
    speed,
    radius,
    damage,
    ttl,
    kind,
    bouncesLeft,
    bounceDamageBonus,
    brickMultiplier,
    turnRate,
    isJackpot,
    empowered,
    arena,
    tanks,
    decoys,
    mines,
    projectiles,
    allocProjectileId,
    tick,
    tickEvents,
    applyDamage,
  } = ctx;

  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const segDx = muzzleX - tank.x;
  const segDy = muzzleY - tank.y;
  const segLen = Math.hypot(segDx, segDy);

  const wallRay = castRay(
    arena.tiles,
    arena.cols,
    arena.rows,
    arena.tileSize,
    tank.x,
    tank.y,
    angle,
    segLen + radius
  );

  // Check point-blank hostile tank along barrel
  let pointBlankTarget = null;
  let bestT = Infinity;
  for (let i = 0; i < tanks.length; i++) {
    const other = tanks[i];
    if (!other.alive || !isHostileTarget(tank.id, tank.teamId, other)) continue;
    const t = segmentCircleHitFraction(
      tank.x,
      tank.y,
      segDx,
      segDy,
      other.x,
      other.y,
      (other.radius || TANK_RADIUS) + radius
    );
    if (t < bestT) {
      bestT = t;
      pointBlankTarget = other;
    }
  }

  const wallT = wallRay.hit ? wallRay.dist / Math.max(1e-6, segLen) : Infinity;

  if (pointBlankTarget && bestT <= wallT) {
    const hx = tank.x + segDx * bestT;
    const hy = tank.y + segDy * bestT;
    applyDamage(tank, pointBlankTarget, damage, 'projectile', {
      x: hx,
      y: hy,
      angle,
      weapon: kind,
      isJackpot,
      empowered,
    });
    if (empowered) {
      applyShockwaveSplash(tank, hx, hy, 42, 14, tanks, arena, tick, tickEvents, damageBrickTile, applyDamage);
    }
    return;
  }

  if (wallRay.hit) {
    if (wallRay.tile === TILE_BRICK) {
      damageBrickTile(arena, wallRay.col, wallRay.row, damage * brickMultiplier, tank.id, tick, tickEvents);
      if (empowered) {
        applyShockwaveSplash(tank, wallRay.x, wallRay.y, 42, 14, tanks, arena, tick, tickEvents, damageBrickTile, applyDamage);
      }
      return;
    }
    if (wallRay.tile === TILE_STEEL && bouncesLeft > 0) {
      // Reflect immediately off point-blank steel!
      const dot = cos * wallRay.normalX + sin * wallRay.normalY;
      const rx = cos - 2 * dot * wallRay.normalX;
      const ry = sin - 2 * dot * wallRay.normalY;
      const rAngle = Math.atan2(ry, rx);
      projectiles.push({
        id: allocProjectileId(),
        ownerId: tank.id,
        teamId: tank.teamId ?? null,
        kind,
        x: wallRay.x + wallRay.normalX * (radius + 2),
        y: wallRay.y + wallRay.normalY * (radius + 2),
        vx: Math.cos(rAngle) * speed,
        vy: Math.sin(rAngle) * speed,
        angle: rAngle,
        radius,
        ttl,
        age: 0,
        damage: damage + bounceDamageBonus,
        bounceDamageBonus,
        bouncesLeft: bouncesLeft - 1,
        bounceCount: 1,
        brickMultiplier,
        turnRate: turnRate || 0,
        portalCooldown: 0,
        isJackpot: Boolean(isJackpot),
        deflected: false,
        empowered: Boolean(empowered),
      });
      tickEvents.push({
        type: 'ricochet',
        tick,
        ownerId: tank.id,
        x: wallRay.x,
        y: wallRay.y,
        bounceCount: 1,
      });
    }
    return;
  }

  // Check point-blank enemy decoys & mines
  for (let i = decoys.length - 1; i >= 0; i--) {
    const d = decoys[i];
    if (!isHostileTarget(tank.id, tank.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
    const t = segmentCircleHitFraction(tank.x, tank.y, segDx, segDy, d.x, d.y, d.radius + radius);
    if (t <= 1) {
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
      return;
    }
  }
  for (let i = mines.length - 1; i >= 0; i--) {
    const mn = mines[i];
    if (!isHostileTarget(tank.id, tank.teamId, { id: mn.ownerId, teamId: mn.teamId })) continue;
    const t = segmentCircleHitFraction(tank.x, tank.y, segDx, segDy, mn.x, mn.y, mn.radius + radius);
    if (t <= 1) {
      mines.splice(i, 1);
      tickEvents.push({
        type: 'mine_destroyed',
        tick,
        mineId: mn.id,
        ownerId: mn.ownerId,
        byTankId: tank.id,
        x: mn.x,
        y: mn.y,
      });
      return;
    }
  }

  projectiles.push({
    id: allocProjectileId(),
    ownerId: tank.id,
    teamId: tank.teamId ?? null,
    kind,
    x: muzzleX,
    y: muzzleY,
    vx: cos * speed,
    vy: sin * speed,
    angle,
    radius,
    ttl,
    age: 0,
    damage,
    bounceDamageBonus,
    bouncesLeft,
    bounceCount: 0,
    brickMultiplier,
    turnRate: turnRate || 0,
    portalCooldown: 0,
    isJackpot: Boolean(isJackpot),
    deflected: false,
    empowered: Boolean(empowered),
  });
}

/**
 * Attempt to fire a tank's signature weapon (all 7 weapon modes).
 * Uses isolated `weapon:<tankId>` PRNG stream for stochastic flak & jackpot rolls.
 * @param {object} ctx
 */
export function tryFireTankWeapon(ctx) {
  const {
    tank,
    action,
    arena,
    tanks,
    decoys,
    mines,
    projectiles,
    mortars,
    mutatorMods,
    streamDeriver,
    allocProjectileId,
    allocEntityId,
    tick,
    tickEvents,
    applyDamage,
  } = ctx;

  if (!tank.alive || !action.fire || tank.fireCooldown > 0 || tank.ammo < 1) {
    return;
  }
  if ((tank.chargeTicksLeft || 0) > 0) {
    return;
  }

  const weapon = getWeaponSpec(tank.weaponId);
  const tankRadius = tank.radius || TANK_RADIUS;
  const muzzleOffset = tankRadius + 5;
  const fireCd = tank.weaponFireCooldown || TANK_FIRE_COOLDOWN;

  // 1. Phase Rail-Beam (10-tick charge telegraph -> instant piercing hitscan)
  if (weapon.type === 'laser') {
    tank.chargeTicksLeft = weapon.chargeTicks || 10;
    tank.chargeTotalTicks = weapon.chargeTicks || 10;
    tank.chargeAngle = tank.turretAngle;
    tickEvents.push({
      type: 'beam_charge_start',
      tick,
      tankId: tank.id,
      x: tank.x,
      y: tank.y,
      angle: tank.chargeAngle,
      chargeTicks: tank.chargeTicksLeft,
    });
    return;
  }

  // Consume ammo, fire cooldown, and optional Apex Star empowered charge
  const isEmpowered = (tank.empoweredShots || 0) > 0;
  if (isEmpowered) tank.empoweredShots -= 1;

  const dmgScale = computeWeaponDamageScale(tank, weapon, mutatorMods, isEmpowered);
  const projSpeedScale = mutatorMods?.projSpeedScale ?? 1;
  const projTtlScale = mutatorMods?.projTtlScale ?? 1;
  const extraBounces = mutatorMods?.extraBounces ?? 0;

  tank.ammo -= 1;
  tank.fireCooldown = fireCd;
  if (weapon.type !== 'spread' && weapon.type !== 'homing') {
    tank.shotsFired += 1;
  }

  // 2. Siege Mortar Arc (lobbed OVER walls to targeted world coordinate)
  if (weapon.type === 'mortar') {
    const minRange = weapon.minRange || 110;
    const maxRange = weapon.maxRange || 420;
    let tx = tank.x + Math.cos(tank.turretAngle) * 260;
    let ty = tank.y + Math.sin(tank.turretAngle) * 260;
    if (action.targetPoint) {
      tx = action.targetPoint.x;
      ty = action.targetPoint.y;
    }
    const dx = tx - tank.x;
    const dy = ty - tank.y;
    const rawDist = Math.hypot(dx, dy);
    const dirAngle = rawDist > 1e-4 ? Math.atan2(dy, dx) : tank.turretAngle;
    const clampedDist = clamp(rawDist > 1e-4 ? rawDist : 240, minRange, maxRange);
    const pad = arena.tileSize + 6;
    const finalX = clamp(tank.x + Math.cos(dirAngle) * clampedDist, pad, arena.width - pad);
    const finalY = clamp(tank.y + Math.sin(dirAngle) * clampedDist, pad, arena.height - pad);
    const actualDist = Math.hypot(finalX - tank.x, finalY - tank.y);
    const frac = clamp((actualDist - minRange) / Math.max(1, maxRange - minRange), 0, 1);
    const flightTicks = Math.max(
      14,
      Math.round(
        (weapon.minFlightTicks + frac * (weapon.maxFlightTicks - weapon.minFlightTicks)) /
          Math.max(0.6, projSpeedScale)
      )
    );

    const mortarId = allocEntityId();
    mortars.push({
      id: mortarId,
      ownerId: tank.id,
      teamId: tank.teamId ?? null,
      color: tank.color,
      startX: tank.x,
      startY: tank.y,
      x: tank.x,
      y: tank.y,
      targetX: finalX,
      targetY: finalY,
      altitude: 0,
      ticksLeft: flightTicks,
      totalTicks: flightTicks,
      blastRadius: weapon.blastRadius + (isEmpowered ? 12 : 0),
      bullseyeRadius: weapon.bullseyeRadius,
      bullseyeDamage: weapon.bullseyeDamage * dmgScale,
      outerDamage: weapon.outerDamage * dmgScale,
      brickDamage: weapon.brickDamage * dmgScale,
    });

    tickEvents.push({
      type: 'shot_fired',
      tick,
      tankId: tank.id,
      weaponId: 'mortar',
      x: tank.x,
      y: tank.y,
      angle: dirAngle,
      targetX: finalX,
      targetY: finalY,
    });
    return;
  }

  // 3. Stochastic Flak (5-pellet cone + isolated weapon PRNG + 15% 7-pellet Gold Jackpot!)
  if (weapon.type === 'spread') {
    const weaponRng = streamDeriver.derive(`weapon:${tank.id}`, tick);
    const isJackpot = weaponRng.chance(weapon.jackpotChance);
    const count = isJackpot ? weapon.jackpotPellets : weapon.projectilesPerShot;
    tank.shotsFired += count;
    const halfSpread = weapon.spreadHalfAngle;
    const baseAngle = tank.turretAngle;
    const baseSpeed = weapon.speed * projSpeedScale;
    const ttl = Math.max(12, Math.round(weapon.ttl * projTtlScale));
    const pelletDamage = weapon.damage * dmgScale;
    const pelletRadius = isJackpot ? weapon.jackpotRadius : weapon.radius;

    tickEvents.push({
      type: 'shot_fired',
      tick,
      tankId: tank.id,
      weaponId: 'spread',
      x: tank.x,
      y: tank.y,
      angle: baseAngle,
      jackpot: isJackpot,
      pellets: count,
    });

    for (let k = 0; k < count; k++) {
      const frac = count > 1 ? k / (count - 1) - 0.5 : 0;
      const jitterA = weaponRng.range(-weapon.jitterAngle, weapon.jitterAngle);
      const jitterS = 1 + weaponRng.range(-weapon.jitterSpeed, weapon.jitterSpeed);
      const ang = normalizeAngle(baseAngle + frac * 2 * halfSpread + jitterA);
      const mx = tank.x + Math.cos(ang) * muzzleOffset;
      const my = tank.y + Math.sin(ang) * muzzleOffset;

      spawnProjectileWithPointBlank({
        tank,
        muzzleX: mx,
        muzzleY: my,
        angle: ang,
        speed: baseSpeed * jitterS,
        radius: pelletRadius,
        damage: pelletDamage,
        ttl,
        kind: 'spread',
        bouncesLeft: extraBounces,
        bounceDamageBonus: 0,
        brickMultiplier: weapon.brickMultiplier || 1.0,
        turnRate: 0,
        isJackpot,
        empowered: isEmpowered && k === Math.floor(count / 2),
        arena,
        tanks,
        decoys,
        mines,
        projectiles,
        allocProjectileId,
        tick,
        tickEvents,
        applyDamage,
      });
    }
    return;
  }

  // 4. Vector Seekers (twin micro-missiles at +/- 18 deg)
  if (weapon.type === 'homing') {
    const baseAngle = tank.turretAngle;
    const speed = weapon.speed * projSpeedScale;
    const ttl = Math.max(20, Math.round(weapon.ttl * projTtlScale));
    const dmg = weapon.damage * dmgScale;

    tickEvents.push({
      type: 'shot_fired',
      tick,
      tankId: tank.id,
      weaponId: 'homing',
      x: tank.x,
      y: tank.y,
      angle: baseAngle,
    });

    const offsets = weapon.salvoOffsets || [-0.314, 0.314];
    tank.shotsFired += offsets.length;
    for (let k = 0; k < offsets.length; k++) {
      const ang = normalizeAngle(baseAngle + offsets[k]);
      const sideX = -Math.sin(baseAngle) * (k === 0 ? -5 : 5);
      const sideY = Math.cos(baseAngle) * (k === 0 ? -5 : 5);
      const mx = tank.x + Math.cos(ang) * muzzleOffset + sideX;
      const my = tank.y + Math.sin(ang) * muzzleOffset + sideY;

      spawnProjectileWithPointBlank({
        tank,
        muzzleX: mx,
        muzzleY: my,
        angle: ang,
        speed,
        radius: weapon.radius,
        damage: dmg,
        ttl,
        kind: 'homing',
        bouncesLeft: extraBounces,
        bounceDamageBonus: 0,
        brickMultiplier: weapon.brickMultiplier || 1.0,
        turnRate: weapon.turnRate,
        isJackpot: false,
        empowered: isEmpowered && k === 0,
        arena,
        tanks,
        decoys,
        mines,
        projectiles,
        allocProjectileId,
        tick,
        tickEvents,
        applyDamage,
      });
    }
    return;
  }

  // 5. Twin Plasma Vulcan (alternating left/right rotary barrel)
  if (weapon.type === 'vulcan') {
    const side = tank.shotsFired % 2 === 0 ? 1 : -1;
    const baseAngle = tank.turretAngle;
    const ang = normalizeAngle(baseAngle + side * weapon.alternatingSpread);
    const perpX = -Math.sin(baseAngle) * (weapon.barrelOffset * side);
    const perpY = Math.cos(baseAngle) * (weapon.barrelOffset * side);
    const mx = tank.x + Math.cos(baseAngle) * muzzleOffset + perpX;
    const my = tank.y + Math.sin(baseAngle) * muzzleOffset + perpY;
    const speed = weapon.speed * projSpeedScale;
    const ttl = Math.max(15, Math.round(weapon.ttl * projTtlScale));
    const dmg = weapon.damage * dmgScale;

    tickEvents.push({
      type: 'shot_fired',
      tick,
      tankId: tank.id,
      weaponId: 'vulcan',
      barrelSide: side,
      x: tank.x,
      y: tank.y,
      angle: ang,
    });

    spawnProjectileWithPointBlank({
      tank,
      muzzleX: mx,
      muzzleY: my,
      angle: ang,
      speed,
      radius: weapon.radius,
      damage: dmg,
      ttl,
      kind: 'vulcan',
      bouncesLeft: extraBounces,
      bounceDamageBonus: 0,
      brickMultiplier: weapon.brickMultiplier || 1.0,
      turnRate: 0,
      isJackpot: false,
      empowered: isEmpowered,
      arena,
      tanks,
      decoys,
      mines,
      projectiles,
      allocProjectileId,
      tick,
      tickEvents,
      applyDamage,
    });
    return;
  }

  // 6. Prism Ricochet & 7. Standard Cannon
  const angle = tank.turretAngle;
  const speed = weapon.speed * projSpeedScale;
  const ttl = Math.max(20, Math.round(weapon.ttl * projTtlScale));
  const dmg = weapon.damage * dmgScale;
  const mx = tank.x + Math.cos(angle) * muzzleOffset;
  const my = tank.y + Math.sin(angle) * muzzleOffset;

  tickEvents.push({
    type: 'shot_fired',
    tick,
    tankId: tank.id,
    weaponId: weapon.id,
    x: tank.x,
    y: tank.y,
    angle,
  });

  spawnProjectileWithPointBlank({
    tank,
    muzzleX: mx,
    muzzleY: my,
    angle,
    speed,
    radius: weapon.radius || BULLET_RADIUS,
    damage: dmg,
    ttl,
    kind: weapon.id,
    bouncesLeft: (weapon.maxBounces || 0) + extraBounces,
    bounceDamageBonus: (weapon.bounceDamageBonus || 0) * dmgScale,
    brickMultiplier: weapon.brickMultiplier || 1.0,
    turnRate: 0,
    isJackpot: false,
    empowered: isEmpowered,
    arena,
    tanks,
    decoys,
    mines,
    projectiles,
    allocProjectileId,
    tick,
    tickEvents,
    applyDamage,
  });
}

/**
 * Advance all projectiles one fixed tick with homing steering, low-G drift,
 * swept tank/decoy/mine collisions, exact steel ricochet reflections, and jackpot shrapnel.
 * @param {object} ctx
 * @returns {any[]} surviving projectiles
 */
export function stepProjectiles(ctx) {
  const {
    projectiles,
    tanks,
    tankById,
    decoys,
    mines,
    arena,
    mutatorMods,
    tick,
    tickEvents,
    applyDamage,
  } = ctx;

  const lowGravWave = Boolean(mutatorMods?.lowGravWave);
  const vulcanSpec = WEAPON_REGISTRY.vulcan;
  const spreadSpec = WEAPON_REGISTRY.spread;
  const survivors = [];

  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    p.age = (p.age || 0) + 1;

    // Homing steering step
    if (p.kind === 'homing') {
      steerHomingProjectile(p, tanks, decoys, arena);
    }

    // Low-G sinusoidal lateral drift
    if (lowGravWave) {
      const spd = Math.hypot(p.vx, p.vy) || 300;
      const waveTurn = Math.sin(p.age * 0.28 + p.id) * 0.045;
      p.angle = normalizeAngle(p.angle + waveTurn);
      p.vx = Math.cos(p.angle) * spd;
      p.vy = Math.sin(p.angle) * spd;
    }

    const pRadius = p.radius || BULLET_RADIUS;
    let remDist = Math.hypot(p.vx * DT, p.vy * DT);
    let destroyed = false;

    // Up to 3 sub-steps per tick so high-speed ricochets cleanly bounce off corners without tunneling
    for (let sub = 0; sub < 3 && remDist > 1e-4 && !destroyed; sub++) {
      const dirX = Math.cos(p.angle);
      const dirY = Math.sin(p.angle);
      const dx = dirX * remDist;
      const dy = dirY * remDist;

      // 1. Earliest wall hit along ray
      const wallRay = castRay(
        arena.tiles,
        arena.cols,
        arena.rows,
        arena.tileSize,
        p.x,
        p.y,
        p.angle,
        remDist + pRadius
      );
      const wallDist = wallRay.hit ? Math.max(0, wallRay.dist - pRadius) : Infinity;

      // 2. Earliest hostile tank hit
      let hitTank = null;
      let bestTankDist = Infinity;
      for (let j = 0; j < tanks.length; j++) {
        const target = tanks[j];
        if (!target.alive || !isHostileTarget(p.ownerId, p.teamId, target)) continue;
        const t = segmentCircleHitFraction(
          p.x,
          p.y,
          dx,
          dy,
          target.x,
          target.y,
          (target.radius || TANK_RADIUS) + pRadius
        );
        if (t <= 1) {
          const dist = t * remDist;
          if (dist < bestTankDist) {
            bestTankDist = dist;
            hitTank = target;
          }
        }
      }

      // 3. Earliest hostile decoy hit
      let hitDecoyIdx = -1;
      let bestDecoyDist = Infinity;
      for (let j = 0; j < decoys.length; j++) {
        const d = decoys[j];
        if (!isHostileTarget(p.ownerId, p.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
        const t = segmentCircleHitFraction(p.x, p.y, dx, dy, d.x, d.y, d.radius + pRadius);
        if (t <= 1) {
          const dist = t * remDist;
          if (dist < bestDecoyDist) {
            bestDecoyDist = dist;
            hitDecoyIdx = j;
          }
        }
      }

      // 4. Earliest hostile mine hit
      let hitMineIdx = -1;
      let bestMineDist = Infinity;
      for (let j = 0; j < mines.length; j++) {
        const mn = mines[j];
        if (!isHostileTarget(p.ownerId, p.teamId, { id: mn.ownerId, teamId: mn.teamId })) continue;
        const t = segmentCircleHitFraction(p.x, p.y, dx, dy, mn.x, mn.y, mn.radius + pRadius);
        if (t <= 1) {
          const dist = t * remDist;
          if (dist < bestMineDist) {
            bestMineDist = dist;
            hitMineIdx = j;
          }
        }
      }

      const earliestEntityDist = Math.min(bestTankDist, bestDecoyDist, bestMineDist);

      if (earliestEntityDist <= wallDist && earliestEntityDist < Infinity) {
        const attacker = tankById.get(p.ownerId) || null;
        if (bestTankDist <= bestDecoyDist && bestTankDist <= bestMineDist && hitTank) {
          const hitX = p.x + dirX * bestTankDist;
          const hitY = p.y + dirY * bestTankDist;
          applyDamage(attacker, hitTank, p.damage, 'projectile', {
            x: hitX,
            y: hitY,
            angle: p.angle,
            weapon: p.kind || 'cannon',
            bounces: p.bounceCount || 0,
            isJackpot: p.isJackpot,
            deflected: p.deflected,
          });
          if (p.empowered) {
            applyShockwaveSplash(
              attacker,
              hitX,
              hitY,
              42,
              14,
              tanks,
              arena,
              tick,
              tickEvents,
              damageBrickTile,
              applyDamage
            );
          }
          destroyed = true;
          break;
        } else if (bestDecoyDist <= bestMineDist && hitDecoyIdx >= 0) {
          const d = decoys[hitDecoyIdx];
          decoys.splice(hitDecoyIdx, 1);
          tickEvents.push({
            type: 'decoy_shattered',
            tick,
            decoyId: d.id,
            ownerId: d.ownerId,
            attackerId: p.ownerId,
            x: d.x,
            y: d.y,
          });
          destroyed = true;
          break;
        } else if (hitMineIdx >= 0) {
          const mn = mines[hitMineIdx];
          mines.splice(hitMineIdx, 1);
          tickEvents.push({
            type: 'mine_destroyed',
            tick,
            mineId: mn.id,
            ownerId: mn.ownerId,
            byTankId: p.ownerId,
            x: mn.x,
            y: mn.y,
          });
          destroyed = true;
          break;
        }
      }

      // Wall impact or ricochet bounce
      if (wallRay.hit && wallDist <= remDist) {
        if (wallRay.tile === TILE_STEEL && (p.bouncesLeft || 0) > 0) {
          // Exact geometric reflection off steel surface normal
          const hasNormal = wallRay.normalX !== 0 || wallRay.normalY !== 0;
          const nx = hasNormal ? wallRay.normalX : -dirX;
          const ny = hasNormal ? wallRay.normalY : -dirY;
          const nLen = Math.hypot(nx, ny) || 1;
          const unx = nx / nLen;
          const uny = ny / nLen;
          const dot = dirX * unx + dirY * uny;
          const rx = dirX - 2 * dot * unx;
          const ry = dirY - 2 * dot * uny;
          const spd = Math.hypot(p.vx, p.vy) || 420;

          p.x = wallRay.x + unx * (pRadius + 0.8);
          p.y = wallRay.y + uny * (pRadius + 0.8);
          p.angle = Math.atan2(ry, rx);
          p.vx = Math.cos(p.angle) * spd;
          p.vy = Math.sin(p.angle) * spd;
          p.bouncesLeft -= 1;
          p.bounceCount = (p.bounceCount || 0) + 1;
          p.damage += p.bounceDamageBonus || 0;

          tickEvents.push({
            type: 'ricochet',
            tick,
            projectileId: p.id,
            ownerId: p.ownerId,
            x: wallRay.x,
            y: wallRay.y,
            bounceCount: p.bounceCount,
          });

          remDist = Math.max(0, remDist - wallDist - 0.8);
          continue;
        }

        if (wallRay.tile === TILE_BRICK) {
          const brickDmg = p.damage * (p.brickMultiplier || 1.0);
          damageBrickTile(arena, wallRay.col, wallRay.row, brickDmg, p.ownerId, tick, tickEvents);
          // Vulcan thermal splash on brick
          if (p.kind === 'vulcan' && vulcanSpec.brickSplashRadius > 0) {
            const splashR = vulcanSpec.brickSplashRadius;
            for (let dr = -1; dr <= 1; dr++) {
              for (let dc = -1; dc <= 1; dc++) {
                if (dc === 0 && dr === 0) continue;
                const nc = wallRay.col + dc;
                const nr = wallRay.row + dr;
                if (getTile(arena.tiles, arena.cols, arena.rows, nc, nr) !== TILE_BRICK) continue;
                const bx = (nc + 0.5) * arena.tileSize;
                const by = (nr + 0.5) * arena.tileSize;
                if (Math.hypot(bx - wallRay.x, by - wallRay.y) <= splashR + arena.tileSize * 0.5) {
                  damageBrickTile(arena, nc, nr, vulcanSpec.brickSplashDamage, p.ownerId, tick, tickEvents);
                }
              }
            }
          }
          if (p.empowered) {
            const attacker = tankById.get(p.ownerId) || null;
            applyShockwaveSplash(
              attacker,
              wallRay.x,
              wallRay.y,
              42,
              14,
              tanks,
              arena,
              tick,
              tickEvents,
              damageBrickTile,
              applyDamage
            );
          }
        }
        destroyed = true;
        break;
      }

      // Free advance
      p.x += dx;
      p.y += dy;
      remDist = 0;
    }

    if (destroyed) continue;

    p.ttl -= 1;

    // Gold Jackpot Flak shrapnel pop at max range!
    if (p.ttl <= 0) {
      if (p.isJackpot && p.kind === 'spread') {
        const attacker = tankById.get(p.ownerId) || null;
        applyShockwaveSplash(
          attacker,
          p.x,
          p.y,
          spreadSpec.shrapnelRadius,
          spreadSpec.shrapnelDamage,
          tanks,
          arena,
          tick,
          tickEvents,
          damageBrickTile,
          applyDamage
        );
      }
      continue;
    }

    if (p.x > 0 && p.x < arena.width && p.y > 0 && p.y < arena.height) {
      survivors.push(p);
    }
  }

  return survivors;
}

/**
 * Step tank buff timers and handle variable-radius pickup collection for all 5 power-ups.
 * @param {any[]} tanks
 * @param {any[]} pickups
 * @param {number} tick
 * @param {any[]} tickEvents
 * @param {{ parityClassic?: boolean }} [options]
 * @returns {any[]} remaining pickups
 */
export function stepPickups(tanks, pickups, tick, tickEvents, options = {}) {
  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    if (t.overchargeTicks > 0) t.overchargeTicks -= 1;
    if (t.hasteTicks > 0) t.hasteTicks -= 1;
    if (t.empTicks > 0) t.empTicks -= 1;
    if (t.empFloorSlowTicks > 0) t.empFloorSlowTicks -= 1;
    if (t.spawnShieldTicks > 0) t.spawnShieldTicks -= 1;
    if (t.stunTicks > 0) t.stunTicks -= 1;
    if (t.ramTicks > 0) {
      t.ramTicks -= 1;
      if (t.ramTicks <= 0 && t.ramHitIds) {
        t.ramHitIds.clear();
      }
    }
  }

  const remaining = [];
  for (let i = 0; i < pickups.length; i++) {
    const pk = pickups[i];
    let collector = null;
    for (let j = 0; j < tanks.length; j++) {
      const t = tanks[j];
      if (!t.alive) continue;
      const collectRadius = (t.radius || TANK_RADIUS) + PICKUP_RADIUS;
      const dx = t.x - pk.x;
      const dy = t.y - pk.y;
      if (dx * dx + dy * dy <= collectRadius * collectRadius) {
        collector = t;
        break;
      }
    }

    if (collector) {
      const applied = applyPowerupToTank(collector, pk.kind, options);
      tickEvents.push({
        type: 'pickup_collected',
        tick,
        tankId: collector.id,
        kind: pk.kind,
        label: applied.label,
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
 * Update the standard shrinking storm ring (FFA / Classic) and apply storm damage to tanks outside it.
 * @param {{ x: number, y: number, radius: number, shrinkRate: number, active: boolean }} storm
 * @param {any[]} tanks
 * @param {number} tick
 * @param {number} stormStartTick
 * @param {any[]} tickEvents
 * @param {(victim: any, cause: string, killer: any | null) => void} onEliminate
 */
export function stepStorm(storm, tanks, tick, stormStartTick, tickEvents, onEliminate) {
  if (!Number.isFinite(stormStartTick)) return;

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

/**
 * Strategy 2: FlowField — SLIPSTREAM (Potential Fields -> Hover-Skimmer Missile Swarm)
 * - Continuous force-field summation (zero grid search): bullet surfing, wall/hazard/mine
 *   repulsion, storm & mode-objective attraction, tangential orbiting.
 * - Signature Weapon (Vector Seekers): twin +/-18 deg curving homing micro-missiles that
 *   wrap around cover toward hostiles.
 * - Special Ability (Repulsor Pulse): 115px shockwave hijacking enemy projectiles & shoving
 *   rushers away.
 * - Mind-Ray overlay: force vectors + dual curved 'homing' seeker splines + 'repulsor' ring.
 */

import { TILE_EMP_FLOOR, TILE_LAVA } from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { getTile, isSolidTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  analyzeHazardThreats,
  analyzeIncomingProjectiles,
  computeLeadAim,
  evaluatePickupValue,
  findModeObjective,
  findNavWaypoint,
  inspectShotLine,
  latestAcousticCue,
  steerTowardAngle,
  stormMargin,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'flow-field',
  name: 'FlowField',
  paradigm: 'Potential Fields',
  tagline: 'Slipstream: ultra-agile hover-dart with curving Vector Seekers and Repulsor Pulse.',
  color: '#39FF14',
  version: '2.0.0',
});

/**
 * Predict a curved seeker missile path for Mind-Ray visualization.
 */
function buildSeekerSpline(self, target, angleOffset) {
  const pts = [{ x: self.x, y: self.y }];
  let x = self.x;
  let y = self.y;
  let ang = normalizeAngle(self.turretAngle + angleOffset);
  const stepDist = 28;
  for (let k = 0; k < 6; k++) {
    if (target) {
      const toT = Math.atan2(target.y - y, target.x - x);
      ang = normalizeAngle(ang + clamp(angleDiff(ang, toT), -0.34, 0.34));
    }
    x += Math.cos(ang) * stepDist;
    y += Math.sin(ang) * stepDist;
    pts.push({ x, y });
    if (target && Math.hypot(target.x - x, target.y - y) < 22) break;
  }
  return pts;
}

/**
 * Create a FlowField (Slipstream) potential-field strategy instance.
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createFlowFieldStrategy() {
  let orbitSign = 1;
  let lastCue = /** @type {{ x: number, y: number, tick: number } | null} */ (null);

  return {
    manifest: MANIFEST,

    init(config) {
      orbitSign = config.tankId.charCodeAt(0) % 2 === 0 ? 1 : -1;
      lastCue = null;
    },

    decide(obs, _rng) {
      const { self, arena, visibleEnemies, visibleProjectiles, pickups, tick } = obs;
      const isHoming = self.weaponId === 'homing';
      const bulletSpeed = self.weaponSpec?.speed || 340;

      /** @type {{ x: number, y: number, dx: number, dy: number, kind: 'attract' | 'repel' | 'net' | 'aim' }[]} */
      const debugVectors = [];

      let netX = 0;
      let netY = 0;

      const modeObj = findModeObjective(obs);
      const insideKothHill = Boolean(
        modeObj &&
          modeObj.kind === 'koth_hill' &&
          obs.mode?.hill &&
          Math.hypot(obs.mode.hill.x - self.x, obs.mode.hill.y - self.y) <= obs.mode.hill.radius * 0.95
      );

      // 1. Repulsive bullet-surfing potential (damped inside KOTH hill so Slipstream surfs INSIDE the rim!)
      const incoming = analyzeIncomingProjectiles(obs, 0.95, 58);
      const bulletSurfScale = insideKothHill ? 0.42 : 1.0;
      let bulletForceMag = 0;
      for (let i = 0; i < incoming.length; i++) {
        const th = incoming[i];
        const strength = 2.6 * bulletSurfScale * (0.4 + th.urgency * 1.4);
        const rx = self.x - th.bullet.x;
        const ry = self.y - th.bullet.y;
        const rLen = Math.hypot(rx, ry) || 1;
        const fx = (th.perpX * 0.85 + (rx / rLen) * 0.35) * strength;
        const fy = (th.perpY * 0.85 + (ry / rLen) * 0.35) * strength;
        netX += fx;
        netY += fy;
        bulletForceMag += Math.hypot(fx, fy);
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: fx * 26, dy: fy * 26, kind: 'repel' });
        }
      }

      // 2. Hazard, telegraph, mine, and wall/lava/EMP repulsion
      const haz = analyzeHazardThreats(obs);
      if (haz.urgency > 0.1) {
        netX += haz.escapeX * 2.5;
        netY += haz.escapeY * 2.5;
        if (obs.collectDebug) {
          debugVectors.push({
            x: self.x,
            y: self.y,
            dx: haz.escapeX * 42,
            dy: haz.escapeY * 42,
            kind: 'repel',
          });
        }
      }

      const selfTile = worldToTile(self.x, self.y, arena.tileSize);
      const empDangerous = arena.hazards && arena.hazards.empPhase !== 'dormant';
      let wallFx = 0;
      let wallFy = 0;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const c = selfTile.col + dc;
          const r = selfTile.row + dr;
          const tile = getTile(arena.tiles, arena.cols, arena.rows, c, r);
          const repelWeight = isSolidTile(tile)
            ? 2.1
            : tile === TILE_LAVA
              ? 2.6
              : tile === TILE_EMP_FLOOR && empDangerous
                ? 1.9
                : 0;
          if (repelWeight <= 0) continue;
          const tw = tileToWorld(c, r, arena.tileSize);
          const dx = self.x - tw.x;
          const dy = self.y - tw.y;
          const dist = Math.hypot(dx, dy);
          const influence = arena.tileSize * 1.65;
          if (dist > 1 && dist < influence) {
            const norm = 1 - dist / influence;
            const mag = norm * norm * repelWeight;
            wallFx += (dx / dist) * mag;
            wallFy += (dy / dist) * mag;
          }
        }
      }
      netX += wallFx;
      netY += wallFy;
      if (obs.collectDebug && Math.hypot(wallFx, wallFy) > 0.25) {
        debugVectors.push({ x: self.x, y: self.y, dx: wallFx * 28, dy: wallFy * 28, kind: 'repel' });
      }

      // 3. Storm ring restorative pull
      const sDx = arena.storm.x - self.x;
      const sDy = arena.storm.y - self.y;
      const sDist = Math.hypot(sDx, sDy) || 1;
      const margin = arena.storm.radius - sDist;
      if (margin < 105) {
        const pull =
          margin < 25
            ? clamp(2.8 + (25 - margin) / 18, 2.8, 6.2)
            : clamp((105 - margin) / 48, 0.25, 2.8);
        const sx = (sDx / sDist) * pull;
        const sy = (sDy / sDist) * pull;
        netX += sx;
        netY += sy;
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: sx * 24, dy: sy * 24, kind: 'attract' });
        }
      }

      // 4. Mode objective attraction (KOTH hill orbit, CTF runner, BR zone, Boss flank)
      if (modeObj) {
        const navObj = findNavWaypoint(arena, self.x, self.y, modeObj.x, modeObj.y);
        const dx = navObj.x - self.x;
        const dy = navObj.y - self.y;
        const d = Math.hypot(dx, dy) || 1;
        const objMult = self.carryingCore ? 2.8 : modeObj.kind === 'koth_hill' ? 2.4 : 1.65;
        let ox = (dx / d) * modeObj.urgency * objMult;
        let oy = (dy / d) * modeObj.urgency * objMult;
        // In KOTH when inside hill, keep skating orbit strictly INSIDE the 88px rim!
        if (modeObj.kind === 'koth_hill' && !navObj.blocked && obs.mode?.hill) {
          const hillR = obs.mode.hill.radius || 88;
          if (d < hillR * 0.55) {
            ox = (dx / d) * 0.8 - (dy / d) * orbitSign * 0.85;
            oy = (dy / d) * 0.8 + (dx / d) * orbitSign * 0.85;
          } else if (d < hillR * 1.05) {
            ox = (dx / d) * 2.1 - (dy / d) * orbitSign * 0.65;
            oy = (dy / d) * 2.1 + (dx / d) * orbitSign * 0.65;
          }
        }
        netX += ox;
        netY += oy;
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: ox * 30, dy: oy * 30, kind: 'attract' });
        }
      }

      // 5. Enemy combat potential
      let primaryEnemy = null;
      let nearestDist = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const effDist = e.distance - (e.carryingCore ? 120 : 0);
        if (effDist < nearestDist) {
          nearestDist = effDist;
          primaryEnemy = e;
        }
      }

      if (tick % 130 === 0 || Math.hypot(wallFx, wallFy) > 1.8) {
        if (tick % 45 === 0) orbitSign = -orbitSign;
      }

      if (primaryEnemy) {
        lastCue = { x: primaryEnemy.x, y: primaryEnemy.y, tick };
        const dx = primaryEnemy.x - self.x;
        const dy = primaryEnemy.y - self.y;
        const d = Math.max(1, primaryEnemy.distance);
        const ux = dx / d;
        const uy = dy / d;

        const idealDist = isHoming ? 220 : 195;
        let radial = 0;
        if (d > idealDist + 35) radial = 0.85;
        else if (d < idealDist - 50) radial = -1.25;

        const tangX = -uy * orbitSign * 1.2;
        const tangY = ux * orbitSign * 1.2;
        const weight = self.carryingCore
          ? 0.15
          : insideKothHill
            ? 0.22
            : modeObj && modeObj.urgency >= 0.9
              ? 0.55
              : 1.0;
        const ex = (ux * radial + tangX) * weight;
        const ey = (uy * radial + tangY) * weight;

        netX += ex;
        netY += ey;
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: ex * 34, dy: ey * 34, kind: 'attract' });
        }
      } else if (!modeObj) {
        const cue = latestAcousticCue(obs);
        if (cue) lastCue = { x: cue.x, y: cue.y, tick };
        else if (lastCue && tick - lastCue.tick > 120) lastCue = null;

        const seekX = lastCue ? lastCue.x : arena.storm.x + Math.cos(tick * 0.03) * 140;
        const seekY = lastCue ? lastCue.y : arena.storm.y + Math.sin(tick * 0.03) * 100;
        const dx = seekX - self.x;
        const dy = seekY - self.y;
        const d = Math.hypot(dx, dy) || 1;
        const fx = (dx / d) * 0.95 - (dy / d) * 0.28 * orbitSign;
        const fy = (dy / d) * 0.95 + (dx / d) * 0.28 * orbitSign;
        netX += fx;
        netY += fy;
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: fx * 34, dy: fy * 34, kind: 'attract' });
        }
      }

      // 6. Pickup attraction potential (all 5 Overdrive power-ups!)
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (stormMargin(arena, pk.x, pk.y) < 30) continue;
        const dx = pk.x - self.x;
        const dy = pk.y - self.y;
        const d = Math.hypot(dx, dy);
        if (d < 270 && d > 1) {
          const weight = evaluatePickupValue(self, pk) / 65;
          if (weight > 0.35) {
            const pfx = (dx / d) * weight * (1 - d / 320);
            const pfy = (dy / d) * weight * (1 - d / 320);
            netX += pfx;
            netY += pfy;
            if (obs.collectDebug) {
              debugVectors.push({ x: self.x, y: self.y, dx: pfx * 35, dy: pfy * 35, kind: 'attract' });
            }
          }
        }
      }

      const netMag = Math.hypot(netX, netY);
      const desiredAngle =
        netMag > 0.08
          ? Math.atan2(netY, netX)
          : normalizeAngle(self.heading + orbitSign * 0.8);

      const steer = steerTowardAngle(self.heading, desiredAngle, clamp(0.5 + netMag * 0.45, 0.4, 1), true);

      // Special Ability: Repulsor Pulse (hijacks incoming enemy volleys & pushes close rushers!)
      let useSpecial = false;
      let deflectableCount = 0;
      for (let i = 0; i < visibleProjectiles.length; i++) {
        const p = visibleProjectiles[i];
        if (p.ownerId === self.id) continue;
        const d = Math.hypot(p.x - self.x, p.y - self.y);
        if (d <= 112) {
          // Check if projectile is moving roughly toward us or is dangerously close
          const approaching = (self.x - p.x) * p.vx + (self.y - p.y) * p.vy > 0;
          if (approaching || d < 58) deflectableCount++;
        }
      }
      const closeRusher = primaryEnemy && primaryEnemy.distance < 96;

      if (
        self.specialId === 'repulsor' &&
        self.specialCooldown === 0 &&
        (deflectableCount >= 1 || closeRusher)
      ) {
        useSpecial = true;
      }

      // Aiming & Vector Seeker salvo launch
      let aimAngle = desiredAngle;
      let fire = false;
      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy, bulletSpeed);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
        // Seekers curve around cover at +/-18 deg, so allow firing when corner-grazing!
        const canFire = isHoming
          ? err < 0.22 && (shot.clear || shot.dist > 64) && primaryEnemy.distance < 340
          : err < 0.16 && shot.clear;
        if (canFire && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (lastCue) {
        aimAngle = Math.atan2(lastCue.y - self.y, lastCue.x - self.x);
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        let intentLabel = 'Slipstream Flow';
        if (useSpecial) {
          intentLabel = deflectableCount > 0 ? 'REPULSOR HIJACK!' : 'REPULSOR SHOVE!';
        } else if (incoming.length > 0) {
          intentLabel = `Surfing ${incoming.length} Shell${incoming.length > 1 ? 's' : ''}`;
        } else if (margin < 60) {
          intentLabel = 'Storm Pullback';
        } else if (modeObj && modeObj.urgency >= 0.8) {
          intentLabel = modeObj.label;
        } else if (primaryEnemy) {
          intentLabel = isHoming ? 'Seeker Orbit Lock' : 'Orbiting Target';
        } else if (netMag < 0.2) {
          intentLabel = 'Saddle-Point Escape';
        }

        debugVectors.push({
          x: self.x,
          y: self.y,
          dx: Math.cos(desiredAngle) * 44,
          dy: Math.sin(desiredAngle) * 44,
          kind: 'net',
        });
        if (primaryEnemy) {
          debugVectors.push({
            x: self.x,
            y: self.y,
            dx: Math.cos(aimAngle) * 52,
            dy: Math.sin(aimAngle) * 52,
            kind: 'aim',
          });
        }

        const orbitArc = [];
        for (let k = 0; k <= 5; k++) {
          const t = k * 0.12;
          const a = desiredAngle + orbitSign * t * 0.35;
          orbitArc.push({
            x: self.x + Math.cos(a) * (k * 16),
            y: self.y + Math.sin(a) * (k * 16),
          });
        }

        const paths = [{ points: orbitArc, style: /** @type {'orbit'} */ ('orbit') }];
        // Weapon Mind-Ray: Dual curved predicted seeker splines!
        if (isHoming && primaryEnemy) {
          const offset = (18 * Math.PI) / 180;
          paths.push({
            points: buildSeekerSpline(self, primaryEnemy, -offset),
            style: /** @type {'homing'} */ ('homing'),
          });
          paths.push({
            points: buildSeekerSpline(self, primaryEnemy, offset),
            style: /** @type {'homing'} */ ('homing'),
          });
        }

        const rings = [];
        if (
          self.specialId === 'repulsor' &&
          (deflectableCount > 0 || closeRusher || useSpecial)
        ) {
          rings.push({
            x: self.x,
            y: self.y,
            radius: 110,
            kind: /** @type {'repulsor'} */ ('repulsor'),
            label: useSpecial ? 'PULSE!' : 'REPULSOR',
          });
        }

        debug = {
          intentLabel,
          vectors: debugVectors,
          paths,
          rings: rings.length > 0 ? rings : undefined,
          markers:
            bulletForceMag > 0.3
              ? [{ x: self.x, y: self.y, radius: 34, label: 'DODGE', kind: 'trap' }]
              : undefined,
        };
      }

      return {
        throttle: steer.throttle,
        turn: steer.turn,
        aimAngle,
        fire,
        useSpecial,
        debug,
      };
    },
  };
}

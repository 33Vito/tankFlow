/**
 * Strategy 2: FlowField (Control Theory / Artificial Potential Fields)
 * - Continuous force-field summation (zero grid search):
 *   repulsive bullet-surfing vectors + inverse-square wall repulsion + storm pull +
 *   tangential enemy orbit + pickup attraction.
 * - Mind-Ray overlay: live attract/repel/net/aim force vectors + predicted orbit arc.
 */

import { TILE_EMPTY } from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { getTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  analyzeIncomingProjectiles,
  computeLeadAim,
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
  tagline: 'Surfs repulsive bullet vectors and orbits targets with continuous control fields.',
  color: '#22c55e',
  version: '1.0.0',
});

/**
 * Create a FlowField potential-field strategy instance.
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
      const { self, arena, visibleEnemies, pickups, tick } = obs;

      /** @type {{ x: number, y: number, dx: number, dy: number, kind: 'attract' | 'repel' | 'net' | 'aim' }[]} */
      const debugVectors = [];

      let netX = 0;
      let netY = 0;

      // 1. Repulsive bullet-surfing potential (strongest priority!)
      const incoming = analyzeIncomingProjectiles(obs, 0.95, 58);
      let bulletForceMag = 0;
      for (let i = 0; i < incoming.length; i++) {
        const th = incoming[i];
        const strength = 2.6 * (0.4 + th.urgency * 1.4);
        // Combine tangential surfing + slight radial escape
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

      // 2. Local wall inverse-square repulsion (3x3 tile neighborhood)
      const selfTile = worldToTile(self.x, self.y, arena.tileSize);
      let wallFx = 0;
      let wallFy = 0;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const c = selfTile.col + dc;
          const r = selfTile.row + dr;
          if (getTile(arena.tiles, arena.cols, arena.rows, c, r) === TILE_EMPTY) continue;
          const tw = tileToWorld(c, r, arena.tileSize);
          const dx = self.x - tw.x;
          const dy = self.y - tw.y;
          const dist = Math.hypot(dx, dy);
          const influence = arena.tileSize * 1.65;
          if (dist > 1 && dist < influence) {
            const norm = 1 - dist / influence;
            const mag = norm * norm * 2.1;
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

      // 3. Storm ring inward restorative potential
      const sDx = arena.storm.x - self.x;
      const sDy = arena.storm.y - self.y;
      const sDist = Math.hypot(sDx, sDy) || 1;
      const margin = arena.storm.radius - sDist;
      if (margin < 105) {
        const pull = margin < 25 ? clamp(2.8 + (25 - margin) / 18, 2.8, 6.2) : clamp((105 - margin) / 48, 0.25, 2.8);
        const sx = (sDx / sDist) * pull;
        const sy = (sDy / sDist) * pull;
        netX += sx;
        netY += sy;
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: sx * 24, dy: sy * 24, kind: 'attract' });
        }
      }

      // 4. Enemy combat potential (attract outside ideal range, repel too close, tangential orbit)
      let primaryEnemy = null;
      let nearestDist = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        if (e.distance < nearestDist) {
          nearestDist = e.distance;
          primaryEnemy = e;
        }
      }

      // Flip orbit direction periodically or if wedged near a wall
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

        const idealDist = 195;
        let radial = 0;
        if (d > idealDist + 35) radial = 0.95;
        else if (d < idealDist - 45) radial = -1.1;

        const tangX = -uy * orbitSign * 1.15;
        const tangY = ux * orbitSign * 1.15;
        const ex = ux * radial + tangX;
        const ey = uy * radial + tangY;

        netX += ex;
        netY += ey;
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: ex * 34, dy: ey * 34, kind: 'attract' });
        }
      } else {
        const cue = latestAcousticCue(obs);
        if (cue) lastCue = { x: cue.x, y: cue.y, tick };
        else if (lastCue && tick - lastCue.tick > 120) lastCue = null;

        const seekX = lastCue ? lastCue.x : arena.storm.x + Math.cos(tick * 0.03) * 140;
        const seekY = lastCue ? lastCue.y : arena.storm.y + Math.sin(tick * 0.03) * 100;
        const dx = seekX - self.x;
        const dy = seekY - self.y;
        const d = Math.hypot(dx, dy) || 1;
        // Swirl gently around walls using tangential flow component
        const fx = (dx / d) * 0.95 - (dy / d) * 0.28 * orbitSign;
        const fy = (dy / d) * 0.95 + (dx / d) * 0.28 * orbitSign;
        netX += fx;
        netY += fy;
        if (obs.collectDebug) {
          debugVectors.push({ x: self.x, y: self.y, dx: fx * 34, dy: fy * 34, kind: 'attract' });
        }
      }

      // 5. Pickup attraction potential
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (stormMargin(arena, pk.x, pk.y) < 30) continue;
        const dx = pk.x - self.x;
        const dy = pk.y - self.y;
        const d = Math.hypot(dx, dy);
        if (d < 260 && d > 1) {
          const weight = pk.kind === 'heal' ? (1.4 - self.hp / 100) * 1.6 : 0.9;
          if (weight > 0.25) {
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

      // Saddle-point nudge if opposing potentials nearly cancel
      const netMag = Math.hypot(netX, netY);
      const desiredAngle =
        netMag > 0.08
          ? Math.atan2(netY, netX)
          : normalizeAngle(self.heading + orbitSign * 0.8);

      const steer = steerTowardAngle(self.heading, desiredAngle, clamp(0.45 + netMag * 0.45, 0.35, 1), true);

      // Turret lead-tracking
      let aimAngle = desiredAngle;
      let fire = false;
      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
        if (err < 0.16 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (lastCue) {
        aimAngle = Math.atan2(lastCue.y - self.y, lastCue.x - self.x);
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        let intentLabel = 'Flowing Field';
        if (incoming.length > 0) {
          intentLabel = `Surfing ${incoming.length} Shell${incoming.length > 1 ? 's' : ''}`;
        } else if (margin < 60) {
          intentLabel = 'Storm Pullback';
        } else if (primaryEnemy) {
          intentLabel = 'Orbiting Target';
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

        // Short predicted flow arc
        const orbitArc = [];
        for (let k = 0; k <= 5; k++) {
          const t = k * 0.12;
          const a = desiredAngle + orbitSign * t * 0.35;
          orbitArc.push({
            x: self.x + Math.cos(a) * (k * 16),
            y: self.y + Math.sin(a) * (k * 16),
          });
        }

        debug = {
          intentLabel,
          vectors: debugVectors,
          paths: [{ points: orbitArc, style: 'orbit' }],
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
        debug,
      };
    },
  };
}

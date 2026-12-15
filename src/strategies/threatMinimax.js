/**
 * Strategy 6: ThreatMinimax (Adversarial Game Theory / Peek-and-Shoot Geometry)
 * - Maps enemy firing corridors, turret aim cones, and bullet trajectories onto a local
 *   tactical tile grid to evaluate worst-case adversarial danger vs. cover shadows.
 * - Plays disciplined peek-and-shoot geometry: steps out to a high-value corner when loaded,
 *   then snaps back into an emerald safe-pocket shadow during reload cooldown.
 * - Mind-Ray overlay: crimson danger-corridor tiles + emerald safe-pocket tiles + markers.
 */

import { TILE_EMPTY } from '../core/constants.js';
import { angleDiff, clamp } from '../core/action.js';
import { getTile, hasLineOfSight, isSolidTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  avoidImmediateWall,
  computeLeadAim,
  inspectShotLine,
  latestAcousticCue,
  steerTowardAngle,
  stormMargin,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'threat-minimax',
  name: 'ThreatMinimax',
  paradigm: 'Adversarial Minimax',
  tagline: 'Maps enemy firing corridors and cover shadows for worst-case-safe peek duels.',
  color: '#ef4444',
  version: '1.0.0',
});

/**
 * Check if tile (col, row) is directly adjacent to solid cover (great peek corner / shadow).
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {number} col
 * @param {number} row
 * @returns {boolean}
 */
function isAdjacentToCover(arena, col, row) {
  return (
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col + 1, row)) ||
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col - 1, row)) ||
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col, row + 1)) ||
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col, row - 1))
  );
}

/**
 * Create a ThreatMinimax strategy instance.
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createThreatMinimaxStrategy() {
  let lastThreatPos = /** @type {{ x: number, y: number, tick: number } | null} */ (null);

  return {
    manifest: MANIFEST,

    init() {
      lastThreatPos = null;
    },

    decide(obs, _rng) {
      const { self, arena, visibleEnemies, visibleProjectiles, pickups, tick } = obs;
      const selfTile = worldToTile(self.x, self.y, arena.tileSize);

      // Select primary duel target (prefer lowest-HP or closest visible enemy)
      let primaryEnemy = null;
      let bestTargetScore = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const score = e.distance * 0.7 + e.hp * 1.6;
        if (score < bestTargetScore) {
          bestTargetScore = score;
          primaryEnemy = e;
        }
      }

      if (primaryEnemy) {
        lastThreatPos = { x: primaryEnemy.x, y: primaryEnemy.y, tick };
      } else {
        const cue = latestAcousticCue(obs);
        if (cue) lastThreatPos = { x: cue.x, y: cue.y, tick };
        else if (lastThreatPos && tick - lastThreatPos.tick > 150) lastThreatPos = null;
      }

      // Filter enemy projectiles once
      const enemyBullets = [];
      for (let i = 0; i < visibleProjectiles.length; i++) {
        if (visibleProjectiles[i].ownerId !== self.id) {
          enemyBullets.push(visibleProjectiles[i]);
        }
      }

      // Ready to peek & shoot, or reloading (retreat into cover shadow)?
      const readyToShoot = self.fireCooldown <= 3 && self.ammo > 0;

      // Evaluate local 9x9 tile window with adversarial minimax scoring
      const radius = 4;
      let bestTile = { col: selfTile.col, row: selfTile.row, x: self.x, y: self.y, score: -Infinity, danger: 0 };
      let maxDangerTile = { x: self.x, y: self.y, danger: 0 };

      /** @type {{ col: number, row: number, weight: number, kind: 'danger' | 'safe' }[]} */
      const debugTiles = [];

      for (let dr = -radius; dr <= radius; dr++) {
        const r = selfTile.row + dr;
        if (r <= 0 || r >= arena.rows - 1) continue;
        for (let dc = -radius; dc <= radius; dc++) {
          const c = selfTile.col + dc;
          if (c <= 0 || c >= arena.cols - 1) continue;
          if (arena.tiles[r * arena.cols + c] !== TILE_EMPTY) continue;

          const tileDist = Math.hypot(dc, dr);
          if (tileDist > radius + 0.5) continue;

          const pos = tileToWorld(c, r, arena.tileSize);
          // Candidate tactical tile must be directly reachable without walking through walls
          if (
            tileDist > 0.1 &&
            !hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, pos.x, pos.y)
          ) {
            continue;
          }

          // 1. Worst-case adversarial danger at tile (c, r)
          let danger = 0;

          // Enemy firing corridors & turret aim cones
          let canSeePrimary = false;
          for (let i = 0; i < visibleEnemies.length; i++) {
            const e = visibleEnemies[i];
            const dist = Math.hypot(pos.x - e.x, pos.y - e.y);
            const exposed = hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, e.x, e.y, pos.x, pos.y);
            if (exposed) {
              if (e === primaryEnemy) canSeePrimary = true;
              const angleFromEnemy = Math.atan2(pos.y - e.y, pos.x - e.x);
              const aimAlign = Math.abs(angleDiff(e.turretAngle, angleFromEnemy));
              // Firing cone danger peaks sharply when aligned with enemy barrel
              const coneFactor = aimAlign < 0.25 ? 2.4 : aimAlign < 0.55 ? 1.3 : 0.7;
              const rangeFactor = clamp(1.3 - dist / 420, 0.3, 1.3);
              danger += 22 * coneFactor * rangeFactor;
            }
          }

          // Extrapolated bullet corridor danger
          for (let i = 0; i < enemyBullets.length; i++) {
            const p = enemyBullets[i];
            const spdSq = p.vx * p.vx + p.vy * p.vy;
            if (spdSq < 1) continue;
            const t = clamp(((pos.x - p.x) * p.vx + (pos.y - p.y) * p.vy) / spdSq, 0, 0.9);
            const cx = p.x + p.vx * t;
            const cy = p.y + p.vy * t;
            const dBullet = Math.hypot(pos.x - cx, pos.y - cy);
            if (dBullet < 34) {
              danger += 90 * (1 - dBullet / 38);
            }
          }

          // Storm danger
          const sMargin = stormMargin(arena, pos.x, pos.y);
          if (sMargin < 36) {
            danger += 40 + (36 - sMargin) * 1.1;
          }

          // 2. Tactical offensive / cover-shadow utility
          let utility = 0;
          const hasCoverNeighbor = isAdjacentToCover(arena, c, r);

          if (primaryEnemy) {
            const dEnemy = Math.hypot(pos.x - primaryEnemy.x, pos.y - primaryEnemy.y);
            if (readyToShoot) {
              // Peek-and-shoot: reward clean LOS at medium duel range next to cover
              if (canSeePrimary) utility += 36;
              utility -= Math.abs(dEnemy - 235) * 0.08;
              if (hasCoverNeighbor) utility += 12;
            } else {
              // Reloading: strongly prefer safe cover shadows right next to walls
              if (!canSeePrimary && danger < 8) utility += 44;
              if (hasCoverNeighbor) utility += 14;
              utility -= Math.abs(dEnemy - 220) * 0.05;
            }
          } else if (lastThreatPos) {
            const dLast = Math.hypot(pos.x - lastThreatPos.x, pos.y - lastThreatPos.y);
            utility -= Math.abs(dLast - 210) * 0.09;
            if (hasCoverNeighbor) utility += 10;
          } else {
            // Advance safely toward center storm pocket
            const dCenter = Math.hypot(pos.x - arena.storm.x, pos.y - arena.storm.y);
            utility -= dCenter * 0.08;
            if (hasCoverNeighbor) utility += 8;
          }

          // Pickup bonus if safe
          for (let i = 0; i < pickups.length; i++) {
            const pk = pickups[i];
            const dPk = Math.hypot(pos.x - pk.x, pos.y - pk.y);
            if (dPk < 55) {
              utility += pk.kind === 'heal' ? (100 - self.hp) * 0.7 + 12 : 24;
            }
          }

          // Minimax score: maximize worst-case safety + duel geometry
          const dangerWeight = readyToShoot ? 0.95 : 1.55;
          const moveCost = tileDist * 2.6;
          const score = utility - dangerWeight * danger - moveCost;

          if (score > bestTile.score) {
            bestTile = { col: c, row: r, x: pos.x, y: pos.y, score, danger };
          }
          if (danger > maxDangerTile.danger) {
            maxDangerTile = { x: pos.x, y: pos.y, danger };
          }

          if (obs.collectDebug) {
            if (danger >= 16) {
              debugTiles.push({
                col: c,
                row: r,
                weight: Number(clamp(danger / 80, 0.2, 1).toFixed(2)),
                kind: 'danger',
              });
            } else if (danger < 5 && (hasCoverNeighbor || visibleEnemies.length > 0)) {
              debugTiles.push({
                col: c,
                row: r,
                weight: Number(clamp(0.35 + (hasCoverNeighbor ? 0.45 : 0.15), 0, 1).toFixed(2)),
                kind: 'safe',
              });
            }
          }
        }
      }

      // Steer toward minimax-optimal tile
      const distBest = Math.hypot(bestTile.x - self.x, bestTile.y - self.y);
      let throttle = 0;
      let turn = 0;
      if (distBest > 10) {
        const rawAngle = Math.atan2(bestTile.y - self.y, bestTile.x - self.x);
        const safeAngle = avoidImmediateWall(arena, self, rawAngle, 28);
        const s = steerTowardAngle(self.heading, safeAngle, clamp(distBest / 34, 0.35, 1), true);
        throttle = s.throttle;
        turn = s.turn;
      }

      // Disciplined firing: crisp lead shot only when line is genuinely clear (no steel or clipping brick)
      let aimAngle = self.heading;
      let fire = false;
      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
        if (err < 0.14 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (lastThreatPos) {
        aimAngle = Math.atan2(lastThreatPos.y - self.y, lastThreatPos.x - self.x);
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        let intentLabel = 'Holding Cover Shadow';
        if (stormMargin(arena, self.x, self.y) < 50) {
          intentLabel = 'Storm Endgame Duel';
        } else if (enemyBullets.length > 0 && maxDangerTile.danger > 55) {
          intentLabel = 'Evading Firing Corridor';
        } else if (primaryEnemy && readyToShoot) {
          intentLabel = 'Minimax Peek Shot';
        } else if (primaryEnemy && !readyToShoot) {
          intentLabel = 'Retreating to Safe Pocket';
        }

        const markers = [
          {
            x: bestTile.x,
            y: bestTile.y,
            radius: 14,
            label: readyToShoot ? 'PEEK' : 'SAFE',
            kind: /** @type {'target'} */ ('target'),
          },
        ];
        if (maxDangerTile.danger > 30) {
          markers.push({
            x: maxDangerTile.x,
            y: maxDangerTile.y,
            radius: 15,
            label: 'DANGER',
            kind: /** @type {'trap'} */ ('trap'),
          });
        }

        const vectors = [
          {
            x: self.x,
            y: self.y,
            dx: Math.cos(aimAngle) * 56,
            dy: Math.sin(aimAngle) * 56,
            kind: /** @type {'aim'} */ ('aim'),
          },
        ];
        if (distBest > 12) {
          vectors.push({
            x: self.x,
            y: self.y,
            dx: bestTile.x - self.x,
            dy: bestTile.y - self.y,
            kind: /** @type {'net'} */ ('net'),
          });
        }

        debug = {
          intentLabel,
          tiles: debugTiles,
          markers,
          vectors,
        };
      }

      return {
        throttle,
        turn,
        aimAngle,
        fire,
        debug,
      };
    },
  };
}

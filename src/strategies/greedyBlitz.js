/**
 * Strategy 5: GreedyBlitz (Myopic Hill-Climbing / Pure Reflexive Berserker)
 * - Zero multi-step pathfinding or lookahead.
 * - Immediately locks onto the single highest short-term reward (weakest/closest enemy or pickup)
 *   and charges full-throttle directly along the sightline, blasting bricks in its path.
 * - Mind-Ray overlay: sharp amber lock-on laser beam + aggressive target reticle.
 */

import { TILE_BRICK, TILE_STEEL } from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { castRay } from '../core/maps.js';
import {
  computeLeadAim,
  inspectShotLine,
  latestAcousticCue,
  steerTowardAngle,
  stormMargin,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'greedy-blitz',
  name: 'GreedyBlitz',
  paradigm: 'Greedy Reflex',
  tagline: 'Zero lookahead; locks onto the highest immediate reward and charges full throttle.',
  color: '#f59e0b',
  version: '1.0.0',
});

/**
 * Create a GreedyBlitz strategy instance.
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createGreedyBlitzStrategy() {
  let stuckTicks = 0;
  let lastX = 0;
  let lastY = 0;
  let unstickSign = 1;
  let lastPing = /** @type {{ x: number, y: number, tick: number } | null} */ (null);

  return {
    manifest: MANIFEST,

    init(config) {
      stuckTicks = 0;
      lastX = 0;
      lastY = 0;
      unstickSign = config.tankId.length % 2 === 0 ? 1 : -1;
      lastPing = null;
    },

    decide(obs, _rng) {
      const { self, arena, visibleEnemies, pickups, tick } = obs;

      // Track if stuck against a concave steel trap
      const moved = Math.hypot(self.x - lastX, self.y - lastY);
      lastX = self.x;
      lastY = self.y;
      if (tick > 2 && moved < 1.1) {
        stuckTicks++;
        if (stuckTicks % 24 === 0) unstickSign = -unstickSign;
      } else {
        stuckTicks = Math.max(0, stuckTicks - 2);
      }

      // Myopic single-tick reward scorer across enemies & pickups
      let bestTarget = /** @type {{ kind: 'enemy' | 'pickup' | 'ping' | 'center', x: number, y: number, score: number, label: string, enemy?: any } | null} */ (null);

      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        // Heavily favors low-HP kills and close brawls
        const score = (115 - e.hp) * 1.45 + Math.max(0, 460 - e.distance) * 0.42;
        if (!bestTarget || score > bestTarget.score) {
          bestTarget = {
            kind: 'enemy',
            x: e.x,
            y: e.y,
            score,
            label: `${e.id} (${Math.ceil(e.hp)} HP)`,
            enemy: e,
          };
        }
      }

      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        const d = Math.hypot(pk.x - self.x, pk.y - self.y);
        const rawVal = pk.kind === 'heal' ? (100 - self.hp) * 2.1 : 95;
        const score = rawVal - d * 0.22;
        if (score > 25 && (!bestTarget || score > bestTarget.score)) {
          bestTarget = {
            kind: 'pickup',
            x: pk.x,
            y: pk.y,
            score,
            label: pk.kind === 'heal' ? 'MEDKIT' : 'OVERCHARGE',
          };
        }
      }

      if (!bestTarget) {
        const cue = latestAcousticCue(obs);
        if (cue) lastPing = { x: cue.x, y: cue.y, tick };
        else if (lastPing && tick - lastPing.tick > 110) lastPing = null;

        if (lastPing && Math.hypot(lastPing.x - self.x, lastPing.y - self.y) > 40) {
          bestTarget = {
            kind: 'ping',
            x: lastPing.x,
            y: lastPing.y,
            score: 10,
            label: 'SOUND PING',
          };
        } else {
          // Charge aggressively toward center / oscillating raid point
          const angle = tick * 0.045;
          const r = Math.min(130, Math.max(20, arena.storm.radius * 0.35));
          bestTarget = {
            kind: 'center',
            x: arena.storm.x + Math.cos(angle) * r,
            y: arena.storm.y + Math.sin(angle) * r,
            score: 1,
            label: 'ARENA CORE',
          };
        }
      }

      const margin = stormMargin(arena, self.x, self.y);
      let chargeX = bestTarget.x;
      let chargeY = bestTarget.y;
      let intentLabel =
        bestTarget.kind === 'enemy'
          ? `BLITZ LOCK: ${bestTarget.label}`
          : bestTarget.kind === 'pickup'
            ? `RUSHING ${bestTarget.label}`
            : `CHARGING ${bestTarget.label}`;

      // Only pull back from storm when actually near the burn edge
      if (margin < 32) {
        chargeX = arena.storm.x;
        chargeY = arena.storm.y;
        intentLabel = 'STORM SPRINT';
      }

      let desiredAngle = Math.atan2(chargeY - self.y, chargeX - self.x);
      const frontRay = castRay(
        arena.tiles,
        arena.cols,
        arena.rows,
        arena.tileSize,
        self.x,
        self.y,
        desiredAngle,
        36
      );

      let blastingBrick = false;
      let throttle;
      let turn;

      if (stuckTicks >= 10) {
        // Crude bumper-reflex unstick (iconic greedy corner bounce)
        desiredAngle = normalizeAngle(self.heading + unstickSign * 1.45);
        throttle = stuckTicks % 16 < 6 ? -0.85 : 0.9;
        turn = unstickSign;
        intentLabel = 'TRAP BUMP — PIVOTING';
      } else if (frontRay.hit && frontRay.tile === TILE_BRICK && self.ammo > 0) {
        // Greedy doesn't detour around brick — it blasts right through!
        blastingBrick = true;
        const s = steerTowardAngle(self.heading, desiredAngle, 0.45, false);
        throttle = s.throttle;
        turn = s.turn;
        intentLabel = 'BLASTING OBSTACLE';
      } else if (frontRay.hit && frontRay.tile === TILE_STEEL) {
        // Simple greedy whisker deflect around steel
        const leftRay = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, desiredAngle + 0.9, 55);
        const rightRay = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, desiredAngle - 0.9, 55);
        const nudge = leftRay.dist >= rightRay.dist ? 1.05 : -1.05;
        const s = steerTowardAngle(self.heading, normalizeAngle(desiredAngle + nudge), 0.95, false);
        throttle = s.throttle;
        turn = s.turn;
      } else {
        // Full-throttle greedy rush with aggressive combat zig-zag when closing in on a foe
        const distToGoal = Math.hypot(chargeX - self.x, chargeY - self.y);
        let chargeAngle = desiredAngle;
        if (bestTarget.kind === 'enemy' && distToGoal < 260) {
          chargeAngle = normalizeAngle(desiredAngle + Math.sin(tick * 0.22) * 0.36);
        }
        const speed = bestTarget.kind === 'enemy' && distToGoal < 85 ? 0.65 : 1.0;
        const s = steerTowardAngle(self.heading, chargeAngle, speed, false);
        throttle = s.throttle;
        turn = s.turn;
      }

      // Aggressive firing: shoot locked enemy, or any visible enemy, or obstructing brick
      let aimAngle = desiredAngle;
      let fire = false;

      if (bestTarget.kind === 'enemy' && bestTarget.enemy) {
        const lead = computeLeadAim(self, bestTarget.enemy);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, bestTarget.enemy.distance);
        if (err < 0.18 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (visibleEnemies.length > 0) {
        let nearest = visibleEnemies[0];
        for (let i = 1; i < visibleEnemies.length; i++) {
          if (visibleEnemies[i].distance < nearest.distance) nearest = visibleEnemies[i];
        }
        const lead = computeLeadAim(self, nearest);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, nearest.distance);
        if (err < 0.18 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (blastingBrick) {
        aimAngle = desiredAngle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        if (err < 0.25 && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        const dx = clamp(chargeX - self.x, -400, 400);
        const dy = clamp(chargeY - self.y, -400, 400);
        debug = {
          intentLabel,
          paths: [
            {
              points: [
                { x: self.x, y: self.y },
                { x: chargeX, y: chargeY },
              ],
              style: 'planned',
            },
          ],
          vectors: [
            { x: self.x, y: self.y, dx, dy, kind: 'aim' },
          ],
          markers: [
            {
              x: chargeX,
              y: chargeY,
              radius: 20,
              label: bestTarget.label,
              kind: 'target',
            },
          ],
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

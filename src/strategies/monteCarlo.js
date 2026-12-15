/**
 * Strategy 3: MonteCarlo (Stochastic Kinematic Rollout Simulation)
 * - Uses its isolated per-tank deterministic PRNG to sample N candidate action sequences
 *   and forward-simulates K coarse kinematic steps ahead against extrapolated bullets,
 *   walls, pickups, enemies, and the shrinking storm.
 * - Mind-Ray overlay: fanning translucent ghost trajectories scored [0..1] (red -> green)
 *   plus the chosen optimal branch.
 */

import {
  DT,
  TANK_MAX_SPEED,
  TANK_RADIUS,
  TANK_REVERSE_FACTOR,
  TANK_TURN_RATE,
  TILE_EMPTY,
} from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { getTile, hasLineOfSight } from '../core/maps.js';
import { computeLeadAim, inspectShotLine, latestAcousticCue } from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'monte-carlo',
  name: 'MonteCarlo',
  paradigm: 'Stochastic Rollout',
  tagline: 'Samples seeded kinematic futures and picks the highest expected-value branch.',
  color: '#8b5cf6',
  version: '1.0.0',
});

const ROLLOUT_COUNT = 14;
const ROLLOUT_STEPS = 9;
const STEP_DT = DT * 3; // 0.1s per step => 0.9s rollout horizon

// Anchor maneuvers combined with seeded stochastic rollouts
const ANCHOR_CONTROLS = [
  { throttle: 1.0, turn: 0.0 },
  { throttle: 1.0, turn: -0.75 },
  { throttle: 1.0, turn: 0.75 },
  { throttle: -0.9, turn: -0.6 },
  { throttle: -0.9, turn: 0.6 },
  { throttle: 0.4, turn: 1.0 },
];

/**
 * Create a MonteCarlo rollout strategy instance.
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createMonteCarloStrategy() {
  let lastCue = /** @type {{ x: number, y: number, tick: number } | null} */ (null);

  return {
    manifest: MANIFEST,

    init() {
      lastCue = null;
    },

    decide(obs, rng) {
      const { self, arena, visibleEnemies, visibleProjectiles, pickups, tick } = obs;

      // Track primary enemy or last known cue
      let primaryEnemy = null;
      let bestDist = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        if (visibleEnemies[i].distance < bestDist) {
          bestDist = visibleEnemies[i].distance;
          primaryEnemy = visibleEnemies[i];
        }
      }
      if (primaryEnemy) {
        lastCue = { x: primaryEnemy.x, y: primaryEnemy.y, tick };
      } else {
        const cue = latestAcousticCue(obs);
        if (cue) lastCue = { x: cue.x, y: cue.y, tick };
        else if (lastCue && tick - lastCue.tick > 140) lastCue = null;
      }

      // Filter enemy bullets once for fast rollout checks
      const enemyBullets = [];
      for (let i = 0; i < visibleProjectiles.length; i++) {
        if (visibleProjectiles[i].ownerId !== self.id) {
          enemyBullets.push(visibleProjectiles[i]);
        }
      }

      // Sample ROLLOUT_COUNT candidate branches (ALWAYS consume exact same RNG calls regardless of collectDebug!)
      const branches = [];
      for (let b = 0; b < ROLLOUT_COUNT; b++) {
        let throttle;
        let turn;
        let midTurn;
        if (b < ANCHOR_CONTROLS.length) {
          throttle = clamp(ANCHOR_CONTROLS[b].throttle + rng.range(-0.15, 0.15), -1, 1);
          turn = clamp(ANCHOR_CONTROLS[b].turn + rng.range(-0.2, 0.2), -1, 1);
          midTurn = clamp(turn + rng.range(-0.35, 0.35), -1, 1);
        } else {
          throttle = rng.chance(0.22) ? rng.range(-1, -0.3) : rng.range(0.35, 1);
          turn = rng.range(-1, 1);
          midTurn = rng.range(-1, 1);
        }

        let x = self.x;
        let y = self.y;
        let heading = self.heading;
        let ev = 0;
        let wallHits = 0;
        let bulletHit = false;
        const points = obs.collectDebug ? [{ x, y }] : null;

        for (let k = 1; k <= ROLLOUT_STEPS; k++) {
          const activeTurn = k <= 4 ? turn : midTurn;
          heading = normalizeAngle(heading + activeTurn * TANK_TURN_RATE * STEP_DT);
          const spd = throttle >= 0 ? throttle * TANK_MAX_SPEED : throttle * TANK_MAX_SPEED * TANK_REVERSE_FACTOR;
          const nx = x + Math.cos(heading) * spd * STEP_DT;
          const ny = y + Math.sin(heading) * spd * STEP_DT;

          const col = Math.floor(nx / arena.tileSize);
          const row = Math.floor(ny / arena.tileSize);
          const hitWall =
            getTile(arena.tiles, arena.cols, arena.rows, col, row) !== TILE_EMPTY ||
            nx < arena.tileSize + TANK_RADIUS ||
            nx > arena.width - arena.tileSize - TANK_RADIUS ||
            ny < arena.tileSize + TANK_RADIUS ||
            ny > arena.height - arena.tileSize - TANK_RADIUS;

          if (hitWall) {
            wallHits++;
            ev -= 22;
          } else {
            x = nx;
            y = ny;
          }

          if (points) points.push({ x, y });

          // Extrapolate incoming bullets to time t = k * STEP_DT
          const t = k * STEP_DT;
          for (let j = 0; j < enemyBullets.length; j++) {
            const p = enemyBullets[j];
            if (k * 3 > p.ttl) continue;
            const bx = p.x + p.vx * t;
            const by = p.y + p.vy * t;
            const dSq = (x - bx) * (x - bx) + (y - by) * (y - by);
            if (dSq < 26 * 26) {
              ev -= 140;
              bulletHit = true;
            } else if (dSq < 46 * 46) {
              ev -= 28;
            }
          }

          // Storm safety evaluation (with projected shrink)
          const projStormRadius = Math.max(24, arena.storm.radius - arena.storm.shrinkRate * t);
          const dStorm = Math.hypot(x - arena.storm.x, y - arena.storm.y);
          if (dStorm > projStormRadius - 18) {
            ev -= 35 + (dStorm - (projStormRadius - 18)) * 0.4;
          }
        }

        // Terminal positional evaluation at rollout endpoint
        const endStormDist = Math.hypot(x - arena.storm.x, y - arena.storm.y);
        ev -= endStormDist * 0.04;

        if (primaryEnemy) {
          const ex = primaryEnemy.x + primaryEnemy.vx * 0.4;
          const ey = primaryEnemy.y + primaryEnemy.vy * 0.4;
          const dEnemy = Math.hypot(x - ex, y - ey);
          // Sweet spot engagement range ~170-230px
          ev -= Math.abs(dEnemy - 190) * 0.14;
          // Reward firing line when ready to shoot, or cover when reloading
          const hasLos = hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, x, y, ex, ey);
          if (self.fireCooldown <= 4 && self.ammo > 0) {
            ev += hasLos ? 24 : -10;
          } else {
            ev += hasLos ? -6 : 14;
          }
          // Reward lateral movement (harder to hit)
          const travel = Math.hypot(x - self.x, y - self.y);
          ev += travel * 0.08;
        } else if (lastCue) {
          const dCue = Math.hypot(x - lastCue.x, y - lastCue.y);
          ev -= dCue * 0.16;
          ev += Math.hypot(x - self.x, y - self.y) * 0.1;
        } else {
          // Move briskly toward storm interior
          ev += Math.hypot(x - self.x, y - self.y) * 0.12;
        }

        // Reward collecting pickups
        for (let i = 0; i < pickups.length; i++) {
          const pk = pickups[i];
          const dPk = Math.hypot(x - pk.x, y - pk.y);
          const value = pk.kind === 'heal' ? (100 - self.hp) * 0.9 + 12 : 28;
          if (dPk < 28) ev += value * 1.4;
          else if (dPk < 220) ev += (value * (1 - dPk / 220)) * 0.6;
        }

        if (wallHits === 0) ev += 8;

        branches.push({ throttle, turn, ev, bulletHit, endX: x, endY: y, points });
      }

      // Pick highest-EV branch
      let best = branches[0];
      let minEv = best.ev;
      let maxEv = best.ev;
      for (let i = 1; i < branches.length; i++) {
        const b = branches[i];
        if (b.ev > best.ev) best = b;
        if (b.ev < minEv) minEv = b.ev;
        if (b.ev > maxEv) maxEv = b.ev;
      }

      // Aim & fire
      let aimAngle = self.heading;
      let fire = false;
      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
        if (err < 0.17 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (lastCue) {
        aimAngle = Math.atan2(lastCue.y - self.y, lastCue.x - self.x);
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        const span = Math.max(1e-3, maxEv - minEv);
        /** @type {{ points: { x: number, y: number }[], style: 'ghost' | 'planned', score: number }[]} */
        const paths = [];
        for (let i = 0; i < branches.length; i++) {
          const b = branches[i];
          if (!b.points) continue;
          const normScore = Number(clamp((b.ev - minEv) / span, 0, 1).toFixed(2));
          paths.push({
            points: b.points,
            style: b === best ? 'planned' : 'ghost',
            score: normScore,
          });
        }
        const evTag = best.ev >= 0 ? `+${Math.round(best.ev)}` : `${Math.round(best.ev)}`;
        debug = {
          intentLabel:
            enemyBullets.length > 0 && !best.bulletHit
              ? `MC Evasive EV ${evTag}`
              : `MC Rollout EV ${evTag}`,
          paths,
          markers: [
            {
              x: best.endX,
              y: best.endY,
              radius: 11,
              label: `EV ${evTag}`,
              kind: 'target',
            },
          ],
        };
      }

      return {
        throttle: best.throttle,
        turn: best.turn,
        aimAngle,
        fire,
        debug,
      };
    },
  };
}

/**
 * Strategy 3: MonteCarlo — GAMBIT (Stochastic Rollouts -> Chaos-Dice Flak Cruiser)
 * - Uses its isolated per-tank deterministic PRNG to sample 14 candidate kinematic futures,
 *   evaluating walls, hazards, mines, telegraphs, bullets, pickups, and mode objectives.
 * - Signature Weapon (Stochastic Flak): 5-pellet shotgun cone (15% 7-pellet Gold Jackpot),
 *   preferring punchy close-mid brawl spacing.
 * - Special Ability (Quantum Decoys): spawns 2 holographic ghosts along its #2 and #3
 *   highest-EV rollout paths to bait enemy aim and homing seekers!
 * - Mind-Ray overlay: red-to-green rollout fan + decoy branch markers + scatter 'cones'
 *   tagged with E[DMG].
 */

import {
  DT,
  TANK_MAX_SPEED,
  TANK_RADIUS,
  TANK_REVERSE_FACTOR,
  TANK_TURN_RATE,
  TILE_EMP_FLOOR,
  TILE_LAVA,
} from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { getTile, hasLineOfSight, isSolidTile } from '../core/maps.js';
import {
  computeLeadAim,
  evaluatePickupValue,
  findModeObjective,
  findNavWaypoint,
  inspectShotLine,
  latestAcousticCue,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'monte-carlo',
  name: 'MonteCarlo',
  paradigm: 'Stochastic Rollout',
  tagline: 'Gambit: samples seeded futures, blasts Stochastic Flak cones, and deploys Quantum Decoys.',
  color: '#BF00FF',
  version: '2.0.0',
});

const ROLLOUT_COUNT = 14;
const ROLLOUT_STEPS = 9;
const STEP_DT = DT * 3; // 0.1s per step => 0.9s rollout horizon

const ANCHOR_CONTROLS = [
  { throttle: 1.0, turn: 0.0 },
  { throttle: 1.0, turn: -0.75 },
  { throttle: 1.0, turn: 0.75 },
  { throttle: -0.9, turn: -0.6 },
  { throttle: -0.9, turn: 0.6 },
  { throttle: 0.4, turn: 1.0 },
];

/**
 * Create a MonteCarlo (Gambit) rollout strategy instance.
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
      const { self, arena, visibleEnemies, visibleProjectiles, pickups, mines, tick } = obs;
      const isFlak = self.weaponId === 'spread';
      const maxSpeed = self.maxSpeed || TANK_MAX_SPEED;
      const turnRate = self.turnRate || TANK_TURN_RATE;
      const radius = self.radius || TANK_RADIUS;
      const bulletSpeed = self.weaponSpec?.speed || 440;
      const modeObj = findModeObjective(obs);
      const navObj = modeObj ? findNavWaypoint(arena, self.x, self.y, modeObj.x, modeObj.y, 4) : null;
      const startNavDist = navObj ? Math.hypot(self.x - navObj.x, self.y - navObj.y) : 0;

      // Track primary enemy or last known cue
      let primaryEnemy = null;
      let bestDist = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const score = e.distance - (e.carryingCore ? 120 : 0);
        if (score < bestDist) {
          bestDist = score;
          primaryEnemy = e;
        }
      }
      if (primaryEnemy) {
        lastCue = { x: primaryEnemy.x, y: primaryEnemy.y, tick };
      } else {
        const cue = latestAcousticCue(obs);
        if (cue) lastCue = { x: cue.x, y: cue.y, tick };
        else if (lastCue && tick - lastCue.tick > 140) lastCue = null;
      }

      const enemyBullets = [];
      for (let i = 0; i < visibleProjectiles.length; i++) {
        if (visibleProjectiles[i].ownerId !== self.id) {
          enemyBullets.push(visibleProjectiles[i]);
        }
      }
      const telegraphs = arena.telegraphs || [];
      const empDangerous = arena.hazards && arena.hazards.empPhase !== 'dormant';

      // Sample ROLLOUT_COUNT candidate branches (ALWAYS exact same RNG calls regardless of collectDebug!)
      const ctfMode = obs.mode?.id === 'ctf';
      const navTurnBias =
        ctfMode && navObj
          ? clamp(angleDiff(self.heading, Math.atan2(navObj.y - self.y, navObj.x - self.x)) * 1.8, -1, 1)
          : 0;
      const branches = [];
      for (let b = 0; b < ROLLOUT_COUNT; b++) {
        let throttle;
        let turn;
        let midTurn;
        if (b < ANCHOR_CONTROLS.length) {
          const baseTurn = b === 0 && ctfMode && navObj ? navTurnBias : ANCHOR_CONTROLS[b].turn;
          throttle = clamp(ANCHOR_CONTROLS[b].throttle + rng.range(-0.15, 0.15), -1, 1);
          turn = clamp(baseTurn + rng.range(-0.2, 0.2), -1, 1);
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
          heading = normalizeAngle(heading + activeTurn * turnRate * STEP_DT);
          const spd = throttle >= 0 ? throttle * maxSpeed : throttle * maxSpeed * TANK_REVERSE_FACTOR;
          const nx = x + Math.cos(heading) * spd * STEP_DT;
          const ny = y + Math.sin(heading) * spd * STEP_DT;

          const col = Math.floor(nx / arena.tileSize);
          const row = Math.floor(ny / arena.tileSize);
          const tile = getTile(arena.tiles, arena.cols, arena.rows, col, row);
          const hitWall =
            isSolidTile(tile) ||
            nx < arena.tileSize + radius ||
            nx > arena.width - arena.tileSize - radius ||
            ny < arena.tileSize + radius ||
            ny > arena.height - arena.tileSize - radius;

          if (hitWall) {
            wallHits++;
            ev -= 22;
          } else {
            x = nx;
            y = ny;
            if (tile === TILE_LAVA) ev -= 26;
            else if (tile === TILE_EMP_FLOOR && empDangerous) ev -= 16;
          }

          if (points) points.push({ x, y });

          const t = k * STEP_DT;
          for (let j = 0; j < enemyBullets.length; j++) {
            const p = enemyBullets[j];
            if (k * 3 > p.ttl) continue;
            const bx = p.x + p.vx * t;
            const by = p.y + p.vy * t;
            const dSq = (x - bx) * (x - bx) + (y - by) * (y - by);
            if (dSq < (radius + 12) * (radius + 12)) {
              ev -= 140;
              bulletHit = true;
            } else if (dSq < 46 * 46) {
              ev -= 28;
            }
          }

          // Penalize blast telegraphs (mortars / meteors) & enemy mines
          for (let j = 0; j < telegraphs.length; j++) {
            const tg = telegraphs[j];
            if (tg.kind !== 'mortar' && tg.kind !== 'meteor') continue;
            if (tg.ownerId && tg.ownerId === self.id) continue;
            if (Math.hypot(x - tg.x, y - tg.y) < tg.radius + radius) {
              ev -= 42;
            }
          }
          if (Array.isArray(mines)) {
            for (let j = 0; j < mines.length; j++) {
              const mn = mines[j];
              if (mn.isFriendly) continue;
              if (Math.hypot(x - mn.x, y - mn.y) < mn.triggerRadius + radius + 12) {
                ev -= 55;
              }
            }
          }

          const projStormRadius = Math.max(24, arena.storm.radius - arena.storm.shrinkRate * t);
          const dStorm = Math.hypot(x - arena.storm.x, y - arena.storm.y);
          if (dStorm > projStormRadius - 18) {
            ev -= 35 + (dStorm - (projStormRadius - 18)) * 0.4;
          }
        }

        // Terminal positional evaluation
        const endStormDist = Math.hypot(x - arena.storm.x, y - arena.storm.y);
        ev -= endStormDist * 0.03;

        if (modeObj && navObj) {
          const dObj = Math.hypot(x - navObj.x, y - navObj.y);
          const progress = startNavDist - dObj;
          const objWeight = self.carryingCore
            ? 1.15
            : ctfMode
              ? 0.92
              : obs.mode?.id === 'koth'
                ? 0.42
                : 0.28;
          ev += progress * (objWeight * modeObj.urgency) - dObj * 0.14 * modeObj.urgency;
          if (obs.mode?.id === 'koth' && obs.mode.hill) {
            const dHill = Math.hypot(x - obs.mode.hill.x, y - obs.mode.hill.y);
            if (dHill <= obs.mode.hill.radius * 0.88) {
              ev += 32;
            }
          }
        }

        if (primaryEnemy) {
          const ex = primaryEnemy.x + primaryEnemy.vx * 0.35;
          const ey = primaryEnemy.y + primaryEnemy.vy * 0.35;
          const dEnemy = Math.hypot(x - ex, y - ey);
          // Flak cruiser wants closer point-blank/mid range (~125px) so all 5-7 pellets land!
          const sweetSpot = isFlak ? 128 : 190;
          const fightWeight = self.carryingCore ? 0.1 : ctfMode ? 0.32 : 1.0;
          ev -= Math.abs(dEnemy - sweetSpot) * (isFlak ? 0.2 : 0.14) * fightWeight;

          const hasLos = hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, x, y, ex, ey);
          if (self.fireCooldown <= 4 && self.ammo > 0) {
            ev += hasLos ? 26 : -10;
          } else {
            ev += hasLos ? -6 : 14;
          }
          ev += Math.hypot(x - self.x, y - self.y) * 0.08;
        } else if (lastCue) {
          const dCue = Math.hypot(x - lastCue.x, y - lastCue.y);
          ev -= dCue * 0.16;
          ev += Math.hypot(x - self.x, y - self.y) * 0.1;
        } else {
          ev += Math.hypot(x - self.x, y - self.y) * 0.12;
        }

        for (let i = 0; i < pickups.length; i++) {
          const pk = pickups[i];
          const dPk = Math.hypot(x - pk.x, y - pk.y);
          const value = evaluatePickupValue(self, pk) * 0.65;
          if (dPk < 30) ev += value * 1.4;
          else if (dPk < 220) ev += value * (1 - dPk / 220) * 0.6;
        }

        if (wallHits === 0) ev += 8;

        branches.push({ throttle, turn, ev, bulletHit, endX: x, endY: y, points });
      }

      // Rank branches by EV to identify #1 (chosen), #2 & #3 (Quantum Decoy trajectories!)
      const ranked = [...branches].sort((a, b) => b.ev - a.ev);
      const best = ranked[0];
      const decoyBranch1 = ranked[1] || best;
      const decoyBranch2 = ranked[2] || decoyBranch1;
      const maxEv = ranked[0].ev;
      const minEv = ranked[ranked.length - 1].ev;

      // Special Ability: Quantum Decoys (deploy 2 ghosts along #2/#3 rollout branches under combat!)
      let useSpecial = false;
      /** @type {{ x: number, y: number } | null} */
      let targetPoint = null;
      if (
        self.specialId === 'decoy' &&
        self.specialCooldown === 0 &&
        (enemyBullets.length > 0 ||
          (primaryEnemy && primaryEnemy.distance < 280) ||
          Boolean(self.carryingCore))
      ) {
        useSpecial = true;
        targetPoint = { x: decoyBranch1.endX, y: decoyBranch1.endY };
      }

      // Aim & Stochastic Flak firing
      let aimAngle = self.heading;
      let fire = false;
      let expectedDmg = 0;

      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy, bulletSpeed);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
        if (isFlak) {
          // Estimate expected hit damage from flak cone spread vs distance
          const hitFrac = clamp(1 - primaryEnemy.distance / 280, 0.2, 1);
          expectedDmg = Math.round(45 * hitFrac * 1.06); // accounts for 15% Gold Jackpot EV
          if (
            primaryEnemy.distance <= 275 &&
            err < 0.24 &&
            (shot.clear || (shot.blockedByBrick && primaryEnemy.distance < 140)) &&
            self.fireCooldown === 0 &&
            self.ammo > 0
          ) {
            fire = true;
          }
        } else if (err < 0.17 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (lastCue) {
        aimAngle = Math.atan2(lastCue.y - self.y, lastCue.x - self.x);
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        const span = Math.max(1e-3, maxEv - minEv);
        const paths = [];
        for (let i = 0; i < branches.length; i++) {
          const b = branches[i];
          if (!b.points) continue;
          const normScore = Number(clamp((b.ev - minEv) / span, 0, 1).toFixed(2));
          const isDecoyBranch =
            self.specialId === 'decoy' &&
            self.specialCooldown === 0 &&
            (b === decoyBranch1 || b === decoyBranch2);
          paths.push({
            points: b.points,
            style: b === best ? 'planned' : isDecoyBranch ? 'orbit' : 'ghost',
            score: normScore,
          });
        }
        const evTag = best.ev >= 0 ? `+${Math.round(best.ev)}` : `${Math.round(best.ev)}`;
        const cones = isFlak
          ? [
              {
                x: self.x,
                y: self.y,
                angle: self.turretAngle,
                spread: (38 * Math.PI) / 180,
                radius: 235,
                label: primaryEnemy ? `E[DMG]: ${expectedDmg}` : 'FLAK CONE',
              },
            ]
          : undefined;

        debug = {
          intentLabel: useSpecial
            ? 'QUANTUM DECOYS!'
            : enemyBullets.length > 0 && !best.bulletHit
              ? `MC Evasive EV ${evTag}`
              : `MC Rollout EV ${evTag}`,
          paths,
          cones,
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
        useSpecial,
        targetPoint,
        debug,
      };
    },
  };
}

/**
 * Strategy 5: GreedyBlitz — OVERCLOCK (Greedy Reflex -> Nitro Twin-Vulcan Berserker)
 * - Zero multi-step pathfinding or lookahead; locks onto the single highest short-term reward
 *   (wounded/close foes, high-value pickups, mode objectives) and charges full-throttle!
 * - Signature Weapon (Twin Plasma Vulcan): blistering 6-shots/sec alternating plasma bolts
 *   that melt targets at close range and shred brick obstacles.
 * - Special Ability (Nitro Siege-Ram): 1.75x speed plasma plow that pulverizes bricks on
 *   contact and slams enemy hulls for 28 ram damage + heavy knockback!
 * - Mind-Ray overlay: blazing lock-on laser + live MELT X.Xs TTK tag + Ram-Corridor 'cones'.
 */

import { TILE_BRICK, TILE_LAVA, TILE_STEEL } from '../core/constants.js';
import { angleDiff, clamp, normalizeAngle } from '../core/action.js';
import { castRay, getTile } from '../core/maps.js';
import {
  analyzeHazardThreats,
  computeLeadAim,
  evaluatePickupValue,
  findModeObjective,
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
  tagline: 'Overclock: myopic full-throttle berserker with Twin Plasma Vulcan and Nitro Siege-Ram.',
  color: '#FF6A00',
  version: '2.0.0',
});

/**
 * Create a GreedyBlitz (Overclock) strategy instance.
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
      const isVulcan = self.weaponId === 'vulcan';
      const bulletSpeed = self.weaponSpec?.speed || 470;
      const modeObj = findModeObjective(obs);

      const moved = Math.hypot(self.x - lastX, self.y - lastY);
      lastX = self.x;
      lastY = self.y;
      if (tick > 2 && moved < 1.1) {
        stuckTicks++;
        if (stuckTicks % 24 === 0) unstickSign = -unstickSign;
      } else {
        stuckTicks = Math.max(0, stuckTicks - 2);
      }

      // Myopic single-tick reward scorer across enemies, pickups & mode objectives
      let bestTarget = /** @type {{ kind: 'enemy' | 'pickup' | 'objective' | 'ping' | 'center', x: number, y: number, score: number, label: string, enemy?: any } | null} */ (null);

      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const effHp = e.hp + (e.shield || 0);
        const coreBonus = e.carryingCore ? 140 : 0;
        const bossBonus = e.isBoss ? 75 : 0;
        const score = Math.max(0, 140 - effHp) * 1.2 + Math.max(0, 460 - e.distance) * 0.45 + coreBonus + bossBonus;
        if (!bestTarget || score > bestTarget.score) {
          const dps = isVulcan ? 66 : 50;
          const ttk = Math.max(0.2, effHp / dps).toFixed(1);
          bestTarget = {
            kind: 'enemy',
            x: e.x,
            y: e.y,
            score,
            label: isVulcan ? `MELT ${ttk}s` : `${e.id} (${Math.ceil(e.hp)} HP)`,
            enemy: e,
          };
        }
      }

      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        const d = Math.hypot(pk.x - self.x, pk.y - self.y);
        const rawVal = evaluatePickupValue(self, pk) * 1.5;
        const score = rawVal - d * 0.24;
        if (score > 30 && (!bestTarget || score > bestTarget.score)) {
          bestTarget = {
            kind: 'pickup',
            x: pk.x,
            y: pk.y,
            score,
            label: pk.kind.toUpperCase(),
          };
        }
      }

      if (modeObj && modeObj.urgency >= 0.75) {
        const objScore = modeObj.urgency * 210;
        if (!bestTarget || objScore > bestTarget.score || self.carryingCore) {
          bestTarget = {
            kind: 'objective',
            x: modeObj.x,
            y: modeObj.y,
            score: objScore,
            label: modeObj.label,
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
      const haz = analyzeHazardThreats(obs);
      let chargeX = bestTarget.x;
      let chargeY = bestTarget.y;
      let intentLabel =
        self.ramTicks > 0
          ? 'NITRO SIEGE-RAM!'
          : bestTarget.kind === 'enemy'
            ? `BLITZ ${bestTarget.label}`
            : bestTarget.kind === 'pickup'
              ? `RUSHING ${bestTarget.label}`
              : `CHARGING ${bestTarget.label}`;

      if (margin < 32) {
        chargeX = arena.storm.x;
        chargeY = arena.storm.y;
        intentLabel = 'STORM SPRINT';
      }

      let desiredAngle = Math.atan2(chargeY - self.y, chargeX - self.x);

      // Crude reflex nudge out of lethal lava/meteor when not ramming through
      if (self.ramTicks <= 0 && haz.urgency > 0.72) {
        const curTile = getTile(
          arena.tiles,
          arena.cols,
          arena.rows,
          Math.floor(self.x / arena.tileSize),
          Math.floor(self.y / arena.tileSize)
        );
        if (curTile === TILE_LAVA || haz.urgency > 0.95) {
          desiredAngle = Math.atan2(haz.escapeY, haz.escapeX);
          intentLabel = 'HAZARD DODGE!';
        }
      }

      const frontRay = castRay(
        arena.tiles,
        arena.cols,
        arena.rows,
        arena.tileSize,
        self.x,
        self.y,
        desiredAngle,
        40
      );

      // Special Ability: Nitro Siege-Ram (1.75x plow smashing bricks & slamming foes!)
      let useSpecial = false;
      const distToCharge = Math.hypot(chargeX - self.x, chargeY - self.y);
      const alignedForward = Math.abs(angleDiff(self.heading, desiredAngle)) < 0.5;
      const steelImmediatelyAhead = frontRay.hit && frontRay.tile === TILE_STEEL && frontRay.dist < 52;

      if (
        self.specialId === 'nitro-ram' &&
        self.specialCooldown === 0 &&
        !steelImmediatelyAhead &&
        alignedForward
      ) {
        const ramEnemy = bestTarget.kind === 'enemy' && distToCharge < 245 && distToCharge > 36;
        const ramBrick = frontRay.hit && frontRay.tile === TILE_BRICK;
        const ramSprint = margin < 32 || Boolean(self.carryingCore);
        if (ramEnemy || ramBrick || ramSprint) {
          useSpecial = true;
          intentLabel = ramBrick ? 'RAM BRICK SMASH!' : 'NITRO SIEGE-RAM!';
        }
      }

      let blastingBrick = false;
      let throttle;
      let turn;

      if (stuckTicks >= 10 && self.ramTicks <= 0) {
        desiredAngle = normalizeAngle(self.heading + unstickSign * 1.45);
        throttle = stuckTicks % 16 < 6 ? -0.85 : 0.9;
        turn = unstickSign;
        intentLabel = 'TRAP BUMP — PIVOTING';
      } else if (self.ramTicks > 0) {
        // Full-throttle bulldoze during Nitro Siege-Ram!
        const s = steerTowardAngle(self.heading, desiredAngle, 1.0, false);
        throttle = 1.0;
        turn = s.turn;
      } else if (frontRay.hit && frontRay.tile === TILE_BRICK && self.ammo > 0) {
        blastingBrick = true;
        const s = steerTowardAngle(self.heading, desiredAngle, 0.45, false);
        throttle = s.throttle;
        turn = s.turn;
        intentLabel = 'BLASTING OBSTACLE';
      } else if (frontRay.hit && frontRay.tile === TILE_STEEL) {
        const leftRay = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, desiredAngle + 0.9, 55);
        const rightRay = castRay(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, desiredAngle - 0.9, 55);
        const nudge = leftRay.dist >= rightRay.dist ? 1.05 : -1.05;
        const s = steerTowardAngle(self.heading, normalizeAngle(desiredAngle + nudge), 0.95, false);
        throttle = s.throttle;
        turn = s.turn;
      } else {
        let chargeAngle = desiredAngle;
        if (bestTarget.kind === 'enemy' && distToCharge < 260) {
          chargeAngle = normalizeAngle(desiredAngle + Math.sin(tick * 0.22) * 0.34);
        }
        const speed = bestTarget.kind === 'enemy' && distToCharge < 72 ? 0.65 : 1.0;
        const s = steerTowardAngle(self.heading, chargeAngle, speed, false);
        throttle = s.throttle;
        turn = s.turn;
      }

      // Twin Plasma Vulcan rapid-fire lock-on
      let aimAngle = desiredAngle;
      let fire = false;
      const fireEnemy =
        bestTarget.kind === 'enemy' && bestTarget.enemy
          ? bestTarget.enemy
          : visibleEnemies.length > 0
            ? visibleEnemies.reduce((a, b) => (b.distance < a.distance ? b : a))
            : null;

      if (fireEnemy) {
        const lead = computeLeadAim(self, fireEnemy, bulletSpeed);
        aimAngle = lead.angle;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, fireEnemy.distance);
        if (
          err < (isVulcan ? 0.22 : 0.18) &&
          (shot.clear || (shot.blockedByBrick && isVulcan)) &&
          self.fireCooldown === 0 &&
          self.ammo > 0
        ) {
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
        const cones =
          self.specialId === 'nitro-ram' && (self.specialCooldown === 0 || self.ramTicks > 0)
            ? [
                {
                  x: self.x,
                  y: self.y,
                  angle: self.heading,
                  spread: 0.32,
                  radius: self.ramTicks > 0 ? 190 : 150,
                  label: self.ramTicks > 0 ? 'NITRO PLOW!' : 'RAM LANE',
                },
              ]
            : undefined;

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
          cones,
          vectors: [{ x: self.x, y: self.y, dx, dy, kind: 'aim' }],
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
        useSpecial,
        debug,
      };
    },
  };
}

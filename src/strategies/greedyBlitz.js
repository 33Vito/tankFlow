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
  analyzeIncomingProjectiles,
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

      const hpFrac = self.hp / Math.max(1, self.maxHp);
      const isSurvivalMode = !obs.mode || obs.mode.id === 'ffa' || obs.mode.id === 'battle-royale';

      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const effHp = e.hp + (e.shield || 0);
        const eMaxHp = Math.max(1, e.maxHp || 100);
        const woundBonus = clamp(1 - effHp / eMaxHp, 0, 1) * (isSurvivalMode ? 210 : 150);
        const coreBonus = e.carryingCore ? 140 : 0;
        const bossBonus = e.isBoss ? 75 : 0;
        // In 1-life survival modes, greedily hunt isolated/wounded prey instead of diving into packs!
        let crowdPenalty = 0;
        if (isSurvivalMode && visibleEnemies.length >= 2) {
          for (let j = 0; j < visibleEnemies.length; j++) {
            if (j === i) continue;
            if (Math.hypot(visibleEnemies[j].x - e.x, visibleEnemies[j].y - e.y) < 220) {
              crowdPenalty += 45;
            }
          }
        }
        const score = woundBonus + Math.max(0, 460 - e.distance) * 0.45 + coreBonus + bossBonus - crowdPenalty;
        if (!bestTarget || score > bestTarget.score) {
          const dps = isVulcan ? 54 : 50;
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
        if (isSurvivalMode && stormMargin(arena, pk.x, pk.y) < 35) continue;
        const d = Math.hypot(pk.x - self.x, pk.y - self.y);
        const woundMult = isSurvivalMode
          ? hpFrac < 0.72 && (pk.kind === 'heal' || pk.kind === 'shield')
            ? 3.8
            : 2.6
          : hpFrac < 0.58 && (pk.kind === 'heal' || pk.kind === 'shield')
            ? 2.1
            : 1.5;
        const rawVal = evaluatePickupValue(self, pk) * woundMult;
        const score = rawVal - d * 0.22;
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

      if (modeObj && modeObj.urgency >= 0.74) {
        const isBrObj = modeObj.kind === 'br_supply' || modeObj.kind === 'br_zone';
        const objScore =
          modeObj.kind === 'koth_hill' || modeObj.kind === 'koth_next'
            ? modeObj.urgency * 285
            : isBrObj
              ? visibleEnemies.length >= 2 && modeObj.kind === 'br_supply'
                ? 80
                : modeObj.urgency * 145
              : modeObj.urgency * 225;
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

      const stormPullThreshold = obs.mode?.id === 'battle-royale' ? 75 : 38;
      if (margin < stormPullThreshold) {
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
        const enemyHpFrac = bestTarget.enemy
          ? bestTarget.enemy.hp / Math.max(1, bestTarget.enemy.maxHp || 100)
          : 1;
        const safeSurvivalRam =
          !isSurvivalMode || (visibleEnemies.length === 1 && (enemyHpFrac < 0.65 || hpFrac > 0.65));
        const ramEnemy =
          bestTarget.kind === 'enemy' && distToCharge < 235 && distToCharge > 40 && safeSurvivalRam;
        const ramEscape = isSurvivalMode && visibleEnemies.length >= 2 && hpFrac < 0.45;
        const ramBrick = frontRay.hit && frontRay.tile === TILE_BRICK;
        const ramSprint = margin < 32 || Boolean(self.carryingCore) || ramEscape;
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
        const incoming = analyzeIncomingProjectiles(obs, isSurvivalMode ? 0.72 : 0.48, isSurvivalMode ? 42 : 34);
        const nearestVisEnemy =
          bestTarget.enemy ||
          (visibleEnemies.length > 0
            ? visibleEnemies.reduce((a, b) => (b.distance < a.distance ? b : a))
            : null);
        const outnumberedSurvival =
          isSurvivalMode &&
          margin >= stormPullThreshold &&
          bestTarget.kind !== 'pickup' &&
          nearestVisEnemy &&
          (visibleEnemies.length >= 2 || (hpFrac < 0.48 && nearestVisEnemy.hp > self.hp * 0.9));

        if (incoming.length > 0) {
          const jukeWeight = isSurvivalMode ? 0.96 : 0.72;
          const jukeX = Math.cos(desiredAngle) * (1 - jukeWeight * 0.65) + incoming[0].perpX * jukeWeight;
          const jukeY = Math.sin(desiredAngle) * (1 - jukeWeight * 0.65) + incoming[0].perpY * jukeWeight;
          chargeAngle = Math.atan2(jukeY, jukeX);
        } else if (outnumberedSurvival && margin > 55) {
          // Pull out of multi-tank crossfire while Vulcan turret shreds over the shoulder!
          let cx = 0;
          let cy = 0;
          for (let i = 0; i < visibleEnemies.length; i++) {
            cx += visibleEnemies[i].x;
            cy += visibleEnemies[i].y;
          }
          cx /= Math.max(1, visibleEnemies.length);
          cy /= Math.max(1, visibleEnemies.length);
          const awayFromPack = Math.atan2(self.y - cy, self.x - cx);
          const strafeSign = tick % 110 < 55 ? 1 : -1;
          chargeAngle = normalizeAngle(awayFromPack + strafeSign * 0.55);
          intentLabel = 'OVERCLOCK FLANK-KITE';
        } else if (isSurvivalMode && bestTarget.kind === 'enemy' && distToCharge < 195) {
          // Orbit-brawl at punchy medium-close Vulcan range rather than parking on top of enemy
          const side = tick % 96 < 48 ? 1 : -1;
          const orbitOff = distToCharge < 140 ? side * 1.45 : side * 0.85;
          chargeAngle = normalizeAngle(desiredAngle + orbitOff);
        } else if (bestTarget.kind === 'enemy' && visibleEnemies.length >= 2 && distToCharge < 165) {
          chargeAngle = normalizeAngle(desiredAngle + (tick % 90 < 45 ? 0.72 : -0.72));
        } else if (bestTarget.kind === 'enemy' && distToCharge < 260) {
          chargeAngle = normalizeAngle(desiredAngle + Math.sin(tick * 0.22) * 0.34);
        }
        const speed = bestTarget.kind === 'enemy' && !isSurvivalMode && distToCharge < 72 ? 0.78 : 1.0;
        const s = steerTowardAngle(self.heading, chargeAngle, speed, isSurvivalMode);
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

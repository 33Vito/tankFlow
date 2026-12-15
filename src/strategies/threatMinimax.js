/**
 * Strategy 6: ThreatMinimax — AEGIS BASTION (Adversarial Minimax -> Siege Artillery Fortress)
 * - Maps enemy firing corridors, bullets, hazards, mines, and telegraphs onto a local 9x9
 *   tactical tile grid to compute worst-case adversarial danger vs. emerald cover shadows.
 * - Signature Weapon (Siege Mortar Arc): lobs high-arc AoE shells DIRECTLY OVER steel and
 *   brick cover onto predicted enemy positions, contested KOTH hills, and choke pockets!
 * - Special Ability (Proximity Mine Drop): seals flanking corners and objective approaches
 *   with up to 3 armed area-denial mines (32 AoE dmg).
 * - Mind-Ray overlay: crimson danger tiles + emerald safe pockets + parabolic 'arc' mortar
 *   trajectory ending in a 'blast' ring (MINIMAX TRAP) + dotted 'mine' trigger rings.
 */

import { DT, TILE_EMP_FLOOR, TILE_LAVA } from '../core/constants.js';
import { angleDiff, clamp } from '../core/action.js';
import { getTile, hasLineOfSight, isSolidTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  avoidImmediateWall,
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
  id: 'threat-minimax',
  name: 'ThreatMinimax',
  paradigm: 'Adversarial Minimax',
  tagline: 'Aegis Bastion: dreadnought fortress lobbing over-wall Siege Mortars and sealing chokes with Mines.',
  color: '#FF1744',
  version: '2.0.0',
});

function isAdjacentToCover(arena, col, row) {
  return (
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col + 1, row)) ||
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col - 1, row)) ||
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col, row + 1)) ||
    isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, col, row - 1))
  );
}

/**
 * Build a visual parabolic arc polyline from (x0, y0) to (tx, ty) for Mortar Mind-Ray.
 */
function buildMortarArc(x0, y0, tx, ty) {
  const pts = [];
  const steps = 8;
  const dist = Math.hypot(tx - x0, ty - y0);
  const peakHeight = clamp(dist * 0.22, 22, 74);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (tx - x0) * t;
    const y = y0 + (ty - y0) * t - Math.sin(t * Math.PI) * peakHeight;
    pts.push({ x, y });
  }
  return pts;
}

/**
 * Create a ThreatMinimax (Aegis Bastion) strategy instance.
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
      const { self, arena, visibleEnemies, visibleProjectiles, pickups, mines, tick } = obs;
      const selfTile = worldToTile(self.x, self.y, arena.tileSize);
      const isMortar = self.weaponId === 'mortar';
      const modeObj = findModeObjective(obs);
      const navObj = modeObj ? findNavWaypoint(arena, self.x, self.y, modeObj.x, modeObj.y) : null;
      const isKoth = obs.mode?.id === 'koth' && Boolean(obs.mode.hill);
      const isCtf = obs.mode?.id === 'ctf';
      const highPriorityObj = Boolean(modeObj && (isKoth || isCtf || self.carryingCore));

      // Select primary duel target
      let primaryEnemy = null;
      let bestTargetScore = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const score = e.distance * 0.7 + e.hp * 1.4 - (e.carryingCore ? 160 : 0);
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

      const enemyBullets = [];
      for (let i = 0; i < visibleProjectiles.length; i++) {
        if (visibleProjectiles[i].ownerId !== self.id) {
          enemyBullets.push(visibleProjectiles[i]);
        }
      }

      const telegraphs = arena.telegraphs || [];
      const empDangerous = arena.hazards && arena.hazards.empPhase !== 'dormant';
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
          const tile = arena.tiles[r * arena.cols + c];
          if (isSolidTile(tile)) continue;

          const tileDist = Math.hypot(dc, dr);
          if (tileDist > radius + 0.5) continue;

          const pos = tileToWorld(c, r, arena.tileSize);
          if (
            tileDist > 0.1 &&
            !hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, self.x, self.y, pos.x, pos.y)
          ) {
            continue;
          }

          // 1. Worst-case adversarial danger
          let danger = 0;
          if (tile === TILE_LAVA) danger += 55;
          else if (tile === TILE_EMP_FLOOR && empDangerous) danger += 35;

          let canSeePrimary = false;
          for (let i = 0; i < visibleEnemies.length; i++) {
            const e = visibleEnemies[i];
            const dist = Math.hypot(pos.x - e.x, pos.y - e.y);
            const exposed = hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, e.x, e.y, pos.x, pos.y);
            if (exposed) {
              if (e === primaryEnemy) canSeePrimary = true;
              const angleFromEnemy = Math.atan2(pos.y - e.y, pos.x - e.x);
              const aimAlign = Math.abs(angleDiff(e.turretAngle, angleFromEnemy));
              const coneFactor = aimAlign < 0.25 ? 2.4 : aimAlign < 0.55 ? 1.3 : 0.7;
              const rangeFactor = clamp(1.3 - dist / 420, 0.3, 1.3);
              danger += 22 * coneFactor * rangeFactor;
            }
          }

          for (let i = 0; i < enemyBullets.length; i++) {
            const p = enemyBullets[i];
            const spdSq = p.vx * p.vx + p.vy * p.vy;
            if (spdSq < 1) continue;
            const t = clamp(((pos.x - p.x) * p.vx + (pos.y - p.y) * p.vy) / spdSq, 0, 0.9);
            const cx = p.x + p.vx * t;
            const cy = p.y + p.vy * t;
            const dBullet = Math.hypot(pos.x - cx, pos.y - cy);
            if (dBullet < 38) {
              danger += 90 * (1 - dBullet / 42);
            }
          }

          for (let i = 0; i < telegraphs.length; i++) {
            const tg = telegraphs[i];
            if (tg.kind !== 'mortar' && tg.kind !== 'meteor') continue;
            if (tg.ownerId && tg.ownerId === self.id) continue;
            const dTg = Math.hypot(pos.x - tg.x, pos.y - tg.y);
            if (dTg < tg.radius + 22) danger += 75;
          }

          if (Array.isArray(mines)) {
            for (let i = 0; i < mines.length; i++) {
              const mn = mines[i];
              if (mn.isFriendly) continue;
              if (Math.hypot(pos.x - mn.x, pos.y - mn.y) < mn.triggerRadius + 28) {
                danger += 65;
              }
            }
          }

          const sMargin = stormMargin(arena, pos.x, pos.y);
          if (sMargin < 95) {
            danger += 38 + (95 - sMargin) * 1.15;
          }

          // 2. Tactical offensive / fortress-cover utility
          let utility = 0;
          const hasCoverNeighbor = isAdjacentToCover(arena, c, r);

          if (modeObj && navObj) {
            const dNav = Math.hypot(pos.x - navObj.x, pos.y - navObj.y);
            const isBr = obs.mode?.id === 'battle-royale';
            const objWeight = self.carryingCore
              ? 0.85
              : highPriorityObj
                ? 0.55
                : isBr
                  ? 0.42
                  : 0.28;
            utility -= dNav * (objWeight * modeObj.urgency);
            if (isKoth && obs.mode.hill) {
              const dHill = Math.hypot(pos.x - obs.mode.hill.x, pos.y - obs.mode.hill.y);
              if (dHill <= obs.mode.hill.radius * 0.88) {
                utility += 18;
              }
            }
          }

          if (primaryEnemy) {
            const dEnemy = Math.hypot(pos.x - primaryEnemy.x, pos.y - primaryEnemy.y);
            if (isMortar) {
              // Siege Mortar fortress loves firing OVER walls from safe emerald cover pockets!
              if (!highPriorityObj) {
                if (!canSeePrimary && danger < 12 && dEnemy >= 90 && dEnemy <= 410) {
                  utility += 42;
                } else if (dEnemy >= 100 && dEnemy <= 390) {
                  utility += 18;
                }
                if (hasCoverNeighbor) utility += 14;
                utility -= Math.abs(dEnemy - 245) * 0.08;
              } else {
                if (hasCoverNeighbor) utility += 6;
              }
            } else if (readyToShoot) {
              if (canSeePrimary) utility += 36;
              utility -= Math.abs(dEnemy - 235) * 0.08;
              if (hasCoverNeighbor) utility += 12;
            } else {
              if (!canSeePrimary && danger < 8) utility += 44;
              if (hasCoverNeighbor) utility += 14;
              utility -= Math.abs(dEnemy - 220) * 0.05;
            }
          } else if (lastThreatPos && !highPriorityObj) {
            const dLast = Math.hypot(pos.x - lastThreatPos.x, pos.y - lastThreatPos.y);
            utility -= Math.abs(dLast - (isMortar ? 245 : 210)) * 0.09;
            if (hasCoverNeighbor) utility += 12;
          } else if (!modeObj) {
            const dCenter = Math.hypot(pos.x - arena.storm.x, pos.y - arena.storm.y);
            utility -= dCenter * 0.08;
            if (hasCoverNeighbor) utility += 8;
          }

          for (let i = 0; i < pickups.length; i++) {
            const pk = pickups[i];
            const dPk = Math.hypot(pos.x - pk.x, pos.y - pk.y);
            if (dPk < 58) {
              utility += evaluatePickupValue(self, pk) * 0.55;
            }
          }

          const dangerWeight = self.carryingCore
            ? 0.45
            : highPriorityObj
              ? 0.85
              : isMortar
                ? 1.2
                : readyToShoot
                  ? 0.95
                  : 1.55;
          const moveCost = tileDist * (highPriorityObj ? 1.4 : 2.4);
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

      // Steer toward minimax-optimal fortress pocket (or nav waypoint around blocking walls!)
      let moveX = bestTile.x;
      let moveY = bestTile.y;
      if (navObj && navObj.blocked && Math.hypot(bestTile.x - self.x, bestTile.y - self.y) < 28) {
        moveX = navObj.x;
        moveY = navObj.y;
      }
      const distBest = Math.hypot(moveX - self.x, moveY - self.y);
      let throttle = 0;
      let turn = 0;
      if (distBest > 10) {
        const rawAngle = Math.atan2(moveY - self.y, moveX - self.x);
        const safeAngle = avoidImmediateWall(arena, self, rawAngle, 30);
        const s = steerTowardAngle(self.heading, safeAngle, clamp(distBest / 30, 0.45, 1), true);
        throttle = s.throttle;
        turn = s.turn;
      }

      // Special Ability: Proximity Mine Drop (seal choke corners, KOTH hills, CTF base, or rusher lane!)
      let useSpecial = false;
      if (self.specialId === 'mine-drop' && self.specialCooldown === 0) {
        const myMines = Array.isArray(mines) ? mines.filter((m) => m.ownerId === self.id) : [];
        const hasMineNearby = myMines.some((m) => Math.hypot(m.x - self.x, m.y - self.y) < 62);
        const nearCover = isAdjacentToCover(arena, selfTile.col, selfTile.row);
        const rusherClose = primaryEnemy && primaryEnemy.distance < 200;
        const onObjective =
          (obs.mode?.id === 'koth' && obs.mode.hill && Math.hypot(self.x - obs.mode.hill.x, self.y - obs.mode.hill.y) < 120) ||
          (obs.mode?.id === 'ctf' && obs.mode.myBase && Math.hypot(self.x - obs.mode.myBase.x, self.y - obs.mode.myBase.y) < 160);
        if (!hasMineNearby && (rusherClose || onObjective || (nearCover && tick > 40))) {
          useSpecial = true;
        }
      }

      // Aiming & Siege Mortar Arc bombardment (or disciplined LOS peek shot in Classic Parity!)
      let aimAngle = self.heading;
      let fire = false;
      /** @type {{ x: number, y: number } | null} */
      let targetPoint = null;

      if (isMortar) {
        const minR = self.weaponSpec?.minRange || 55;
        const maxR = self.weaponSpec?.maxRange || 430;
        const minFlight = self.weaponSpec?.minFlightTicks || 15;
        const maxFlight = self.weaponSpec?.maxFlightTicks || 24;
        let mortarTarget = null;
        if (primaryEnemy) {
          // Exact distance-scaled flight-time lead (dampened for juking foes)
          const frac = clamp((primaryEnemy.distance - minR) / Math.max(1, maxR - minR), 0, 1);
          const leadSec = (minFlight + frac * (maxFlight - minFlight)) * DT * 0.72;
          const px = clamp(
            primaryEnemy.x + primaryEnemy.vx * leadSec,
            arena.tileSize + 12,
            arena.width - arena.tileSize - 12
          );
          const py = clamp(
            primaryEnemy.y + primaryEnemy.vy * leadSec,
            arena.tileSize + 12,
            arena.height - arena.tileSize - 12
          );
          mortarTarget = { x: px, y: py };
        } else if (
          obs.mode?.id === 'koth' &&
          obs.mode.hill &&
          (obs.mode.hill.contested || (obs.mode.hill.ownerId && obs.mode.hill.ownerId !== self.id))
        ) {
          // Bombard enemy/contested hill over walls!
          mortarTarget = { x: obs.mode.hill.x, y: obs.mode.hill.y };
        } else if (obs.mode?.id === 'ctf' && obs.mode.cores) {
          const myCore = obs.mode.cores.find((c) => c.teamId === obs.mode.myTeam);
          if (myCore && myCore.state === 'carried') {
            mortarTarget = { x: myCore.x, y: myCore.y };
          } else if (lastThreatPos && tick - lastThreatPos.tick < 75) {
            mortarTarget = { x: lastThreatPos.x, y: lastThreatPos.y };
          }
        } else if (lastThreatPos && tick - lastThreatPos.tick < 75) {
          mortarTarget = { x: lastThreatPos.x, y: lastThreatPos.y };
        }

        if (mortarTarget) {
          const d = Math.hypot(mortarTarget.x - self.x, mortarTarget.y - self.y);
          aimAngle = Math.atan2(mortarTarget.y - self.y, mortarTarget.x - self.x);
          const clampedD = clamp(d, minR, maxR - 4);
          targetPoint = {
            x: clamp(self.x + Math.cos(aimAngle) * clampedD, arena.tileSize + 10, arena.width - arena.tileSize - 10),
            y: clamp(self.y + Math.sin(aimAngle) * clampedD, arena.tileSize + 10, arena.height - arena.tileSize - 10),
          };
          const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
          if (d >= 20 && d <= maxR + 20 && err < 0.34 && self.fireCooldown === 0 && self.ammo > 0) {
            fire = true;
          }
        }
      } else {
        // Classic Parity / standard cannon fallback: crisp LOS peek-and-shoot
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
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        let intentLabel = 'Holding Cover Shadow';
        if (useSpecial) {
          intentLabel = 'SEALING CHOKE (MINE)';
        } else if (stormMargin(arena, self.x, self.y) < 50) {
          intentLabel = 'Storm Endgame Duel';
        } else if (enemyBullets.length > 0 && maxDangerTile.danger > 55) {
          intentLabel = 'Evading Firing Corridor';
        } else if (isMortar && targetPoint) {
          intentLabel = 'Siege Mortar Bombard';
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
            label: isMortar ? 'FORT' : readyToShoot ? 'PEEK' : 'SAFE',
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

        const paths = [];
        const rings = [];

        // Weapon Mind-Ray: Parabolic Mortar Arc + MINIMAX TRAP blast ring!
        if (isMortar && targetPoint) {
          paths.push({
            points: buildMortarArc(self.x, self.y, targetPoint.x, targetPoint.y),
            style: /** @type {'arc'} */ ('arc'),
          });
          rings.push({
            x: targetPoint.x,
            y: targetPoint.y,
            radius: self.weaponSpec?.blastRadius || 50,
            kind: /** @type {'blast'} */ ('blast'),
            label: 'MINIMAX TRAP',
          });
        }

        // Deployed Proximity Mine trigger rings
        if (Array.isArray(mines)) {
          for (let i = 0; i < mines.length; i++) {
            const mn = mines[i];
            if (mn.ownerId !== self.id) continue;
            rings.push({
              x: mn.x,
              y: mn.y,
              radius: mn.triggerRadius,
              kind: /** @type {'mine'} */ ('mine'),
              label: mn.armed ? 'MINE' : 'ARMING',
            });
          }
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
          paths: paths.length > 0 ? paths : undefined,
          rings: rings.length > 0 ? rings : undefined,
          markers,
          vectors,
        };
      }

      return {
        throttle,
        turn,
        aimAngle,
        fire,
        useSpecial,
        targetPoint,
        debug,
      };
    },
  };
}

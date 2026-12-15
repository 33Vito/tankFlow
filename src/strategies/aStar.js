/**
 * Strategy 1: A-Star — PATHBREAKER (Heuristic Graph Search -> Geometric Ricochet Engineer)
 * - Runs hazard- & brick-aware A* over the 24x16 tile grid (breaches brick shortcuts).
 * - Signature Weapon (Prism Ricochet): fires 500 px/s bolts banking up to 3x off steel walls
 *   (+6 dmg/bounce, 1.5x brick breach); actively solves 1- and 2-bounce corner bank shots!
 * - Special Ability (Waypoint Blink): teleports up to 105px along planned A* path across
 *   brick corners, hazards, or lethal crossfire.
 * - Mind-Ray overlay: explored/frontier tiles + planned path + multi-bounce 'ricochet'
 *   polyline with B1/B2 markers & BANK KILL! lock.
 */

import { BRICK_MAX_HP, TILE_BRICK, TILE_STEEL } from '../core/constants.js';
import { angleDiff, clamp } from '../core/action.js';
import { getTile, isSolidTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  analyzeHazardThreats,
  analyzeIncomingProjectiles,
  avoidImmediateWall,
  computeLeadAim,
  evaluatePickupValue,
  findModeObjective,
  findRicochetBankShot,
  getTileHazardCost,
  inspectShotLine,
  latestAcousticCue,
  steerTowardAngle,
  steerTowardPoint,
  stormMargin,
  traceRicochetShot,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'a-star',
  name: 'A-Star',
  paradigm: 'Heuristic Search',
  tagline: 'Pathbreaker: hazard-aware A* pathfinder with Prism Ricochet bank shots and Waypoint Blink.',
  color: '#00F5FF',
  version: '2.0.0',
});

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.414],
  [1, -1, 1.414],
  [-1, 1, 1.414],
  [-1, -1, 1.414],
];

function createMinHeap() {
  /** @type {number[]} */
  const nodes = [];
  /** @type {number[]} */
  const scores = [];

  function push(node, score) {
    let i = nodes.length;
    nodes.push(node);
    scores.push(score);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (scores[parent] <= score) break;
      nodes[i] = nodes[parent];
      scores[i] = scores[parent];
      i = parent;
    }
    nodes[i] = node;
    scores[i] = score;
  }

  function pop() {
    const top = nodes[0];
    const lastNode = nodes.pop();
    const lastScore = scores.pop();
    if (nodes.length > 0 && lastNode !== undefined && lastScore !== undefined) {
      let i = 0;
      const len = nodes.length;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < len && scores[left] < lastScore) smallest = left;
        if (right < len && scores[right] < (smallest === i ? lastScore : scores[left])) {
          smallest = right;
        }
        if (smallest === i) break;
        nodes[i] = nodes[smallest];
        scores[i] = scores[smallest];
        i = smallest;
      }
      nodes[i] = lastNode;
      scores[i] = lastScore;
    }
    return top;
  }

  return {
    push,
    pop,
    get size() {
      return nodes.length;
    },
  };
}

/**
 * Run brick- & hazard-aware A* from (startCol, startRow) to (goalCol, goalRow).
 */
function runAStar(obs, startCol, startRow, goalCol, goalRow, allowBrickBreach) {
  const { arena } = obs;
  const { cols, rows, tiles, brickHp, tileSize, storm } = arena;
  const total = cols * rows;
  const startIdx = startRow * cols + startCol;
  const goalIdx = goalRow * cols + goalCol;

  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const cameFrom = new Int16Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  gScore[startIdx] = 0;
  const heap = createMinHeap();
  const h0 = Math.hypot(goalCol - startCol, goalRow - startRow);
  heap.push(startIdx, h0);
  inOpen[startIdx] = 1;

  /** @type {number[]} */
  const exploredOrder = [];
  let bestIdx = startIdx;
  let bestH = h0;
  let expansions = 0;
  const maxExpansions = 230;
  const isRicochet = obs.self.weaponId === 'ricochet';

  while (heap.size > 0 && expansions < maxExpansions) {
    const curr = heap.pop();
    if (closed[curr]) continue;
    closed[curr] = 1;
    inOpen[curr] = 0;
    exploredOrder.push(curr);
    expansions++;

    if (curr === goalIdx) {
      bestIdx = curr;
      break;
    }

    const cc = curr % cols;
    const cr = (curr - cc) / cols;
    const hCurr = Math.hypot(goalCol - cc, goalRow - cr);
    if (hCurr < bestH) {
      bestH = hCurr;
      bestIdx = curr;
    }

    for (let d = 0; d < DIRS.length; d++) {
      const dc = DIRS[d][0];
      const dr = DIRS[d][1];
      const stepBase = DIRS[d][2];
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc <= 0 || nc >= cols - 1 || nr <= 0 || nr >= rows - 1) continue;

      const nIdx = nr * cols + nc;
      if (closed[nIdx]) continue;

      const tile = tiles[nIdx];
      if (tile === TILE_STEEL) continue;

      // Prevent squeezing diagonally between two solid corner tiles
      if (dc !== 0 && dr !== 0) {
        if (isSolidTile(tiles[cr * cols + nc]) || isSolidTile(tiles[nr * cols + cc])) {
          continue;
        }
      }

      let stepCost = stepBase;
      if (tile === TILE_BRICK) {
        if (!allowBrickBreach || (dc !== 0 && dr !== 0)) continue;
        const hpFrac = Math.max(0.25, (brickHp[nIdx] || BRICK_MAX_HP) / BRICK_MAX_HP);
        stepCost += (isRicochet ? 2.1 : 2.6) * hpFrac;
      } else {
        stepCost += getTileHazardCost(obs, nc, nr);
      }

      // Penalize tiles outside the safe storm ring
      const wx = (nc + 0.5) * tileSize;
      const wy = (nr + 0.5) * tileSize;
      const stormDist = Math.hypot(wx - storm.x, wy - storm.y);
      if (stormDist > storm.radius - 28) {
        stepCost += 4.5 + (stormDist - (storm.radius - 28)) * 0.04;
      }

      const tentativeG = gScore[curr] + stepCost;
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = curr;
        gScore[nIdx] = tentativeG;
        const f = tentativeG + Math.hypot(goalCol - nc, goalRow - nr);
        heap.push(nIdx, f);
        inOpen[nIdx] = 1;
      }
    }
  }

  /** @type {{ col: number, row: number }[]} */
  const path = [];
  let trace = closed[goalIdx] ? goalIdx : bestIdx;
  while (trace !== -1) {
    const tc = trace % cols;
    const tr = (trace - tc) / cols;
    path.push({ col: tc, row: tr });
    if (trace === startIdx) break;
    trace = cameFrom[trace];
  }
  path.reverse();

  return { path, exploredOrder, inOpen, gScore, cols, rows };
}

/**
 * Create a stateful A-Star (Pathbreaker) strategy instance.
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createAStarStrategy() {
  /** @type {{ col: number, row: number }[]} */
  let cachedPath = [];
  let cachedGoal = { col: 12, row: 8 };
  let lastPlanTick = -999;
  /** @type {number[]} */
  let lastExplored = [];
  /** @type {Uint8Array | null} */
  let lastOpen = null;
  let lastKnownEnemy = /** @type {{ x: number, y: number, tick: number } | null} */ (null);
  let patrolIdx = 0;

  return {
    manifest: MANIFEST,

    init(config) {
      cachedPath = [];
      cachedGoal = {
        col: Math.floor(config.arenaCols / 2),
        row: Math.floor(config.arenaRows / 2),
      };
      lastPlanTick = -999;
      lastExplored = [];
      lastOpen = null;
      lastKnownEnemy = null;
      patrolIdx = 0;
    },

    decide(obs, _rng) {
      const { self, arena, visibleEnemies, pickups, tick } = obs;
      const selfTile = worldToTile(self.x, self.y, arena.tileSize);
      const isRicochet = self.weaponId === 'ricochet';
      const bulletSpeed = self.weaponSpec?.speed || 500;

      // Track nearest/weakest visible enemy
      let primaryEnemy = null;
      let bestEnemyScore = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const score = e.distance + e.hp * 1.25 - (e.carryingCore ? 160 : 0);
        if (score < bestEnemyScore) {
          bestEnemyScore = score;
          primaryEnemy = e;
        }
      }
      if (primaryEnemy) {
        lastKnownEnemy = { x: primaryEnemy.x, y: primaryEnemy.y, tick };
      } else {
        const cue = latestAcousticCue(obs);
        if (cue) {
          lastKnownEnemy = { x: cue.x, y: cue.y, tick };
        } else if (lastKnownEnemy && tick - lastKnownEnemy.tick > 150) {
          lastKnownEnemy = null;
        }
      }

      // Select tactical goal tile (storm -> mode objective -> pickup -> flank -> hunt -> patrol)
      const modeObj = findModeObjective(obs);
      let goalX = arena.storm.x;
      let goalY = arena.storm.y;
      let intent = 'A* Advancing to Center';

      const margin = stormMargin(arena, self.x, self.y);
      const urgentStorm = margin < 55;

      let bestPickup = null;
      let bestPickupScore = 35;
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (stormMargin(arena, pk.x, pk.y) < 35) continue;
        const d = Math.hypot(pk.x - self.x, pk.y - self.y);
        const val = evaluatePickupValue(self, pk) - d * 0.22;
        if (val > bestPickupScore) {
          bestPickupScore = val;
          bestPickup = pk;
        }
      }

      const brSupplyBlockedByFight = Boolean(
        modeObj && modeObj.kind === 'br_supply' && primaryEnemy && primaryEnemy.distance < 210
      );

      if (urgentStorm) {
        goalX = arena.storm.x;
        goalY = arena.storm.y;
        intent = 'A* Storm Egress';
      } else if (modeObj && modeObj.urgency >= 0.74 && !brSupplyBlockedByFight) {
        goalX = modeObj.x;
        goalY = modeObj.y;
        intent = `A* ${modeObj.label}`;
      } else if (bestPickup) {
        goalX = bestPickup.x;
        goalY = bestPickup.y;
        intent = `A* Seeking ${bestPickup.kind.toUpperCase()}`;
      } else if (primaryEnemy) {
        const awayAngle = Math.atan2(self.y - primaryEnemy.y, self.x - primaryEnemy.x);
        const flankAngle = awayAngle + (tick % 120 < 60 ? 0.55 : -0.55);
        goalX = clamp(
          primaryEnemy.x + Math.cos(flankAngle) * 215,
          arena.tileSize * 1.5,
          arena.width - arena.tileSize * 1.5
        );
        goalY = clamp(
          primaryEnemy.y + Math.sin(flankAngle) * 215,
          arena.tileSize * 1.5,
          arena.height - arena.tileSize * 1.5
        );
        intent = 'A* Flanking Target';
      } else if (modeObj) {
        goalX = modeObj.x;
        goalY = modeObj.y;
        intent = `A* ${modeObj.label}`;
      } else if (lastKnownEnemy) {
        goalX = lastKnownEnemy.x;
        goalY = lastKnownEnemy.y;
        intent = 'A* Hunting Last Seen';
      } else {
        const r = Math.min(180, Math.max(40, arena.storm.radius * 0.45));
        const patrolWaypoints = [
          { x: arena.storm.x - r, y: arena.storm.y - r * 0.6 },
          { x: arena.storm.x + r, y: arena.storm.y - r * 0.6 },
          { x: arena.storm.x + r, y: arena.storm.y + r * 0.6 },
          { x: arena.storm.x - r, y: arena.storm.y + r * 0.6 },
        ];
        const wp = patrolWaypoints[patrolIdx % patrolWaypoints.length];
        if (Math.hypot(wp.x - self.x, wp.y - self.y) < 55) {
          patrolIdx = (patrolIdx + 1) % patrolWaypoints.length;
        }
        const curWp = patrolWaypoints[patrolIdx % patrolWaypoints.length];
        goalX = clamp(curWp.x, arena.tileSize * 1.5, arena.width - arena.tileSize * 1.5);
        goalY = clamp(curWp.y, arena.tileSize * 1.5, arena.height - arena.tileSize * 1.5);
        intent = 'A* Sweeping Grid';
      }

      const rawGoal = worldToTile(goalX, goalY, arena.tileSize);
      const goalCol = clamp(rawGoal.col, 1, arena.cols - 2);
      const goalRow = clamp(rawGoal.row, 1, arena.rows - 2);

      const wallBroke = obs.recentEvents.some((e) => e.type === 'wall_broken' && e.tick >= tick - 2);
      const goalMoved =
        Math.abs(goalCol - cachedGoal.col) + Math.abs(goalRow - cachedGoal.row) >= 2;
      if (tick - lastPlanTick >= 6 || wallBroke || goalMoved || cachedPath.length === 0) {
        const res = runAStar(obs, selfTile.col, selfTile.row, goalCol, goalRow, self.ammo > 0);
        cachedPath = res.path;
        cachedGoal = { col: goalCol, row: goalRow };
        lastPlanTick = tick;
        lastExplored = res.exploredOrder;
        lastOpen = res.inOpen;
      }

      while (cachedPath.length > 1) {
        const pt = tileToWorld(cachedPath[0].col, cachedPath[0].row, arena.tileSize);
        if (Math.hypot(pt.x - self.x, pt.y - self.y) < arena.tileSize * 0.55) {
          cachedPath.shift();
        } else {
          break;
        }
      }

      /** @type {{ col: number, row: number } | null} */
      let breachBrick = null;
      for (let i = 0; i < Math.min(2, cachedPath.length); i++) {
        const step = cachedPath[i];
        if (getTile(arena.tiles, arena.cols, arena.rows, step.col, step.row) === TILE_BRICK) {
          breachBrick = step;
          break;
        }
      }

      // Emergency bullet & telegraph dodge (in KOTH, stay inside the hill rim instead of fleeing off!)
      const incoming = analyzeIncomingProjectiles(obs, 0.55, 34);
      const haz = analyzeHazardThreats(obs);
      const kothHill = obs.mode?.id === 'koth' ? obs.mode.hill : null;
      const distToHill = kothHill ? Math.hypot(kothHill.x - self.x, kothHill.y - self.y) : Infinity;
      const insideKothHill = Boolean(kothHill && distToHill <= kothHill.radius * 0.92);
      let moveThrottle = 0;
      let moveTurn = 0;

      if (incoming.length > 0 && (!insideKothHill || incoming[0].tca < 0.3)) {
        let rawDodge = Math.atan2(incoming[0].perpY, incoming[0].perpX);
        if (insideKothHill && kothHill && distToHill > kothHill.radius * 0.5) {
          // Blend dodge back toward hill center so Pathbreaker strafes inside the hill!
          const toCenter = Math.atan2(kothHill.y - self.y, kothHill.x - self.x);
          rawDodge = Math.atan2(
            Math.sin(rawDodge) * 0.55 + Math.sin(toCenter) * 0.75,
            Math.cos(rawDodge) * 0.55 + Math.cos(toCenter) * 0.75
          );
        }
        const dodgeAngle = avoidImmediateWall(arena, self, rawDodge, 32);
        const s = steerTowardAngle(self.heading, dodgeAngle, 1, true);
        moveThrottle = s.throttle;
        moveTurn = s.turn;
        intent = 'A* Dodging Shell';
      } else if (haz.urgency > (insideKothHill ? 0.78 : 0.5)) {
        const escAngle = avoidImmediateWall(arena, self, Math.atan2(haz.escapeY, haz.escapeX), 32);
        const s = steerTowardAngle(self.heading, escAngle, 1, true);
        moveThrottle = s.throttle;
        moveTurn = s.turn;
        intent = 'A* Evading Hazard';
      } else if (insideKothHill && kothHill && cachedPath.length <= 1) {
        // Gentle defensive orbit inside the KOTH hill rim while holding!
        const toCenter = Math.atan2(kothHill.y - self.y, kothHill.x - self.x);
        const rimAngle = distToHill > kothHill.radius * 0.45 ? toCenter + 0.65 : toCenter + Math.PI * 0.5;
        const s = steerTowardAngle(self.heading, avoidImmediateWall(arena, self, rimAngle, 26), 0.7, true);
        moveThrottle = s.throttle;
        moveTurn = s.turn;
      } else if (cachedPath.length > 0) {
        const nextTile = cachedPath[Math.min(1, cachedPath.length - 1)];
        const wp = tileToWorld(nextTile.col, nextTile.row, arena.tileSize);
        const rawAngle = Math.atan2(wp.y - self.y, wp.x - self.x);
        const steerAngle = breachBrick ? rawAngle : avoidImmediateWall(arena, self, rawAngle, 28);
        const s = steerTowardAngle(self.heading, steerAngle, breachBrick ? 0.35 : 0.95, false);
        moveThrottle = s.throttle;
        moveTurn = s.turn;
      } else {
        const s = steerTowardPoint(self, goalX, goalY, { speedScale: 0.9 });
        moveThrottle = s.throttle;
        moveTurn = s.turn;
      }

      // Special Ability: Waypoint Blink (teleport up to 105px along A* path or out of crossfire!)
      let useSpecial = false;
      /** @type {{ x: number, y: number } | null} */
      let targetPoint = null;

      if (self.specialId === 'blink' && self.specialCooldown === 0) {
        // 1. Blink out of lethal crossfire / mortar / meteor telegraph (don't blink OFF a held KOTH hill!)
        const allowBlinkDodge = !insideKothHill || self.hp < self.maxHp * 0.35;
        if (allowBlinkDodge && ((incoming.length > 0 && incoming[0].tca < 0.28) || haz.urgency > 0.72)) {
          const escAng =
            incoming.length > 0
              ? Math.atan2(incoming[0].perpY, incoming[0].perpX)
              : Math.atan2(haz.escapeY, haz.escapeX);
          useSpecial = true;
          targetPoint = {
            x: clamp(self.x + Math.cos(escAng) * 98, arena.tileSize, arena.width - arena.tileSize),
            y: clamp(self.y + Math.sin(escAng) * 98, arena.tileSize, arena.height - arena.tileSize),
          };
          intent = 'A* Waypoint Blink Dodge!';
        } else if (cachedPath.length >= 3) {
          // 2. Blink forward onto the farthest walkable A* node within 105px (jumps corners/bricks!)
          let blinkTarget = null;
          for (let i = cachedPath.length - 1; i >= 2; i--) {
            const node = cachedPath[i];
            if (isSolidTile(getTile(arena.tiles, arena.cols, arena.rows, node.col, node.row))) continue;
            const w = tileToWorld(node.col, node.row, arena.tileSize);
            const d = Math.hypot(w.x - self.x, w.y - self.y);
            if (d >= 68 && d <= 104) {
              blinkTarget = w;
              break;
            }
          }
          if (
            blinkTarget &&
            (breachBrick ||
              (modeObj && modeObj.urgency >= 0.8 && modeObj.kind !== 'br_supply') ||
              (primaryEnemy && primaryEnemy.distance > 165) ||
              urgentStorm)
          ) {
            useSpecial = true;
            targetPoint = blinkTarget;
            intent = 'A* Waypoint Blink!';
          }
        }
      }

      // Aiming & Prism Ricochet Bank-Shot Solver
      let aimAngle = self.heading;
      let fire = false;
      let bankShot = null;

      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy, bulletSpeed);
        const directShot = inspectShotLine(arena, self, lead.angle, primaryEnemy.distance);

        if (directShot.clear) {
          aimAngle = lead.angle;
          const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
          if (aimErr < 0.16 && self.fireCooldown === 0 && self.ammo > 0) {
            fire = true;
          }
        } else if (isRicochet) {
          // Try geometric 1- or 2-bounce steel bank shot!
          bankShot = findRicochetBankShot(arena, self, {
            x: lead.interceptX,
            y: lead.interceptY,
            radius: primaryEnemy.radius || 14,
          }, 2);
          if (bankShot) {
            aimAngle = bankShot.angle;
            intent = `A* Bank Shot (${bankShot.bounces}B)`;
            const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
            if (aimErr < 0.14 && self.fireCooldown === 0 && self.ammo > 0) {
              fire = true;
            }
          } else {
            aimAngle = lead.angle;
            if (directShot.blockedByBrick && self.fireCooldown === 0 && self.ammo > 0) {
              const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
              if (aimErr < 0.18) fire = true;
            }
          }
        } else {
          aimAngle = lead.angle;
        }
      } else if (lastKnownEnemy && isRicochet && tick - lastKnownEnemy.tick < 45 && self.ammo >= 2) {
        // Attempt bank shot around corner toward recently heard/seen enemy!
        bankShot = findRicochetBankShot(arena, self, { x: lastKnownEnemy.x, y: lastKnownEnemy.y, radius: 16 }, 2);
        if (bankShot) {
          aimAngle = bankShot.angle;
          intent = `A* Corner Bank (${bankShot.bounces}B)`;
          const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
          if (aimErr < 0.12 && self.fireCooldown === 0) {
            fire = true;
          }
        } else if (breachBrick) {
          const bWorld = tileToWorld(breachBrick.col, breachBrick.row, arena.tileSize);
          aimAngle = Math.atan2(bWorld.y - self.y, bWorld.x - self.x);
          intent = `A* Breaching Brick (${breachBrick.col},${breachBrick.row})`;
          const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
          const dist = Math.hypot(bWorld.x - self.x, bWorld.y - self.y);
          if (aimErr < 0.22 && dist < arena.tileSize * 2.4 && self.fireCooldown === 0 && self.ammo > 0) {
            fire = true;
          }
        } else {
          aimAngle = Math.atan2(lastKnownEnemy.y - self.y, lastKnownEnemy.x - self.x);
        }
      } else if (breachBrick) {
        const bWorld = tileToWorld(breachBrick.col, breachBrick.row, arena.tileSize);
        aimAngle = Math.atan2(bWorld.y - self.y, bWorld.x - self.x);
        intent = `A* Breaching Brick (${breachBrick.col},${breachBrick.row})`;
        const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const dist = Math.hypot(bWorld.x - self.x, bWorld.y - self.y);
        if (aimErr < 0.22 && dist < arena.tileSize * 2.4 && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (lastKnownEnemy) {
        aimAngle = Math.atan2(lastKnownEnemy.y - self.y, lastKnownEnemy.x - self.x);
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        const pathPoints = [
          { x: self.x, y: self.y },
          ...cachedPath.map((n) => tileToWorld(n.col, n.row, arena.tileSize)),
        ];

        /** @type {{ col: number, row: number, weight: number, kind: 'explored' | 'frontier' }[]} */
        const overlayTiles = [];
        const maxExp = Math.max(1, lastExplored.length);
        for (let i = 0; i < lastExplored.length; i += 2) {
          const idx = lastExplored[i];
          const c = idx % arena.cols;
          const r = (idx - c) / arena.cols;
          overlayTiles.push({
            col: c,
            row: r,
            weight: Number((0.15 + 0.65 * (1 - i / maxExp)).toFixed(2)),
            kind: 'explored',
          });
        }
        if (lastOpen) {
          for (let i = 0; i < lastOpen.length; i++) {
            if (!lastOpen[i]) continue;
            const c = i % arena.cols;
            const r = (i - c) / arena.cols;
            overlayTiles.push({ col: c, row: r, weight: 0.9, kind: 'frontier' });
          }
        }

        const goalWorld = tileToWorld(cachedGoal.col, cachedGoal.row, arena.tileSize);
        const paths = [{ points: pathPoints, style: /** @type {'planned'} */ ('planned') }];
        const markers = [
          {
            x: breachBrick ? tileToWorld(breachBrick.col, breachBrick.row, arena.tileSize).x : goalWorld.x,
            y: breachBrick ? tileToWorld(breachBrick.col, breachBrick.row, arena.tileSize).y : goalWorld.y,
            radius: 16,
            label: breachBrick ? 'BREACH' : 'GOAL',
            kind: /** @type {'target'} */ ('target'),
          },
        ];

        // Weapon Mind-Ray: Live Prism Ricochet bounce polyline + B1/B2 & BANK KILL! markers
        if (isRicochet) {
          const ricTrace =
            bankShot ||
            traceRicochetShot(
              arena,
              self.x,
              self.y,
              self.turretAngle,
              2,
              460,
              primaryEnemy
            );
          if (ricTrace.points.length >= 2) {
            paths.push({
              points: ricTrace.points,
              style: /** @type {'ricochet'} */ ('ricochet'),
            });
          }
          for (let i = 0; i < ricTrace.bouncePoints.length; i++) {
            const bp = ricTrace.bouncePoints[i];
            markers.push({
              x: bp.x,
              y: bp.y,
              radius: 9,
              label: `B${bp.bounceNum}`,
              kind: 'intercept',
            });
          }
          if (ricTrace.hitTarget && ricTrace.bounces >= 1) {
            const lastPt = ricTrace.points[ricTrace.points.length - 1];
            markers.push({
              x: lastPt.x,
              y: lastPt.y,
              radius: 15,
              label: 'BANK KILL!',
              kind: 'intercept',
            });
          }
        }

        debug = {
          intentLabel: intent,
          paths,
          tiles: overlayTiles,
          markers,
        };
      }

      return {
        throttle: moveThrottle,
        turn: moveTurn,
        aimAngle,
        fire,
        useSpecial,
        targetPoint,
        debug,
      };
    },
  };
}

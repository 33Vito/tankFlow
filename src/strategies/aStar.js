/**
 * Strategy 1: A-Star (Heuristic Graph Search)
 * - Runs fast A* over the 24x16 tile grid with cover-aware weights.
 * - Treats destructible brick tiles as traversable with breach-cost penalty:
 *   when A* discovers a brick shortcut that beats detouring, it aims and breaches the wall!
 * - Mind-Ray overlay: cyan planned path polyline + explored/frontier tile grid + target marker.
 */

import { BRICK_MAX_HP, TILE_BRICK, TILE_STEEL } from '../core/constants.js';
import { angleDiff, clamp } from '../core/action.js';
import { getTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  analyzeIncomingProjectiles,
  avoidImmediateWall,
  computeLeadAim,
  inspectShotLine,
  latestAcousticCue,
  steerTowardAngle,
  steerTowardPoint,
  stormMargin,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'a-star',
  name: 'A-Star',
  paradigm: 'Heuristic Search',
  tagline: 'Cover-aware A* pathfinder that breaches destructible brick shortcuts.',
  color: '#06b6d4',
  version: '1.0.0',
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

/**
 * Lightweight binary min-heap for A* open set.
 */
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
 * Run brick-aware A* from (startCol, startRow) to (goalCol, goalRow).
 * @param {import('../core/constants.js').TankObservation['arena']} arena
 * @param {number} startCol
 * @param {number} startRow
 * @param {number} goalCol
 * @param {number} goalRow
 * @param {boolean} allowBrickBreach
 */
function runAStar(arena, startCol, startRow, goalCol, goalRow, allowBrickBreach) {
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
  const maxExpansions = 220;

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
        if (
          tiles[cr * cols + nc] !== 0 ||
          tiles[nr * cols + cc] !== 0
        ) {
          continue;
        }
      }

      let stepCost = stepBase;
      if (tile === TILE_BRICK) {
        if (!allowBrickBreach || (dc !== 0 && dr !== 0)) continue;
        const hpFrac = Math.max(0.25, (brickHp[nIdx] || BRICK_MAX_HP) / BRICK_MAX_HP);
        stepCost += 2.6 * hpFrac;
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

  // Reconstruct tile path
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
 * Create a stateful A-Star strategy instance.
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

      // Track nearest visible enemy
      let primaryEnemy = null;
      let bestEnemyScore = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const score = e.distance + e.hp * 1.4;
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

      // Select tactical goal tile
      let goalX = arena.storm.x;
      let goalY = arena.storm.y;
      let intent = 'A* Advancing to Center';

      const margin = stormMargin(arena, self.x, self.y);
      const urgentStorm = margin < 55;

      // Check valuable pickup
      let bestPickup = null;
      let bestPickupDist = Infinity;
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (stormMargin(arena, pk.x, pk.y) < 35) continue;
        const d = Math.hypot(pk.x - self.x, pk.y - self.y);
        const wantHeal = pk.kind === 'heal' && self.hp < 78;
        const wantOver = pk.kind === 'overcharge' && d < 280;
        if ((wantHeal || wantOver) && d < bestPickupDist) {
          bestPickupDist = d;
          bestPickup = pk;
        }
      }

      if (urgentStorm) {
        goalX = arena.storm.x;
        goalY = arena.storm.y;
        intent = 'A* Storm Egress';
      } else if (bestPickup) {
        goalX = bestPickup.x;
        goalY = bestPickup.y;
        intent = bestPickup.kind === 'heal' ? 'A* Seeking Medkit' : 'A* Seeking Overcharge';
      } else if (primaryEnemy) {
        // Seek a flanking vantage ~175px from the enemy
        const awayAngle = Math.atan2(self.y - primaryEnemy.y, self.x - primaryEnemy.x);
        const flankAngle = awayAngle + (tick % 120 < 60 ? 0.55 : -0.55);
        goalX = clamp(
          primaryEnemy.x + Math.cos(flankAngle) * 170,
          arena.tileSize * 1.5,
          arena.width - arena.tileSize * 1.5
        );
        goalY = clamp(
          primaryEnemy.y + Math.sin(flankAngle) * 170,
          arena.tileSize * 1.5,
          arena.height - arena.tileSize * 1.5
        );
        intent = 'A* Flanking Target';
      } else if (lastKnownEnemy) {
        goalX = lastKnownEnemy.x;
        goalY = lastKnownEnemy.y;
        intent = 'A* Hunting Last Seen';
      } else {
        // Patrol inner storm waypoints when nothing is known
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

      // Replan every 6 ticks, on wall break, or when goal shifted
      const wallBroke = obs.recentEvents.some((e) => e.type === 'wall_broken' && e.tick >= tick - 2);
      const goalMoved =
        Math.abs(goalCol - cachedGoal.col) + Math.abs(goalRow - cachedGoal.row) >= 2;
      if (tick - lastPlanTick >= 6 || wallBroke || goalMoved || cachedPath.length === 0) {
        const res = runAStar(arena, selfTile.col, selfTile.row, goalCol, goalRow, self.ammo > 0);
        cachedPath = res.path;
        cachedGoal = { col: goalCol, row: goalRow };
        lastPlanTick = tick;
        lastExplored = res.exploredOrder;
        lastOpen = res.inOpen;
      }

      // Advance along planned path
      while (cachedPath.length > 1) {
        const pt = tileToWorld(cachedPath[0].col, cachedPath[0].row, arena.tileSize);
        if (Math.hypot(pt.x - self.x, pt.y - self.y) < arena.tileSize * 0.55) {
          cachedPath.shift();
        } else {
          break;
        }
      }

      // Detect if the next planned step is a destructible brick to breach!
      /** @type {{ col: number, row: number } | null} */
      let breachBrick = null;
      for (let i = 0; i < Math.min(2, cachedPath.length); i++) {
        const step = cachedPath[i];
        if (getTile(arena.tiles, arena.cols, arena.rows, step.col, step.row) === TILE_BRICK) {
          breachBrick = step;
          break;
        }
      }

      // Emergency bullet sidestep
      const incoming = analyzeIncomingProjectiles(obs, 0.55, 32);
      let moveThrottle = 0;
      let moveTurn = 0;

      if (incoming.length > 0) {
        const dodgeAngle = avoidImmediateWall(
          arena,
          self,
          Math.atan2(incoming[0].perpY, incoming[0].perpX),
          32
        );
        const s = steerTowardAngle(self.heading, dodgeAngle, 1, true);
        moveThrottle = s.throttle;
        moveTurn = s.turn;
        intent = 'A* Dodging Shell';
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

      // Aiming & firing logic: enemy target takes priority, otherwise breach brick shortcut
      let aimAngle = self.heading;
      let fire = false;

      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy);
        aimAngle = lead.angle;
        const aimErr = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
        if (aimErr < 0.16 && shot.clear && self.fireCooldown === 0 && self.ammo > 0) {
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
        debug = {
          intentLabel: intent,
          paths: [{ points: pathPoints, style: 'planned' }],
          tiles: overlayTiles,
          markers: [
            {
              x: breachBrick ? tileToWorld(breachBrick.col, breachBrick.row, arena.tileSize).x : goalWorld.x,
              y: breachBrick ? tileToWorld(breachBrick.col, breachBrick.row, arena.tileSize).y : goalWorld.y,
              radius: 16,
              label: breachBrick ? 'BREACH' : 'GOAL',
              kind: 'target',
            },
          ],
        };
      }

      return {
        throttle: moveThrottle,
        turn: moveTurn,
        aimAngle,
        fire,
        debug,
      };
    },
  };
}

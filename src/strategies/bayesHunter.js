/**
 * Strategy 4: BayesHunter (Probabilistic Inference / Recursive Bayesian Grid Filter)
 * - Maintains a persistent occupancy belief grid over enemy locations across ticks.
 * - Updates via motion diffusion (predict), negative LOS sweeps (clear empty space),
 *   visible enemy sightings, acoustic `shot_heard` pings, `wall_broken`, and `hit_taken` cues.
 * - Fires blind predictive intercept shots at high-confidence belief peaks around corners!
 * - Mind-Ray overlay: pulsing magenta belief heatmap + intercept reticle + aim vector.
 */

import { TILE_EMPTY } from '../core/constants.js';
import { angleDiff, clamp } from '../core/action.js';
import { castRay, getTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  analyzeIncomingProjectiles,
  avoidImmediateWall,
  computeLeadAim,
  inspectShotLine,
  steerTowardAngle,
  stormMargin,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'bayes-hunter',
  name: 'BayesHunter',
  paradigm: 'Bayesian Inference',
  tagline: 'Tracks unseen foes with a recursive belief grid and fires predictive snipes.',
  color: '#e879f9',
  version: '1.0.0',
});

/**
 * Create a stateful BayesHunter strategy instance.
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createBayesHunterStrategy() {
  let cols = 24;
  let rows = 16;
  let belief = new Float32Array(cols * rows);
  let scratch = new Float32Array(cols * rows);
  let initializedGrid = false;
  let lastBlindShotTick = -999;

  /**
   * Inject a 3x3 Gaussian likelihood bump centered at (cx, cy).
   * @param {Uint8Array} tiles
   * @param {number} c0
   * @param {number} r0
   * @param {number} strength
   */
  function addGaussianEvidence(tiles, c0, r0, strength) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const c = c0 + dc;
        const r = r0 + dr;
        if (c <= 0 || c >= cols - 1 || r <= 0 || r >= rows - 1) continue;
        const idx = r * cols + c;
        if (tiles[idx] !== TILE_EMPTY) continue;
        const distSq = dc * dc + dr * dr;
        belief[idx] += strength * Math.exp(-distSq * 0.65);
      }
    }
  }

  /**
   * Reset belief uniformly across walkable tiles inside the storm.
   * @param {import('../core/constants.js').TankObservation['arena']} arena
   */
  function resetUniform(arena) {
    let count = 0;
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const idx = r * cols + c;
        if (arena.tiles[idx] === TILE_EMPTY) {
          const w = tileToWorld(c, r, arena.tileSize);
          const inStorm = stormMargin(arena, w.x, w.y) > -20;
          belief[idx] = inStorm ? 1 : 0.05;
          count += belief[idx];
        } else {
          belief[idx] = 0;
        }
      }
    }
    if (count > 0) {
      const inv = 1 / count;
      for (let i = 0; i < belief.length; i++) belief[i] *= inv;
    }
  }

  return {
    manifest: MANIFEST,

    init(config) {
      cols = config.arenaCols;
      rows = config.arenaRows;
      belief = new Float32Array(cols * rows);
      scratch = new Float32Array(cols * rows);
      initializedGrid = false;
      lastBlindShotTick = -999;
    },

    decide(obs, _rng) {
      const { self, arena, visibleEnemies, pickups, recentEvents, tick } = obs;

      if (!initializedGrid || belief.length !== arena.cols * arena.rows) {
        cols = arena.cols;
        rows = arena.rows;
        belief = new Float32Array(cols * rows);
        scratch = new Float32Array(cols * rows);
        resetUniform(arena);
        initializedGrid = true;
      }

      // 1. Predict step: diffuse probability across walkable neighbors (enemy motion model)
      scratch.fill(0);
      for (let r = 1; r < rows - 1; r++) {
        for (let c = 1; c < cols - 1; c++) {
          const idx = r * cols + c;
          const p = belief[idx];
          if (p <= 1e-7 || arena.tiles[idx] !== TILE_EMPTY) continue;

          const stay = p * 0.80;
          const spread = p * 0.05;
          scratch[idx] += stay;

          // Distribute to empty cardinal neighbors (reflect blocked flow back to self)
          const n1 = idx - 1;
          const n2 = idx + 1;
          const n3 = idx - cols;
          const n4 = idx + cols;
          if (arena.tiles[n1] === TILE_EMPTY) scratch[n1] += spread;
          else scratch[idx] += spread;
          if (arena.tiles[n2] === TILE_EMPTY) scratch[n2] += spread;
          else scratch[idx] += spread;
          if (arena.tiles[n3] === TILE_EMPTY) scratch[n3] += spread;
          else scratch[idx] += spread;
          if (arena.tiles[n4] === TILE_EMPTY) scratch[n4] += spread;
          else scratch[idx] += spread;
        }
      }

      // Swap scratch -> belief and softly downweight storm exterior
      for (let r = 1; r < rows - 1; r++) {
        for (let c = 1; c < cols - 1; c++) {
          const idx = r * cols + c;
          if (arena.tiles[idx] !== TILE_EMPTY) {
            belief[idx] = 0;
            continue;
          }
          let val = scratch[idx];
          const w = tileToWorld(c, r, arena.tileSize);
          if (stormMargin(arena, w.x, w.y) < -15) {
            val *= 0.86;
          }
          belief[idx] = val;
        }
      }

      // 2. Negative observation update: clear tiles seen empty via rotating 16-ray LOS sweep
      const rayCount = 16;
      const maxRayDist = Number.isFinite(self.radarRange)
        ? Math.min(self.radarRange, 440)
        : 440;
      const baseAngle = (tick % 4) * (Math.PI / (rayCount * 2));
      for (let i = 0; i < rayCount; i++) {
        const a = baseAngle + (i * Math.PI * 2) / rayCount;
        const ray = castRay(
          arena.tiles,
          arena.cols,
          arena.rows,
          arena.tileSize,
          self.x,
          self.y,
          a,
          maxRayDist
        );
        const steps = Math.floor(ray.dist / (arena.tileSize * 0.75));
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        for (let s = 0; s <= steps; s++) {
          const d = s * arena.tileSize * 0.75;
          const tc = Math.floor((self.x + cos * d) / arena.tileSize);
          const tr = Math.floor((self.y + sin * d) / arena.tileSize);
          if (tc > 0 && tc < cols - 1 && tr > 0 && tr < rows - 1) {
            belief[tr * cols + tc] *= 0.25;
          }
        }
      }

      // 3. Positive evidence: recent acoustic/combat events
      let sawAcousticPing = false;
      for (let i = 0; i < recentEvents.length; i++) {
        const ev = recentEvents[i];
        if (ev.tick < tick - 2) continue; // Only ingest newly arrived events once
        if (ev.type === 'shot_heard') {
          const t = worldToTile(ev.x, ev.y, arena.tileSize);
          addGaussianEvidence(arena.tiles, t.col, t.row, 0.38);
          sawAcousticPing = true;
        } else if (ev.type === 'wall_broken') {
          addGaussianEvidence(arena.tiles, ev.col, ev.row, 0.25);
        } else if (ev.type === 'hit_taken') {
          // Project belief likelihood along incoming shot line
          for (let d = 100; d <= 260; d += 80) {
            const px = self.x + Math.cos(ev.fromAngle) * d;
            const py = self.y + Math.sin(ev.fromAngle) * d;
            const t = worldToTile(px, py, arena.tileSize);
            addGaussianEvidence(arena.tiles, t.col, t.row, 0.22);
          }
        } else if (ev.type === 'tank_destroyed') {
          const t = worldToTile(ev.x, ev.y, arena.tileSize);
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const c = t.col + dc;
              const r = t.row + dr;
              if (c > 0 && c < cols - 1 && r > 0 && r < rows - 1) {
                belief[r * cols + c] *= 0.05;
              }
            }
          }
        }
      }

      // 4. Positive evidence: directly visible enemies (+ predicted short-term motion)
      let primaryEnemy = null;
      let nearestDist = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        if (e.distance < nearestDist) {
          nearestDist = e.distance;
          primaryEnemy = e;
        }
        const curTile = worldToTile(e.x, e.y, arena.tileSize);
        addGaussianEvidence(arena.tiles, curTile.col, curTile.row, 0.55);
        const predTile = worldToTile(e.x + e.vx * 0.35, e.y + e.vy * 0.35, arena.tileSize);
        addGaussianEvidence(arena.tiles, predTile.col, predTile.row, 0.45);
      }

      // 5. Normalize posterior probability distribution & locate peak
      let sum = 0;
      for (let i = 0; i < belief.length; i++) sum += belief[i];
      if (sum < 1e-6) {
        resetUniform(arena);
        sum = 1;
      } else {
        const inv = 1 / sum;
        for (let i = 0; i < belief.length; i++) belief[i] *= inv;
      }

      let peakCol = Math.floor(cols / 2);
      let peakRow = Math.floor(rows / 2);
      let peakProb = 0;
      const selfTile = worldToTile(self.x, self.y, arena.tileSize);
      for (let r = 1; r < rows - 1; r++) {
        for (let c = 1; c < cols - 1; c++) {
          const p = belief[r * cols + c];
          // Avoid picking own exact tile as peak
          if (Math.abs(c - selfTile.col) <= 1 && Math.abs(r - selfTile.row) <= 1) continue;
          if (p > peakProb) {
            peakProb = p;
            peakCol = c;
            peakRow = r;
          }
        }
      }

      const peakWorld = tileToWorld(peakCol, peakRow, arena.tileSize);

      // Movement decision: dodge shells > escape storm > grab medkit > stalk peak/enemy
      const incoming = analyzeIncomingProjectiles(obs, 0.65, 36);
      const margin = stormMargin(arena, self.x, self.y);
      let desiredAngle = Math.atan2(peakWorld.y - self.y, peakWorld.x - self.x);
      let speedScale = 0.92;
      let intentLabel = `Tracking Peak (${Math.round(clamp(peakProb * 400, 5, 99))}%)`;

      if (incoming.length > 0) {
        desiredAngle = avoidImmediateWall(
          arena,
          self,
          Math.atan2(incoming[0].perpY, incoming[0].perpX),
          32
        );
        speedScale = 1.0;
        intentLabel = 'Bayes Evasive Step';
      } else if (margin < 65) {
        desiredAngle = avoidImmediateWall(
          arena,
          self,
          Math.atan2(arena.storm.y - self.y, arena.storm.x - self.x),
          34
        );
        speedScale = 1.0;
        intentLabel = 'Storm Convergence';
      } else if (primaryEnemy) {
        // Maintain tactical stalking distance (~200px) with slight strafe
        const toEnemy = Math.atan2(primaryEnemy.y - self.y, primaryEnemy.x - self.x);
        if (primaryEnemy.distance < 155) {
          desiredAngle = avoidImmediateWall(arena, self, toEnemy + Math.PI * 0.78, 34);
        } else if (primaryEnemy.distance > 255) {
          desiredAngle = avoidImmediateWall(arena, self, toEnemy + 0.25, 34);
        } else {
          desiredAngle = avoidImmediateWall(arena, self, toEnemy + Math.PI * 0.48, 34);
        }
        intentLabel = 'Bayes Target Lock';
      } else {
        // Opportunistic nearby heal
        let nearHeal = null;
        for (let i = 0; i < pickups.length; i++) {
          const pk = pickups[i];
          if (pk.kind === 'heal' && self.hp < 75 && Math.hypot(pk.x - self.x, pk.y - self.y) < 190) {
            nearHeal = pk;
            break;
          }
        }
        if (nearHeal) {
          desiredAngle = avoidImmediateWall(
            arena,
            self,
            Math.atan2(nearHeal.y - self.y, nearHeal.x - self.x),
            34
          );
          intentLabel = 'Bayes Medkit Detour';
        } else {
          desiredAngle = avoidImmediateWall(arena, self, desiredAngle, 34);
          if (sawAcousticPing) intentLabel = 'Acoustic Ping Lock';
        }
      }

      const steer = steerTowardAngle(self.heading, desiredAngle, speedScale, true);

      // Aiming & firing: visible target OR blind predictive snipe at concentrated belief peak
      let aimAngle = Math.atan2(peakWorld.y - self.y, peakWorld.x - self.x);
      let interceptX = peakWorld.x;
      let interceptY = peakWorld.y;
      let fire = false;

      if (primaryEnemy) {
        const lead = computeLeadAim(self, primaryEnemy);
        aimAngle = lead.angle;
        interceptX = lead.interceptX;
        interceptY = lead.interceptY;
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
        if (err < 0.16 && !shot.blockedBySteel && self.fireCooldown === 0 && self.ammo > 0) {
          fire = true;
        }
      } else if (peakProb > 0.032 && tick - lastBlindShotTick >= 26 && self.ammo >= 2) {
        // Blind predictive shot at unobserved posterior peak (including through brick!)
        const peakDist = Math.hypot(peakWorld.x - self.x, peakWorld.y - self.y);
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        const shot = inspectShotLine(arena, self, self.turretAngle, peakDist);
        if (
          peakDist < 360 &&
          err < 0.15 &&
          !shot.blockedBySteel &&
          self.fireCooldown === 0
        ) {
          fire = true;
          lastBlindShotTick = tick;
          intentLabel = 'Blind Predictive Snipe';
        }
      }

      /** @type {import('../core/constants.js').MindRayOverlay | undefined} */
      let debug;
      if (obs.collectDebug) {
        const invPeak = peakProb > 1e-6 ? 1 / peakProb : 1;
        /** @type {{ col: number, row: number, weight: number, kind: 'belief' }[]} */
        const overlayTiles = [];
        for (let r = 1; r < rows - 1; r++) {
          for (let c = 1; c < cols - 1; c++) {
            const p = belief[r * cols + c];
            const rel = p * invPeak;
            if (rel >= 0.16) {
              overlayTiles.push({
                col: c,
                row: r,
                weight: Number(clamp(rel, 0, 1).toFixed(2)),
                kind: 'belief',
              });
            }
          }
        }
        // Keep top 48 brightest cells so overlay stays fast & clean
        if (overlayTiles.length > 48) {
          overlayTiles.sort((a, b) => b.weight - a.weight);
          overlayTiles.length = 48;
        }

        const pct = Math.round(clamp(peakProb * 400, 5, 99));
        debug = {
          intentLabel,
          tiles: overlayTiles,
          markers: [
            {
              x: interceptX,
              y: interceptY,
              radius: 18,
              label: primaryEnemy ? 'INTERCEPT' : `P=${pct}%`,
              kind: 'intercept',
            },
          ],
          vectors: [
            {
              x: self.x,
              y: self.y,
              dx: Math.cos(aimAngle) * 65,
              dy: Math.sin(aimAngle) * 65,
              kind: 'aim',
            },
          ],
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

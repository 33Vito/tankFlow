/**
 * Strategy 4: BayesHunter — PHANTOM ORACLE (Bayesian Inference -> Stealth Phase-Rail Sniper)
 * - Maintains a persistent recursive Bayesian occupancy belief grid across ticks.
 * - Updates via motion diffusion, negative LOS sweeps, visible sightings, acoustic cues,
 *   and 100%-confidence Sonar EMP pings piercing fog & walls!
 * - Signature Weapon (Phase Rail-Beam): 10-tick charge telegraph -> instantaneous 560px
 *   hitscan beam piercing 1 brick tile (36 dmg / 27 dmg through brick) and multiple tanks!
 * - Special Ability (Sonar EMP Ping): 420px fog-piercing reveal + 180px EMP slow & interrupt.
 * - Mind-Ray overlay: pulsing magenta belief heatmap + wall-piercing 'beam' sightline
 *   labeled P=XX% BLIND SNIPE + 'sonar' ring.
 */

import { angleDiff, clamp } from '../core/action.js';
import { castRay, isSolidTile, tileToWorld, worldToTile } from '../core/maps.js';
import {
  analyzeHazardThreats,
  analyzeIncomingProjectiles,
  avoidImmediateWall,
  computeLeadAim,
  evaluatePickupValue,
  findModeObjective,
  findNavWaypoint,
  inspectRailLine,
  inspectShotLine,
  steerTowardAngle,
  stormMargin,
} from './common.js';

/** @type {Readonly<import('../core/constants.js').StrategyManifest>} */
export const MANIFEST = Object.freeze({
  id: 'bayes-hunter',
  name: 'BayesHunter',
  paradigm: 'Bayesian Inference',
  tagline: 'Phantom Oracle: recursive belief filter with wall-piercing Phase Rail-Beam and Sonar EMP.',
  color: '#FF0099',
  version: '2.0.0',
});

/**
 * Create a stateful BayesHunter (Phantom Oracle) strategy instance.
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createBayesHunterStrategy() {
  let cols = 24;
  let rows = 16;
  let belief = new Float32Array(cols * rows);
  let scratch = new Float32Array(cols * rows);
  let initializedGrid = false;
  let lastBlindShotTick = -999;

  function addGaussianEvidence(tiles, c0, r0, strength, spreadFactor = 0.65) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const c = c0 + dc;
        const r = r0 + dr;
        if (c <= 0 || c >= cols - 1 || r <= 0 || r >= rows - 1) continue;
        const idx = r * cols + c;
        if (isSolidTile(tiles[idx])) continue;
        const distSq = dc * dc + dr * dr;
        belief[idx] += strength * Math.exp(-distSq * spreadFactor);
      }
    }
  }

  function resetUniform(arena) {
    let count = 0;
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const idx = r * cols + c;
        if (!isSolidTile(arena.tiles[idx])) {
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
      const isRail = self.weaponId === 'laser';
      const modeObj = findModeObjective(obs);
      const navObj = modeObj ? findNavWaypoint(arena, self.x, self.y, modeObj.x, modeObj.y) : null;

      if (!initializedGrid || belief.length !== arena.cols * arena.rows) {
        cols = arena.cols;
        rows = arena.rows;
        belief = new Float32Array(cols * rows);
        scratch = new Float32Array(cols * rows);
        resetUniform(arena);
        initializedGrid = true;
      }

      // 1. Predict step: diffuse probability across walkable (non-solid) neighbors
      scratch.fill(0);
      for (let r = 1; r < rows - 1; r++) {
        for (let c = 1; c < cols - 1; c++) {
          const idx = r * cols + c;
          const p = belief[idx];
          if (p <= 1e-7 || isSolidTile(arena.tiles[idx])) continue;

          const stay = p * 0.8;
          const spread = p * 0.05;
          scratch[idx] += stay;

          const n1 = idx - 1;
          const n2 = idx + 1;
          const n3 = idx - cols;
          const n4 = idx + cols;
          if (!isSolidTile(arena.tiles[n1])) scratch[n1] += spread;
          else scratch[idx] += spread;
          if (!isSolidTile(arena.tiles[n2])) scratch[n2] += spread;
          else scratch[idx] += spread;
          if (!isSolidTile(arena.tiles[n3])) scratch[n3] += spread;
          else scratch[idx] += spread;
          if (!isSolidTile(arena.tiles[n4])) scratch[n4] += spread;
          else scratch[idx] += spread;
        }
      }

      for (let r = 1; r < rows - 1; r++) {
        for (let c = 1; c < cols - 1; c++) {
          const idx = r * cols + c;
          if (isSolidTile(arena.tiles[idx])) {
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

      // 2. Negative observation update: clear empty tiles via 16-ray LOS sweep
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

      // 3. Positive evidence: Sonar EMP pings (100% fog-piercing spikes!) & acoustic cues
      let sawAcousticPing = false;
      let sawSonarPing = false;
      for (let i = 0; i < recentEvents.length; i++) {
        const ev = recentEvents[i];
        if (ev.tick < tick - 2) continue;
        if (ev.type === 'sonar_ping') {
          const t = worldToTile(ev.x, ev.y, arena.tileSize);
          addGaussianEvidence(arena.tiles, t.col, t.row, 1.8, 1.4);
          sawSonarPing = true;
        } else if (ev.type === 'shot_heard') {
          const t = worldToTile(ev.x, ev.y, arena.tileSize);
          addGaussianEvidence(arena.tiles, t.col, t.row, 0.38);
          sawAcousticPing = true;
        } else if (ev.type === 'wall_broken') {
          addGaussianEvidence(arena.tiles, ev.col, ev.row, 0.25);
        } else if (ev.type === 'hit_taken') {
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

      // Subtle mode prior (enemies gravitate to KOTH hill / CTF core)
      if (obs.mode && obs.mode.id === 'koth' && obs.mode.hill && tick % 15 === 0) {
        const ht = worldToTile(obs.mode.hill.x, obs.mode.hill.y, arena.tileSize);
        addGaussianEvidence(arena.tiles, ht.col, ht.row, 0.05, 0.35);
      }

      // 4. Positive evidence: visible enemies
      let primaryEnemy = null;
      let nearestDist = Infinity;
      for (let i = 0; i < visibleEnemies.length; i++) {
        const e = visibleEnemies[i];
        const effDist = e.distance - (e.carryingCore ? 140 : 0) - (e.isBoss ? 80 : 0);
        if (effDist < nearestDist) {
          nearestDist = effDist;
          primaryEnemy = e;
        }
        const curTile = worldToTile(e.x, e.y, arena.tileSize);
        addGaussianEvidence(arena.tiles, curTile.col, curTile.row, 0.55);
        const predTile = worldToTile(e.x + e.vx * 0.35, e.y + e.vy * 0.35, arena.tileSize);
        addGaussianEvidence(arena.tiles, predTile.col, predTile.row, 0.45);
      }

      // 5. Normalize posterior & locate peak
      let sum = 0;
      for (let i = 0; i < belief.length; i++) sum += belief[i];
      if (sum < 1e-6) {
        resetUniform(arena);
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
          if (Math.abs(c - selfTile.col) <= 1 && Math.abs(r - selfTile.row) <= 1) continue;
          if (p > peakProb) {
            peakProb = p;
            peakCol = c;
            peakRow = r;
          }
        }
      }
      const peakWorld = tileToWorld(peakCol, peakRow, arena.tileSize);

      // Movement: dodge bullets/hazards -> storm -> high-urgency mode objective -> sniper kiting
      const incoming = analyzeIncomingProjectiles(obs, 0.65, 36);
      const haz = analyzeHazardThreats(obs);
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
      } else if (haz.urgency > 0.45) {
        desiredAngle = avoidImmediateWall(arena, self, Math.atan2(haz.escapeY, haz.escapeX), 32);
        speedScale = 1.0;
        intentLabel = 'Bayes Hazard Dodge';
      } else if (margin < 65) {
        desiredAngle = avoidImmediateWall(
          arena,
          self,
          Math.atan2(arena.storm.y - self.y, arena.storm.x - self.x),
          34
        );
        speedScale = 1.0;
        intentLabel = 'Storm Convergence';
      } else if (modeObj && navObj && (modeObj.urgency >= 0.72 || self.carryingCore)) {
        const dHill =
          obs.mode?.id === 'koth' && obs.mode.hill
            ? Math.hypot(obs.mode.hill.x - self.x, obs.mode.hill.y - self.y)
            : Infinity;
        if (modeObj.kind === 'koth_hill' && obs.mode?.hill && dHill < obs.mode.hill.radius * 0.72) {
          // Hold and strafe gently inside KOTH hill rim instead of kiting off the objective!
          const toHill = Math.atan2(obs.mode.hill.y - self.y, obs.mode.hill.x - self.x);
          desiredAngle = avoidImmediateWall(arena, self, toHill + Math.PI * 0.45, 30);
          speedScale = 0.65;
        } else {
          desiredAngle = avoidImmediateWall(
            arena,
            self,
            Math.atan2(navObj.y - self.y, navObj.x - self.x),
            34
          );
        }
        intentLabel = `Oracle ${modeObj.label}`;
      } else if (primaryEnemy) {
        // Phantom Oracle prefers long sniper range (~260-360px) to punish slow targets!
        const toEnemy = Math.atan2(primaryEnemy.y - self.y, primaryEnemy.x - self.x);
        const minRange = isRail ? 235 : 155;
        const maxRange = isRail ? 380 : 255;
        if (primaryEnemy.distance < minRange) {
          desiredAngle = avoidImmediateWall(arena, self, toEnemy + Math.PI * 0.82, 34);
        } else if (primaryEnemy.distance > maxRange) {
          desiredAngle = avoidImmediateWall(arena, self, toEnemy + 0.2, 34);
        } else {
          desiredAngle = avoidImmediateWall(arena, self, toEnemy + Math.PI * 0.48, 34);
        }
        intentLabel = self.chargeProgress > 0 ? 'RAIL CHARGE LOCK' : 'Oracle Target Lock';
      } else {
        let bestPk = null;
        let bestPkScore = 40;
        for (let i = 0; i < pickups.length; i++) {
          const pk = pickups[i];
          const d = Math.hypot(pk.x - self.x, pk.y - self.y);
          const sc = evaluatePickupValue(self, pk) - d * 0.3;
          if (sc > bestPkScore) {
            bestPkScore = sc;
            bestPk = pk;
          }
        }
        if (bestPk) {
          desiredAngle = avoidImmediateWall(
            arena,
            self,
            Math.atan2(bestPk.y - self.y, bestPk.x - self.x),
            34
          );
          intentLabel = `Oracle Seeking ${bestPk.kind.toUpperCase()}`;
        } else {
          desiredAngle = avoidImmediateWall(arena, self, desiredAngle, 34);
          if (sawSonarPing) intentLabel = 'SONAR LOCK-ON!';
          else if (sawAcousticPing) intentLabel = 'Acoustic Ping Lock';
        }
      }

      const steer = steerTowardAngle(self.heading, desiredAngle, speedScale, true);

      // Special Ability: Sonar EMP Ping (close defensive EMP OR fog-piercing radar pulse!)
      let useSpecial = false;
      const closeRusher = primaryEnemy && primaryEnemy.distance <= 178;
      const needSonarSweep = visibleEnemies.length === 0 && tick > 25 && peakProb < 0.065;
      if (self.specialId === 'sonar-emp' && self.specialCooldown === 0) {
        if (closeRusher || needSonarSweep) {
          useSpecial = true;
          intentLabel = closeRusher ? 'SONAR EMP BLAST!' : 'SONAR FOG SWEEP!';
        }
      }

      // Aiming & Phase Rail-Beam Firing (with 1-brick piercing & blind posterior snipes!)
      let aimAngle = Math.atan2(peakWorld.y - self.y, peakWorld.x - self.x);
      let interceptX = peakWorld.x;
      let interceptY = peakWorld.y;
      let fire = false;
      let railCheck = null;
      let isBlindSnipe = false;

      if (primaryEnemy) {
        if (isRail) {
          // Account for locked charge window lead (tracks first 6t, locks final 4t)
          const px = primaryEnemy.x + primaryEnemy.vx * 0.18;
          const py = primaryEnemy.y + primaryEnemy.vy * 0.18;
          aimAngle = Math.atan2(py - self.y, px - self.x);
          interceptX = px;
          interceptY = py;
          const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
          railCheck = inspectRailLine(arena, self, self.turretAngle, primaryEnemy.distance);
          if (
            err < 0.14 &&
            railCheck.clear &&
            !railCheck.blockedBySteel &&
            primaryEnemy.distance <= 550 &&
            self.fireCooldown === 0 &&
            self.ammo > 0
          ) {
            fire = true;
          }
        } else {
          const lead = computeLeadAim(self, primaryEnemy);
          aimAngle = lead.angle;
          interceptX = lead.interceptX;
          interceptY = lead.interceptY;
          const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
          const shot = inspectShotLine(arena, self, self.turretAngle, primaryEnemy.distance);
          if (err < 0.16 && !shot.blockedBySteel && self.fireCooldown === 0 && self.ammo > 0) {
            fire = true;
          }
        }
      } else if (
        (peakProb > 0.028 || sawSonarPing) &&
        tick - lastBlindShotTick >= 24 &&
        self.ammo >= 1
      ) {
        const peakDist = Math.hypot(peakWorld.x - self.x, peakWorld.y - self.y);
        const err = Math.abs(angleDiff(self.turretAngle, aimAngle));
        railCheck = isRail
          ? inspectRailLine(arena, self, self.turretAngle, peakDist)
          : inspectShotLine(arena, self, self.turretAngle, peakDist);
        const maxBlindRange = isRail ? 530 : 360;
        if (
          peakDist < maxBlindRange &&
          err < 0.15 &&
          !railCheck.blockedBySteel &&
          self.fireCooldown === 0
        ) {
          fire = true;
          isBlindSnipe = true;
          lastBlindShotTick = tick;
          intentLabel = railCheck.piercedBrick ? 'BLIND THROUGH-BRICK SNIPE!' : 'Blind Predictive Snipe';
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
        if (overlayTiles.length > 48) {
          overlayTiles.sort((a, b) => b.weight - a.weight);
          overlayTiles.length = 48;
        }

        const pct = Math.round(clamp(peakProb * 400, 5, 99));
        const paths = [];
        if (isRail) {
          const line =
            railCheck || inspectRailLine(arena, self, aimAngle, Math.min(540, Math.hypot(interceptX - self.x, interceptY - self.y)));
          paths.push({
            points: [
              { x: self.x, y: self.y },
              { x: line.endX, y: line.endY },
            ],
            style: /** @type {'beam'} */ ('beam'),
          });
        }

        const rings = [];
        if (self.specialId === 'sonar-emp' && (useSpecial || closeRusher)) {
          rings.push({
            x: self.x,
            y: self.y,
            radius: closeRusher ? 180 : 420,
            kind: /** @type {'sonar'} */ ('sonar'),
            label: closeRusher ? 'EMP 180px' : 'SONAR 420px',
          });
        }

        debug = {
          intentLabel,
          tiles: overlayTiles,
          paths: paths.length > 0 ? paths : undefined,
          rings: rings.length > 0 ? rings : undefined,
          markers: [
            {
              x: interceptX,
              y: interceptY,
              radius: 18,
              label: primaryEnemy
                ? self.chargeProgress > 0
                  ? `RAIL ${Math.round(self.chargeProgress * 100)}%`
                  : 'INTERCEPT'
                : isBlindSnipe || (railCheck && railCheck.piercedBrick)
                  ? `P=${pct}% BLIND SNIPE`
                  : `P=${pct}%`,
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
        useSpecial,
        debug,
      };
    },
  };
}

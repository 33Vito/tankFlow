/**
 * Rolling deterministic 64-bit state hash (dual 32-bit FNV-1a / Murmur mix).
 * Computes a repeatable 16-char hex digest across ALL dynamic quantized world state:
 * tanks, shields/buffs, projectiles, mortars, mines, decoys, beams, pickups, meteors,
 * mode state, storm, and arena tiles/brickHp.
 * Deliberately excludes MindRayOverlay / debug fields to guarantee overlay parity.
 */

import { hashString32 } from './prng.js';

const INIT_H1 = 0x811c9dc5;
const INIT_H2 = 0x9e3779b9;

/**
 * Quantize a finite number to integer precision.
 * @param {number} value
 * @param {number} scale
 * @returns {number}
 */
function quantize(value, scale) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * scale) | 0;
}

/**
 * Create a rolling state hasher that accumulates tick-by-tick state digests.
 */
export function createStateHasher() {
  let h1 = INIT_H1 >>> 0;
  let h2 = INIT_H2 >>> 0;

  /**
   * Mix one 32-bit integer into both accumulators.
   * @param {number} v
   */
  function mix(v) {
    const x = v | 0;
    h1 ^= x;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= x ^ (h1 >>> 16);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
  }

  /**
   * Feed the current canonical world state into the rolling hash.
   * @param {any} state
   * @returns {string} 16-char lowercase hex hash
   */
  function update(state) {
    mix(state.tick);
    mix(quantize(state.storm.x, 100));
    mix(quantize(state.storm.y, 100));
    mix(quantize(state.storm.radius, 100));

    // Tanks
    mix(state.tanks.length);
    for (let i = 0; i < state.tanks.length; i++) {
      const t = state.tanks[i];
      mix(hashString32(t.id));
      mix(t.alive ? 1 : 0);
      mix(quantize(t.x, 1000));
      mix(quantize(t.y, 1000));
      mix(quantize(t.vx, 1000));
      mix(quantize(t.vy, 1000));
      mix(quantize(t.heading, 10000));
      mix(quantize(t.turretAngle, 10000));
      mix(quantize(t.radius || 14, 100));
      mix(quantize(t.hp, 100));
      mix(quantize(t.shield || 0, 100));
      mix(t.ammo | 0);
      mix(t.fireCooldown | 0);
      mix((t.specialCooldown || 0) | 0);
      mix((t.chargeTicksLeft || 0) | 0);
      mix((t.overchargeTicks || 0) | 0);
      mix((t.hasteTicks || 0) | 0);
      mix((t.empTicks || 0) | 0);
      mix((t.ramTicks || 0) | 0);
      mix((t.spawnShieldTicks || 0) | 0);
      mix((t.portalCooldown || 0) | 0);
      mix(t.kills | 0);
      mix((t.score || 0) | 0);
      mix((t.captures || 0) | 0);
      mix(Number.isFinite(t.lives) ? t.lives | 0 : 999);
      mix(t.carryingCore ? hashString32(t.carryingCore) : 0);
      mix(quantize(t.damageDealt, 100));
    }

    // Projectiles
    mix(state.projectiles.length);
    for (let i = 0; i < state.projectiles.length; i++) {
      const p = state.projectiles[i];
      mix(p.id | 0);
      mix(hashString32(p.ownerId));
      mix(hashString32(p.kind || 'standard'));
      mix(quantize(p.x, 1000));
      mix(quantize(p.y, 1000));
      mix(quantize(p.vx, 1000));
      mix(quantize(p.vy, 1000));
      mix(p.ttl | 0);
      mix((p.bouncesLeft || 0) | 0);
      mix((p.bounceCount || 0) | 0);
      mix(p.deflected ? 1 : 0);
      mix(quantize(p.damage, 100));
    }

    // In-flight Mortars
    const mortars = state.mortars || [];
    mix(mortars.length);
    for (let i = 0; i < mortars.length; i++) {
      const m = mortars[i];
      mix(m.id | 0);
      mix(hashString32(m.ownerId));
      mix(quantize(m.targetX, 100));
      mix(quantize(m.targetY, 100));
      mix(m.ticksLeft | 0);
    }

    // Deployed Mines
    const mines = state.mines || [];
    mix(mines.length);
    for (let i = 0; i < mines.length; i++) {
      const mn = mines[i];
      mix(mn.id | 0);
      mix(hashString32(mn.ownerId));
      mix(quantize(mn.x, 100));
      mix(quantize(mn.y, 100));
      mix((mn.armTicksLeft || 0) | 0);
      mix(mn.ttl | 0);
    }

    // Active Decoys
    const decoys = state.decoys || [];
    mix(decoys.length);
    for (let i = 0; i < decoys.length; i++) {
      const d = decoys[i];
      mix(d.id | 0);
      mix(hashString32(d.ownerId));
      mix(quantize(d.x, 100));
      mix(quantize(d.y, 100));
      mix(quantize(d.heading, 1000));
      mix(d.ttl | 0);
    }

    // Active Rail-Beams
    const beams = state.beams || [];
    mix(beams.length);
    for (let i = 0; i < beams.length; i++) {
      const b = beams[i];
      mix(b.id | 0);
      mix(quantize(b.x1, 100));
      mix(quantize(b.y1, 100));
      mix(b.ttl | 0);
    }

    // Pickups
    mix(state.pickups.length);
    for (let i = 0; i < state.pickups.length; i++) {
      const pk = state.pickups[i];
      mix(pk.id | 0);
      mix(hashString32(pk.kind));
      mix(quantize(pk.x, 100));
      mix(quantize(pk.y, 100));
    }

    // Mutator Meteors & Conveyor Direction
    const meteors = state.meteors || [];
    mix(meteors.length);
    for (let i = 0; i < meteors.length; i++) {
      const mt = meteors[i];
      mix(mt.id | 0);
      mix(quantize(mt.x, 100));
      mix(quantize(mt.y, 100));
      mix(mt.ticksLeft | 0);
    }
    mix(state.conveyorReversed ? 1 : 0);

    // Mode-specific dynamic state
    const ms = state.modeState;
    if (ms) {
      mix(hashString32(ms.id || 'ffa'));
      if (ms.id === 'koth' && ms.hill) {
        mix(ms.hillIndex | 0);
        mix(quantize(ms.hill.x, 10));
        mix(quantize(ms.hill.y, 10));
        mix(ms.hill.ownerId ? hashString32(ms.hill.ownerId) : 0);
        mix(ms.hill.contested ? 1 : 0);
      } else if (ms.id === 'ctf' && ms.cores) {
        mix((ms.teamScores?.cyan || 0) | 0);
        mix((ms.teamScores?.crimson || 0) | 0);
        for (let i = 0; i < ms.cores.length; i++) {
          const c = ms.cores[i];
          mix(quantize(c.x, 100));
          mix(quantize(c.y, 100));
          mix(hashString32(c.state));
          mix((c.dropTicksLeft || 0) | 0);
        }
      } else if (ms.id === 'battle-royale') {
        mix((ms.stormPhase || 0) | 0);
        const drops = ms.supplyDrops || [];
        mix(drops.length);
        for (let i = 0; i < drops.length; i++) {
          mix(drops[i].id | 0);
          mix(drops[i].ticksLeft | 0);
        }
      } else if (ms.id === 'boss-raid') {
        mix((ms.bossPhase || 1) | 0);
        mix((ms.novaCooldown || 0) | 0);
      }
    }

    // Arena tiles & brickHp (4 bytes packed per mix)
    const { tiles, brickHp } = state.arena;
    for (let i = 0; i < tiles.length; i += 4) {
      const word =
        (tiles[i] || 0) |
        ((tiles[i + 1] || 0) << 8) |
        ((tiles[i + 2] || 0) << 16) |
        ((tiles[i + 3] || 0) << 24);
      mix(word);
    }
    for (let i = 0; i < brickHp.length; i += 4) {
      const word =
        (brickHp[i] || 0) |
        ((brickHp[i + 1] || 0) << 8) |
        ((brickHp[i + 2] || 0) << 16) |
        ((brickHp[i + 3] || 0) << 24);
      mix(word);
    }

    return digest();
  }

  /**
   * Current 16-char hex digest.
   * @returns {string}
   */
  function digest() {
    return (
      (h1 >>> 0).toString(16).padStart(8, '0') +
      (h2 >>> 0).toString(16).padStart(8, '0')
    );
  }

  function save() {
    return { h1: h1 >>> 0, h2: h2 >>> 0 };
  }

  function restore(saved) {
    h1 = saved.h1 >>> 0;
    h2 = saved.h2 >>> 0;
  }

  return { update, digest, save, restore };
}

/**
 * Rolling deterministic 64-bit state hash (dual 32-bit FNV-1a / Murmur mix).
 * Computes a repeatable 16-char hex digest across quantized world state.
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
    h2 ^= (x ^ (h1 >>> 16));
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
  }

  /**
   * Feed the current canonical world state into the rolling hash.
   * @param {object} state
   * @param {number} state.tick
   * @param {{ x: number, y: number, radius: number }} state.storm
   * @param {readonly {
   *   id: string, alive: boolean, x: number, y: number, vx: number, vy: number,
   *   heading: number, turretAngle: number, hp: number, ammo: number,
   *   fireCooldown: number, overchargeTicks: number, kills: number, damageDealt: number
   * }[]} state.tanks
   * @param {readonly {
   *   id: number, ownerId: string, x: number, y: number, vx: number, vy: number,
   *   ttl: number, damage: number
   * }[]} state.projectiles
   * @param {readonly { id: number, kind: string, x: number, y: number }[]} state.pickups
   * @param {{ tiles: Uint8Array, brickHp: Uint8Array }} state.arena
   * @returns {string} 16-char lowercase hex hash
   */
  function update(state) {
    mix(state.tick);
    mix(quantize(state.storm.x, 100));
    mix(quantize(state.storm.y, 100));
    mix(quantize(state.storm.radius, 100));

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
      mix(quantize(t.hp, 100));
      mix(t.ammo | 0);
      mix(t.fireCooldown | 0);
      mix(t.overchargeTicks | 0);
      mix(t.kills | 0);
      mix(quantize(t.damageDealt, 100));
    }

    mix(state.projectiles.length);
    for (let i = 0; i < state.projectiles.length; i++) {
      const p = state.projectiles[i];
      mix(p.id | 0);
      mix(hashString32(p.ownerId));
      mix(quantize(p.x, 1000));
      mix(quantize(p.y, 1000));
      mix(quantize(p.vx, 1000));
      mix(quantize(p.vy, 1000));
      mix(p.ttl | 0);
      mix(quantize(p.damage, 100));
    }

    mix(state.pickups.length);
    for (let i = 0; i < state.pickups.length; i++) {
      const pk = state.pickups[i];
      mix(pk.id | 0);
      mix(pk.kind === 'heal' ? 1 : 2);
      mix(quantize(pk.x, 100));
      mix(quantize(pk.y, 100));
    }

    const { tiles, brickHp } = state.arena;
    // Pack 4 bytes at a time for speed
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

  /**
   * Snapshot internal hasher words (for keyframe restore).
   * @returns {{ h1: number, h2: number }}
   */
  function save() {
    return { h1: h1 >>> 0, h2: h2 >>> 0 };
  }

  /**
   * Restore internal hasher words from a keyframe snapshot.
   * @param {{ h1: number, h2: number }} saved
   */
  function restore(saved) {
    h1 = saved.h1 >>> 0;
    h2 = saved.h2 >>> 0;
  }

  return { update, digest, save, restore };
}

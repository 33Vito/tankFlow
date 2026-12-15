/**
 * Data-driven Mutator Registry & deterministic World Event steppers for tankFlow: OVERDRIVE.
 * Supports all 7 stackable mutators + World Surges + deterministic Chaos Roll.
 * All randomness strictly isolated on the '__mutators__' PRNG stream.
 * Zero DOM dependencies.
 */

import {
  BRICK_MAX_HP,
  TILE_BRICK,
  TILE_EMPTY,
  TILE_LAVA,
} from './constants.js';
import { deriveRng } from './prng.js';
import { isSolidTile, tileToWorld } from './maps.js';
import { pickPowerupKind } from './powerups.js';

/**
 * @typedef {object} MutatorMeta
 * @property {string} id
 * @property {string} name
 * @property {string} shortLabel
 * @property {string} description
 * @property {string} color
 */

/** @type {Readonly<Record<string, Readonly<MutatorMeta>>>} */
export const MUTATOR_REGISTRY = Object.freeze({
  'low-gravity-shells': Object.freeze({
    id: 'low-gravity-shells',
    name: 'Low-G Ricochet',
    shortLabel: 'LOW-G',
    description: 'Non-beam projectiles move 0.72x speed, gain +2 wall bounces, sinusoidal drift, and 1.5x TTL.',
    color: '#00F5FF',
  }),
  'hyper-turbo': Object.freeze({
    id: 'hyper-turbo',
    name: '2x Overdrive',
    shortLabel: 'TURBO',
    description: 'Tank speed 1.5x, turn/turret 1.4x, projectile speed 1.35x, cooldowns 0.75x.',
    color: '#39FF14',
  }),
  'dense-fog': Object.freeze({
    id: 'dense-fog',
    name: 'Blackout Radar',
    shortLabel: 'BLACKOUT',
    description: 'Forces tight 210px radar radius on any map.',
    color: '#BF00FF',
  }),
  'meteor-shower': Object.freeze({
    id: 'meteor-shower',
    name: 'Orbital Meteors',
    shortLabel: 'METEORS',
    description: 'Every 5s, 2-4 telegraphed orbital meteors detonate for 40 AoE damage, shatter bricks, and leave magma scorch.',
    color: '#FF3D00',
  }),
  'ammo-frenzy': Object.freeze({
    id: 'ammo-frenzy',
    name: 'Ammo Frenzy',
    shortLabel: 'FRENZY',
    description: '3x ammo regen, 0.5x fire cooldowns, 0.6x special ability cooldowns.',
    color: '#FFD700',
  }),
  'glass-cannon': Object.freeze({
    id: 'glass-cannon',
    name: 'Glass Cannon',
    shortLabel: 'GLASS',
    description: 'All tanks start at 50% max HP and deal 1.5x weapon damage.',
    color: '#FF0099',
  }),
  'parity-classic': Object.freeze({
    id: 'parity-classic',
    name: 'Classic Parity',
    shortLabel: 'CLASSIC',
    description: 'Overrides all tanks to identical Round 1 baseline stats (r=14, 100 HP, standard cannon, no specials).',
    color: '#94a3b8',
  }),
  'world-surges': Object.freeze({
    id: 'world-surges',
    name: 'World Surges',
    shortLabel: 'SURGES',
    description: 'At 15s, 30s, and 45s triggers arena-wide twists: Supply Rain, Conveyor Reversal, Global EMP, or Meteor Salvo.',
    color: '#FF6A00',
  }),
});

export const MUTATOR_IDS = Object.freeze(Object.keys(MUTATOR_REGISTRY));

export const CHAOS_POOL = Object.freeze([
  'low-gravity-shells',
  'hyper-turbo',
  'dense-fog',
  'meteor-shower',
  'ammo-frenzy',
  'glass-cannon',
]);

export const METEOR_INTERVAL_TICKS = 150;
export const METEOR_TELEGRAPH_TICKS = 45;
export const METEOR_BLAST_RADIUS = 52;
export const METEOR_DAMAGE = 40;
export const METEOR_LAVA_SCORCH_TICKS = 120;
export const WORLD_SURGE_TICKS = Object.freeze([450, 900, 1350]);

/**
 * Normalize and deterministically resolve active mutators (expanding 'chaos-roll' if present).
 * @param {string | number} seed
 * @param {readonly string[] | string | undefined} rawMutators
 * @param {{ parityMode?: boolean, chaosRoll?: boolean }} [options]
 * @returns {string[]} canonically sorted deduplicated mutator IDs
 */
export function resolveActiveMutators(seed, rawMutators, options = {}) {
  /** @type {Set<string>} */
  const set = new Set();
  let wantChaos = Boolean(options.chaosRoll);

  if (options.parityMode) {
    set.add('parity-classic');
  }

  const list = Array.isArray(rawMutators)
    ? rawMutators
    : typeof rawMutators === 'string'
      ? rawMutators.split(',')
      : [];

  for (let i = 0; i < list.length; i++) {
    const id = String(list[i] || '').trim().toLowerCase();
    if (!id) continue;
    if (id === 'chaos-roll' || id === 'chaos') {
      wantChaos = true;
    } else if (id === 'classic' || id === 'parity') {
      set.add('parity-classic');
    } else if (MUTATOR_REGISTRY[id]) {
      set.add(id);
    }
  }

  if (wantChaos) {
    const rng = deriveRng(seed, '__mutators__', 0);
    const picked = rng.shuffle(CHAOS_POOL).slice(0, 2);
    for (let i = 0; i < picked.length; i++) {
      set.add(picked[i]);
    }
    set.add('world-surges');
  }

  return Array.from(set).sort();
}

/**
 * Aggregate numeric rule modifiers from active mutator IDs.
 * @param {readonly string[]} activeIds
 */
export function computeMutatorModifiers(activeIds) {
  const active = new Set(activeIds || []);
  const mods = {
    activeIds: Array.from(active).sort(),
    speedScale: 1,
    turnScale: 1,
    turretScale: 1,
    projSpeedScale: 1,
    projTtlScale: 1,
    extraBounces: 0,
    lowGravWave: false,
    cooldownScale: 1,
    ammoRegenScale: 1,
    specialCooldownScale: 1,
    hpScale: 1,
    damageScale: 1,
    forcedFogRadius: Infinity,
    meteorShower: false,
    worldSurges: false,
    parityClassic: false,
  };

  if (active.has('low-gravity-shells')) {
    mods.projSpeedScale *= 0.72;
    mods.extraBounces += 2;
    mods.projTtlScale *= 1.5;
    mods.lowGravWave = true;
  }
  if (active.has('hyper-turbo')) {
    mods.speedScale *= 1.5;
    mods.turnScale *= 1.4;
    mods.turretScale *= 1.4;
    mods.projSpeedScale *= 1.35;
    mods.cooldownScale *= 0.75;
  }
  if (active.has('dense-fog')) {
    mods.forcedFogRadius = 210;
  }
  if (active.has('meteor-shower')) {
    mods.meteorShower = true;
  }
  if (active.has('ammo-frenzy')) {
    mods.ammoRegenScale *= 3.0;
    mods.cooldownScale *= 0.5;
    mods.specialCooldownScale *= 0.6;
  }
  if (active.has('glass-cannon')) {
    mods.hpScale *= 0.5;
    mods.damageScale *= 1.5;
  }
  if (active.has('parity-classic')) {
    mods.parityClassic = true;
  }
  if (active.has('world-surges')) {
    mods.worldSurges = true;
  }

  return Object.freeze(mods);
}

/**
 * Apply chassis-level mutator scaling (Hyper-Turbo, Ammo Frenzy, Glass Cannon) to an archetype spec.
 * @param {import('./archetypes.js').TankArchetype} archetype
 * @param {ReturnType<typeof computeMutatorModifiers>} mods
 */
export function applyChassisMutators(archetype, mods) {
  return {
    ...archetype,
    maxHp: Math.max(10, Math.round(archetype.maxHp * mods.hpScale)),
    maxSpeed: archetype.maxSpeed * mods.speedScale,
    turnRate: archetype.turnRate * mods.turnScale,
    turretRate: archetype.turretRate * mods.turretScale,
    fireCooldown: Math.max(2, Math.round(archetype.fireCooldown * mods.cooldownScale)),
    ammoRegenTicks: Math.max(3, Math.round(archetype.ammoRegenTicks / mods.ammoRegenScale)),
    specialCooldown: archetype.specialCooldown
      ? Math.max(30, Math.round(archetype.specialCooldown * mods.specialCooldownScale))
      : 0,
  };
}

/**
 * Queue N deterministic orbital meteors onto valid interior arena coordinates.
 * @param {number} count
 * @param {any} arena
 * @param {{ x: number, y: number, radius: number }} storm
 * @param {any[]} meteors
 * @param {import('./constants.js').DeterministicRng} rng
 * @param {() => number} allocEntityId
 * @param {number} tick
 * @param {any[]} tickEvents
 */
function spawnMeteorSalvo(count, arena, storm, meteors, rng, allocEntityId, tick, tickEvents) {
  const candidates = [];
  const safeR = Math.max(arena.tileSize * 2, storm.radius);
  const safeRSq = safeR * safeR;

  for (let r = 2; r < arena.rows - 2; r++) {
    for (let c = 2; c < arena.cols - 2; c++) {
      const tile = arena.tiles[r * arena.cols + c];
      if (tile === 1) continue; // skip steel
      const w = tileToWorld(c, r, arena.tileSize);
      if ((w.x - storm.x) ** 2 + (w.y - storm.y) ** 2 <= safeRSq) {
        candidates.push({ col: c, row: r, x: w.x, y: w.y });
      }
    }
  }
  if (candidates.length === 0) return;

  const chosenList = [];
  for (let i = 0; i < count; i++) {
    const pick = rng.pick(candidates);
    const id = allocEntityId();
    const meteor = {
      id,
      col: pick.col,
      row: pick.row,
      x: pick.x,
      y: pick.y,
      radius: METEOR_BLAST_RADIUS,
      damage: METEOR_DAMAGE,
      ticksLeft: METEOR_TELEGRAPH_TICKS,
      totalTicks: METEOR_TELEGRAPH_TICKS,
    };
    meteors.push(meteor);
    chosenList.push({ id, x: pick.x, y: pick.y });
  }

  tickEvents.push({
    type: 'meteor_warning',
    tick,
    meteors: chosenList,
  });
}

/**
 * Step active meteor telegraphs, temporary lava scorches, periodic meteor showers, and World Surges.
 * @param {object} ctx
 */
export function stepMutatorEvents(ctx) {
  const {
    mutatorMods,
    mutatorState,
    arena,
    storm,
    tanks,
    decoys,
    mines,
    pickups,
    streamDeriver,
    allocEntityId,
    allocPickupId,
    tick,
    tickEvents,
    damageBrick,
    applyDamage,
  } = ctx;

  // 1. Step temporary lava scorch tiles back to original floor
  const remainingLava = [];
  for (let i = 0; i < mutatorState.tempLavaTiles.length; i++) {
    const entry = mutatorState.tempLavaTiles[i];
    entry.ticksLeft -= 1;
    if (entry.ticksLeft <= 0) {
      const idx = entry.row * arena.cols + entry.col;
      if (arena.tiles[idx] === TILE_LAVA) {
        arena.tiles[idx] = entry.prevTile;
      }
    } else {
      remainingLava.push(entry);
    }
  }
  mutatorState.tempLavaTiles = remainingLava;

  // 2. Step falling meteors and detonate those reaching 0 ticks
  const remainingMeteors = [];
  for (let i = 0; i < mutatorState.meteors.length; i++) {
    const m = mutatorState.meteors[i];
    m.ticksLeft -= 1;
    if (m.ticksLeft > 0) {
      remainingMeteors.push(m);
      continue;
    }

    // Meteor impact!
    let hitCount = 0;
    for (let j = 0; j < tanks.length; j++) {
      const t = tanks[j];
      if (!t.alive) continue;
      if (Math.hypot(t.x - m.x, t.y - m.y) <= m.radius + t.radius) {
        applyDamage(null, t, m.damage, 'meteor', {
          x: t.x,
          y: t.y,
          angle: Math.atan2(t.y - m.y, t.x - m.x),
          weapon: 'meteor',
        });
        hitCount++;
      }
    }

    // Shatter decoys in impact radius
    for (let j = decoys.length - 1; j >= 0; j--) {
      const d = decoys[j];
      if (Math.hypot(d.x - m.x, d.y - m.y) <= m.radius + d.radius) {
        decoys.splice(j, 1);
      }
    }

    // Destroy mines in impact radius
    for (let j = mines.length - 1; j >= 0; j--) {
      const mn = mines[j];
      if (Math.hypot(mn.x - m.x, mn.y - m.y) <= m.radius + mn.radius) {
        mines.splice(j, 1);
      }
    }

    // Shatter bricks in blast radius
    const minC = Math.max(1, Math.floor((m.x - m.radius) / arena.tileSize));
    const maxC = Math.min(arena.cols - 2, Math.floor((m.x + m.radius) / arena.tileSize));
    const minR = Math.max(1, Math.floor((m.y - m.radius) / arena.tileSize));
    const maxR = Math.min(arena.rows - 2, Math.floor((m.y + m.radius) / arena.tileSize));
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (arena.tiles[r * arena.cols + c] !== TILE_BRICK) continue;
        const w = tileToWorld(c, r, arena.tileSize);
        if (Math.hypot(w.x - m.x, w.y - m.y) <= m.radius + arena.tileSize * 0.5) {
          damageBrick(arena, c, r, BRICK_MAX_HP * 2, 'meteor', tick, tickEvents);
        }
      }
    }

    // Leave brief molten lava scorch on empty impact tile
    const centerIdx = m.row * arena.cols + m.col;
    if (arena.tiles[centerIdx] === TILE_EMPTY) {
      arena.tiles[centerIdx] = TILE_LAVA;
      mutatorState.tempLavaTiles.push({
        col: m.col,
        row: m.row,
        prevTile: TILE_EMPTY,
        ticksLeft: METEOR_LAVA_SCORCH_TICKS,
      });
    }

    tickEvents.push({
      type: 'meteor_impact',
      tick,
      meteorId: m.id,
      x: m.x,
      y: m.y,
      radius: m.radius,
      hitCount,
    });
  }
  mutatorState.meteors = remainingMeteors;

  // 3. Periodic Orbital Meteor Shower (every 150t)
  if (mutatorMods.meteorShower && tick > 0 && tick % METEOR_INTERVAL_TICKS === 0) {
    const rng = streamDeriver.derive('__mutators__', tick);
    const count = rng.int(2, 4);
    spawnMeteorSalvo(count, arena, storm, mutatorState.meteors, rng, allocEntityId, tick, tickEvents);
  }

  // 4. Deterministic World Surges (ticks 450, 900, 1350)
  if (mutatorMods.worldSurges && WORLD_SURGE_TICKS.includes(tick)) {
    const rng = streamDeriver.derive('__mutators__', tick + 10000);
    const surgeKinds = ['supply-rain', 'conveyor-reversal', 'global-emp', 'meteor-salvo'];
    const surgeKind = rng.pick(surgeKinds);

    if (surgeKind === 'supply-rain') {
      // Drop 3 deterministic power-ups on empty walkable tiles
      const emptyTiles = [];
      for (let r = 2; r < arena.rows - 2; r++) {
        for (let c = 2; c < arena.cols - 2; c++) {
          if (!isSolidTile(arena.tiles[r * arena.cols + c]) && arena.tiles[r * arena.cols + c] !== TILE_LAVA) {
            emptyTiles.push(tileToWorld(c, r, arena.tileSize));
          }
        }
      }
      const spawned = [];
      for (let k = 0; k < 3 && emptyTiles.length > 0; k++) {
        const pos = rng.pick(emptyTiles);
        const kind = pickPowerupKind(rng, { parityClassic: mutatorMods.parityClassic });
        const pk = { id: allocPickupId(), kind, x: pos.x, y: pos.y };
        pickups.push(pk);
        spawned.push(pk);
        tickEvents.push({
          type: 'pickup_spawned',
          tick,
          id: pk.id,
          kind: pk.kind,
          x: pk.x,
          y: pk.y,
        });
      }
      tickEvents.push({
        type: 'world_surge',
        tick,
        surgeKind,
        label: 'SUPPLY RAIN',
        count: spawned.length,
      });
    } else if (surgeKind === 'conveyor-reversal') {
      mutatorState.conveyorReversed = !mutatorState.conveyorReversed;
      tickEvents.push({
        type: 'world_surge',
        tick,
        surgeKind,
        label: 'CONVEYOR REVERSAL',
        reversed: mutatorState.conveyorReversed,
      });
    } else if (surgeKind === 'global-emp') {
      for (let i = 0; i < tanks.length; i++) {
        const t = tanks[i];
        if (!t.alive) continue;
        t.empTicks = Math.max(t.empTicks || 0, 18);
        if (t.chargeTicksLeft > 0) {
          t.chargeTicksLeft = 0;
          t.chargeTotalTicks = 0;
        }
      }
      tickEvents.push({
        type: 'world_surge',
        tick,
        surgeKind,
        label: 'GLOBAL EMP FLASH',
      });
    } else if (surgeKind === 'meteor-salvo') {
      spawnMeteorSalvo(4, arena, storm, mutatorState.meteors, rng, allocEntityId, tick, tickEvents);
      tickEvents.push({
        type: 'world_surge',
        tick,
        surgeKind,
        label: 'METEOR SALVO',
      });
    }
  }
}
